import { problem, requireAccess, requireRole } from "./access.mjs";
import { execute } from "@datamoon/postgres";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const column = { type: "string", maxLength: 250, default: "" };
const identifier = name => '"' + name.replaceAll('"', '""') + '"';

export function metricQuery(modelId) {
  return `SELECT * FROM {{model: ${modelId}}} AS metric_result`;
}

export function registerMetrics(app, db, post, sourceSettings) {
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
      m.metric_definition AS definition FROM models m JOIN collections c ON c.id = m.collection_id
      JOIN sources s ON s.id = m.source_id WHERE m.source_id = $1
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

  post("/api/metrics", {
    modelId: id, name: { type: "string", maxLength: 120 },
    operation: { type: "string", enum: ["count", "sum", "avg"] }, measure: column, group: column,
  }, async req => {
    requireRole(req, "author");
    const { modelId, operation, measure, group } = req.body;
    const name = req.body.name.trim();
    if (!name || (operation !== "count" && !measure)) throw problem(400, "Enter a name and choose a measure column.");
    const model = await baseModel(req.user, modelId);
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
    const definition = { modelId, operation, measure: operation === "count" ? "" : measure, group };
    const { rows: [metric] } = await db.query(`INSERT INTO models(collection_id, source_id, name, sql, metric_definition)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id, name`,
    [model.collection_id, model.source_id, name, sql, definition]);
    if (!metric) throw problem(409, "A model or metric already uses that name in this collection.");
    return metric;
  });
}
