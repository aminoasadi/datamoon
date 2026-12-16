import { randomUUID } from "node:crypto";
import { parse } from "csv-parse/sync";
import pg from "pg";
import { problem, requireRole } from "./access.mjs";
import { hostedUploadsEnabled, hostedUploadStorage } from "./hosted-upload-storage.mjs";

export const maxCsvBytes = 5 * 1024 * 1024;
const maxRows = 50000;
const maxColumns = 100;
const hosted = hostedUploadsEnabled ? hostedUploadStorage() : null;
export const csvWriterUrl = process.env.DATAMOON_CSV_WRITER_URL || hosted?.writer.href;
export const csvReaderUrl = process.env.DATAMOON_CSV_READER_URL || hosted?.reader.href;
export const csvEnabled = Boolean(csvWriterUrl && csvReaderUrl);
const identifier = name => '"' + name.replaceAll('"', '""') + '"';

const matches = {
  boolean: value => /^(true|false)$/i.test(value),
  date: value => /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value).toJSON()?.slice(0, 10) === value,
  numeric: value => /^-?(?:0|[1-9]\d{0,37})(?:\.\d{1,38})?$/.test(value),
};

export function parseCsv(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw problem(400, "Choose a non-empty CSV file.");
  if (buffer.length > maxCsvBytes) throw problem(413, "CSV files can be up to 5 MiB.");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw problem(400, "Save the CSV using UTF-8 encoding.");
  }
  if (text.includes("\0")) throw problem(400, "The CSV contains a null character.");

  let seen = 0;
  let records;
  try {
    records = parse(text, {
      bom: true, skip_empty_lines: true, max_record_size: maxCsvBytes,
      on_record(record) {
        if (record.length > maxColumns) throw problem(400, `The CSV can have up to ${maxColumns} columns.`);
        if (++seen > maxRows + 1) throw problem(400, `The CSV can have up to ${maxRows.toLocaleString("en-US")} data rows.`);
        return record;
      },
    });
  } catch (error) {
    if (error.statusCode) throw error;
    const line = error.lines ? ` near line ${error.lines}` : "";
    throw problem(400, `The CSV has malformed quotes or inconsistent columns${line}.`);
  }
  const [header, ...data] = records;
  if (!header || !data.length) throw problem(400, "The CSV needs a header and at least one data row.");
  const names = header.map(name => name.trim());
  if (names.some(name => !name || Buffer.byteLength(name) > 63 || ["__proto__", "constructor"].includes(name))) {
    throw problem(400, "Use non-empty column names of up to 63 UTF-8 bytes. Avoid reserved JavaScript names.");
  }
  if (new Set(names).size !== names.length) throw problem(400, "Column names must be unique.");
  const columns = names.map((name, index) => {
    const values = data.map(row => row[index]).filter(value => value !== "");
    const type = values.length ? Object.keys(matches).find(type => values.every(matches[type])) : null;
    return { name, type: type ?? "text" };
  });
  return { columns, data };
}

async function importTable(client, name, parsed, readerName, replace = false, privateUpload = false) {
  const table = `uploads.${identifier(name)}`;
  await client.query("BEGIN");
  try {
    let { columns, data } = parsed;
    const incremental = typeof replace === "object" && replace !== null;
    let conflict = "";
    if (incremental) {
      const key = identifier(replace.key);
      const watermark = identifier(replace.watermark);
      const definition = columns.map(column => `${identifier(column.name)} ${column.type}`).join(", ");
      await client.query(`CREATE TABLE IF NOT EXISTS ${table} (${definition},
        PRIMARY KEY (${key}), CHECK (${watermark} IS NOT NULL))`);
      const assignments = columns.filter(column => column.name !== replace.key)
        .map(column => `${identifier(column.name)} = EXCLUDED.${identifier(column.name)}`).join(", ");
      conflict = ` ON CONFLICT (${key}) DO UPDATE SET ${assignments}
        WHERE EXCLUDED.${watermark} >= destination.${watermark}`;
    }
    if (replace === "refresh") {
      await client.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
      const { rows: existing } = await client.query(`SELECT column_name AS name, data_type AS type
        FROM information_schema.columns WHERE table_schema = 'uploads' AND table_name = $1 ORDER BY ordinal_position`, [name]);
      const index = new Map(columns.map((column, position) => [column.name, position]));
      if (existing.length !== columns.length || existing.some(column => !index.has(column.name))) {
        throw problem(409, "Data columns changed. Restore the original headers or import a new dashboard.");
      }
      data = data.map(row => existing.map(column => {
        const value = row[index.get(column.name)];
        if (column.type !== "text" && (!matches[column.type] || (value !== "" && !matches[column.type](value)))) {
          throw problem(409, `Column "${column.name}" contains values incompatible with the existing dashboard.`);
        }
        return value;
      }));
      columns = existing;
      await client.query(`DELETE FROM ${table}`);
    } else if (!incremental) {
      if (replace) await client.query(`DROP TABLE IF EXISTS ${table}`);
      const definition = columns.map(column => `${identifier(column.name)} ${column.type}`).join(", ");
      await client.query(`CREATE TABLE ${table} (${definition})`);
    }
    const definition = columns.map(column => `${identifier(column.name)} ${column.type}`).join(", ");
    const names = columns.map(column => identifier(column.name)).join(", ");
    for (let offset = 0; offset < data.length; offset += 500) {
      const rows = data.slice(offset, offset + 500).map(row =>
        Object.fromEntries(columns.map((column, index) => [column.name, !incremental && replace !== true && row[index] === "" ? null : row[index]])));
      await client.query(`INSERT INTO ${table} AS destination (${names}) SELECT * FROM jsonb_to_recordset($1::jsonb) AS csv(${definition})${conflict}`,
        [JSON.stringify(rows)]);
    }
    if (privateUpload) {
      // Existing deployments may grant the shared reader SELECT through default privileges.
      await client.query(`REVOKE ALL ON ${table} FROM PUBLIC, ${identifier(readerName)}`);
      const { rows: [access] } = await client.query(
        "SELECT has_table_privilege($1, $2, 'SELECT') AS readable", [readerName, table]);
      if (access.readable) throw problem(503, "The shared CSV reader must have no privileges on private tables.");
    } else if (replace !== "refresh") await client.query(`GRANT SELECT ON ${table} TO ${identifier(readerName)}`);
    const count = incremental ? (await client.query(`SELECT count(*)::int AS count FROM ${table}`)).rows[0].count : data.length;
    await client.query("COMMIT");
    return count;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "42P07" || error.code === "23505") throw problem(409, "An imported table with this name already exists.");
    if (error.code === "42701") throw problem(400, "A column name is reserved by PostgreSQL. Rename it in the CSV header.");
    throw error;
  }
}

export function snapshotTable(result, previousColumns) {
  const { columns: names, rows } = result;
  if (result.truncated) throw problem(422, "The transform exceeds the snapshot size limit.");
  if (!names.length || names.length > maxColumns || new Set(names).size !== names.length ||
      names.some(name => !name || Buffer.byteLength(name) > 63 || ["__proto__", "constructor"].includes(name))) {
    throw problem(400, "Use up to 100 unique output columns with names no longer than 63 UTF-8 bytes.");
  }
  const data = rows.map(row => names.map(name => {
    const value = row[name];
    return value == null ? null : typeof value === "object" ? JSON.stringify(value) : String(value);
  }));
  const sameColumns = previousColumns?.length === names.length && names.every((name, index) => previousColumns[index].name === name);
  const columns = sameColumns ? previousColumns : names.map((name, index) => {
    const values = data.map(row => row[index]).filter(value => value !== null);
    const type = values.length && Object.keys(matches).find(type => values.every(matches[type]));
    return { name, type: type || "text" };
  });
  return { columns, data };
}

export async function readIncrementalState(table, watermark) {
  const reader = new pg.Client({ connectionString: csvReaderUrl, connectionTimeoutMillis: 4000, statement_timeout: 15000 });
  try {
    await reader.connect();
    const { rows: columns } = await reader.query(`SELECT column_name AS name, data_type AS type FROM information_schema.columns
      WHERE table_schema = 'uploads' AND table_name = $1 ORDER BY ordinal_position`, [table]);
    if (!columns.length) return { columns: null, cursor: null };
    const { rows: [row] } = await reader.query(`SELECT max(${identifier(watermark)})::text AS cursor FROM uploads.${identifier(table)}`);
    return { columns, cursor: row.cursor };
  } finally { await reader.end(); }
}

export async function storeManagedTable(db, table, parsed, replace = false, privateUpload = false) {
  const writer = new pg.Client({ connectionString: csvWriterUrl, connectionTimeoutMillis: 4000, statement_timeout: 15000 });

  try {
    await writer.connect();
    const reader = new URL(csvReaderUrl);
    const writerConfig = new URL(csvWriterUrl);
    const readerName = decodeURIComponent(reader.username);
    const [{ rows: [workspace] }, { rows: [target] }] = await Promise.all([
      db.query("SELECT current_database() AS name"),
      writer.query(`SELECT current_database() AS name, EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = $1 AND rolname <> current_user AND rolcanlogin
          AND NOT rolsuper AND NOT rolcreaterole AND NOT pg_has_role(rolname, current_user, 'MEMBER')
          AND has_schema_privilege(rolname, 'uploads', 'USAGE')
          AND NOT has_schema_privilege(rolname, 'uploads', 'CREATE')
      ) AS reader`, [readerName]),
    ]);
    if (workspace.name === target.name || writerConfig.hostname !== reader.hostname ||
        (writerConfig.port || "5432") !== (reader.port || "5432") ||
        target.name !== decodeURIComponent(reader.pathname.slice(1)) || !target.reader) {
      throw problem(503, "CSV needs a dedicated database and a separate read-only login.");
    }
    if (replace === "refresh") {
      await importTable(writer, table, parsed, readerName, replace);
      return;
    }
    const { rows } = await db.query(`
      INSERT INTO sources(name, settings) VALUES ('CSV uploads', '{"engine":"postgres","managed":"csv"}')
      ON CONFLICT ((settings->>'managed')) WHERE settings->>'managed' = 'csv'
      DO UPDATE SET settings = sources.settings RETURNING id`);
    const rowCount = await importTable(writer, table, parsed, readerName, replace, privateUpload);
    return typeof replace === "object" ? { sourceId: rows[0].id, rowCount } : rows[0].id;
  } finally {
    await writer.end();
  }
}

export function registerCsvUploads(app, db, syncMetadata) {
  app.addContentTypeParser("text/csv", { parseAs: "buffer", bodyLimit: maxCsvBytes },
    (_request, body, done) => done(null, body));
  app.post("/api/guided/files", { bodyLimit: maxCsvBytes, schema: {
    querystring: { type: "object", additionalProperties: false,
      properties: { textColumn: { type: "array", maxItems: 100, items: { type: "string", maxLength: 63 }, default: [] } } },
  } }, async req => {
    requireFileUpload(req);
    if (!csvEnabled) throw problem(503, "CSV storage is not configured.");
    const parsed = parseUpload(req);
    const table = `guided_private_${randomUUID().replaceAll("-", "")}`;
    const sourceId = await storeManagedTable(db, table, parsed, false, true);
    await db.query("INSERT INTO private_uploads(table_name, owner_id, source_id) VALUES ($1,$2,$3)",
      [table, req.user.id, sourceId]);
    return { sourceId, schema: "uploads", table };
  });
  app.post("/api/csv/import", {
    bodyLimit: maxCsvBytes,
    preHandler: async req => { requireRole(req, "admin"); },
    schema: {
      querystring: { type: "object", required: ["table"], additionalProperties: false,
        properties: { table: { type: "string", pattern: "^[a-z][a-z0-9_]{0,62}$" },
          textColumn: { type: "array", maxItems: 100, items: { type: "string", maxLength: 63 }, default: [] } } },
    },
  }, async req => {
    if (!csvEnabled) throw problem(503, "CSV storage is not configured.");
    const parsed = parseUpload(req);
    const table = req.query.table;
    if (table.startsWith("dm_snapshot_") || table.startsWith("guided_private_")) {
      throw problem(400, "This prefix is reserved for managed tables.");
    }
    const sourceId = await storeManagedTable(db, table, parsed);
    await db.query("UPDATE sources SET metadata_next_sync = now() WHERE id = $1", [sourceId]);
    const status = await syncMetadata(sourceId);
    return { sourceId, schema: "uploads", table, rowCount: parsed.data.length, columnCount: parsed.columns.length,
      catalogPending: status === null || status.syncFailed };
  });
}


export function requireFileUpload(req) {
  if (req.user.role !== "admin" && !req.user.canUploadFiles) throw problem(403, "File upload permission is required.");
}

function parseUpload(req) {
  const parsed = parseCsv(req.body);
  const textColumns = new Set(req.query.textColumn);
  if ([...textColumns].some(name => !parsed.columns.some(column => column.name === name))) {
    throw problem(400, "Choose text columns present in the file.");
  }
  parsed.columns = parsed.columns.map(column => textColumns.has(column.name) ? { ...column, type: "text" } : column);
  return parsed;
}
