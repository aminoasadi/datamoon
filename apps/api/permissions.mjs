import { createHash } from "node:crypto";
import { problem, requireRole, shareableCollection } from "./access.mjs";

const subjectTypes = ["user", "group"];
const resources = [
  { type: "Collection", table: "collections", key: "collection_id",
    effective: "effective_collection_access", groups: "group_collection_access" },
  { type: "Data source", table: "sources", key: "source_id",
    effective: "effective_source_access", groups: "group_source_access" },
];

export function registerPermissions(app, db) {
  app.get("/api/admin/permissions/subjects", async req => {
    requireRole(req, "admin");
    const [users, groups] = await Promise.all([
      db.query("SELECT id, display_name AS name, email FROM users ORDER BY lower(display_name), id"),
      db.query("SELECT id, name FROM access_groups ORDER BY lower(name), id"),
    ]);
    return { users: users.rows, groups: groups.rows };
  });

  app.get("/api/admin/permissions", { schema: { querystring: {
    type: "object", required: ["kind", "id"], additionalProperties: false,
    properties: { kind: { enum: subjectTypes }, id: { type: "integer", minimum: 1, maximum: 2147483647 } },
  } } }, async req => {
    requireRole(req, "admin");
    const { kind, id } = req.query;
    const isUser = kind === "user";
    const { rows: [subject] } = isUser
      ? await db.query("SELECT role FROM users WHERE id = $1", [id])
      : await db.query("SELECT name FROM access_groups WHERE id = $1", [id]);
    if (!subject) throw problem(404, "Account or group not found.");

    const admin = subject.role === "admin";
    const results = await Promise.all(resources.map(async resource => {
      const { table, key, effective, groups } = resource;
      const where = table === "collections" ? `WHERE ${shareableCollection("r")}` : "";
      const query = isUser
        ? `SELECT r.id, r.name, COALESCE(grants.direct, false) AS direct, COALESCE(grants.groups, ARRAY[]::text[]) AS groups
          FROM ${table} r LEFT JOIN (
            SELECT access.${key} AS resource_id, bool_or(access.group_id IS NULL) AS direct,
              array_agg(g.name ORDER BY lower(g.name), g.id) FILTER (WHERE g.id IS NOT NULL) AS groups
            FROM ${effective} access LEFT JOIN access_groups g ON g.id = access.group_id
            WHERE access.user_id = $1 GROUP BY access.${key}
          ) grants ON grants.resource_id = r.id ${where} ORDER BY lower(r.name), r.id`
        : `SELECT r.id, r.name, false AS direct, ARRAY[]::text[] AS groups, (access.group_id IS NOT NULL) AS assigned
          FROM ${table} r LEFT JOIN ${groups} access ON access.${key} = r.id AND access.group_id = $1
          ${where} ORDER BY lower(r.name), r.id`;
      const { rows } = await db.query(query, [id]);
      return rows.map(row => ({
        id: row.id, name: row.name, type: resource.type, direct: row.direct, groups: row.groups, admin,
        assigned: row.assigned ?? false,
        allowed: admin || row.direct || row.groups.length > 0 || Boolean(row.assigned),
      }));
    }));
    return { role: subject.role ?? null, resources: results.flat() };
  });
}

export const permissionReviewFields = {
  preview: { type: "boolean", default: false },
  reviewToken: { type: "string", pattern: "^(?:[a-f0-9]{64})?$", default: "" },
};

// Keep effective-grant changes serialized while a reviewed draft is checked and saved.
export function lockPermissionChanges(client) {
  return client.query("SELECT pg_advisory_xact_lock(741204108)");
}

export async function reviewPermissionChanges(client, kind, { preview, reviewToken, ...draft }) {
  if (!preview && !reviewToken) return null;
  const group = kind === "group";
  const targetId = group ? draft.groupId : draft.userId;
  const users = group ? draft.userIds : [draft.userId];
  const changes = [];
  for (const { type, table, key, effective } of resources) {
    const { rows } = await client.query(`WITH previous AS (
        SELECT user_id, ${key} AS resource_id FROM ${effective}
        WHERE ${group ? "group_id = $1" : "user_id = $1 AND group_id IS NULL"}
      ), proposed AS (
        SELECT member.user_id, grant_row.resource_id
        FROM unnest($2::integer[]) member(user_id) CROSS JOIN unnest($3::integer[]) grant_row(resource_id)
      ), differences AS (
        SELECT COALESCE(p.user_id, n.user_id) AS user_id, COALESCE(p.resource_id, n.resource_id) AS resource_id,
          (n.user_id IS NOT NULL) AS granted
        FROM previous p FULL JOIN proposed n USING (user_id, resource_id)
        WHERE p.user_id IS NULL OR n.user_id IS NULL
      )
      SELECT u.id AS "userId", u.display_name AS name, u.email, r.id AS "resourceId", r.name AS resource, d.granted
      FROM differences d JOIN users u ON u.id = d.user_id JOIN ${table} r ON r.id = d.resource_id
      WHERE u.role <> 'admin' AND NOT EXISTS (
        SELECT 1 FROM ${effective} e WHERE e.user_id = d.user_id AND e.${key} = d.resource_id
          AND ${group ? "($1::integer IS NULL OR e.group_id IS DISTINCT FROM $1)" : "e.group_id IS NOT NULL"}
      )
      ORDER BY lower(u.display_name), u.id, lower(r.name), r.id`,
    [targetId, users, key === "collection_id" ? draft.collectionIds : draft.sourceIds]);
    for (const row of rows) changes.push({ ...row, type });
  }
  const token = createHash("sha256").update(JSON.stringify([kind, draft, changes])).digest("hex");
  if (preview) return { changes, reviewToken: token };
  if (token !== reviewToken) throw problem(409, "Access changed after this preview. Review the changes again before saving.");
  return null;
}
