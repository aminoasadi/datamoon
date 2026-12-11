import pg from "pg";
import Cursor from "pg-cursor";
import { parse } from "pgsql-parser";
import { categoryTypes, compileVisual, visualFields } from "./visual.mjs";

function sourceClient(settings) {
  return new pg.Client({
    ...settings,
    ...(!settings.connectionString && { ssl: settings.ssl ? { rejectUnauthorized: true } : false }),
    connectionTimeoutMillis: 4000,
    statement_timeout: settings.timeoutMs ?? 8000,
  });
}

async function withSource(settings, task) {
  const client = sourceClient(settings);
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    if (settings.restricted) {
      const { rows: [{ unsafe }] } = await client.query(`
        SELECT EXISTS (
          SELECT 1 FROM pg_catalog.pg_roles r WHERE pg_has_role(r.oid, 'MEMBER')
            AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolname IN
              ('pg_read_all_data', 'pg_write_all_data', 'pg_read_server_files', 'pg_write_server_files', 'pg_execute_server_program'))
        ) OR EXISTS (
          SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
            AND pg_has_role(c.relowner, 'MEMBER')
        ) AS unsafe`);
      if (unsafe) throw Object.assign(new Error("A scoped connection requires a dedicated role without ownership or RLS bypass."), { statusCode: 400 });
      await client.query("SET LOCAL row_security = on");
    }
    const result = await task(client);
    await client.query("COMMIT");
    return result;
  } finally {
    await client.end();
  }
}

export const discover = settings => withSource(settings, async client => {
  const result = await client.query(`
    SELECT table_schema AS schema, table_name AS name
    FROM information_schema.tables
    WHERE table_schema <> 'information_schema' AND table_schema !~ '^pg_'
      AND (has_table_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT')
        OR has_any_column_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT'))
    ORDER BY table_schema, table_name LIMIT 100
  `);
  return result.rows;
});

export async function inspectQuery(sql, maxParameters = 3) {
  const { stmts } = await parse(sql);
  if (stmts.length !== 1 || !stmts[0].stmt.SelectStmt) {
    throw new Error("Enter a single SELECT query.");
  }
  const parameters = new Set();
  function visit(value) {
    if (!value || typeof value !== "object") return;
    if (value.ParamRef) parameters.add(value.ParamRef.number);
    Object.values(value).forEach(visit);
  }
  visit(stmts);
  if ([...parameters].some(number => number > maxParameters) || Array.from({ length: parameters.size }, (_, index) => index + 1).some(number => !parameters.has(number))) {
    throw new Error(maxParameters === 3
      ? "Use contiguous parameters: $1 for Start date, $2 for End date, and $3 for Category."
      : "SQL parameters must be contiguous and match the definitions.");
  }
  return parameters.size;
}

async function describeTable(client, schema, table) {
  const { rows } = await client.query(`
    SELECT column_name AS name, udt_name AS type
    FROM information_schema.columns
    WHERE table_schema = $1 AND table_name = $2
      AND table_schema <> 'information_schema' AND table_schema !~ '^pg_'
      AND (has_table_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT')
        OR has_column_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), column_name, 'SELECT'))
    ORDER BY ordinal_position
  `, [schema, table]);
  if (!rows.length) throw new Error("This table has no readable columns.");
  return rows;
}

export const discoverColumns = (settings, schema, table) =>
  withSource(settings, client => describeTable(client, schema, table));

async function readResult(client, sql, values, dateParameters, categoryBound, rowLimit = 500) {
  const cursor = client.query(new Cursor(sql, values));
  const rows = [];
  let fields;
  let truncated = false;
  let bytes = 0;
  let done = false;
  const exportByteLimit = rowLimit > 500 ? 20 * 1024 * 1024 : null;
  try {
    while (!done) {
      const size = Math.min(rowLimit + 1 - rows.length, exportByteLimit ? 250 : 501);
      const batch = await new Promise((resolve, reject) => {
        cursor.read(size, (error, rows, result) => {
          if (error) reject(error);
          else resolve({ rows, fields: result.fields });
        });
      });
      fields ??= batch.fields;
      for (const row of batch.rows) {
        if (exportByteLimit) bytes += Buffer.byteLength(JSON.stringify(row));
        if (rows.length === rowLimit || (exportByteLimit !== null && bytes > exportByteLimit)) {
          truncated = true;
          break;
        }
        rows.push(row);
      }
      done = truncated || batch.rows.length < size;
    }
  } finally {
    await cursor.close();
  }
  const columns = fields.map(field => field.name);
  if (new Set(columns).size !== columns.length) {
    throw new Error("Give each result column a unique alias.");
  }
  return { columns, rows, truncated, dateParameters, categoryBound };
}

export async function execute(settings, sql, [start, end, category = null], rowLimit) {
  const count = await inspectQuery(sql);
  return withSource(settings, client => readResult(client, sql, [start, end, category].slice(0, count),
    Math.min(count, 2), count === 3, rowLimit));
}

export async function inspectBoundQuery({ sql, values }) {
  if (await inspectQuery(sql, values.length) !== values.length) {
    throw new Error("SQL parameters must match the definitions.");
  }
}

export async function executeBound(settings, prepared, rowLimit) {
  await inspectBoundQuery(prepared);
  const { sql, values, dateBindings, categoryBound } = prepared;
  return withSource(settings, async client => ({
    ...await readResult(client, sql, values, dateBindings.length, categoryBound, rowLimit),
    dateBindings,
  }));
}

async function queryColumns(client, query) {
  const columns = await describeTable(client, query.schema, query.table);
  const joinedColumns = query.join ? await describeTable(client, query.join.schema, query.join.table) : undefined;
  return { columns, joinedColumns };
}

export function discoverVisualFields(settings, query) {
  return withSource(settings, async client => {
    const { columns, joinedColumns } = await queryColumns(client, query);
    return visualFields(columns, joinedColumns);
  });
}

export function executeVisual(settings, query, start, end, category = null, drillKey, rowLimit) {
  return withSource(settings, async client => {
    const { columns, joinedColumns } = await queryColumns(client, query);
    const { sql, values, detailColumns, outputFields = ["group", "value"] } = compileVisual(query, columns, { start, end, category, joinedColumns, drillKey });
    const result = await readResult(client, sql, values, query.dashboardDate ? 2 : 0, Boolean(query.dashboardCategory), rowLimit);
    if (detailColumns) return {
      columns: detailColumns,
      rows: result.rows.map(row => Object.fromEntries(detailColumns.map((label, index) => [label, row[`c${index}`]]))),
      truncated: result.truncated,
    };
    return {
      ...result, columns: outputFields,
      drillKeys: result.rows.map(row => row.drill_key),
      rows: result.rows.map(({ drill_key, ...row }) => row),
    };
  });
}

const quoteIdentifier = name => '"' + name.replaceAll('"', '""') + '"';

export function linkedFilterValues(settings, link, parentValue, field) {
  return withSource(settings, async client => {
    const { schema, table, parentColumn, childColumn } = link;
    const columns = await describeTable(client, schema, table);
    const isText = name => columns.some(column => column.name === name && categoryTypes.has(column.type));
    if (!isText(parentColumn) || !isText(childColumn) || parentColumn === childColumn) {
      throw new Error("Choose two distinct text columns from the lookup table.");
    }
    const selected = quoteIdentifier(field === "parent" ? parentColumn : childColumn);
    const parent = quoteIdentifier(parentColumn);
    const relation = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
    const conditions = field === "parent" ? "" : `AND ${parent} = $1`;
    const { rows } = await client.query(`SELECT DISTINCT ${selected}::text AS value FROM ${relation}
      WHERE char_length(${selected}::text) BETWEEN 1 AND 500 AND char_length(${parent}::text) BETWEEN 1 AND 500
      ${conditions} ORDER BY value LIMIT 501`, field === "parent" ? [] : [parentValue]);
    return { values: rows.slice(0, 500).map(row => row.value), truncated: rows.length > 500 };
  });
}

export function scanCatalog(settings) {
  return withSource({ ...settings, query_timeout: 12000 }, async client => {
    const { rows } = await client.query(`
      SELECT t.table_schema AS schema, t.table_name AS name, t.table_type AS "tableType",
        c.column_name AS "columnName", c.udt_name AS type,
        jsonb_build_array(c.udt_schema, c.character_maximum_length, c.numeric_precision, c.numeric_scale,
          c.datetime_precision, c.is_nullable, c.column_default) AS definition
      FROM information_schema.tables t
      LEFT JOIN information_schema.columns c ON c.table_schema = t.table_schema AND c.table_name = t.table_name
        AND has_column_privilege(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name), c.column_name, 'SELECT')
      WHERE t.table_schema <> 'information_schema' AND t.table_schema !~ '^pg_'
        AND (has_table_privilege(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name), 'SELECT')
          OR has_any_column_privilege(quote_ident(t.table_schema) || '.' || quote_ident(t.table_name), 'SELECT'))
      ORDER BY t.table_schema, t.table_name, c.ordinal_position
      LIMIT 100001
    `);
    return rows;
  });
}

export function discoverRelationships(settings, schema, table) {
  return withSource(settings, async client => {
    const { rows } = await client.query(`
      SELECT fk.conname AS name, src_ns.nspname AS "fromSchema", src.relname AS "fromTable",
        dst_ns.nspname AS "toSchema", dst.relname AS "toTable",
        array_agg(src_col.attname::text ORDER BY pair.position) AS "fromColumns",
        array_agg(dst_col.attname::text ORDER BY pair.position) AS "toColumns"
      FROM pg_catalog.pg_constraint fk
      JOIN pg_catalog.pg_class src ON src.oid = fk.conrelid
      JOIN pg_catalog.pg_class dst ON dst.oid = fk.confrelid
      JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
      JOIN pg_catalog.pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
      CROSS JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY pair(src_attnum, dst_attnum, position)
      JOIN pg_catalog.pg_attribute src_col ON src_col.attrelid = src.oid AND src_col.attnum = pair.src_attnum
      JOIN pg_catalog.pg_attribute dst_col ON dst_col.attrelid = dst.oid AND dst_col.attnum = pair.dst_attnum
      WHERE fk.contype = 'f' AND fk.conparentid = 0
        AND ((src_ns.nspname = $1 AND src.relname = $2) OR (dst_ns.nspname = $1 AND dst.relname = $2))
        AND src_ns.nspname !~ '^pg_' AND dst_ns.nspname !~ '^pg_'
        AND src_ns.nspname <> 'information_schema' AND dst_ns.nspname <> 'information_schema'
      GROUP BY fk.oid, fk.conname, src_ns.nspname, src.relname, dst_ns.nspname, dst.relname
      HAVING bool_and(has_column_privilege(src.oid, src_col.attnum, 'SELECT')
        AND has_column_privilege(dst.oid, dst_col.attnum, 'SELECT'))
      ORDER BY src_ns.nspname, src.relname, fk.conname
    `, [schema, table]);
    return rows;
  });
}
