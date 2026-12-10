import { requireRole, problem } from "./access.mjs";

export function registerSessionManagement(app, db, post, sessionToken) {
  app.get("/api/admin/sessions", async req => {
    requireRole(req, "admin");
    const { rows } = await db.query(`SELECT s.public_id AS id, u.id AS "userId", u.display_name AS name, u.email,
      s.created_at AS "createdAt", s.expires_at AS "expiresAt", s.method, s.token_hash = $1 AS current
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > now()
      ORDER BY s.created_at DESC NULLS LAST, s.public_id`, [sessionToken(req)]);
    return rows;
  });

  post("/api/admin/sessions/revoke", {
    sessionId: { type: "string", pattern: "^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$" },
  }, async req => {
    requireRole(req, "admin");
    const deleted = await db.query("DELETE FROM sessions WHERE public_id = $1 AND token_hash <> $2",
      [req.body.sessionId, sessionToken(req)]);
    if (!deleted.rowCount) throw problem(409, "The session no longer exists or is your current session. Use Sign out for the current session.");
    return { ok: true };
  });

  post("/api/admin/sessions/revoke-user", {
    userId: { type: "integer", minimum: 1, maximum: 2147483647 },
  }, async req => {
    requireRole(req, "admin");
    const { rowCount } = await db.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2",
      [req.body.userId, sessionToken(req)]);
    return { revoked: rowCount };
  });
}
