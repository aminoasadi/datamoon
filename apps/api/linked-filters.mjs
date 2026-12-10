import { postgresConnector } from "./connectors.mjs";
import { problem, requireAccess, requireRole, transaction } from "./access.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const string = { type: "string", minLength: 1, maxLength: 200 };
const childKey = { type: "string", pattern: "^text:[a-z][a-z0-9_]{0,62}$" };
const config = `id, source_id AS "sourceId", parent_key AS "parentKey", child_key AS "childKey",
  schema_name AS "schema", table_name AS "table", parent_column AS "parentColumn", child_column AS "childColumn"`;

export function registerLinkedFilters(app, db, post, sourceSettings) {
  async function lookup(link, value, field) {
    const settings = await sourceSettings(link.sourceId);
    return postgresConnector(settings).linkedFilterValues(settings, link, value, field);
  }

  app.get("/api/dashboard/linked-filters/:collectionId", {
    schema: { params: { type: "object", required: ["collectionId"], properties: { collectionId: id } } },
  }, async req => {
    await requireAccess(db, req.user, "collection", req.params.collectionId);
    const { rows } = await db.query(`SELECT ${config} FROM dashboard_filter_links WHERE collection_id = $1
      AND ($2::boolean OR EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $3
        AND sa.source_id = dashboard_filter_links.source_id)) ORDER BY id`,
    [req.params.collectionId, req.user.role === "admin", req.user.id]);
    return rows;
  });

  post("/api/dashboard/linked-filters", { collectionId: id, sourceId: id,
    parentKey: { anyOf: [{ const: "category" }, childKey] }, childKey,
    schema: string, table: string, parentColumn: string, childColumn: string,
  }, async req => {
    requireRole(req, "author");
    const link = req.body;
    const { collectionId, sourceId, parentKey, childKey } = link;
    if (parentKey === childKey) throw problem(400, "Choose different dashboard filters.");
    await requireAccess(db, req.user, "collection", collectionId);
    await requireAccess(db, req.user, "source", sourceId);
    await lookup(link, null, "parent");
    return transaction(db, async client => {
      await client.query("SELECT id FROM collections WHERE id = $1 FOR UPDATE", [collectionId]);
      await requireAccess(client, req.user, "collection", collectionId);
      await requireAccess(client, req.user, "source", sourceId);
      const { rows: cards } = await client.query(`SELECT q.sql_parameters FROM questions q
        WHERE q.collection_id = $1 AND q.on_dashboard AND ($2::boolean OR EXISTS
          (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $3 AND sa.source_id = q.source_id))`,
      [collectionId, req.user.role === "admin", req.user.id]);
      const keys = new Set(cards.flatMap(card => card.sql_parameters
        .filter(parameter => parameter.type === "text" && parameter.binding === "custom")
        .map(parameter => `text:${parameter.name}`)));
      if (!keys.has(childKey) || (parentKey !== "category" && !keys.has(parentKey))) {
        throw problem(400, "Choose named text filters from saved dashboard cards.");
      }
      const links = await client.query("SELECT parent_key, child_key FROM dashboard_filter_links WHERE collection_id = $1", [collectionId]);
      if (links.rows.some(item => item.child_key === parentKey || item.parent_key === childKey)) {
        throw problem(400, "Connect a parent filter directly to its dependent filters.");
      }
      const { rows } = await client.query(`INSERT INTO dashboard_filter_links
        (collection_id, source_id, parent_key, child_key, schema_name, table_name, parent_column, child_column)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING ${config}`,
      [collectionId, sourceId, parentKey, childKey, link.schema, link.table, link.parentColumn, link.childColumn]);
      if (!rows.length) throw problem(409, "That dependent filter already has a parent.");
      return rows[0];
    });
  });

  post("/api/dashboard/linked-filters/remove", { collectionId: id, linkId: id }, async req => {
    requireRole(req, "author");
    const { collectionId, linkId } = req.body;
    await requireAccess(db, req.user, "collection", collectionId);
    const result = await db.query(`DELETE FROM dashboard_filter_links WHERE collection_id = $1 AND id = $2
      AND ($3::boolean OR EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $4
        AND sa.source_id = dashboard_filter_links.source_id))`, [collectionId, linkId, req.user.role === "admin", req.user.id]);
    if (!result.rowCount) throw problem(404, "Linked filter not found.");
    return { ok: true };
  });

  post("/api/dashboard/linked-filters/options", { collectionId: id, linkId: id,
    field: { type: "string", enum: ["parent", "child"] },
    parentValue: { type: "string", nullable: true, maxLength: 500 },
  }, async req => {
    const { collectionId, linkId, field, parentValue } = req.body;
    await requireAccess(db, req.user, "collection", collectionId);
    const { rows: [link] } = await db.query(`SELECT ${config} FROM dashboard_filter_links
      WHERE collection_id = $1 AND id = $2`, [collectionId, linkId]);
    if (!link) throw problem(404, "Linked filter not found.");
    await requireAccess(db, req.user, "source", link.sourceId);
    if (field === "child" && !parentValue) return { values: [], truncated: false };
    return lookup(link, parentValue, field);
  });
}
