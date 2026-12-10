import { requireRole } from "./access.mjs";

export function registerApplicationLogs(app, db) {
  app.get("/api/admin/application-logs", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      level: { type: "string", enum: ["all", "warning", "error"], default: "all" },
      hours: { type: "integer", minimum: 1, maximum: 168, default: 24 },
      requestId: { type: "string", pattern: "^[0-9a-fA-F-]{36}$" },
    } } },
  }, async req => {
    requireRole(req, "admin");
    const { level, hours, requestId } = req.query;
    const { rows } = await db.query(`SELECT occurred_at AS time, request_id AS "requestId", method, route, status,
      CASE WHEN status >= 500 THEN 'Error' ELSE 'Warning' END AS level
      FROM application_logs WHERE occurred_at >= now() - $1 * interval '1 hour'
        AND ($2 = 'all' OR ($2 = 'error' AND status >= 500) OR ($2 = 'warning' AND status < 500))
        AND ($3::text IS NULL OR request_id::text = lower($3))
      ORDER BY occurred_at DESC, id DESC LIMIT 200`, [hours, level, requestId ?? null]);
    return rows;
  });

  app.addHook("onSend", async (req, reply) => {
    if (req.routeOptions.url?.startsWith("/api/")) reply.header("X-Request-Id", req.id);
  });
  app.addHook("onResponse", async (req, reply) => {
    const route = req.routeOptions.url;
    if (!route?.startsWith("/api/") || reply.statusCode < 400) return;
    await db.query(`INSERT INTO application_logs(request_id, method, route, status)
      VALUES ($1, $2, $3, $4)`, [req.id, req.method, route, reply.statusCode]).catch(() => {});
  });

  let timer;
  let pending;
  app.addHook("onReady", async () => {
    const prune = () => {
      pending = db.query("DELETE FROM application_logs WHERE occurred_at < now() - interval '7 days'").catch(() => {});
    };
    prune();
    timer = setInterval(prune, 86400000);
    timer.unref();
  });
  app.addHook("preClose", async () => { clearInterval(timer); await pending; });
}
