import { metricQuery } from "./metrics.mjs";
import { randomBytes } from "node:crypto";
import { problem, requireRole, transaction } from "./access.mjs";
import { csvEnabled, snapshotTable, storeManagedTable, readIncrementalState } from "./csv-uploads.mjs";
import { sqlReferences } from "./sql-references.mjs";
import { recordJob } from "./jobs.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const interval = { type: ["integer", "null"], minimum: 1, maximum: 43200 };
const limit = 10_000;
const fields = `t.id, t.name, t.source_id AS "sourceId", s.name AS source, t.model_id AS "modelId", m.name AS model,
  t.sql, t.output_table AS "outputTable", t.output_source_id AS "outputSourceId",
  t.interval_minutes AS "intervalMinutes", t.next_run AS "nextRun", t.last_status AS "lastStatus",
  t.last_success AS "lastSuccess", t.row_count AS "rowCount", t.incremental_key AS "incrementalKey",
  t.watermark_column AS "watermarkColumn"`;

const incrementalFields = {
  incrementalKey: { type: "string", maxLength: 63, default: "" },
  watermarkColumn: { type: "string", maxLength: 63, default: "" },
};
const watermarkValue = /^(?:0|[1-9]\d{0,23})$/;
const cursorParameter = cursor => [{ name: "watermark", type: "number", binding: "", defaultValue: cursor }];

export function incrementalSnapshot(result, previous, { key, watermark, cursor }) {
  const snapshot = snapshotTable(result, previous);
  const names = snapshot.columns.map(column => column.name);
  const keyAt = names.indexOf(key);
  const watermarkAt = names.indexOf(watermark);
  if (keyAt < 0 || watermarkAt < 0 || keyAt === watermarkAt ||
      (previous && (previous.length !== names.length || previous.some((column, index) => column.name !== names[index])))) {
    throw problem(409, "Incremental output columns changed or the key and watermark are missing.");
  }
  const keys = new Set();
  for (const row of snapshot.data) {
    const value = row[keyAt];
    const progress = row[watermarkAt];
    if (!value || Buffer.byteLength(value) > 512 || keys.has(value)) {
      throw problem(422, "Every incremental row needs a unique, nonempty key.");
    }
    keys.add(value);
    if (!watermarkValue.test(progress ?? "") || (cursor != null && BigInt(progress) < BigInt(cursor))) {
      throw problem(422, "Use a nonnegative integer watermark at or above the current checkpoint.");
    }
  }
  snapshot.columns[keyAt] = { name: key, type: "text" };
  snapshot.columns[watermarkAt] = { name: watermark, type: "numeric" };
  return snapshot;
}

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
    ...incrementalFields,
  };

  async function definition({ sourceId, modelId, sql: rawSql }) {
    const sql = rawSql.trim();
    if (Boolean(modelId) === Boolean(sql)) throw problem(400, "Choose either a SQL statement or one saved model.");
    if (!modelId) return sql;
    const { rows: [model] } = await db.query("SELECT sql, metric_definition IS NOT NULL AS metric FROM models WHERE id = $1 AND source_id = $2", [modelId, sourceId]);
    if (!model) throw problem(400, "Choose a model from the selected source.");
    return model.metric ? metricQuery(modelId) : model.sql;
  }

  async function incrementalConfig(input, sql) {
    const key = input.incrementalKey.trim();
    const watermark = input.watermarkColumn.trim();
    if (!key && !watermark) return null;
    if (!key || !watermark || key === watermark || input.modelId) {
      throw problem(400, "Incremental refresh requires SQL and distinct key and watermark columns.");
    }
    const { rows: [source] } = await db.query("SELECT settings->>'engine' AS engine FROM sources WHERE id = $1", [input.sourceId]);
    if (!sqlReferences(sql, source?.engine ?? "postgres").some(reference => reference.kind === "named" && reference.name === "watermark")) {
      throw problem(400, "Add the named watermark parameter to the transform SQL.");
    }
    return { key, watermark };
  }

  post("/api/admin/transforms/preview", queryFields, async req => {
    requireStorage(req);
    const sql = await definition(req.body);
    const incremental = await incrementalConfig(req.body, sql);
    const result = await run(req.user, req.body.sourceId, { sql, parameters: incremental ? cursorParameter(null) : [] }, null, null, null, undefined, 30);
    if (incremental) incrementalSnapshot({ ...result, truncated: false }, null, { ...incremental, cursor: null });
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
    const incremental = await incrementalConfig(req.body, sql);
    const values = [name, sourceId, modelId, modelId ? null : sql, intervalMinutes, incremental?.key ?? null, incremental?.watermark ?? null];
    if (id) {
      const result = await db.query(`UPDATE data_transforms SET name = $1, source_id = $2, model_id = $3, sql = $4,
        interval_minutes = $5, incremental_key = $6, watermark_column = $7, next_run = now(), queued_manually = true WHERE id = $8
        AND ((incremental_key IS NULL AND $6 IS NULL) OR
          (source_id = $2 AND sql = $4 AND incremental_key IS NOT DISTINCT FROM $6 AND watermark_column IS NOT DISTINCT FROM $7))`, [...values, id]);
      if (!result.rowCount) {
        if (!(await db.query("SELECT 1 FROM data_transforms WHERE id = $1", [id])).rowCount) throw problem(404, "Transform not found.");
        throw problem(409, "Create a new transform to change an incremental definition.");
      }
      return { id };
    }
    const output = "dm_snapshot_" + randomBytes(10).toString("hex");
    const { rows: [created] } = await db.query(`INSERT INTO data_transforms
      (name, source_id, model_id, sql, interval_minutes, incremental_key, watermark_column, output_table, next_run, queued_manually)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), true) RETURNING id`, [...values, output]);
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
      const { rows: [job] } = await client.query(`SELECT t.*, m.sql AS model_sql, m.name AS model_label, m.metric_definition IS NOT NULL AS model_metric FROM data_transforms t
        LEFT JOIN models m ON m.id = t.model_id WHERE t.next_run <= now()
        ORDER BY t.next_run, t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`);
      if (!job) return false;

      const startedAt = new Date();
      let status = "Materialized";
      let snapshot;
      let sourceId, rowCount;
      try {
        const actor = { role: "admin", id: null };
        if (job.incremental_key) {
          const key = job.incremental_key;
          const watermark = job.watermark_column;
          const { cursor, columns } = await readIncrementalState(job.output_table, watermark);
          const result = await run(actor, job.source_id, { sql: job.sql, parameters: cursorParameter(cursor) },
            null, null, null, undefined, limit, 90000);
          snapshot = incrementalSnapshot(result, columns, { key, watermark, cursor });
          ({ sourceId, rowCount } = await storeManagedTable(db, job.output_table, snapshot, { key, watermark }));
        } else {
          const sql = job.model_metric ? metricQuery(job.model_id) : job.model_sql ?? job.sql;
          const result = await run(actor, job.source_id, { sql, parameters: [] }, null, null, null, undefined, limit);
          snapshot = snapshotTable(result, job.output_columns);
          sourceId = await storeManagedTable(db, job.output_table, snapshot, true);
          rowCount = snapshot.data.length;
        }
      } catch (error) {
        status = error.statusCode === 422 ? "Output limit exceeded"
          : error.statusCode === 503 ? "Storage unavailable" : "Failed";
      }
      if (status === "Materialized") {
        await client.query(`UPDATE data_transforms SET output_source_id = $2, output_columns = $3,
          row_count = $4, last_success = clock_timestamp() WHERE id = $1`,
        [job.id, sourceId, JSON.stringify(snapshot.columns), rowCount]);
        await client.query("UPDATE sources SET revision = revision + 1, metadata_next_sync = now() WHERE id = $1", [sourceId]);
      }
      await client.query(`UPDATE data_transforms SET last_status = $2, last_run = clock_timestamp(),
        next_run = clock_timestamp() + interval_minutes * interval '1 minute', queued_manually = false WHERE id = $1`,
      [job.id, status]);
      await recordJob(client, { kind: "transform", id: job.id, label: job.name, status, startedAt, manual: job.queued_manually, model: job.model_label });
      return true;
    });
  }

  if (app.scheduledWorkers) {
    app.scheduledWorkers.push(tick);
    return;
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
