import { dbtMetricDrafts } from "../../packages/dbt-metric-drafts.mjs";
import { problem, requireAccess, requireRole, transaction } from "./access.mjs";
import { execute } from "@datamoon/postgres";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const column = { type: "string", maxLength: 250, default: "" };
const identifier = name => '"' + name.replaceAll('"', '""') + '"';


const githubRepository = { type: "string", maxLength: 250, pattern: "^https://github[.]com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$" };
const gitCommit = { type: "string", pattern: "^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$" };
const gitPath = { type: "string", minLength: 1, maxLength: 500 };
const manifestLimit = 10 * 1024 * 1024;

function encodedGitPath(path) {
  const segments = path.split("/");
  if (segments.some(segment => !segment || segment === "." || segment === ".." || /[\\\x00-\x1F]/.test(segment))) {
    throw problem(400, "Enter a repository-relative file path.");
  }
  return segments.map(encodeURIComponent).join("/");
}

export const metricProvenanceSchema = {
  type: "object", nullable: true, default: null, additionalProperties: false,
  required: ["repository", "commit", "path", "dbtId"],
  properties: {
    repository: githubRepository, commit: gitCommit, path: gitPath,
    dbtId: { type: "string", maxLength: 250 },
  },
};
const definitionFields = { operation: { type: "string", enum: ["count", "sum", "avg"] }, measure: column, group: column, provenance: metricProvenanceSchema };

export function metricQuery(modelId) {
  return `SELECT * FROM {{model: ${modelId}}} AS metric_result`;
}

export function registerMetrics(app, db, post, sourceSettings) {
  post("/api/metrics/dbt-git", { repository: githubRepository, commit: gitCommit, manifestPath: gitPath }, async req => {
    requireRole(req, "author");
    const { repository, commit, manifestPath } = req.body;
    const repo = encodedGitPath(new URL(repository).pathname.slice(1));
    const path = encodedGitPath(manifestPath);
    const url = `https://raw.githubusercontent.com/${repo}/${commit}/${path}`;
    try {
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
      if (!response.ok) {
        await response.body?.cancel();
        throw problem(422, "Could not read this public GitHub manifest at the specified commit.");
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > manifestLimit) throw problem(413, "Choose a dbt manifest up to 10 MB.");
        chunks.push(chunk);
      }
      return dbtMetricDrafts(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch (error) {
      if (error.statusCode) throw error;
      throw problem(422, "Could not read this public GitHub manifest at the specified commit.");
    }
  });

  async function baseModel(user, id) {
    const { rows: [model] } = await db.query(`SELECT m.id, m.sql, m.source_id, m.collection_id FROM models m
      JOIN sources s ON m.source_id = s.id WHERE m.id = $1 AND m.metric_definition IS NULL
      AND COALESCE(s.settings->>'engine', 'postgres') = 'postgres'`, [id]);
    if (!model) throw problem(404, "PostgreSQL data model not found.");
    await requireAccess(db, user, "collection", model.collection_id);
    await requireAccess(db, user, "source", model.source_id);
    return model;
  }

  app.get("/api/metrics/:sourceId", { schema: { params: { type: "object", required: ["sourceId"],
    properties: { sourceId: id } } } }, async req => {
    requireRole(req, "author");
    const { sourceId } = req.params;
    await requireAccess(db, req.user, "source", sourceId);
    const { rows } = await db.query(`SELECT m.id, m.name, m.collection_id AS "collectionId", c.name AS collection,
      m.metric_definition AS definition, m.metric_revision AS revision,
      EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = m.id AND v.revision = m.metric_revision AND v.decision = 'approved') AS verified,
      b.name AS "modelName", s.name AS "sourceName",
      (SELECT v.revision FROM metric_versions v WHERE v.metric_id = m.id AND v.decision IS NULL) AS "pendingRevision",
      EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = m.id) AS governed
      FROM models m JOIN collections c ON c.id = m.collection_id
      JOIN sources s ON s.id = m.source_id LEFT JOIN models b ON b.id = (m.metric_definition->>'modelId')::integer
      WHERE m.source_id = $1
      AND COALESCE(s.settings->>'engine', 'postgres') = 'postgres'
      AND ($2::boolean OR EXISTS (SELECT 1 FROM effective_collection_access a
        WHERE a.collection_id = m.collection_id AND a.user_id = $3)) ORDER BY lower(m.name), m.id`,
    [sourceId, req.user.role === "admin", req.user.id]);
    return rows;
  });

  app.get("/api/metrics/columns/:modelId", { schema: { params: { type: "object", required: ["modelId"],
    properties: { modelId: id } } } }, async req => {
    requireRole(req, "author");
    const model = await baseModel(req.user, req.params.modelId);
    const { columns } = await execute(await sourceSettings(model.source_id),
      `SELECT * FROM (\n${model.sql}\n) AS model_data LIMIT 0`, []);
    return columns;
  });

  async function compile(user, input) {
    const { modelId, operation, measure, group, provenance } = input;
    if (operation !== "count" && !measure) throw problem(400, "Choose a measure column.");
    if (provenance) encodedGitPath(provenance.path);
    const model = await baseModel(user, modelId);
    const settings = await sourceSettings(model.source_id);
    const { columns } = await execute(settings, `SELECT * FROM (\n${model.sql}\n) AS model_data LIMIT 0`, []);
    if ((group && !columns.includes(group)) || (operation !== "count" && !columns.includes(measure))) {
      throw problem(400, "Choose columns from this model.");
    }
    const expression = operation === "count" ? "COUNT(*)" : `${operation.toUpperCase()}(${identifier(measure)})`;
    const sql = `SELECT ${group ? identifier(group) + " AS dimension, " : ""}${expression} AS value
      FROM (\n${model.sql}\n) AS model_data${group ? " GROUP BY 1 ORDER BY 1" : ""}`;
    try {
      await execute(settings, `SELECT * FROM (\n${sql}\n) AS metric_result LIMIT 0`, []);
    } catch (error) {
      if (["42883", "42804", "42702"].includes(error.code)) throw problem(400, "Choose a numeric measure and uniquely named model columns.");
      throw error;
    }
    const definition = { modelId, operation, measure: operation === "count" ? "" : measure, group, provenance };
    return { model, definition, sql };
  }

  post("/api/metrics", { modelId: id, name: { type: "string", maxLength: 120 }, ...definitionFields }, async req => {
    requireRole(req, "author");
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a metric name.");
    const { model, definition, sql } = await compile(req.user, req.body);
    return transaction(db, async client => {
      const { rows: [metric] } = await client.query(`INSERT INTO models(collection_id, source_id, name, sql, metric_definition)
        VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id, name`,
      [model.collection_id, model.source_id, name, sql, definition]);
      if (!metric) throw problem(409, "A model or metric already uses that name in this collection.");
      await client.query("INSERT INTO metric_versions(metric_id, revision, definition, sql, proposed_by) VALUES ($1, 1, $2, $3, $4)",
        [metric.id, definition, sql, req.user.id]);
      return metric;
    });
  });

  async function editableMetric(client, user, metricId, lock = false) {
    const { rows: [metric] } = await client.query(`SELECT * FROM models WHERE id = $1 AND metric_definition IS NOT NULL${lock ? " FOR UPDATE" : ""}`, [metricId]);
    if (!metric) throw problem(404, "Metric not found.");
    await requireAccess(client, user, "collection", metric.collection_id);
    await requireAccess(client, user, "source", metric.source_id);
    return metric;
  }

  post("/api/metrics/propose", { metricId: id, ...definitionFields }, async req => {
    requireRole(req, "author");
    const { metricId } = req.body;
    const metric = await editableMetric(db, req.user, metricId);
    if (Boolean(metric.metric_definition.group) !== Boolean(req.body.group)) {
      throw problem(400, "Keep the current grouped or scalar output shape.");
    }
    const { definition, sql } = await compile(req.user, { ...req.body, modelId: metric.metric_definition.modelId });
    return transaction(db, async client => {
      const current = await editableMetric(client, req.user, metricId, true);
      if (current.metric_revision !== metric.metric_revision) throw problem(409, "The metric changed. Reload it before proposing a revision.");
      // Materialize legacy SQL as revision 1 so existing cards keep their definition during review.
      if (current.metric_revision == null) {
        const existing = await client.query("SELECT 1 FROM metric_versions WHERE metric_id = $1 LIMIT 1", [metricId]);
        if (!existing.rowCount) {
          await client.query("INSERT INTO metric_versions(metric_id, revision, definition, sql, decision) VALUES ($1, 1, $2, $3, 'baseline')",
            [metricId, current.metric_definition, current.sql]);
          await client.query("UPDATE models SET metric_revision = 1 WHERE id = $1", [metricId]);
        }
      }
      const { rows: [draft] } = await client.query(`INSERT INTO metric_versions(metric_id, revision, definition, sql, proposed_by)
        SELECT $1, COALESCE(max(revision),0) + 1, $2, $3, $4 FROM metric_versions WHERE metric_id = $1
        ON CONFLICT DO NOTHING RETURNING revision`, [metricId, definition, sql, req.user.id]);
      if (!draft) throw problem(409, "Review the pending revision before proposing another.");
      return draft;
    });
  });

  post("/api/metrics/history", { metricId: id }, async req => {
    requireRole(req, "author");
    await editableMetric(db, req.user, req.body.metricId);
    const { rows } = await db.query(`SELECT v.revision, v.definition, v.sql, v.decision,
      v.proposed_at AS "proposedAt", p.display_name AS "proposedBy", v.reviewed_at AS "reviewedAt", r.display_name AS "reviewedBy"
      FROM metric_versions v LEFT JOIN users p ON p.id = v.proposed_by LEFT JOIN users r ON r.id = v.reviewed_by
      WHERE v.metric_id = $1 ORDER BY revision DESC`, [req.body.metricId]);
    return rows;
  });

  post("/api/metrics/review", { metricId: id, revision: id, decision: { enum: ["approved", "rejected"] } }, async req => {
    requireRole(req, "admin");
    const { metricId, revision, decision } = req.body;
    return transaction(db, async client => {
      await editableMetric(client, req.user, metricId, true);
      const { rows: [draft] } = await client.query(`UPDATE metric_versions SET decision = $3, reviewed_by = $4, reviewed_at = now()
        WHERE metric_id = $1 AND revision = $2 AND decision IS NULL RETURNING definition, sql`,
      [metricId, revision, decision, req.user.id]);
      if (!draft) throw problem(409, "This metric revision is no longer pending.");
      if (decision === "approved") await client.query(`UPDATE models SET metric_definition = $2, sql = $3, metric_revision = $4 WHERE id = $1`,
        [metricId, draft.definition, draft.sql, revision]);
      return { ok: true };
    });
  });
}
