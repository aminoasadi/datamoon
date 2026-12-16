import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { allowed, problem, requireRole, requireShareableCollections } from "./access.mjs";

const uuid = { type: "string", pattern: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$" };

export function registerDashboardSharing(app, db, post, { key, id, dashboardIdField, requireDashboard, readSharedDashboard }) {
  const destination = { collectionId: id, dashboardId: dashboardIdField };
  const sign = share => createHmac("sha256", key)
    .update(JSON.stringify(["dashboard-share-v1", share.id, share.kind, share.expiresAt.toISOString(), share.frameOrigin]))
    .digest("base64url");

  async function activeShare(id) {
    const { rows: [share] } = await db.query(`SELECT s.id, s.kind, s.frame_origin AS "frameOrigin", s.expires_at AS "expiresAt",
      s.dashboard_id AS "dashboardId", s.collection_id AS "collectionId", s.viewer_id AS "viewerId",
      COALESCE(d.name, c.name) AS name FROM dashboard_shares s
      JOIN users u ON u.id = s.viewer_id AND u.role = 'viewer' JOIN collections c ON c.id = s.collection_id
      LEFT JOIN dashboards d ON d.id = s.dashboard_id
      WHERE s.id = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`, [id]);
    return share;
  }

  post("/api/admin/dashboard-shares/list", destination, async req => {
    requireRole(req, "admin");
    const { collectionId, dashboardId } = req.body;
    return (await db.query(`SELECT id, kind, viewer_id AS "viewerId", frame_origin AS "frameOrigin",
      expires_at AS "expiresAt", revoked_at AS "revokedAt" FROM dashboard_shares
      WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer ORDER BY expires_at DESC`,
    [collectionId, dashboardId])).rows;
  });

  post("/api/admin/dashboard-shares/create", { ...destination, viewerId: id,
    kind: { enum: ["guest", "embed"] }, hours: { type: "integer", minimum: 1, maximum: 720 },
    frameOrigin: { type: "string", nullable: true, maxLength: 300 },
  }, async req => {
    requireRole(req, "admin");
    const { collectionId, dashboardId, viewerId, kind, hours, frameOrigin } = req.body;
    await requireDashboard(db, req.user, collectionId, dashboardId);
    await requireShareableCollections(db, [collectionId]);
    const { rows: [viewer] } = await db.query("SELECT id, role FROM users WHERE id = $1 AND role = 'viewer'", [viewerId]);
    if (!viewer || !await allowed(db, viewer, "collection", collectionId)) {
      throw problem(400, "Choose a viewer with access to this collection.");
    }
    if (kind === "embed") {
      let url;
      try { url = new URL(frameOrigin); } catch { /* Invalid origin is handled below. */ }
      if (!url || url.protocol !== "https:" || url.origin !== frameOrigin) throw problem(400, "Enter an HTTPS portal origin without a path.");
    }
    const { rows: [share] } = await db.query(`INSERT INTO dashboard_shares
      (id, collection_id, dashboard_id, viewer_id, kind, frame_origin, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6, date_trunc('milliseconds', now()) + $7 * interval '1 hour')
      RETURNING id, kind, frame_origin AS "frameOrigin", expires_at AS "expiresAt"`,
    [randomUUID(), collectionId, dashboardId, viewerId, kind, kind === "embed" ? frameOrigin : null, hours]);
    return { ...share, path: `/shared/${share.id}#${sign(share)}` };
  });

  post("/api/admin/dashboard-shares/revoke", { shareId: uuid }, async req => {
    requireRole(req, "admin");
    await db.query("UPDATE dashboard_shares SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1", [req.body.shareId]);
    return { ok: true };
  });

  app.get("/shared/:shareId", { schema: { params: { type: "object", required: ["shareId"], properties: { shareId: uuid } } } },
    async (req, reply) => {
      const share = await activeShare(req.params.shareId);
      reply.header("Content-Security-Policy", `frame-ancestors ${share?.frameOrigin ?? "'none'"}`)
        .header("Referrer-Policy", "no-referrer").header("Cache-Control", "no-store");
      return reply.type("text/html; charset=utf-8")
        .send(await readFile(new URL("../web/dist/index.html", import.meta.url)));
    });

  post("/api/shared-dashboard", { shareId: uuid, signature: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" } }, async req => {
    const share = await activeShare(req.body.shareId);
    if (!share || !timingSafeEqual(Buffer.from(req.body.signature), Buffer.from(sign(share)))) {
      throw problem(404, "This dashboard link is unavailable.");
    }
    const viewer = { id: share.viewerId, role: "viewer", dashboardShare: true };
    await requireDashboard(db, viewer, share.collectionId, share.dashboardId);
    const { rows: tabs } = await db.query(`SELECT id, name FROM dashboard_tabs WHERE collection_id = $1
      AND dashboard_id IS NOT DISTINCT FROM $2::integer ORDER BY id`, [share.collectionId, share.dashboardId]);
    return { name: share.name, tabs, cards: await readSharedDashboard(viewer, share) };
  });
}
