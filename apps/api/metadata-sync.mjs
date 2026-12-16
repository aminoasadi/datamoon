import { recordJob } from "./jobs.mjs";
import { connectorFor } from "./connectors.mjs";
import { problem, transaction } from "./access.mjs";

const configured = Number(process.env.DATAMOON_METADATA_SYNC_SECONDS ?? 900);
const interval = Number.isSafeInteger(configured) && configured >= 5 && configured <= 86400 ? configured : 900;

export const metadataSchedule = interval;
export const metadataSummary = `metadata_version AS "catalogVersion", metadata_tables AS "tableCount",
  metadata_columns AS "columnCount", metadata_last_attempt AS "lastSyncAttempt",
  metadata_last_success AS "lastSyncSuccess", metadata_last_change AS "lastCatalogChange",
  metadata_failed AS "syncFailed", metadata_next_sync AS "nextSync"`;

export async function collectCatalog(settings) {
  const rows = await connectorFor(settings).scanCatalog(settings);
  if (rows.length > 100000) throw problem(400, "The source catalog exceeds 100,000 metadata entries.");
  const tables = new Map();
  let columnCount = 0;
  for (const { schema, name, tableType, columnName, type, definition } of rows) {
    const key = JSON.stringify([schema, name]);
    if (!tables.has(key)) tables.set(key, { schema, name, tableType, columns: [] });
    if (columnName !== null) {
      tables.get(key).columns.push({ name: columnName, type, definition });
      columnCount++;
    }
  }
  return { catalog: [...tables.values()], tableCount: tables.size, columnCount };
}

export const tableNames = catalog => catalog.map(({ schema, name }) => ({ schema, name }));

export async function storeCatalog(client, id, { catalog, tableCount, columnCount }) {
  const { rows } = await client.query(`UPDATE sources SET
    metadata_version = metadata_version + (metadata_catalog IS DISTINCT FROM $2::jsonb)::integer,
    metadata_last_change = CASE WHEN metadata_catalog IS DISTINCT FROM $2::jsonb THEN now() ELSE metadata_last_change END,
    metadata_catalog = $2::jsonb, metadata_tables = $3, metadata_columns = $4,
    metadata_last_attempt = now(), metadata_last_success = now(), metadata_failed = false,
    metadata_next_sync = now() + $5 * interval '1 second'
    WHERE id = $1 RETURNING ${metadataSummary}`,
  [id, JSON.stringify(catalog), tableCount, columnCount, interval]);
  return rows[0];
}

export function registerMetadataSync(app, db, credentials) {
  // The row lock coordinates the scheduled worker, manual syncs, and edits across app processes.
  async function sync(id) {
    const manual = id !== undefined;
    return transaction(db, async client => {
      const { rows: [source] } = await client.query(`SELECT id, name, settings, metadata_version FROM sources
        WHERE ${manual ? "id = $1" :
          "metadata_next_sync <= now() OR metadata_last_attempt + $1 * interval '1 second' <= now()"}
        ORDER BY metadata_next_sync, id LIMIT 1 FOR UPDATE SKIP LOCKED`, manual ? [id] : [interval]);
      if (!source) return null;
      const startedAt = new Date();
      const job = { kind: "metadata", id: source.id, label: source.name, manual, startedAt };
      let result;
      try {
        result = await collectCatalog(credentials(source));
      } catch {
        const { rows: [status] } = await client.query(`UPDATE sources SET metadata_last_attempt = now(),
          metadata_failed = true, metadata_next_sync = now() + $2 * interval '1 second'
          WHERE id = $1 RETURNING ${metadataSummary}`, [source.id, interval]);
        await recordJob(client, { ...job, status: "Failed" });
        return { ...status, changed: false };
      }
      const status = await storeCatalog(client, source.id, result);
      const changed = status.catalogVersion !== source.metadata_version;
      await recordJob(client, { ...job, status: changed ? "Catalog changed" : "No changes" });
      return { ...status, changed };
    });
  }

  if (app.scheduledWorkers) {
    app.scheduledWorkers.push(() => sync());
    return sync;
  }

  let stopped = false;
  let timer;
  let pending;
  function schedule(delay) {
    timer = setTimeout(() => {
      pending = sync().then(result => Math.min(result ? 100 : interval * 1000, 30000))
        .catch(() => 30000)
        .then(delay => { if (!stopped) schedule(delay); });
    }, delay);
    timer.unref();
  }
  app.addHook("onReady", async () => { schedule(0); });
  app.addHook("preClose", async () => {
    stopped = true;
    clearTimeout(timer);
    await pending;
  });
  return sync;
}
