import { exportFormat, sendExport } from "./query-export.mjs";
import { problem, requireAccess, requireRole, transaction } from "./access.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const state = `id, source_id AS "sourceId", status, created_at AS "createdAt", finished_at AS "finishedAt", error`;
const resultLimit = 5 * 1024 * 1024;

export function registerBackgroundQueries(app, db, post, { inputSchema, check, run }) {
  post("/api/background-queries", inputSchema, async (req, reply) => {
    requireRole(req, "author");
    const { sourceId } = req.body;
    await check(req.user, req.body);
    const job = await transaction(db, async client => {
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [req.user.id]);
      const { rows: [count] } = await client.query(`SELECT count(*)::int AS pending FROM background_queries
        WHERE user_id = $1 AND status IN ('queued','running')`, [req.user.id]);
      if (count.pending >= 5) throw problem(429, "You already have five pending queries.");
      const { rows: [job] } = await client.query(`INSERT INTO background_queries(user_id, source_id, source_revision, input)
        SELECT $1, id, revision, $3 FROM sources WHERE id = $2 RETURNING ${state}`,
      [req.user.id, sourceId, req.body]);
      if (!job) throw problem(404, "Data source not found.");
      return job;
    });
    return reply.code(202).send(job);
  });

  app.get("/api/background-queries", async req => {
    requireRole(req, "author");
    const { rows } = await db.query(`SELECT q.id, q.source_id AS "sourceId", q.status, q.created_at AS "createdAt",
      q.finished_at AS "finishedAt", q.error, s.name AS "sourceName"
      FROM background_queries q JOIN sources s ON s.id = q.source_id
      WHERE q.user_id = $1 AND (q.finished_at IS NULL OR q.finished_at > now() - interval '24 hours')
        AND ($2::boolean OR EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $1 AND sa.source_id = q.source_id))
      ORDER BY q.id DESC LIMIT 12`, [req.user.id, req.user.role === "admin"]);
    return rows;
  });

  async function ownJob(user, jobId) {
    const { rows: [job] } = await db.query(`SELECT ${state}, input, result, source_revision FROM background_queries WHERE id = $1
      AND user_id = $2 AND (finished_at IS NULL OR finished_at > now() - interval '24 hours')`, [jobId, user.id]);
    if (!job) throw problem(404, "Background query not found.");
    await requireAccess(db, user, "source", job.sourceId);
    if (job.status === "succeeded") {
      await verifyRevision(job.sourceId, job.source_revision);
      await check(user, job.input);
    }
    const { source_revision, ...data } = job;
    return data;
  }

  app.get("/api/background-queries/:id", {
    schema: { params: { type: "object", properties: { id }, required: ["id"] } },
  }, async req => {
    requireRole(req, "author");
    return ownJob(req.user, req.params.id);
  });

  post("/api/background-queries/export", {
    jobId: id, format: exportFormat, name: { type: "string", maxLength: 200, default: "" },
  }, async (req, reply) => {
    requireRole(req, "author");
    const job = await ownJob(req.user, req.body.jobId);
    if (job.status !== "succeeded") throw problem(409, "The background result is not ready.");
    return sendExport(reply, job.result, req.body.format, req.body.name);
  });

  async function verifyRevision(sourceId, revision) {
    const { rowCount } = await db.query("SELECT 1 FROM sources WHERE id = $1 AND revision = $2", [sourceId, revision]);
    if (!rowCount) throw problem(409, "The data source changed. Run this query again.");
  }

  async function tick() {
    await db.query(`UPDATE background_queries SET status = 'failed', finished_at = now(), lease_until = NULL,
      error = 'The background query was interrupted.' WHERE status = 'running' AND lease_until <= now() AND attempts >= 2`);
    const { rows: [job] } = await db.query(`WITH next AS (
      SELECT id FROM background_queries WHERE status = 'queued' OR (status = 'running' AND lease_until <= now())
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE background_queries q SET status = 'running', attempts = attempts + 1, lease_until = now() + interval '5 minutes'
    FROM next WHERE q.id = next.id RETURNING q.*`);
    if (!job) return false;
    let status = "succeeded";
    let result = null;
    let error = null;
    try {
      const { rows: [user] } = await db.query("SELECT id, role FROM users WHERE id = $1 AND role IN ('admin','author')", [job.user_id]);
      if (!user) throw problem(403, "You no longer have access to this query.");
      await verifyRevision(job.source_id, job.source_revision);
      await check(user, job.input);
      const payload = await run(user, job.input);
      result = JSON.stringify(payload);
      if (Buffer.byteLength(result) > resultLimit) throw problem(422, "The background result exceeds 5 MiB. Narrow the query.");
    } catch (err) {
      status = "failed";
      result = null;
      error = err.statusCode && err.statusCode < 500 ? err.message : "The background query failed or exceeded the execution limit.";
    }
    await db.query(`UPDATE background_queries SET status = $2, result = $3, error = $4, lease_until = NULL, finished_at = now()
      WHERE id = $1 AND status = 'running' AND attempts = $5`, [job.id, status, result, error, job.attempts]);
    return true;
  }

  if (app.scheduledWorkers) {
    app.scheduledWorkers.push(async () => {
      await tick();
      await db.query("DELETE FROM background_queries WHERE finished_at < now() - interval '24 hours'");
    });
    return;
  }

  let timer, cleanup, running;
  let closed = false;
  function schedule(delay) {
    timer = setTimeout(() => {
      running = tick().catch(() => false).then(work => { if (!closed) schedule(work ? 50 : 1000); });
    }, delay);
    timer.unref();
  }
  app.addHook("onReady", async () => {
    schedule(0);
    cleanup = setInterval(() => {
      void db.query("DELETE FROM background_queries WHERE finished_at < now() - interval '24 hours'").catch(() => {});
    }, 3600000);
    cleanup.unref();
  });
  app.addHook("preClose", async () => { closed = true; clearTimeout(timer); clearInterval(cleanup); await running; });
}
