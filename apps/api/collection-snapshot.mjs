import { problem, requireRole, transaction } from "./access.mjs";
import { sqlReferences } from "./sql-references.mjs";

export function registerCollectionSnapshot(app, db) {
  app.get("/api/admin/collection-snapshot/:collectionId", {
    schema: { params: { type: "object", required: ["collectionId"],
      properties: { collectionId: { type: "integer", minimum: 1, maximum: 2147483647 } } } },
  }, async req => {
    requireRole(req, "admin");
    return transaction(db, async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const key = [req.params.collectionId];
      const { rows: [collection] } = await client.query("SELECT name FROM collections WHERE id = $1", key);
      if (!collection) throw problem(404, "Collection not found.");
      const { rows: dashboards } = await client.query("SELECT id, name FROM dashboards WHERE collection_id = $1 ORDER BY id", key);
      const { rows: tabs } = await client.query(`SELECT id, name, dashboard_id AS "dashboardId" FROM dashboard_tabs WHERE collection_id = $1 ORDER BY id`, key);
      const { rows: questions } = await client.query(`SELECT id, source_id AS "sourceId", name, sql, visual_query AS visual,
        sql_parameters AS parameters, x, y, chart_type AS "chartType", chart_options AS "chartOptions",
        on_dashboard AS "onDashboard", dashboard_id AS "dashboardId", dashboard_tab_id AS "tabId", card_position AS position,
        card_width AS width, card_height AS height, cross_filter_key AS "crossFilterKey"
        FROM questions WHERE collection_id = $1 ORDER BY id`, key);
      const { rows: models } = await client.query(`SELECT id, source_id AS "sourceId", name, sql, metric_definition AS metric,
        EXISTS (SELECT 1 FROM metric_versions v WHERE v.metric_id = models.id) AS "reviewRequired"
        FROM models WHERE collection_id = $1 ORDER BY id`, key);
      const { rows: linkedFilters } = await client.query(`SELECT dashboard_id AS "dashboardId", source_id AS "sourceId", parent_key AS "parentKey", child_key AS "childKey",
        schema_name AS schema, table_name AS "table", parent_column AS "parentColumn", child_column AS "childColumn"
        FROM dashboard_filter_links WHERE collection_id = $1 ORDER BY child_key`, key);
      const { rows: glossary } = await client.query(`SELECT name, definition, synonyms FROM glossary_terms
        WHERE collection_id = $1 ORDER BY lower(name), id`, key);
      const sourceIds = [...new Set([...questions, ...models, ...linkedFilters].map(item => item.sourceId))];
      const { rows: sources } = await client.query(`SELECT id, name, COALESCE(settings->>'engine', 'postgres') AS engine
        FROM sources WHERE id = ANY($1::integer[]) ORDER BY id`, [sourceIds]);
      const engines = new Map(sources.map(source => [source.id, source.engine]));
      const modelIds = new Set(models.map(model => model.id));
      const snippetNames = new Set();
      const warnings = new Set();
      for (const item of [...questions, ...models]) {
        if (!item.sql) continue;
        try {
          for (const ref of sqlReferences(item.sql, engines.get(item.sourceId))) {
            if (ref.kind === "snippet") snippetNames.add(ref.name);
            if (ref.kind === "model" && !modelIds.has(Number(ref.name))) warnings.add(`${item.name}: model #${ref.name} is outside this snapshot or missing.`);
          }
        } catch {
          warnings.add(`${item.name}: SQL references could not be inspected.`);
        }
      }
      const { rows: snippets } = await client.query("SELECT name, sql, description FROM sql_snippets WHERE name = ANY($1::text[]) ORDER BY name",
        [[...snippetNames]]);
      const included = new Set(snippets.map(snippet => snippet.name));
      for (const name of snippetNames) if (!included.has(name)) warnings.add(`Snippet ${name} is missing.`);
      return { format: "datamoon.collection", version: 1, collection, sources, dashboards, tabs, questions, models, linkedFilters, glossary, snippets, warnings: [...warnings] };
    });
  });
}
