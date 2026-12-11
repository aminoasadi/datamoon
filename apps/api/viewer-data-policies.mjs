import { allowed, problem, requireRole } from "./access.mjs";
import { postgresConnector } from "./connectors.mjs";
import { filterTypes } from "../../packages/postgres/visual.mjs";

export async function hasViewerPolicy(db, user, sourceId) {
  return user.role === "viewer" && (await db.query(
    "SELECT 1 FROM viewer_data_policies WHERE user_id = $1 AND source_id = $2 LIMIT 1", [user.id, sourceId]
  )).rowCount > 0;
}

export async function enforceViewerPolicy(db, user, sourceId, visual) {
  if (user.role !== "viewer") return visual;
  const { rows } = await db.query(`SELECT schema_name, table_name, columns, row_filter
    FROM viewer_data_policies WHERE user_id = $1 AND source_id = $2`, [user.id, sourceId]);
  if (!rows.length && !user.dashboardShare) return visual;
  const policy = rows.find(row => row.schema_name === visual?.schema && row.table_name === visual?.table);
  if (!policy || visual.join) throw problem(403, "This question is unavailable under your data policy.");
  const fields = [visual.groupBy, visual.dashboardDate, visual.dashboardCategory,
    ...(visual.aggregation === "count" ? [] : [visual.measure]), ...visual.filters.map(filter => filter.column)];
  if (fields.some(field => field && !policy.columns.includes(field))) {
    throw problem(403, "This question is unavailable under your data policy.");
  }
  return policy.row_filter ? { ...visual, filters: [...visual.filters, policy.row_filter] } : visual;
}

export function registerViewerPolicies(app, db, post, { id, string, sourceSettings }) {
  const destination = { viewerId: id, sourceId: id };
  post("/api/admin/data-policies/list", destination, async req => {
    requireRole(req, "admin");
    const { viewerId, sourceId } = req.body;
    return (await db.query(`SELECT schema_name AS schema, table_name AS "table", columns, row_filter AS "rowFilter"
      FROM viewer_data_policies WHERE user_id = $1 AND source_id = $2 ORDER BY schema_name, table_name`,
    [viewerId, sourceId])).rows;
  });

  post("/api/admin/data-policies/save", { ...destination, schema: string(), table: string(),
    columns: { type: "array", uniqueItems: true, maxItems: 500, items: string() },
    rowFilter: { type: "object", nullable: true, required: ["column", "value"], additionalProperties: false,
      properties: { column: string(), value: { type: "string", maxLength: 2000 } } },
  }, async req => {
    requireRole(req, "admin");
    const { viewerId, sourceId, schema, table, columns, rowFilter } = req.body;
    const { rows: [viewer] } = await db.query("SELECT id, role FROM users WHERE id = $1 AND role = 'viewer'", [viewerId]);
    if (!viewer || !await allowed(db, viewer, "source", sourceId)) {
      throw problem(400, "Choose a viewer with access to this data source.");
    }
    const settings = await sourceSettings(sourceId);
    const fields = new Map((await postgresConnector(settings).discoverColumns(settings, schema, table))
      .map(field => [field.name, field.type]));
    if (!fields.size || columns.some(column => !fields.has(column)) || (rowFilter && !filterTypes.has(fields.get(rowFilter.column)))) {
      throw problem(400, "Choose valid columns from this PostgreSQL table.");
    }
    await db.query(`INSERT INTO viewer_data_policies(user_id, source_id, schema_name, table_name, columns, row_filter)
      VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, source_id, schema_name, table_name)
      DO UPDATE SET columns = EXCLUDED.columns, row_filter = EXCLUDED.row_filter`,
    [viewerId, sourceId, schema, table, columns, rowFilter && { ...rowFilter, operator: "eq" }]);
    return { ok: true };
  });
}
