import { metricFields, metricLineage } from "./metric-lineage.mjs";
import { problem, requireAccess, requireRole } from "./access.mjs";
import { connectorFor } from "./connectors.mjs";
import { sqlReferences } from "./sql-references.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
export const mayReferenceModel = sql => /\{\{\s*model\s*:/.test(sql ?? "");

export function registerModels(app, db, post, { editableCard, sourceSettings, expandSnippets }) {
  const select = `SELECT m.id, m.name, m.collection_id AS "collectionId", m.source_id AS "sourceId", c.name AS collection
    FROM models m JOIN collections c ON c.id = m.collection_id`;
  app.get("/api/models/:sourceId", {
    schema: { params: { type: "object", required: ["sourceId"], properties: { sourceId: id } } },
  }, async req => {
    requireRole(req, "author");
    await requireAccess(db, req.user, "source", req.params.sourceId);
    const { rows } = await db.query(`${select} WHERE m.source_id = $1
      AND (m.metric_revision IS NOT NULL OR NOT EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = m.id))
      AND ($2::boolean OR EXISTS
      (SELECT 1 FROM effective_collection_access ca WHERE ca.user_id = $3 AND ca.collection_id = m.collection_id))
      ORDER BY c.name, m.name, m.id`, [req.params.sourceId, req.user.role === "admin", req.user.id]);
    return rows;
  });

  post("/api/models", { questionId: id, name: { type: "string", minLength: 1, maxLength: 120 } }, async req => {
    const card = await editableCard(req, req.body.questionId);
    const name = req.body.name.trim();
    if (!name || !card.sql) throw problem(400, "Choose a model name and a saved SQL question.");
    if (card.parameters.length) throw problem(400, "Models use SQL without dashboard parameters.");
    const settings = await sourceSettings(card.source_id);
    const sql = (await expandSnippets(card.sql, settings.engine)).trimEnd().replace(/;$/, "");
    if (sqlReferences(sql, settings.engine).some(reference => reference.kind !== "snippet")) {
      throw problem(400, "Models use SQL without parameters or other model references.");
    }
    const probe = `SELECT * FROM (\n${sql}\n) AS datamoon_model LIMIT 0`;
    const connector = connectorFor(settings);
    if (settings.engine && settings.engine !== "postgres") await connector.inspectBoundQuery(settings, { sql: probe, values: [] });
    else {
      if (await connector.inspectQuery(probe) !== 0) throw problem(400, "Models use SQL without dashboard parameters.");
      await connector.execute(settings, probe, []);
    }
    const { rows: [model] } = await db.query(`INSERT INTO models(collection_id, source_id, name, sql)
      VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id, name`,
    [card.collection_id, card.source_id, name, sql]);
    if (!model) throw problem(409, "A model with that name already exists in this collection.");
    return model;
  });

  return async (user, sourceId, sql, dialect, metricSources) => {
    if (!mayReferenceModel(sql)) return sql;
    const refs = sqlReferences(sql, dialect).filter(reference => reference.kind === "model");
    if (!refs.length) return sql;
    if (refs.length > 20 || refs.some(ref => Number(ref.name) > 2147483647)) throw problem(400, "Invalid model references.");
    const ids = [...new Set(refs.map(ref => Number(ref.name)))];
    const { rows } = await db.query(`SELECT ${metricFields}, m.sql FROM models m
      JOIN sources s ON s.id = m.source_id LEFT JOIN models base ON base.id = (m.metric_definition->>'modelId')::integer
      WHERE m.source_id = $1 AND m.id = ANY($2) AND ($3::boolean OR EXISTS
      (SELECT 1 FROM effective_collection_access ca WHERE ca.user_id = $4 AND ca.collection_id = m.collection_id))`,
    [sourceId, ids, user.role === "admin", user.id]);
    if (rows.length !== ids.length) throw problem(403, "A referenced model is unavailable on this source.");
    for (const row of rows) {
      const lineage = metricLineage(row);
      if (lineage && metricSources) metricSources.push(lineage);
    }
    const models = new Map(rows.map(row => [row.id, row.sql]));
    let expanded = "";
    let offset = 0;
    for (const ref of refs) {
      expanded += sql.slice(offset, ref.start) + `(\n${models.get(Number(ref.name))}\n)`;
      offset = ref.end;
    }
    expanded += sql.slice(offset);
    if (expanded.length > 50000) throw problem(400, "The expanded query exceeds 50,000 characters.");
    return expanded;
  };
}
