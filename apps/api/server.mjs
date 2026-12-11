import { registerBackgroundQueries } from "./background-queries.mjs";
import { registerDashboardSharing } from "./dashboard-sharing.mjs";
import { enforceViewerPolicy, hasViewerPolicy, registerViewerPolicies } from "./viewer-data-policies.mjs";
import { dashboardDates, relativeRanges } from "./dashboard-dates.mjs";
import { registerGuidedSheetRefresh } from "./guided-sheet-refresh.mjs";
import { registerGoogleAccount } from "./google-account.mjs";
import { registerGoogleSheets } from "./google-sheets.mjs";
import { registerGuidedAnalysis, runPrivateCard } from "./guided-analysis.mjs";
import { registerCollectionImport } from "./collection-import.mjs";
import { registerCollectionSnapshot } from "./collection-snapshot.mjs";
import { registerMetrics } from "./metrics.mjs";
import { registerGlossary } from "./glossary.mjs";
import { randomUUID } from "node:crypto";
import chartTypes from "../../packages/chart-types.json" with { type: "json" };
import { simpleChartCategoryTypes, simpleChartNumericTypes } from "../../packages/simple-chart-fields.mjs";
import Fastify from "fastify";
import { registerApplicationLogs } from "./application-logs.mjs";
import serveStatic from "@fastify/static";
import pg from "pg";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { registerAccess, requireAccess, requireRole, problem, transaction, collectionAccess } from "./access.mjs";
import { parameterFilterKey, parameterFilterSchema, parameterSchema, prepareSqlParameters } from "./sql-parameters.mjs";
import { registerSnippets } from "./snippets.mjs";
import { applyCrossFilter, crossChart, crossFilterKeySchema } from "./cross-filter.mjs";
import { exportFormat, exportRowLimit, sendExport } from "./query-export.mjs";
import { registerLinkedFilters } from "./linked-filters.mjs";
import { metadataSchedule, metadataSummary, tableNames } from "./metadata-sync.mjs";
import { queryCacheKey, queryCacheSeconds, readCachedQuery } from "./query-cache.mjs";
import { mayReferenceModel, registerModels } from "./models.mjs";
import { registerOpenRouter } from "./openrouter.mjs";
import { registerPermissions } from "./permissions.mjs";
import { recordQuestionHealth, registerQuestionHealth } from "./question-health.mjs";
import { registerContentDiagnostics } from "./content-diagnostics.mjs";
import { registerDependencyDiagnostics } from "./dependency-diagnostics.mjs";
import { registerTransforms } from "./transforms.mjs";
import { registerJobs } from "./jobs.mjs";
import { emailSchedulesEnabled, registerEmailSchedules } from "./email-schedules.mjs";
import { csvEnabled, registerCsvUploads } from "./csv-uploads.mjs";
import { registerSources } from "./sources.mjs";
import { connectorFor } from "./connectors.mjs";

const key = Buffer.from(process.env.DATAMOON_KEY ?? "", "hex");
if (key.length !== 32 || !process.env.APP_DATABASE_URL) {
  throw new Error("Configure DATAMOON_KEY and APP_DATABASE_URL before starting DataMoon.");
}
const db = new pg.Pool({ connectionString: process.env.APP_DATABASE_URL });
const app = Fastify({ bodyLimit: 65536, logger: false, requestIdHeader: false, genReqId: () => randomUUID() });
const port = Number(process.env.PORT ?? 4173);
const localPort = Number(process.env.DATAMOON_LOCAL_PORT ?? port);
const localHosts = new Set(["127.0.0.1", "localhost", "[::1]"].map(host => `${host}:${localPort}`));

const publicOrigin = process.env.DATAMOON_PUBLIC_ORIGIN;
const publicUrl = publicOrigin ? new URL(publicOrigin) : null;
if (publicUrl && (publicUrl.protocol !== "https:" || publicUrl.origin !== publicOrigin)) {
  throw new Error("DATAMOON_PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash.");
}

app.get("/healthz", async (req, reply) => {
  try {
    await db.query("SELECT 1");
    return { status: "ok" };
  } catch {
    return reply.code(503).send({ status: "unavailable" });
  }
});

app.addHook("onRequest", async (req, reply) => {
  if (req.method === "GET" && req.url === "/healthz") return;
  const host = req.headers.host;
  const expectedOrigin = publicUrl
    ? (host === publicUrl.host ? publicUrl.origin : null)
    : (localHosts.has(host) ? `http://${host}` : null);
  if (!expectedOrigin || (req.headers.origin && req.headers.origin !== expectedOrigin)) {
    return reply.code(403).send({ message: "Open DataMoon from its configured address." });
  }
});
app.addHook("onSend", async (req, reply, payload) => {
  if (!reply.hasHeader("Content-Security-Policy")) reply.header("Content-Security-Policy", "frame-ancestors 'none'");
  return payload;
});
app.addHook("onClose", () => db.end());

await db.query(`
  CREATE TABLE IF NOT EXISTS sources (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL,
    settings jsonb NOT NULL
  );
  ALTER TABLE sources ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
  CREATE TABLE IF NOT EXISTS questions (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id integer NOT NULL REFERENCES sources(id),
    name text NOT NULL,
    sql text NOT NULL,
    x text NOT NULL,
    y text NOT NULL,
    on_dashboard boolean NOT NULL DEFAULT false
  );
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS visual_query jsonb;
  ALTER TABLE questions ALTER COLUMN sql DROP NOT NULL;
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS chart_type text NOT NULL DEFAULT 'bar';
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS chart_options jsonb NOT NULL DEFAULT '{}';
`);

await db.query(await readFile(new URL("./migrations/access.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/groups.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/session-management.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/invitation-email.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/dashboard-layout.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/sql-snippets.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/sql-parameters.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/dashboard-tabs.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/linked-filters.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/independent-dashboards.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/dashboard-sharing.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/cross-filter.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/metadata-sync.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/csv-uploads.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/email-schedules.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/job-runs.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/models.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/metric-versions.sql", import.meta.url), "utf8"));

await db.query(await readFile(new URL("./migrations/openrouter.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/question-health.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/transforms.sql", import.meta.url), "utf8"));

function post(path, properties, handler) {
  app.post(path, { schema: { body: {
    type: "object", properties, additionalProperties: false, required: Object.keys(properties).filter(key => properties[key].default === undefined),
  } } }, handler);
}

const string = (maxLength = 200) => ({ type: "string", minLength: 1, maxLength });
const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const dashboardIdField = { ...id, nullable: true, default: null };
await db.query(await readFile(new URL("./migrations/profile-settings.sql", import.meta.url), "utf8"));
await registerAccess(app, db, post, { secure: Boolean(publicUrl), origin: publicOrigin, localOrigin: `http://127.0.0.1:${localPort}` });
const date = { anyOf: [{ type: "null" }, { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }] };

const enumOf = (...values) => ({ type: "string", enum: values });
const chartType = { ...enumOf(...chartTypes.map(([id]) => id)), default: "bar" };
const chartOptions = {
  type: "object", additionalProperties: false, default: {},
  properties: { secondary: string(250), target: { type: "number", exclusiveMinimum: 0 } },
};
const queryFilters = {
  type: "array", maxItems: 8, items: {
    type: "object", required: ["column", "operator", "value"], additionalProperties: false,
    properties: { column: string(), operator: enumOf("eq", "neq", "gt", "gte", "lt", "lte"),
      value: { type: "string", maxLength: 2000 } },
  },
};
const outputField = { type: "string", pattern: "^[a-zA-Z][a-zA-Z0-9_]{0,62}$" };
const filterStage = {
  type: "object", additionalProperties: false, required: ["kind", "filters"],
  properties: { kind: enumOf("filter"), filters: { ...queryFilters, minItems: 1 } },
};
const summarizeStage = {
  type: "object", additionalProperties: false,
  required: ["kind", "groupBy", "aggregation", "measure", "grain", "sort"],
  properties: {
    kind: enumOf("summarize"), groupBy: outputField, aggregation: enumOf("count", "sum", "avg"),
    measure: { anyOf: [enumOf(""), outputField] }, grain: enumOf("", "day", "week", "month", "year"),
    sort: enumOf("group_asc", "value_desc"),
  },
};
const expressionStage = {
  type: "object", additionalProperties: false, required: ["kind", "name", "left", "operator", "right"],
  properties: {
    kind: enumOf("expression"), name: outputField, left: outputField,
    operator: enumOf("add", "subtract", "multiply", "divide"),
    right: {
      type: "object", additionalProperties: false, required: ["kind"],
      properties: { kind: enumOf("field", "number"), field: outputField, value: { type: "number" } },
      if: { properties: { kind: { const: "field" } } },
      then: { required: ["field"] },
      else: { required: ["value"] },
    },
  },
};
const visualQuery = {
  type: "object", additionalProperties: false,
  required: ["schema", "table", "groupBy", "grain", "aggregation", "measure", "filters", "dashboardDate", "sort", "limit"],
  properties: {
    schema: string(), table: string(), groupBy: string(250),
    join: {
      type: "object", additionalProperties: false, required: ["schema", "table", "type", "baseColumn", "joinedColumn"],
      properties: { schema: string(), table: string(), type: enumOf("left", "inner"), baseColumn: string(), joinedColumn: string() },
    },
    grain: enumOf("", "day", "week", "month", "year"),
    aggregation: enumOf("count", "sum", "avg"),
    measure: { type: "string", maxLength: 200 },
    dashboardCategory: { type: "string", maxLength: 200 },
    dashboardDate: { type: "string", maxLength: 200 },
    sort: enumOf("group_asc", "value_desc"),
    limit: { type: "integer", minimum: 1, maximum: 500 },
    filters: queryFilters,
    stages: { type: "array", maxItems: 8, items: {
      type: "object",
      if: { properties: { kind: { const: "filter" } }, required: ["kind"] },
      then: filterStage,
      else: {
        if: { type: "object", properties: { kind: { const: "expression" } }, required: ["kind"] },
        then: expressionStage,
        else: summarizeStage,
      },
    } },
  },
};

const expandSnippets = registerSnippets(app, db, post);
const { sourceSettings, syncMetadata } = registerSources(app, db, post, key);
registerMetrics(app, db, post, sourceSettings);
const expandModels = registerModels(app, db, post, { editableCard, sourceSettings, expandSnippets });
async function expandSql(user, sourceId, sql, dialect, metricSources) {
  const expanded = await expandSnippets(sql, dialect);
  return expandModels(user, sourceId, expanded, dialect, metricSources);
}
registerCsvUploads(app, db, syncMetadata);
registerLinkedFilters(app, db, post, sourceSettings, requireDashboard, dashboardIdField, hasViewerPolicy);
registerViewerPolicies(app, db, post, { id, string, sourceSettings });

const questionSummary = 'q.id, q.collection_id AS "collectionId", q.name, q.visual_query IS NOT NULL AS "isVisual", q.on_dashboard AS "onDashboard", q.dashboard_id AS "dashboardId"';
app.get("/api/workspace", async req => {
  const grants = [req.user.role === "admin", req.user.id];
  const [{ rows: sources }, { rows: collections }, { rows: questions }, { rows: dashboards }] = await Promise.all([
    db.query(`SELECT s.id, s.name, COALESCE(s.settings->>'engine', 'postgres') AS engine, s.settings->>'managed' AS managed, s.settings->>'restricted' = 'true' AS restricted, ${metadataSummary} FROM sources s WHERE $1::boolean OR EXISTS
      (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $2 AND sa.source_id = s.id) ORDER BY s.id`, grants),
    db.query(`SELECT c.id, c.name, EXISTS (SELECT 1 FROM private_uploads u WHERE u.collection_id = c.id) AS "privateUpload"
      FROM collections c WHERE ${collectionAccess("c", "$1", "$2")} ORDER BY c.id`, grants),
    db.query(`SELECT ${questionSummary} FROM questions q JOIN collections c ON c.id = q.collection_id
      WHERE ${collectionAccess("c", "$1", "$2")} AND
      ($1::boolean OR EXISTS (SELECT 1 FROM private_upload_cards p WHERE p.question_id = q.id)
        OR EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $2 AND sa.source_id = q.source_id))
      AND ($1::boolean OR $3::boolean OR q.on_dashboard) ORDER BY q.id`, [...grants, req.user.role === "author"]),
    db.query(`SELECT d.id, d.name, d.collection_id AS "collectionId" FROM dashboards d JOIN collections c ON c.id = d.collection_id
      WHERE ${collectionAccess("c", "$1", "$2")} ORDER BY d.id`, grants),
  ]);
  return { sources: req.user.role === "viewer" ? [] : sources, collections, questions, dashboards,
    queryCacheSeconds, emailSchedulesEnabled: emailSchedulesEnabled && req.user.role === "admin", csvEnabled: csvEnabled && (req.user.role === "admin" || req.user.canUploadFiles), metadataSyncSeconds: metadataSchedule, demoHost: process.env.DEMO_DB_HOST ?? "127.0.0.1", demoPort: Number(process.env.DEMO_DB_PORT ?? 5432) };
});

app.get("/api/sources/metadata", async req => {
  requireRole(req, "author");
  const { rows } = await db.query(`SELECT s.id, ${metadataSummary} FROM sources s
    WHERE $1::boolean OR EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $2 AND sa.source_id = s.id)`,
  [req.user.role === "admin", req.user.id]);
  return rows;
});

app.get("/api/sources/:id/tables", async req => {
  requireRole(req, "author");
  await requireAccess(db, req.user, "source", req.params.id);
  const { rows: [source] } = await db.query("SELECT metadata_catalog, settings->>'restricted' = 'true' AS restricted FROM sources WHERE id = $1", [req.params.id]);
  if (source?.metadata_catalog && !source.restricted) return tableNames(source.metadata_catalog);
  const settings = await sourceSettings(req.params.id);
  return connectorFor(settings).discover(settings);
});

app.get("/api/sources/:id/columns", {
  schema: { querystring: {
    type: "object", required: ["schema", "table"],
    properties: { schema: string(), table: string() },
  } },
}, async req => {
  requireRole(req, "author");
  await requireAccess(db, req.user, "source", req.params.id);
  const { schema, table } = req.query;
  const { rows: [source] } = await db.query("SELECT metadata_catalog, settings->>'restricted' = 'true' AS restricted FROM sources WHERE id = $1", [req.params.id]);
  if (source?.metadata_catalog && !source.restricted) {
    const found = source.metadata_catalog.find(item => item.schema === schema && item.name === table);
    if (!found) throw problem(404, "This table is no longer in the synced catalog.");
    return found.columns.map(({ name, type }) => ({ name, type }));
  }
  const settings = await sourceSettings(req.params.id);
  return connectorFor(settings).discoverColumns(settings, schema, table);
});

app.get("/api/sources/:id/relationships", {
  schema: { querystring: {
    type: "object", required: ["schema", "table"],
    properties: { schema: string(), table: string() },
  } },
}, async req => {
  requireRole(req, "author");
  await requireAccess(db, req.user, "source", req.params.id);
  const { schema, table } = req.query;
  const { rows: [source] } = await db.query("SELECT metadata_catalog, settings->>'restricted' = 'true' AS restricted FROM sources WHERE id = $1", [req.params.id]);
  if (!source?.metadata_catalog) return { synced: false, relationships: [] };
  const key = (namespace, name) => JSON.stringify([namespace, name]);
  const tables = new Map(source.metadata_catalog.map(entry => [key(entry.schema, entry.name),
    new Set(entry.columns.map(column => column.name))]));
  if (!tables.has(key(schema, table))) throw problem(404, "This table is no longer in the synced catalog.");
  const settings = await sourceSettings(req.params.id);
  const relationships = await connectorFor(settings).discoverRelationships(settings, schema, table);
  const visible = (namespace, name, columns) => {
    const readable = tables.get(key(namespace, name));
    return readable && columns.every(column => readable.has(column));
  };
  return { synced: true, relationships: relationships.filter(row =>
    visible(row.fromSchema, row.fromTable, row.fromColumns) && visible(row.toSchema, row.toTable, row.toColumns)) };
});

async function run(user, sourceId, { sql, visual, parameters }, start, end, category = null, custom, rowLimit, timeoutMs) {
  if (start && end && start > end) throw new Error("Start date must be on or before end date.");
  await requireAccess(db, user, "source", sourceId);
  const query = await enforceViewerPolicy(db, user, sourceId, visual);
  const credentials = await sourceSettings(sourceId);
  const settings = timeoutMs ? { ...credentials, timeoutMs } : credentials;
  if (query) return connectorFor(settings).executeVisual(settings, query, start, end, category, undefined, rowLimit);
  const connector = connectorFor(settings);
  const metricSources = [];
  const expanded = await expandSql(user, sourceId, sql, settings.engine, metricSources);
  const prepared = prepareSqlParameters(expanded, parameters, { start, end, category, custom }, settings.engine);
  const result = await (prepared ? connector.executeBound(settings, prepared, rowLimit)
    : connector.execute(settings, expanded, [start, end, category], rowLimit));
  return metricSources.length ? { ...result, metricSources } : result;
}

const sqlPreview = { sourceId: id, sql: string(20000), start: date, end: date, parameters: { ...parameterSchema, default: [] } };
const visualPreview = { sourceId: id, visual: visualQuery };
const exportRequest = { format: exportFormat, name: { type: "string", maxLength: 200, default: "" } };

post("/api/preview", sqlPreview, async req => {
  requireRole(req, "author");
  return run(req.user, req.body.sourceId, req.body, req.body.start, req.body.end);
});

post("/api/visual/preview", visualPreview, async req => {
  requireRole(req, "author");
  return run(req.user, req.body.sourceId, req.body, null, null);
});

post("/api/preview/export", { ...sqlPreview, ...exportRequest }, async (req, reply) => {
  requireRole(req, "author");
  const { sourceId, start, end, format, name } = req.body;
  const result = await run(req.user, sourceId, req.body, start, end, null, undefined, exportRowLimit);
  return sendExport(reply, result, format, name);
});

post("/api/visual/preview/export", { ...visualPreview, ...exportRequest }, async (req, reply) => {
  requireRole(req, "author");
  const { sourceId, format, name } = req.body;
  const result = await run(req.user, sourceId, req.body, null, null, null, undefined, exportRowLimit);
  return sendExport(reply, result, format, name);
});

const addToDashboard = { type: "boolean", default: false };

async function requireDashboard(client, user, collectionId, dashboardId) {
  await requireAccess(client, user, "collection", collectionId);
  if (dashboardId != null && !(await client.query(
    "SELECT 1 FROM dashboards WHERE collection_id = $1 AND id = $2", [collectionId, dashboardId]
  )).rowCount) throw problem(404, "Dashboard not found.");
}

post("/api/dashboard/create", { collectionId: id, name: string(80) }, async req => {
  requireRole(req, "author");
  const { collectionId } = req.body;
  const name = req.body.name.trim();
  if (!name) throw problem(400, "Enter a dashboard name.");
  await requireDashboard(db, req.user, collectionId, null);
  if ((await db.query("SELECT 1 FROM private_uploads WHERE collection_id = $1", [collectionId])).rowCount) {
    throw problem(400, "Choose a dashboard from a shared collection.");
  }
  const { rows: [dashboard] } = await db.query(`INSERT INTO dashboards (collection_id, name)
    VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, name, collection_id AS "collectionId"`, [collectionId, name]);
  if (!dashboard) throw problem(409, "A dashboard with that name already exists.");
  return dashboard;
});

async function placeQuestion(client, questionId, collectionId, dashboardId) {
  await client.query(`UPDATE questions SET on_dashboard = true, dashboard_id = $3,
    card_position = (SELECT COALESCE(max(card_position), 0) + 1 FROM questions
      WHERE collection_id = $2 AND on_dashboard AND dashboard_id IS NOT DISTINCT FROM $3::integer)
    WHERE id = $1 AND NOT on_dashboard`, [questionId, collectionId, dashboardId]);
}

async function createQuestion(user, collectionId, dashboardId, add, sql, values) {
  if (!add) return (await db.query(sql, values)).rows[0];
  return transaction(db, async client => {
    await client.query("SELECT id FROM collections WHERE id = $1 FOR UPDATE", [collectionId]);
    await requireDashboard(client, user, collectionId, dashboardId);
    const { rows: [question] } = await client.query(sql, values);
    await placeQuestion(client, question.id, collectionId, dashboardId);
    return question;
  });
}

const simpleChartFields = {
  sourceId: id, schema: string(), table: string(), groupBy: string(),
  aggregation: enumOf("count", "sum", "avg"), measure: { type: "string", maxLength: 200 },
};

async function simpleChartQuery(user, { sourceId, schema, table, groupBy, aggregation, measure }) {
  await requireAccess(db, user, "source", sourceId);
  const settings = await sourceSettings(sourceId);
  const columns = await connectorFor(settings).discoverVisualFields(settings, { schema, table });
  const categoryType = columns.find(column => column.name === groupBy)?.type;
  if (!simpleChartCategoryTypes.has(categoryType)) throw problem(400, "Choose a supported category column.");
  if (aggregation !== "count" && !simpleChartNumericTypes.has(columns.find(column => column.name === measure)?.type)) {
    throw problem(400, "Choose a numeric measure column.");
  }
  return { visual: {
    schema, table, groupBy, aggregation, measure, grain: "", filters: [], dashboardDate: "",
    dashboardCategory: ["text", "varchar", "bpchar"].includes(categoryType) ? groupBy : "",
    sort: "value_desc", limit: 50,
  } };
}

post("/api/simple/charts/preview", simpleChartFields, async req => {
  requireRole(req, "author");
  const query = await simpleChartQuery(req.user, req.body);
  return run(req.user, req.body.sourceId, query, null, null);
});

post("/api/simple/charts", { ...simpleChartFields, collectionId: id, dashboardId: dashboardIdField, name: string(),
  chartType: enumOf("bar", "row", "table") }, async req => {
  requireRole(req, "author");
  const { sourceId, collectionId, chartType, name } = req.body;
  if (!name.trim()) throw problem(400, "Enter a chart name.");
  await requireAccess(db, req.user, "collection", collectionId);
  const { rowCount } = await db.query("SELECT 1 FROM private_uploads WHERE collection_id = $1", [collectionId]);
  if (rowCount) throw problem(400, "Choose a dashboard from a shared collection.");
  const { sql, visual } = await simpleChartQuery(req.user, req.body);
  await run(req.user, sourceId, { sql, visual }, null, null);
  return createQuestion(req.user, collectionId, req.body.dashboardId, true,
    `INSERT INTO questions(source_id, collection_id, name, sql, visual_query, x, y, chart_type)
     VALUES ($1, $2, $3, $4, $5, 'group', 'value', $6) RETURNING id`,
    [sourceId, collectionId, name.trim(), sql ?? null, visual ?? null, chartType]);
});

post("/api/visual/questions", { sourceId: id, collectionId: id, dashboardId: dashboardIdField, name: string(), visual: visualQuery, chartType, chartOptions, addToDashboard }, async req => {
  requireRole(req, "author");
  const { sourceId, collectionId, name, visual, chartType, chartOptions } = req.body;
  await requireAccess(db, req.user, "collection", collectionId);
  await run(req.user, sourceId, { visual }, null, null);
  return createQuestion(req.user, collectionId, req.body.dashboardId, req.body.addToDashboard,
    `INSERT INTO questions(source_id, collection_id, name, visual_query, x, y, chart_type, chart_options)
    VALUES ($1, $2, $3, $4, 'group', 'value', $5, $6) RETURNING id`, [sourceId, collectionId, name, visual, chartType, chartOptions]);
});

post("/api/questions", { sourceId: id, collectionId: id, dashboardId: dashboardIdField, name: string(), sql: string(20000), x: string(), y: string(), chartType, chartOptions, addToDashboard, parameters: { ...parameterSchema, default: [] } }, async req => {
  requireRole(req, "author");
  const { sourceId, collectionId, name, sql, x, y, chartType, chartOptions, parameters } = req.body;
  await requireAccess(db, req.user, "collection", collectionId);
  await requireAccess(db, req.user, "source", sourceId);
  const settings = await sourceSettings(sourceId);
  const connector = connectorFor(settings);
  const expanded = await expandSql(req.user, sourceId, sql, settings.engine);
  const prepared = prepareSqlParameters(expanded, parameters, {}, settings.engine);
  if (settings.engine && settings.engine !== "postgres") await connector.inspectBoundQuery(settings, prepared);
  else if (prepared) await connector.inspectBoundQuery(prepared);
  else await connector.inspectQuery(expanded);
  return createQuestion(req.user, collectionId, req.body.dashboardId, req.body.addToDashboard,
    `INSERT INTO questions(source_id, collection_id, name, sql, x, y, chart_type, chart_options, sql_parameters)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [sourceId, collectionId, name, sql, x, y, chartType, chartOptions, JSON.stringify(parameters)]);
});

async function editableCard(req, questionId) {
  requireRole(req, "author");
  const { rows } = await db.query(`SELECT id, name, collection_id, source_id, sql, sql_parameters AS parameters, visual_query AS visual, on_dashboard, dashboard_id
    FROM questions WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM private_upload_cards p WHERE p.question_id = questions.id)`, [questionId]);
  if (!rows.length) throw problem(404, "Question not found.");
  const question = rows[0];
  await requireAccess(db, req.user, "collection", question.collection_id);
  await requireAccess(db, req.user, "source", question.source_id);
  return question;
}

async function trackSavedQuestion(questionId, execute) {
  const checkedAt = new Date();
  try {
    const result = await execute();
    await recordQuestionHealth(db, questionId, checkedAt);
    return result;
  } catch (error) {
    if (error.statusCode !== 403) await recordQuestionHealth(db, questionId, checkedAt, error);
    throw error;
  }
}

post("/api/questions/export", { questionId: id, format: exportFormat }, async (req, reply) => {
  const { questionId, format } = req.body;
  const question = await editableCard(req, questionId);
  const result = await trackSavedQuestion(questionId, () =>
    run(req.user, question.source_id, question, null, null, null, undefined, exportRowLimit));
  return sendExport(reply, result, format, question.name);
});

post("/api/dashboard/cards", { questionId: id, dashboardId: dashboardIdField }, async req => {
  const question = await editableCard(req, req.body.questionId);
  await transaction(db, async client => {
    await client.query("SELECT id FROM collections WHERE id = $1 FOR UPDATE", [question.collection_id]);
    const { dashboardId } = req.body;
    await requireDashboard(client, req.user, question.collection_id, dashboardId);
    const { rows: [current] } = await client.query("SELECT on_dashboard, dashboard_id FROM questions WHERE id = $1", [question.id]);
    if (current.on_dashboard && current.dashboard_id !== dashboardId) {
      throw problem(409, "This question is already on another dashboard.");
    }
    await placeQuestion(client, question.id, question.collection_id, dashboardId);
  });
  return { ok: true };
});

const categoryValue = { anyOf: [{ type: "null" }, { type: "string", maxLength: 500 }], default: null };
const dashboardScope = `q.on_dashboard AND q.collection_id = $1 AND ($2::boolean OR
  EXISTS (SELECT 1 FROM private_upload_cards p JOIN private_uploads u USING (table_name)
    WHERE p.question_id = q.id AND u.collection_id = q.collection_id AND u.owner_id = $3) OR
  EXISTS (SELECT 1 FROM effective_source_access sa WHERE sa.user_id = $3 AND sa.source_id = q.source_id))`;

app.get("/api/dashboard/tabs/:collectionId", {
  schema: { params: { type: "object", required: ["collectionId"], properties: { collectionId: id } },
    querystring: { type: "object", properties: { dashboardId: dashboardIdField } } },
}, async req => {
  const { collectionId } = req.params;
  const { dashboardId } = req.query;
  await requireDashboard(db, req.user, collectionId, dashboardId);
  const { rows } = await db.query("SELECT id, name FROM dashboard_tabs WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer ORDER BY id", [collectionId, dashboardId]);
  return rows;
});

post("/api/dashboard/tabs", { collectionId: id, dashboardId: dashboardIdField, name: string(80) }, async req => {
  requireRole(req, "author");
  const { collectionId } = req.body;
  const name = req.body.name.trim();
  if (!name || name.toLowerCase() === "overview") throw problem(400, "Choose a tab name other than Overview.");
  await requireDashboard(db, req.user, collectionId, req.body.dashboardId);
  const { rows } = await db.query(`INSERT INTO dashboard_tabs(collection_id, name, dashboard_id) VALUES ($1, $2, $3)
    ON CONFLICT DO NOTHING RETURNING id, name`, [collectionId, name, req.body.dashboardId]);
  if (!rows.length) throw problem(409, "A dashboard tab with that name already exists.");
  return rows[0];
});

post("/api/dashboard/layout", { collectionId: id, dashboardId: dashboardIdField, cards: {
  type: "array", minItems: 1, items: {
    type: "object", required: ["id", "width", "height"], additionalProperties: false,
    properties: { id, width: { type: "integer", minimum: 3, maximum: 12 },
      height: { type: "integer", minimum: 3, maximum: 8 }, tabId: { ...id, nullable: true }, fromTabId: { ...id, nullable: true } },
  },
} }, async req => {
  requireRole(req, "author");
  const { collectionId, dashboardId, cards } = req.body;
  return transaction(db, async client => {
    await client.query("SELECT id FROM collections WHERE id = $1 FOR UPDATE", [collectionId]);
    await requireDashboard(client, req.user, collectionId, dashboardId);
    const { rows } = await client.query(`SELECT q.id, q.dashboard_tab_id AS "tabId", COALESCE(q.card_position, q.id) AS position
      FROM questions q WHERE ${dashboardScope} AND q.dashboard_id IS NOT DISTINCT FROM $4::integer ORDER BY position, q.id`,
      [collectionId, req.user.role === "admin", req.user.id, dashboardId]);
    const available = new Map(rows.map(card => [card.id, card.tabId]));
    if (cards.length !== rows.length || new Set(cards.map(card => card.id)).size !== cards.length ||
        cards.some(card => !available.has(card.id))) {
      throw problem(409, "The dashboard changed. Reload it before saving the layout.");
    }
    if (cards.some(card => card.fromTabId !== undefined && card.fromTabId !== available.get(card.id))) {
      throw problem(409, "A card moved to another tab. Reload the dashboard before saving.");
    }
    const tabIds = cards.map(card => card.tabId === undefined ? available.get(card.id) : card.tabId);
    const targetIds = [...new Set(tabIds.filter(tabId => tabId !== null))];
    if (targetIds.length) {
      const targets = await client.query("SELECT id FROM dashboard_tabs WHERE collection_id = $1 AND id = ANY($2) AND dashboard_id IS NOT DISTINCT FROM $3::integer",
        [collectionId, targetIds, dashboardId]);
      if (targets.rowCount !== targetIds.length) throw problem(400, "Choose tabs from this dashboard.");
    }
    await client.query(`UPDATE questions q SET card_position = v.position, card_width = v.width,
      card_height = v.height, dashboard_tab_id = v.tab_id
      FROM unnest($1::integer[], $2::bigint[], $3::integer[], $4::integer[], $5::integer[]) AS v(id, position, width, height, tab_id)
      WHERE q.id = v.id`, [cards.map(card => card.id), cards.map((_, index) => index + 1), cards.map(card => card.width),
        cards.map(card => card.height), tabIds]);
    return { ok: true };
  });
});

post("/api/dashboard/binding", { questionId: id }, async req => {
  const question = await editableCard(req, req.body.questionId);
  if (!question.on_dashboard) throw problem(404, "Dashboard card not found.");
  if (!question.visual) {
    const settings = await sourceSettings(question.source_id);
    return { sql: question.sql, parameters: question.parameters, engine: settings.engine ?? "postgres" };
  }
  const { dashboardCategory = "" } = question.visual;
  const settings = await sourceSettings(question.source_id);
  const columns = await connectorFor(settings).discoverVisualFields(settings, question.visual);
  return { dashboardCategory, columns: columns.filter(column => ["text", "varchar", "bpchar"].includes(column.type)) };
});

post("/api/dashboard/binding/save", { questionId: id,
  sql: { type: "string", maxLength: 20000, default: "" },
  column: { type: "string", maxLength: 200, default: "" },
  parameters: { ...parameterSchema, nullable: true, default: null },
}, async req => {
  const question = await editableCard(req, req.body.questionId);
  if (!question.on_dashboard) throw problem(404, "Dashboard card not found.");
  const visual = question.visual ? { ...question.visual, dashboardCategory: req.body.column } : null;
  const sql = visual ? null : req.body.sql;
  const parameters = visual ? [] : req.body.parameters ?? question.parameters;
  const result = await run(req.user, question.source_id, { sql, visual, parameters }, null, null);
  const updated = await db.query(`UPDATE questions SET sql = $1, visual_query = $2, sql_parameters = $6
    WHERE id = $3 AND sql IS NOT DISTINCT FROM $4 AND visual_query IS NOT DISTINCT FROM $5::jsonb AND sql_parameters = $7`,
    [sql, visual, question.id, question.sql, question.visual, JSON.stringify(parameters), JSON.stringify(question.parameters)]);
  if (!updated.rowCount) throw problem(409, "This question changed. Reopen its filter settings before saving.");
  return { categoryBound: result.categoryBound };
});

post("/api/dashboard/cross-filter", { questionId: id, filterKey: crossFilterKeySchema }, async req => {
  const { questionId, filterKey } = req.body;
  const question = await editableCard(req, questionId);
  if (!question.on_dashboard) throw problem(404, "Dashboard card not found.");
  const { rows: [card] } = await db.query("SELECT chart_type FROM questions WHERE id = $1", [questionId]);
  if (filterKey && !crossChart(card?.chart_type)) throw problem(400, "Choose a bar or line chart.");
  if (filterKey?.includes(":")) {
    const { rows } = await db.query(`SELECT q.sql_parameters FROM questions q WHERE ${dashboardScope} AND q.id <> $4
      AND q.dashboard_id IS NOT DISTINCT FROM $5::integer`,
      [question.collection_id, req.user.role === "admin", req.user.id, questionId, question.dashboard_id]);
    if (!rows.some(row => row.sql_parameters.some(parameter =>
      parameter.binding === "custom" && parameterFilterKey(parameter) === filterKey))) {
      throw problem(400, "Choose a named filter used by another dashboard card.");
    }
  }
  await db.query("UPDATE questions SET cross_filter_key = $1 WHERE id = $2", [filterKey, questionId]);
  return { filterKey };
});

const crossFilterInput = {
  type: "object", nullable: true, default: null, additionalProperties: false, required: ["questionId", "value"],
  properties: { questionId: id, value: string(2000) },
};

const dashboardDestination = { collectionId: id, dashboardId: dashboardIdField };
const dashboardFilterFields = {
  start: date, end: date, category: categoryValue,
  relativeRange: { ...enumOf(...relativeRanges), default: "custom" },
  parameterFilters: parameterFilterSchema, crossFilter: crossFilterInput,
};
const dashboardFilterSchema = { ...dashboardDestination, ...dashboardFilterFields };

post("/api/dashboard/views/list", dashboardDestination, async req => {
  const { collectionId, dashboardId } = req.body;
  await requireDashboard(db, req.user, collectionId, dashboardId);
  const { rows } = await db.query(`SELECT id, name FROM dashboard_views
    WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer AND owner_id = $3 ORDER BY created_at DESC, id`,
  [collectionId, dashboardId, req.user.id]);
  return rows;
});

post("/api/dashboard/views/save", { ...dashboardFilterSchema, name: string(80) }, async req => {
  const { collectionId, dashboardId, name, ...filters } = req.body;
  await requireDashboard(db, req.user, collectionId, dashboardId);
  if (!name.trim()) throw problem(400, "Enter a view name.");
  if (filters.relativeRange === "custom" && filters.start && filters.end && filters.start > filters.end) {
    throw problem(400, "Start date must be on or before end date.");
  }
  const { rows: [view] } = await db.query(`INSERT INTO dashboard_views (collection_id, dashboard_id, owner_id, name, filters)
    VALUES ($1, $2, $3, $4, $5) RETURNING id, name`, [collectionId, dashboardId, req.user.id, name.trim(), filters]);
  return view;
});

post("/api/dashboard/views/open", { ...dashboardDestination, viewId: { type: "string", pattern: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$" } }, async req => {
  const { collectionId, dashboardId, viewId } = req.body;
  await requireDashboard(db, req.user, collectionId, dashboardId);
  const { rows: [view] } = await db.query(`SELECT id, name, filters FROM dashboard_views
    WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer AND id = $3`,
  [collectionId, dashboardId, viewId]);
  if (!view) throw problem(404, "Dashboard view not found.");
  if (view.filters.crossFilter) {
    const { rows: [card] } = await db.query(`SELECT q.cross_filter_key AS key, q.chart_type AS type FROM questions q
      WHERE ${dashboardScope} AND q.id = $4 AND q.dashboard_id IS NOT DISTINCT FROM $5::integer`,
    [collectionId, req.user.role === "admin", req.user.id, view.filters.crossFilter.questionId, dashboardId]);
    if (!card?.key || !crossChart(card.type)) view.filters.crossFilter = null;
  }
  return view;
});

async function dashboardFilters({ collectionId, dashboardId, start, end, relativeRange, category, parameterFilters, crossFilter }, emitter) {
  if (relativeRange !== "custom") {
    const { rows: [workspace] } = await db.query("SELECT time_zone FROM workspace_settings");
    const timeZone = workspace?.time_zone;
    ({ start, end } = dashboardDates(start, end, relativeRange, new Date(), timeZone && timeZone !== "device" ? timeZone : "UTC"));
  }
  if (start && end && start > end) throw new Error("Start date must be on or before end date.");
  const baseFilters = { start, end, category, parameterFilters };
  let targetFilters = baseFilters;
  if (crossFilter) {
    if (!emitter?.crossFilterKey || !crossChart(emitter.chartType)) {
      throw problem(400, "This card is unavailable for cross-filtering.");
    }
    const { rows: links } = await db.query(`SELECT child_key FROM dashboard_filter_links
      WHERE collection_id = $1 AND parent_key = $2 AND dashboard_id IS NOT DISTINCT FROM $3::integer`,
    [collectionId, emitter.crossFilterKey, dashboardId]);
    targetFilters = applyCrossFilter(baseFilters, emitter.crossFilterKey, crossFilter.value, links.map(link => link.child_key));
    if (targetFilters.start && targetFilters.end && targetFilters.start > targetFilters.end) {
      throw problem(400, "Start date must be on or before end date.");
    }
  }
  return cardId => cardId === crossFilter?.questionId ? baseFilters : targetFilters;
}

async function runDashboardCard(user, collectionId, card, filters, rowLimit) {
  const { rows: [privateCard] } = await db.query(`SELECT p.sql, p.parameters, u.owner_id, u.collection_id
    FROM private_upload_cards p JOIN private_uploads u USING (table_name) WHERE p.question_id = $1`, [card.id]);
  if (privateCard) {
    if (user.dashboardShare || privateCard.collection_id !== collectionId || (user.role !== "admin" && privateCard.owner_id !== user.id)) {
      throw problem(403, "You do not have access to this file.");
    }
    return runPrivateCard(privateCard, filters.start, filters.end, filters.category, rowLimit);
  }
  return run(user, card.sourceId, card, filters.start, filters.end, filters.category, filters.parameterFilters, rowLimit);
}

async function readDashboard(user, input, { report = false, rowLimit, maxCards } = {}) {
  const { collectionId, dashboardId, crossFilter, fresh } = input;
  await requireDashboard(db, user, collectionId, dashboardId);
  const { rows } = await db.query(`SELECT q.id, q.name, q.sql, q.sql_parameters AS parameters, q.visual_query AS visual,
    q.source_id AS "sourceId", q.x, q.y, q.chart_type AS "chartType", q.chart_options AS "chartOptions", q.card_width AS width, q.card_height AS height, q.dashboard_tab_id AS "tabId",
    q.cross_filter_key AS "crossFilterKey", s.revision, s.metadata_version AS "catalogVersion",
    (s.settings->>'restricted' = 'true' OR EXISTS (SELECT 1 FROM private_upload_cards p WHERE p.question_id = q.id)) AS restricted
    FROM questions q JOIN sources s ON s.id = q.source_id WHERE ${dashboardScope} AND q.dashboard_id IS NOT DISTINCT FROM $4::integer
    ORDER BY COALESCE(q.card_position, q.id), q.id LIMIT $5`,
    [collectionId, user.role === "admin", user.id, dashboardId, maxCards ?? null]);
  const filtersFor = await dashboardFilters(input, rows.find(row => row.id === crossFilter?.questionId));
  const cards = [];
  let reportBytes = 0;
  for (const { id, name, sql, visual, parameters, sourceId, x, y, chartType, chartOptions, width, height, tabId, crossFilterKey, revision, catalogVersion, restricted } of rows) {
    const customFilters = parameters.filter(parameter => parameter.binding === "custom")
      .map(parameter => ({ key: parameterFilterKey(parameter), name: parameter.name, type: parameter.type }));
    const card = { id, name, x, y, chartType, chartOptions, width, height, tabId,
      ...(report ? { sourceId } : {}),
      ...(crossFilterKey ? { crossFilterKey } : {}),
      ...(customFilters.length ? { customFilters } : {}) };
    try {
      const filters = filtersFor(id);
      const key = queryCacheKey([user.id, user.role, collectionId, id, sourceId, revision, catalogVersion,
        sql, visual, parameters, filters.start, filters.end, filters.category, Object.entries(filters.parameterFilters).sort()]);
      const query = async () => {
        let result;
        try {
          result = await runDashboardCard(user, collectionId, { id, sourceId, sql, visual, parameters }, filters, rowLimit);
        } catch (error) {
          if (!user.dashboardShare && error.statusCode !== 403) await recordQuestionHealth(db, id, new Date(), error);
          throw error;
        }
        if (!user.dashboardShare) await recordQuestionHealth(db, id, new Date());
        return result;
      };
      // Model permissions must be checked on every run, including models introduced by SQL snippets.
      const hasReferences = mayReferenceModel(sql) || /\{\{\s*snippet\s*:/.test(sql ?? "");
      const cached = report || user.role === "viewer" || restricted || hasReferences ? { result: await query() } : await readCachedQuery(key, query, { fresh });
      const { drillKeys, ...result } = cached.result;
      if (report) {
        reportBytes += Buffer.byteLength(JSON.stringify(result));
        if (reportBytes > 20 * 1024 * 1024) throw problem(422, "Scheduled report results exceed 20 MiB.");
      }
      const drill = drillKeys && user.role !== "viewer" ? {
        start: filters.start, end: filters.end, category: filters.category,
        keys: drillKeys, previousStage: Boolean(visual.stages?.length),
      } : undefined;
      cards.push({ ...card, result, drill, ...(cached.hit ? { cachedAt: new Date(cached.at).toISOString() } : {}) });
    } catch (error) {
      if (report && reportBytes > 20 * 1024 * 1024) throw error;
      if (error.statusCode === 403 || user.dashboardShare) continue;
      cards.push({ ...card, error: user.role === "viewer" ? "This chart could not be loaded." : responseMessage(error) });
    }
  }
  return cards;
}

post("/api/dashboard/run", { ...dashboardFilterSchema, fresh: { type: "boolean", default: false } },
  req => readDashboard(req.user, req.body));

registerDashboardSharing(app, db, post, { key, id, dashboardIdField, requireDashboard,
  readSharedDashboard: (user, { collectionId, dashboardId }) => readDashboard(user,
    { collectionId, dashboardId, start: null, end: null, category: null, relativeRange: "custom", parameterFilters: {} }) });

post("/api/dashboard/export", { ...dashboardFilterSchema, questionId: id, format: exportFormat }, async (req, reply) => {
  const { collectionId, dashboardId, questionId, crossFilter, format } = req.body;
  await requireDashboard(db, req.user, collectionId, dashboardId);
  const { rows } = await db.query(`SELECT q.id, q.name, q.sql, q.sql_parameters AS parameters,
    q.visual_query AS visual, q.source_id AS "sourceId", q.chart_type AS "chartType", q.cross_filter_key AS "crossFilterKey"
    FROM questions q WHERE ${dashboardScope} AND q.id = ANY($4) AND q.dashboard_id IS NOT DISTINCT FROM $5::integer`,
  [collectionId, req.user.role === "admin", req.user.id, [questionId, crossFilter?.questionId ?? questionId], dashboardId]);
  const card = rows.find(row => row.id === questionId);
  if (!card) throw problem(404, "Dashboard card not found.");
  const filtersFor = await dashboardFilters(req.body, rows.find(row => row.id === crossFilter?.questionId));
  const { start, end, category, parameterFilters } = filtersFor(card.id);
  let result;
  try {
    result = await trackSavedQuestion(questionId, () =>
      runDashboardCard(req.user, collectionId, card, { start, end, category, parameterFilters }, exportRowLimit));
  } catch (error) {
    if (req.user.role === "viewer" && error.statusCode !== 403) throw problem(400, "The chart could not be exported.");
    throw error;
  }
  return sendExport(reply, result, format, card.name);
});

post("/api/dashboard/drill", {
  questionId: id, start: date, end: date, category: categoryValue,
  key: { type: "string", maxLength: 16000, nullable: true },
}, async req => {
  const { questionId, start, end, category, key } = req.body;
  const question = await editableCard(req, questionId);
  if (!question.on_dashboard || !question.visual) throw problem(404, "Drill-through is available for visual dashboard questions.");
  if (start && end && start > end) throw problem(400, "Start date must be on or before end date.");
  const settings = await sourceSettings(question.source_id);
  return connectorFor(settings).executeVisual(settings, question.visual, start, end, category, key);
});

await db.query(await readFile(new URL("./migrations/application-logs.sql", import.meta.url), "utf8"));
registerApplicationLogs(app, db);
await db.query(await readFile(new URL("./migrations/reporting-and-query-runs.sql", import.meta.url), "utf8"));
registerEmailSchedules(app, db, post, run, { readDashboard, requireDashboard, reportFilterFields: dashboardFilterFields, dashboardIdField });
registerBackgroundQueries(app, db, post, {
  inputSchema: sqlPreview,
  check: async (user, input) => {
    await requireAccess(db, user, "source", input.sourceId);
    const settings = await sourceSettings(input.sourceId);
    const sql = await expandSql(user, input.sourceId, input.sql, settings.engine);
    prepareSqlParameters(sql, input.parameters, { start: input.start, end: input.end }, settings.engine);
  },
  run: (user, input) => run(user, input.sourceId, input, input.start, input.end, null, undefined, 1000, 90000),
});
registerJobs(app, db);
registerTransforms(app, db, post, run);
registerDependencyDiagnostics(app, db);
await db.query(await readFile(new URL("./migrations/glossary.sql", import.meta.url), "utf8"));
registerGlossary(app, db, post);
registerCollectionSnapshot(app, db);
await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS workspace_mode text CHECK (workspace_mode IN ('simple', 'advanced'))");
await db.query(await readFile(new URL("./migrations/guided-sheet-refresh.sql", import.meta.url), "utf8"));
await db.query(await readFile(new URL("./migrations/guided-file-replacement.sql", import.meta.url), "utf8"));
registerGuidedAnalysis(app, db, post, { sourceSettings, run });

registerGoogleSheets(app);
const loadPrivateSheet = registerGoogleAccount(app, db, post, { origin: publicOrigin, localPort, key });
registerGuidedSheetRefresh(app, db, loadPrivateSheet);
registerCollectionImport(app, db, { visualQuery, chartType, chartOptions, parameterSchema, crossFilterKeySchema });
registerContentDiagnostics(app, db);
registerQuestionHealth(app, db, post, run);
registerPermissions(app, db);
registerOpenRouter(app, db, post, { key, run, sourceSettings });

function responseMessage(error) {
  if (error.code === "28P01") return "PostgreSQL rejected the username or password.";
  if (error.code === "ER_ACCESS_DENIED_ERROR") return "MySQL rejected the username or password.";
  if (error.code === "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED") return "Enable TLS verification for this MySQL connection.";
  if (error.code === "ER_BAD_DB_ERROR") return "The MySQL database does not exist.";
  if (["57014", "ER_QUERY_TIMEOUT"].includes(error.code)) return "The query exceeded the execution time limit.";
  if (["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH"].includes(error.code)) {
    return "Could not reach the database. Check the hostname, port, and network.";
  }
  if (error.code === "3D000") return "The database does not exist.";
  if (error.code === "25006") return "This connection runs queries in read-only mode.";
  return error.message;
}

app.setErrorHandler((error, req, reply) => {
  const status = error.statusCode ?? (req.url.startsWith("/api/") ? 400 : 500);
  reply.code(status).send({ message: status >= 500 ? "DataMoon could not complete the request." : responseMessage(error) });
});

await app.register(serveStatic, { root: fileURLToPath(new URL("../web/dist/", import.meta.url)) });
await app.listen({ port, host: process.env.HOST ?? "127.0.0.1" });
console.log(`DataMoon is running at http://127.0.0.1:${port}`);
