import ExcelJS from "exceljs";
import { checkWorkbookSize, worksheetCsv } from "../../packages/worksheet-csv.mjs";
import { problem, requireRole, transaction } from "./access.mjs";
import { csvEnabled, maxCsvBytes, parseCsv, storeManagedTable } from "./csv-uploads.mjs";
import { fetchSheetsWorkbook, sheetsTestOrigin } from "./google-sheets.mjs";

const params = { type: "object", required: ["collectionId"],
  properties: { collectionId: { type: "integer", minimum: 1, maximum: 2147483647 } } };
const url = "/api/guided/sheets-refresh/:collectionId";

async function replaceRows(client, entry, parsed) {
  await storeManagedTable(client, entry.table_name, parsed, "refresh");
  await client.query("UPDATE sources SET revision = revision + 1 WHERE id = $1", [entry.source_id]);
  const { rows: [status] } = await client.query(`UPDATE guided_sheet_refresh SET refreshed_at = clock_timestamp(), last_error = NULL
    WHERE collection_id = $1 RETURNING refreshed_at AS "refreshedAt"`, [entry.collection_id]);
  return { ...status, rowCount: parsed.data.length };
}

async function workbookCsv(file, origin) {
  checkWorkbookSize(Uint8Array.from(file).buffer);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file);
  const sheet = workbook.getWorksheet(origin.worksheet);
  if (!sheet) throw problem(409, "The worksheet was renamed or removed.");
  return Buffer.from(worksheetCsv(sheet, origin.headerRow), "utf8");
}

export function registerGuidedSheetRefresh(app, db, loadPrivate) {
  const testOrigin = sheetsTestOrigin();
  const statusFields = `origin, refreshed_at AS "refreshedAt", interval_minutes AS "intervalMinutes",
    next_run AS "nextRun", last_attempt AS "lastAttempt", last_error AS "lastError",
    google_refresh_credential IS NOT NULL AS "scheduledAuthorized"`;
  app.get(url, { schema: { params } }, async req => {
    requireRole(req, "admin");
    const { rows: [entry] } = await db.query(`SELECT ${statusFields}
      FROM guided_sheet_refresh WHERE collection_id = $1 AND origin->>'kind' IN ('shared', 'private')`, [req.params.collectionId]);
    return entry ?? null;
  });

  app.post(url + "/schedule", { schema: { params, body: { type: "object", additionalProperties: false,
    required: ["minutes"], properties: { minutes: { type: "integer", nullable: true, minimum: 5, maximum: 10080 } },
  } } }, async req => {
    requireRole(req, "admin");
    if (!csvEnabled) throw problem(503, "Upload storage is not configured.");
    const { minutes } = req.body;
    const { rows: [entry] } = await db.query(`UPDATE guided_sheet_refresh
      SET interval_minutes = $2, next_run = CASE WHEN $2::integer IS NULL THEN NULL ELSE now() + $2 * interval '1 minute' END,
        google_refresh_credential = CASE WHEN $2::integer IS NULL THEN NULL ELSE google_refresh_credential END,
        last_error = NULL
      WHERE collection_id = $1 AND origin->>'kind' IN ('shared', 'private') AND ($2::integer IS NULL OR origin->>'kind' = 'shared' OR google_refresh_credential IS NOT NULL)
      RETURNING ${statusFields}`, [req.params.collectionId, minutes]);
    if (!entry) throw problem(409, "Authorize automatic refresh for this Google Sheets dashboard first.");
    return entry;
  });

  const fileUrl = "/api/guided/file-replacement/:collectionId";
  app.get(fileUrl, { schema: { params } }, async req => {
    requireRole(req, "admin");
    const { rows: [entry] } = await db.query(`SELECT refreshed_at AS "refreshedAt" FROM guided_sheet_refresh
      WHERE collection_id = $1 AND origin->>'kind' = 'file'`, [req.params.collectionId]);
    return entry ?? null;
  });

  function replacement(fileOnly) {
    return async req => {
      requireRole(req, "admin");
      if (!csvEnabled) throw problem(503, "Upload storage is not configured.");
      const parsed = parseCsv(req.body);
      return transaction(db, async client => {
        const { rows: [entry] } = await client.query(`SELECT collection_id, source_id, table_name FROM guided_sheet_refresh
          WHERE collection_id = $1 AND ((origin->>'kind' = 'file') = $2) FOR UPDATE`, [req.params.collectionId, fileOnly]);
        if (!entry) throw problem(404, fileOnly ? "This dashboard has no saved file source." : "This dashboard has no saved Google Sheets connection.");
        return replaceRows(client, entry, parsed);
      });
    };
  }
  app.post(url, { schema: { params }, bodyLimit: maxCsvBytes }, replacement(false));
  app.post(fileUrl, { schema: { params }, bodyLimit: maxCsvBytes }, replacement(true));

  if (!csvEnabled) return;
  async function tick() {
    return transaction(db, async client => {
      const { rows: [entry] } = await client.query(`SELECT * FROM guided_sheet_refresh
        WHERE interval_minutes IS NOT NULL AND next_run <= now()
        ORDER BY next_run, collection_id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!entry) return false;
      await client.query("SAVEPOINT sheet_refresh");
      let errorText = null;
      try {
        const file = entry.origin.kind === "private" ? await loadPrivate(entry)
          : await fetchSheetsWorkbook(entry.origin.locator, { testOrigin });
        const parsed = parseCsv(await workbookCsv(file, entry.origin));
        await replaceRows(client, entry, parsed);
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT sheet_refresh");
        errorText = error.statusCode ? error.message : "Could not refresh the worksheet. Previous data is still available.";
      }
      await client.query(`UPDATE guided_sheet_refresh SET last_attempt = clock_timestamp(), last_error = $2,
        next_run = clock_timestamp() + interval_minutes * interval '1 minute' WHERE collection_id = $1`,
      [entry.collection_id, errorText]);
      return true;
    });
  }
  if (app.scheduledWorkers) {
    app.scheduledWorkers.push(tick);
    return;
  }

  let timer;
  let running;
  let closed = false;
  function schedule(delay) {
    timer = setTimeout(() => {
      running = tick().catch(() => false).then(work => { if (!closed) schedule(work ? 100 : 5000); });
    }, delay);
    timer.unref();
  }
  app.addHook("onReady", async () => schedule(0));
  app.addHook("preClose", async () => { closed = true; clearTimeout(timer); await running; });
}
