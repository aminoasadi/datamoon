import mysql from "mysql2/promise";

async function withSource(settings, task) {
  const { host, port, user, password, database, ssl } = settings;
  const local = host === "127.0.0.1" || host === "::1";
  const demo = host === process.env.DEMO_MYSQL_HOST && database === "demo" &&
    user === "datamoon_reader" && password === "datamoon_demo";
  const connection = await mysql.createConnection({
    host, port, user, password, database,
    ssl: ssl ? { rejectUnauthorized: true, verifyIdentity: true } : undefined,
    // MySQL 8.4 needs a server key for password authentication on local plaintext connections.
    allowPublicKeyRetrieval: !ssl && (local || demo),
    connectTimeout: 4000, multipleStatements: false, dateStrings: true,
    timezone: "Z", supportBigNumbers: true, bigNumberStrings: true,
  });
  const queryTimeout = settings.timeoutMs ?? 8000;
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(Object.assign(new Error("The query exceeded the execution time limit."),
      { code: "ER_QUERY_TIMEOUT" })), queryTimeout + 2000);
  });
  async function run() {
    const timeoutSetting = settings.engine === "mariadb" ? `max_statement_time = ${queryTimeout / 1000}` : `max_execution_time = ${queryTimeout}`;
    await connection.query(`SET SESSION time_zone = '+00:00', ${timeoutSetting}`);
    // Match the SQL template scanner's quote rules while retaining other server modes.
    await connection.query(`SET SESSION sql_mode = TRIM(BOTH ',' FROM
      REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
        ',NO_BACKSLASH_ESCAPES,', ','), ',ANSI_QUOTES,', ','))`);
    await connection.query("START TRANSACTION READ ONLY");
    return task(connection);
  }
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timeout);
    connection.destroy();
  }
}

export function discover(settings) {
  return withSource(settings, async connection => {
    const [rows] = await connection.execute(`SELECT TABLE_SCHEMA AS \`schema\`, TABLE_NAME AS name
      FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?
      ORDER BY TABLE_NAME LIMIT 100`, [settings.database]);
    return rows;
  });
}

export function discoverColumns(settings, schema, table) {
  if (schema !== settings.database) throw new Error("Choose a table in the configured MySQL database.");
  return withSource(settings, async connection => {
    const [rows] = await connection.execute(`SELECT COLUMN_NAME AS name, DATA_TYPE AS type
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [schema, table]);
    if (!rows.length) throw new Error("This table has no readable columns.");
    return rows;
  });
}

async function select(settings, { sql, values }, limit) {
  const query = sql.trimEnd().replace(/;$/, "");
  // A derived table permits a SELECT (including SELECT with a CTE) and puts a hard bound on returned rows.
  return withSource(settings, connection => connection.execute({
    sql: `SELECT * FROM (\n${query}\n) AS datamoon_result LIMIT ${limit}`,
    rowsAsArray: true,
  }, values));
}

export async function inspectBoundQuery(settings, prepared) {
  await select(settings, prepared, 0);
}

export async function executeBound(settings, prepared, rowLimit = 500) {
  const [results, fields] = await select(settings, prepared, rowLimit + 1);
  const columns = fields.map(field => field.name);
  const rows = [];
  let bytes = 0;
  for (const result of results) {
    if (rows.length === rowLimit) break;
    if (rowLimit > 500) {
      bytes += Buffer.byteLength(JSON.stringify(result));
      if (bytes > 20 * 1024 * 1024) break;
    }
    rows.push(Object.fromEntries(columns.map((name, index) => [name, result[index]])));
  }
  const { dateBindings = [], categoryBound = false } = prepared;
  return { columns, rows, truncated: rows.length < results.length, dateParameters: dateBindings.length, dateBindings, categoryBound };
}

export function scanCatalog(settings) {
  return withSource(settings, async connection => {
    const [rows] = await connection.execute(`
      SELECT t.TABLE_SCHEMA AS \`schema\`, t.TABLE_NAME AS name, t.TABLE_TYPE AS tableType,
        c.COLUMN_NAME AS columnName, c.DATA_TYPE AS type,
        JSON_ARRAY(c.COLUMN_TYPE, c.IS_NULLABLE, c.COLUMN_DEFAULT, c.COLLATION_NAME) AS definition
      FROM information_schema.TABLES t
      LEFT JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
      WHERE t.TABLE_SCHEMA = ?
      ORDER BY t.TABLE_NAME, c.ORDINAL_POSITION
      LIMIT 100001
    `, [settings.database]);
    return rows;
  });
}

export function discoverRelationships(settings, schema, table) {
  return withSource(settings, async connection => {
    const [rows] = await connection.execute(`
      SELECT k.CONSTRAINT_NAME AS name, k.TABLE_SCHEMA AS fromSchema, k.TABLE_NAME AS fromTable,
        k.REFERENCED_TABLE_SCHEMA AS toSchema, k.REFERENCED_TABLE_NAME AS toTable,
        k.COLUMN_NAME AS fromColumn, k.REFERENCED_COLUMN_NAME AS toColumn,
        (src.COLUMN_NAME IS NOT NULL AND dst.COLUMN_NAME IS NOT NULL) AS readable
      FROM information_schema.KEY_COLUMN_USAGE k
      LEFT JOIN information_schema.COLUMNS src ON src.TABLE_SCHEMA = k.TABLE_SCHEMA AND src.TABLE_NAME = k.TABLE_NAME
        AND src.COLUMN_NAME = k.COLUMN_NAME AND FIND_IN_SET('select', src.PRIVILEGES) > 0
      LEFT JOIN information_schema.COLUMNS dst ON dst.TABLE_SCHEMA = k.REFERENCED_TABLE_SCHEMA
        AND dst.TABLE_NAME = k.REFERENCED_TABLE_NAME AND dst.COLUMN_NAME = k.REFERENCED_COLUMN_NAME
        AND FIND_IN_SET('select', dst.PRIVILEGES) > 0
      WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_SCHEMA = ?
        AND ((k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ?) OR (k.REFERENCED_TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME = ?))
      ORDER BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION
    `, [settings.database, settings.database, schema, table, schema, table]);
    const relationships = new Map();
    const hidden = new Set();
    for (const { fromColumn, toColumn, readable, ...reference } of rows) {
      const key = JSON.stringify([reference.fromSchema, reference.fromTable, reference.name]);
      if (!readable) hidden.add(key);
      if (!relationships.has(key)) relationships.set(key, { ...reference, fromColumns: [], toColumns: [] });
      const relationship = relationships.get(key);
      relationship.fromColumns.push(fromColumn);
      relationship.toColumns.push(toColumn);
    }
    return [...relationships].filter(([key]) => !hidden.has(key)).map(([, relationship]) => relationship);
  });
}

export { discoverVisualFields, executeVisual, linkedFilterValues } from "./visual.mjs";
