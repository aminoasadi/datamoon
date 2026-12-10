import { requireRole } from "./access.mjs";

export function recordJob(client, { kind, id, label, status, manual, startedAt, model = null }) {
  return client.query(`INSERT INTO job_runs(kind, job_id, label, status, trigger, started_at, model_label)
    VALUES ($1, $2, $3, $4, $5, $6, $7)`, [kind, id, label, status, manual ? "manual" : "scheduled", startedAt, model]);
}

export function registerJobs(app, db) {
  app.get("/api/admin/jobs", { schema: { querystring: { type: "object", properties: {
    view: { type: "string", enum: ["all", "alert", "model"], default: "all" },
  } } } }, async req => {
    requireRole(req, "admin");
    const [upcoming, history] = await Promise.all([
      db.query(`SELECT 'metadata' AS kind, id, name AS label, true AS enabled,
          metadata_next_sync AS "nextRun", metadata_last_attempt AS "lastRun",
          NULL::text AS recipient, NULL::text AS collection, false AS queued, NULL::text AS model, NULL::timestamptz AS "lastSuccess",
          CASE WHEN metadata_failed THEN 'Failed' WHEN metadata_last_success IS NOT NULL THEN 'Synced' END AS status
        FROM sources
        UNION ALL
        SELECT e.kind, e.id, COALESCE(q.name, c.name) AS label, e.enabled, e.next_run, e.last_run, u.email, c.name, e.queued_manually, NULL, NULL, e.last_status
        FROM email_schedules e JOIN collections c ON c.id = e.collection_id
        JOIN users u ON u.id = e.recipient_id
        LEFT JOIN questions q ON q.id = e.question_id
        UNION ALL
        SELECT 'transform', t.id, t.name, (t.interval_minutes IS NOT NULL OR t.queued_manually),
          t.next_run, t.last_run, NULL, NULL, t.queued_manually, m.name, t.last_success, t.last_status
        FROM data_transforms t LEFT JOIN models m ON m.id = t.model_id
        ORDER BY enabled DESC, "nextRun", kind, id`),
      db.query(`SELECT r.id, r.kind, r.job_id AS "jobId", r.label, r.status, r.trigger,
          r.started_at AS "startedAt", r.finished_at AS "finishedAt", r.model_label AS model
        FROM job_runs r WHERE r.finished_at >= now() - interval '30 days'
          AND ($1 = 'all' OR ($1 = 'alert' AND r.kind = 'alert') OR ($1 = 'model' AND r.model_label IS NOT NULL))
        ORDER BY r.finished_at DESC, r.id DESC LIMIT 100`, [req.query.view]),
    ]);
    return { jobs: upcoming.rows, history: history.rows };
  });

  let timer;
  let cleanup;
  app.addHook("onReady", async () => {
    async function prune() {
      cleanup = db.query("DELETE FROM job_runs WHERE finished_at < now() - interval '30 days'").catch(() => {});
      await cleanup;
    }
    void prune();
    timer = setInterval(prune, 86400000);
    timer.unref();
  });
  app.addHook("preClose", async () => { clearInterval(timer); await cleanup; });
}
