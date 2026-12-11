import { isIP } from "node:net";
import { compileVisual, visualFields, categoryTypes } from "../postgres/visual.mjs";
import { clickhouseVisualType } from "../visual-column-types.mjs";

const responseLimit = 24 * 1024 * 1024;

function parameter(value) {
  return value === null ? "\\N" : String(value).replaceAll("\\", "\\\\")
    .replaceAll("\t", "\\t").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\0", "\\0");
}

async function request(settings, sql, values = []) {
  const host = settings.host.replace(/^\[|\]$/g, "");
  if (!isIP(host) && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host)) throw new Error("Enter a valid ClickHouse host.");
  const address = isIP(host) === 6 ? `[${host}]` : host;
  const url = new URL(`${settings.ssl ? "https" : "http"}://${address}:${settings.port}/`);
  const options = {
    database: settings.database, default_format: "JSONCompact", readonly: "1", wait_end_of_query: "1",
  };
  url.search = new URLSearchParams(options).toString();
  values.forEach((value, index) => url.searchParams.set(`param_dm${index + 1}`, parameter(value)));
  const response = await fetch(url, {
    method: "POST", body: sql, redirect: "error", signal: AbortSignal.timeout(settings.timeoutMs ?? 10000),
    headers: { Authorization: `Basic ${Buffer.from(`${settings.user}:${settings.password}`).toString("base64")}`,
      "Content-Type": "text/plain" },
  });
  if (!response.ok || response.headers.has("x-clickhouse-exception-code")) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) throw new Error("ClickHouse declined the connection or query permissions.");
    throw new Error("ClickHouse could not execute the query. Check the SQL, table permissions, and connection settings.");
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > responseLimit) throw new Error("The ClickHouse result exceeded the response limit.");
    chunks.push(chunk);
  }
  const { meta, data } = JSON.parse(Buffer.concat(chunks).toString("utf8"), (_, value, context) => {
    if (typeof value !== "number" || !context?.source) return value;
    const significantDigits = context.source.split(/[eE]/)[0].replace(/^[+-]?0*[.]?0*|[^0-9]/g, "").length;
    const couldRound = /[.eE]/.test(context.source) || !Number.isSafeInteger(value);
    return significantDigits > 15 && couldRound ? context.source : value;
  });
  if (!Array.isArray(meta) || !Array.isArray(data)) throw new Error("ClickHouse returned an invalid query result.");
  return { columns: meta.map(column => column.name), data };
}

async function rows(settings, sql, values) {
  const { columns, data } = await request(settings, sql, values);
  return data.map(row => Object.fromEntries(columns.map((name, index) => [name, row[index]])));
}

export function discover(settings) {
  return rows(settings, `SELECT database AS schema, name FROM system.tables
    WHERE database = {dm1:String} ORDER BY name LIMIT 100`, [settings.database]);
}

export async function discoverColumns(settings, schema, table) {
  if (schema !== settings.database) throw new Error("Choose a table in the configured ClickHouse database.");
  const result = await rows(settings, `SELECT name, type FROM system.columns
    WHERE database = {dm1:String} AND table = {dm2:String} ORDER BY position`, [schema, table]);
  if (!result.length) throw new Error("This table has no readable columns.");
  return result.map(column => ({ ...column, type: clickhouseVisualType(column.type) }));
}

export async function scanCatalog(settings) {
  const rowsFromSource = await rows(settings, `SELECT t.database AS schema, t.name AS name, t.engine AS tableType,
    c.name AS columnName, c.type AS type, c.default_expression AS definition
    FROM system.tables AS t INNER JOIN system.columns AS c ON t.database = c.database AND t.name = c.table
    WHERE t.database = {dm1:String} ORDER BY t.name, c.position LIMIT 100001`, [settings.database]);
  return rowsFromSource.map(column => ({ ...column,
    definition: JSON.stringify([column.type, column.definition]), type: clickhouseVisualType(column.type) }));
}

export async function discoverRelationships() {
  return [];
}

function select(settings, { sql, values }, limit) {
  const query = sql.trimEnd().replace(/;$/, "");
  return request(settings, `SELECT * FROM (\n${query}\n) AS datamoon_result LIMIT ${limit}`, values);
}

export async function inspectBoundQuery(settings, prepared) {
  await select(settings, prepared, 0);
}

export async function executeBound(settings, prepared, rowLimit = 500) {
  const { columns, data } = await select(settings, prepared, rowLimit + 1);
  const { dateBindings = [], categoryBound = false } = prepared;
  return { columns, rows: data.slice(0, rowLimit).map(row => Object.fromEntries(columns.map((name, index) => [name, row[index]]))),
    truncated: data.length > rowLimit, dateParameters: dateBindings.length, dateBindings, categoryBound };
}

async function visualColumns(settings, query) {
  return Promise.all([
    discoverColumns(settings, query.schema, query.table),
    query.join && discoverColumns(settings, query.join.schema, query.join.table),
  ]);
}

export async function discoverVisualFields(settings, query) {
  return visualFields(...await visualColumns(settings, query));
}

export async function executeVisual(settings, query, start, end, category, drillKey, rowLimit) {
  const [columns, joinedColumns] = await visualColumns(settings, query);
  const prepared = compileVisual(query, columns, { dialect: "clickhouse", start, end, category, drillKey, joinedColumns });
  const dateBindings = query.dashboardDate ? ["start", "end"] : [];
  return executeBound(settings, { ...prepared, dateBindings, categoryBound: Boolean(query.dashboardCategory) }, rowLimit);
}

const quote = name => '"' + name.replaceAll("\\", "\\\\").replaceAll('"', '""') + '"';

export async function linkedFilterValues(settings, link, parentValue, field) {
  const { schema, table, parentColumn, childColumn } = link;
  const columns = await discoverColumns(settings, schema, table);
  const isText = name => columns.some(column => column.name === name && categoryTypes.has(column.type));
  if (parentColumn === childColumn || !isText(parentColumn) || !isText(childColumn)) {
    throw new Error("Choose two distinct text columns from the lookup table.");
  }
  const selected = quote(field === "parent" ? parentColumn : childColumn);
  const parent = quote(parentColumn);
  const condition = field === "parent" ? "" : `AND ${parent} = {dm1:String}`;
  const result = await executeBound(settings, {
    sql: `SELECT DISTINCT ${selected} AS value FROM ${quote(schema)}.${quote(table)}
      WHERE lengthUTF8(${selected}) BETWEEN 1 AND 500 AND lengthUTF8(${parent}) BETWEEN 1 AND 500
      ${condition} ORDER BY value`,
    values: field === "parent" ? [] : [parentValue],
  });
  return { values: result.rows.map(row => row.value), truncated: result.truncated };
}
