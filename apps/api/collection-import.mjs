import { metricProvenanceSchema } from "./metrics.mjs";
import { problem, requireRole, transaction } from "./access.mjs";
import { sourceEngine } from "./connectors.mjs";
import { namePattern, sqlReferences } from "./sql-references.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const str = (maxLength = 250) => ({ type: "string", minLength: 1, maxLength });
const nullable = schema => ({ ...schema, nullable: true });
const object = properties => ({ type: "object", properties, required: Object.keys(properties).filter(key => properties[key].default === undefined), additionalProperties: false });
const array = (items, maxItems = 500) => ({ type: "array", items, maxItems });

export function registerCollectionImport(app, db, { visualQuery, chartType, chartOptions, parameterSchema, crossFilterKeySchema }) {
  const snapshotSchema = object({
    format: { const: "datamoon.collection" }, version: { const: 1 },
    collection: object({ name: str() }),
    sources: array(object({ id, name: str(), engine: sourceEngine })),
    dashboards: { ...array(object({ id, name: str(80) })), default: [] },
    tabs: array(object({ id, name: str(80), dashboardId: { ...nullable(id), default: null } })),
    questions: array(object({
      id, sourceId: id, name: str(), sql: nullable(str(50000)), visual: nullable(visualQuery),
      parameters: parameterSchema, x: str(), y: str(), chartType, chartOptions,
      onDashboard: { type: "boolean" }, dashboardId: { ...nullable(id), default: null }, tabId: nullable(id),
      position: { type: ["string", "null"], pattern: "^[0-9]{1,18}$" },
      width: { type: "integer", minimum: 3, maximum: 12 }, height: { type: "integer", minimum: 3, maximum: 8 },
      crossFilterKey: crossFilterKeySchema,
    })),
    models: array(object({ id, sourceId: id, name: str(120), sql: str(50000), reviewRequired: { type: "boolean", default: false },
      metric: nullable(object({ modelId: id, operation: { enum: ["count", "sum", "avg"] },
        measure: { type: "string", maxLength: 250 }, group: { type: "string", maxLength: 250 },
        provenance: metricProvenanceSchema,
      })),
    })),
    linkedFilters: array(object({ dashboardId: { ...nullable(id), default: null }, sourceId: id, parentKey: str(), childKey: str(), schema: str(), table: str(),
      parentColumn: str(), childColumn: str() })),
    glossary: array(object({ name: str(100), definition: str(3000), synonyms: array(str(100), 20) })),
    snippets: array(object({ name: { type: "string", pattern: `^${namePattern}$` }, sql: str(10000),
      description: { type: "string", maxLength: 500 },
    })),
    warnings: array(str(1000)),
  });
  const body = object({ name: str(120), sourceMap: array(object({ from: id, to: id })), snapshot: snapshotSchema,
    preview: { type: "boolean" } });

  app.post("/api/admin/collection-import", { bodyLimit: 2_000_000, schema: { body } }, async req => {
    requireRole(req, "admin");
    const name = req.body.name.trim();
    const { sourceMap, snapshot, preview } = req.body;
    if (!name) throw problem(400, "Enter a name for the new collection.");
    try {
      return await transaction(db, async client => {
        const { rowCount } = await client.query("SELECT 1 FROM collections WHERE lower(name) = lower($1)", [name]);
        if (rowCount) throw problem(409, "Choose a new collection name.");
        const origins = index(snapshot.sources, item => item.id, "source IDs");
        const destinations = index(sourceMap, entry => entry.from, "source mappings");
        const models = index(snapshot.models, model => model.id, "model IDs");
        const dashboards = index(snapshot.dashboards, dashboard => dashboard.id, "dashboard IDs");
        index(snapshot.dashboards, dashboard => dashboard.name.trim().toLowerCase(), "dashboard names");
        const tabs = index(snapshot.tabs, tab => tab.id, "tab IDs");
        const snippets = index(snapshot.snippets, snippet => snippet.name, "snippet names");
        index(snapshot.tabs, tab => JSON.stringify([tab.dashboardId, tab.name.toLowerCase()]), "tab names");
        index(snapshot.models, model => model.name.toLowerCase(), "model names");
        index(snapshot.questions, question => question.id, "question IDs");
        index(snapshot.glossary, term => term.name.toLowerCase(), "glossary names");
        index(snapshot.linkedFilters, filter => JSON.stringify([filter.dashboardId, filter.childKey]), "linked filter targets");
        for (const item of [...snapshot.tabs, ...snapshot.questions, ...snapshot.linkedFilters]) {
          if (item.dashboardId != null && !dashboards.has(item.dashboardId)) throw problem(400, "An item refers to an unknown dashboard.");
        }
        const { rows: sources } = await client.query(`SELECT id, COALESCE(settings->>'engine', 'postgres') AS engine
          FROM sources WHERE id = ANY($1::integer[])${preview ? "" : " FOR SHARE"}`, [sourceMap.map(item => item.to)]);
        const targetEngines = new Map(sources.map(source => [source.id, source.engine]));
        for (const [originId, origin] of origins) {
          if (targetEngines.get(destinations.get(originId)?.to) !== origin.engine) {
            throw problem(400, `Choose a destination with the same engine for "${origin.name}".`);
          }
        }
        if (origins.size !== destinations.size) throw problem(400, "Mappings must match the exported sources.");
        function target(id) {
          if (!origins.has(id)) throw problem(400, "An item refers to an unknown source.");
          return destinations.get(id).to;
        }
        const references = new Map();
        for (const item of [...snapshot.models, ...snapshot.questions]) {
          target(item.sourceId);
          if ("visual" in item && Boolean(item.sql) === Boolean(item.visual)) throw problem(400, "A question must contain one query definition.");
          if (item.tabId != null && (!tabs.has(item.tabId) || tabs.get(item.tabId).dashboardId !== item.dashboardId)) throw problem(400, "A question refers to an unknown dashboard tab.");
          if (item.metric && (models.get(item.metric.modelId)?.sourceId !== item.sourceId || models.get(item.metric.modelId)?.metric)) {
            throw problem(400, "A metric refers to an unavailable base model.");
          }
          if (!item.sql) continue;
          const refs = sqlReferences(item.sql, origins.get(item.sourceId).engine);
          for (const ref of refs) {
            if (ref.kind === "model" && ("metric" in item || models.get(Number(ref.name))?.sourceId !== item.sourceId)) {
              throw problem(400, "A query refers to a model outside the snapshot or on a different source.");
            }
            if (ref.kind === "snippet" && !snippets.has(ref.name)) throw problem(400, `Missing SQL snippet "${ref.name}".`);
          }
          references.set(item, refs.filter(ref => ref.kind === "model"));
        }
        for (const filter of snapshot.linkedFilters) target(filter.sourceId);
        for (const snippet of snapshot.snippets) {
          if (["postgres", "mysql", "clickhouse"].some(engine => sqlReferences(snippet.sql, engine).some(ref => ref.kind === "model" || ref.kind === "snippet"))) {
            throw problem(400, "An imported snippet cannot reference models or other snippets.");
          }
        }
        const { rows: knownSnippets } = await client.query(`SELECT name, sql FROM sql_snippets WHERE name = ANY($1::text[])${preview ? "" : " FOR SHARE"}`,
          [[...snippets.keys()]]);
        if (knownSnippets.some(entry => entry.sql !== snippets.get(entry.name).sql)) {
          throw problem(409, "A SQL snippet name is already in use with different SQL.");
        }
        const summary = { name, questions: snapshot.questions.length, models: snapshot.models.length,
          tabs: snapshot.tabs.length, linkedFilters: snapshot.linkedFilters.length, glossary: snapshot.glossary.length, snippets: snapshot.snippets.length };
        if (preview) return summary;
        const { rows: [collection] } = await client.query("INSERT INTO collections(name) VALUES ($1) RETURNING id", [name]);
        const collectionId = collection.id;
        const dashboardIds = new Map();
        for (const dashboard of snapshot.dashboards) {
          const { rows: [row] } = await client.query("INSERT INTO dashboards(collection_id, name) VALUES ($1, $2) RETURNING id",
            [collectionId, dashboard.name]);
          dashboardIds.set(dashboard.id, row.id);
        }
        const tabIds = new Map();
        for (const tab of snapshot.tabs) {
          const { rows: [row] } = await client.query("INSERT INTO dashboard_tabs(collection_id, name, dashboard_id) VALUES ($1, $2, $3) RETURNING id",
            [collectionId, tab.name, dashboardIds.get(tab.dashboardId) ?? null]);
          tabIds.set(tab.id, row.id);
        }
        const modelIds = new Map();
        const orderedModels = [...snapshot.models.filter(model => !model.metric), ...snapshot.models.filter(model => model.metric)];
        for (const model of orderedModels) {
          const metric = model.metric ? { ...model.metric, modelId: modelIds.get(model.metric.modelId) } : null;
          const { rows: [row] } = await client.query(`INSERT INTO models(collection_id, source_id, name, sql, metric_definition)
            VALUES ($1, $2, $3, $4, $5) RETURNING id`, [collectionId, target(model.sourceId), model.name, model.sql, metric]);
          if (metric && model.reviewRequired) await client.query(
            "INSERT INTO metric_versions(metric_id, revision, definition, sql, proposed_by) VALUES ($1, 1, $2, $3, $4)",
            [row.id, metric, model.sql, req.user.id]);
          modelIds.set(model.id, row.id);
        }
        const existing = new Set(knownSnippets.map(item => item.name));
        for (const snippet of snapshot.snippets) {
          if (!existing.has(snippet.name)) await client.query("INSERT INTO sql_snippets(name, sql, description) VALUES ($1, $2, $3)",
            [snippet.name, snippet.sql, snippet.description]);
        }
        for (const item of snapshot.questions) {
          const sql = [...(references.get(item) ?? [])].reverse().reduce((query, ref) =>
            query.slice(0, ref.start) + `{{model: ${modelIds.get(Number(ref.name))}}}` + query.slice(ref.end), item.sql);
          await client.query(`INSERT INTO questions(collection_id, source_id, name, sql, visual_query, sql_parameters, x, y,
            chart_type, chart_options, on_dashboard, dashboard_tab_id, card_position, card_width, card_height, cross_filter_key, dashboard_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
          [collectionId, target(item.sourceId), item.name, sql, item.visual, JSON.stringify(item.parameters), item.x, item.y,
            item.chartType, item.chartOptions, item.onDashboard, tabIds.get(item.tabId) ?? null, item.position, item.width, item.height, item.crossFilterKey, dashboardIds.get(item.dashboardId) ?? null]);
        }
        for (const filter of snapshot.linkedFilters) {
          await client.query(`INSERT INTO dashboard_filter_links(collection_id, source_id, parent_key, child_key,
            schema_name, table_name, parent_column, child_column, dashboard_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [collectionId, target(filter.sourceId), filter.parentKey, filter.childKey, filter.schema, filter.table, filter.parentColumn, filter.childColumn, dashboardIds.get(filter.dashboardId) ?? null]);
        }
        for (const term of snapshot.glossary) {
          await client.query("INSERT INTO glossary_terms(collection_id, owner_id, name, definition, synonyms) VALUES ($1,$2,$3,$4,$5)",
            [collectionId, req.user.id, term.name, term.definition, term.synonyms]);
        }
        return { ...summary, collectionId };
      });
    } catch (error) {
      if (error.code === "23505") throw problem(409, "An imported name conflicts with existing content. Nothing was imported.");
      throw error;
    }
  });
}

function index(items, key, label) {
  const indexed = new Map(items.map(item => [key(item), item]));
  if (indexed.size !== items.length) throw problem(400, `Duplicate ${label} in the snapshot.`);
  return indexed;
}
