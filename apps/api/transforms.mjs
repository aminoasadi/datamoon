import { metricQuery } from "./metrics.mjs";
import { randomBytes } from "node:crypto";
import { problem, requireRole, transaction } from "./access.mjs";
import { csvEnabled, snapshotTable, storeManagedTable } from "./csv-uploads.mjs";
import { recordJob } from "./jobs.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const interval = { type: ["integer", "null"], minimum: 1, maximum: 43200 };
const limit = 10_000;
const fields = `t.id, t.name, t.source_id AS "sourceId", s.name AS source, t.model_id AS "modelId", m.name AS model,
  t.sql, t.output_table AS "outputTable", t.output_source_id AS "outputSourceId",
  t.interval_minutes AS "intervalMinutes", t.next_run AS "nextRun", t.last_status AS "lastStatus",
  t.last_success AS "lastSuccess", t.row_count AS "rowCount"`;

export function registerTransforms(app, db, post, run) {
  app.get("/api/admin/transforms", async req => {
    requireRole(req, "admin");
    const { rows } = await db.query(`SELECT ${fields} FROM data_transforms t JOIN sources s ON s.id = t.source_id
      LEFT JOIN models m ON m.id = t.model_id ORDER BY t.id DESC`);
    return { enabled: csvEnabled, transforms: rows };
  });

  function requireStorage(req) {
    requireRole(req, "admin");
    if (!csvEnabled) throw problem(503, "Configure managed PostgreSQL storage to use transforms.");
  }

  const queryFields = {
    sourceId: id, modelId: { ...id, nullable: true, default: null },
    sql: { type: "string", maxLength: 20000, default: "" },
  };

  async function definition({ sourceId, modelId, sql: rawSql }) {
    const sql = rawSql.trim();
    if (Boolean(modelId) === Boolean(sql)) throw problem(400, "Choose either a SQL statement or one saved model.");
    if (!modelId) return sql;
    const { rows: [model] } = await db.query("SELECT sql, metric_definition IS NOT NULL AS metric FROM models WHERE id = $1 AND source_id = $2", [modelId, sourceId]);
    if (!model) throw problem(400, "Choose a model from the selected source.");
    return model.metric ? metricQuery(modelId) : model.sql;
  }

  post("/api/admin/transforms/preview", queryFields, async req => {
    requireStorage(req);
    const sql = await definition(req.body);
    const result = await run(req.user, req.body.sourceId, { sql, parameters: [] }, null, null, null, undefined, 30);
    return { columns: result.columns, rows: result.rows, truncated: result.truncated };
  });

  post("/api/admin/transforms", {
    ...queryFields, id: { ...id, nullable: true, default: null },
    name: { type: "string", minLength: 1, maxLength: 120 }, intervalMinutes: interval,
  }, async req => {
    requireStorage(req);
    const { id, sourceId, modelId, intervalMinutes } = req.body;
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a transform name.");
    const sql = await definition(req.body);
    const values = [name, sourceId, modelId, modelId ? null : sql, intervalMinutes];
    if (id) {
      const result = await db.query(`UPDATE data_transforms SET name = $1, source_id = $2, model_id = $3, sql = $4,
        interval_minutes = $5, next_run = now(), queued_manually = true WHERE id = $6`, [...values, id]);
      if (!result.rowCount) throw problem(404, "Transform not found.");
      return { id };
    }
    const output = "dm_snapshot_" + randomBytes(10).toString("hex");
    const { rows: [created] } = await db.query(`INSERT INTO data_transforms
      (name, source_id, model_id, sql, interval_minutes, output_table, next_run, queued_manually)
      VALUES ($1, $2, $3, $4, $5, $6, now(), true) RETURNING id`, [...values, output]);
    return created;
  });

  post("/api/admin/transforms/schedule", { id, intervalMinutes: interval }, async req => {
    requireStorage(req);
    const { id, intervalMinutes } = req.body;
    const result = await db.query(`UPDATE data_transforms SET interval_minutes = $2,
      next_run = CASE WHEN queued_manually THEN next_run ELSE now() + $2 * interval '1 minute' END WHERE id = $1`,
    [id, intervalMinutes]);
    if (!result.rowCount) throw problem(404, "Transform not found.");
    return { ok: true };
  });

  post("/api/admin/transforms/run", { id }, async req => {
    requireStorage(req);
    const result = await db.query("UPDATE data_transforms SET next_run = now(), queued_manually = true WHERE id = $1", [req.body.id]);
    if (!result.rowCount) throw problem(404, "Transform not found.");
    return { ok: true };
  });

  if (!csvEnabled) return;

  function tick() {
    return transaction(db, async client => {
      const { rows: [job] } = await client.query(`SELECT t.*, m.sql AS model_sql, m.name AS model_label FROM data_transforms t
        LEFT JOIN models m ON m.id = t.model_id WHERE t.next_run <= now()
        ORDER BY t.next_run, t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`);
      if (!job) return false;

      const startedAt = new Date();
      let status = "Materialized";
      let snapshot;
      let sourceId;
      try {
        const result = await run({ role: "admin", id: null }, job.source_id,
          { sql: job.model_sql ?? job.sql, parameters: [] }, null, null, null, undefined, limit);
        snapshot = snapshotTable(result, job.output_columns);
        sourceId = await storeManagedTable(db, job.output_table, snapshot, true);
      } catch (error) {
        status = error.statusCode === 422 ? "Output limit exceeded"
          : error.statusCode === 503 ? "Storage unavailable" : "Failed";
      }
      if (status === "Materialized") {
        await client.query(`UPDATE data_transforms SET output_source_id = $2, output_columns = $3,
          row_count = $4, last_success = clock_timestamp() WHERE id = $1`,
        [job.id, sourceId, JSON.stringify(snapshot.columns), snapshot.data.length]);
        await client.query("UPDATE sources SET revision = revision + 1, metadata_next_sync = now() WHERE id = $1", [sourceId]);
      }
      await client.query(`UPDATE data_transforms SET last_status = $2, last_run = clock_timestamp(),
        next_run = clock_timestamp() + interval_minutes * interval '1 minute', queued_manually = false WHERE id = $1`,
      [job.id, status]);
      await recordJob(client, { kind: "transform", id: job.id, label: job.name, status, startedAt, manual: job.queued_manually, model: job.model_label });
      return true;
    });
  }

  let timer;
  let running;
  let closed = false;
  function schedule(delay) {
    timer = setTimeout(() => {
      running = tick().catch(() => false).then(work => {
        if (!closed) schedule(work ? 100 : 3000);
      });
    }, delay);
    timer.unref();
  }
  app.addHook("onReady", async () => { schedule(0); });
  app.addHook("preClose", async () => { closed = true; clearTimeout(timer); await running; });
}
