import { prepareSqlParameters } from "./sql-parameters.mjs";
import { sheetsExportUrl } from "./google-sheets.mjs";
import { discoverColumns, execute, executeBound } from "@datamoon/postgres";
import { problem, transaction } from "./access.mjs";
import { csvWriterUrl, maxCsvBytes, parseCsv, requireFileUpload } from "./csv-uploads.mjs";

const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const uiMode = { type: "string", enum: ["simple", "advanced"] };
const field = { type: "string", maxLength: 250, default: "" };
const quote = name => '"' + name.replaceAll('"', '""') + '"';
const numeric = new Set(["int2", "int4", "int8", "float4", "float8", "numeric"]);
const dates = new Set(["date", "timestamp", "timestamptz"]);

const privateSettings = () => ({ connectionString: csvWriterUrl });

export function runPrivateCard({ sql, parameters }, start, end, category, rowLimit) {
  if (!csvWriterUrl) throw problem(503, "CSV storage is not configured.");
  if (start && end && start > end) throw problem(400, "Start date must be on or before end date.");
  const prepared = prepareSqlParameters(sql, parameters, { start, end, category }, "postgres");
  return prepared ? executeBound(privateSettings(), prepared, rowLimit)
    : execute(privateSettings(), sql, [start, end, category], rowLimit);
}

export function registerGuidedAnalysis(app, db, post, { sourceSettings, run }) {
  app.get("/api/ui-mode", async req => {
    const { rows: [entry] } = await db.query("SELECT workspace_mode AS mode FROM users WHERE id = $1", [req.user.id]);
    return entry;
  });

  post("/api/ui-mode", { mode: uiMode }, async req => {
    await db.query("UPDATE users SET workspace_mode = $1 WHERE id = $2", [req.body.mode, req.user.id]);
    return { mode: req.body.mode };
  });

  app.post("/api/guided/file-preview", { bodyLimit: maxCsvBytes }, async req => {
    requireFileUpload(req);
    if (!Buffer.isBuffer(req.body)) throw problem(415, "Upload a CSV or convert a worksheet to CSV.");
    const parsed = parseCsv(req.body);
    return { columns: parsed.columns, rows: parsed.data.slice(0, 8), total: parsed.data.length };
  });

  post("/api/guided/analysis", {
    sourceId: id, table: { type: "string", pattern: "^[a-z][a-z0-9_]{0,62}$" },
    name: { type: "string", minLength: 1, maxLength: 120 }, date: field, category: field, amount: field,
    calculation: { type: "string", enum: ["count", "sum", "avg"] },
    grain: { type: "string", enum: ["week", "month", "year"], default: "month" },
    cards: { type: "array", minItems: 1, maxItems: 4, uniqueItems: true, items: { enum: ["total", "trend", "comparison", "table"] } },
    preview: { type: "boolean" },
    sheetOrigin: { type: "object", nullable: true, default: null, additionalProperties: false, required: ["kind", "locator", "worksheet", "headerRow"],
      properties: {
        kind: { enum: ["shared", "private"] }, locator: { type: "string", minLength: 1, maxLength: 2000 },
        worksheet: { type: "string", minLength: 1, maxLength: 100 },
        headerRow: { type: "integer", minimum: 1, maximum: 1000000 },
      },
    },
  }, async req => {
    requireFileUpload(req);
    const { sourceId, table, name, date, category, amount, calculation, grain, cards, preview } = req.body;
    const sheetOrigin = req.body.sheetOrigin;
    if (sheetOrigin?.kind === "shared") sheetOrigin.locator = sheetsExportUrl(sheetOrigin.locator).href;
    if (sheetOrigin?.kind === "private" && !/^[A-Za-z0-9_-]{1,200}$/.test(sheetOrigin.locator)) {
      throw problem(400, "Choose a valid private spreadsheet.");
    }
    const label = name.trim();
    if (!label) throw problem(400, "Enter a dashboard name.");
    const { rowCount } = await db.query("SELECT 1 FROM sources WHERE id = $1 AND settings->>'managed' = 'csv'", [sourceId]);
    if (!rowCount || !table.startsWith("guided_")) throw problem(404, "Choose a file imported in Simple mode.");
    const privateUpload = table.startsWith("guided_private_");
    if (privateUpload) {
      const { rowCount } = await db.query(`SELECT 1 FROM private_uploads
        WHERE table_name = $1 AND source_id = $2 AND owner_id = $3 AND collection_id IS NULL`,
      [table, sourceId, req.user.id]);
      if (!rowCount) throw problem(404, "Choose a file you uploaded for this dashboard.");
      if (sheetOrigin) throw problem(400, "Private uploads support files only.");
      if (!csvWriterUrl) throw problem(503, "CSV storage is not configured.");
    } else if (req.user.role !== "admin") {
      throw problem(404, "Choose a file you uploaded for this dashboard.");
    }
    const columns = await discoverColumns(privateUpload ? privateSettings() : await sourceSettings(sourceId), "uploads", table);
    if (!columns.length) throw problem(404, "Imported table not found.");
    const fields = new Map(columns.map(item => [item.name, item.type]));
    if ((date && !dates.has(fields.get(date))) || (category && fields.get(category) !== "text") ||
        (calculation !== "count" && !numeric.has(fields.get(amount)))) throw problem(400, "Choose compatible date, category, and number columns.");
    if ((cards.includes("trend") && !date) || (cards.includes("comparison") && !category)) {
      throw problem(400, "Choose a date column for trends and a category column for comparisons.");
    }
    const parameters = [];
    const conditions = [];
    if (date) {
      for (const [key, operator] of [["start", ">="], ["end", "<="]]) {
        parameters.push({ name: key, type: "date", binding: key, defaultValue: null });
        conditions.push(`({{${key}}} IS NULL OR ${quote(date)}::date ${operator} {{${key}}})`);
      }
    }
    if (category) {
      parameters.push({ name: "category", type: "text", binding: "category", defaultValue: null });
      conditions.push(`({{category}} IS NULL OR ${quote(category)} = {{category}})`);
    }
    const from = ` FROM uploads.${quote(table)}${conditions.length ? " WHERE " + conditions.join(" AND ") : ""}`;
    const aggregate = calculation === "count" ? "COUNT(*)" : `${calculation.toUpperCase()}(${quote(amount)})`;
    const valueName = calculation === "count" ? "Row count" : `${calculation === "sum" ? "Total" : "Average"} ${amount}`;
    const groups = { trend: `date_trunc('${grain}', ${quote(date)})`, comparison: quote(category) };
    const planned = cards.map(kind => kind === "table"
      ? { name: "Data table", sql: `SELECT ${columns.map(item => quote(item.name)).join(", ")}${from}`,
          x: columns[0].name, y: columns[0].name, chartType: "table", parameters }
      : { name: kind === "trend" ? `${valueName} over time` : kind === "comparison" ? `${valueName} by ${category}` : valueName,
          sql: `SELECT ${groups[kind] ? groups[kind] + " AS dimension, " : ""}${aggregate} AS value${from}${groups[kind] ? " GROUP BY 1 ORDER BY 1" : ""}`,
          x: groups[kind] ? "dimension" : "value", y: "value", chartType: kind === "trend" ? "line" : kind === "comparison" ? "bar" : "kpi", parameters });
    if (preview) {
      const results = [];
      for (const { sql, ...card } of planned) {
        const result = privateUpload ? await runPrivateCard({ sql, parameters }, null, null, null, 20)
          : await run(req.user, sourceId, { sql, parameters }, null, null, null, undefined, 20);
        results.push({ name: card.name, chartType: card.chartType, x: card.x, y: card.y, result });
      }
      return { cards: results };
    }
    try {
      return await transaction(db, async client => {
        const { rows: [collection] } = await client.query("INSERT INTO collections(name) VALUES ($1) RETURNING id", [label]);
        if (privateUpload) {
          const { rowCount } = await client.query(`UPDATE private_uploads SET collection_id = $4
            WHERE table_name = $1 AND source_id = $2 AND owner_id = $3 AND collection_id IS NULL`,
          [table, sourceId, req.user.id, collection.id]);
          if (!rowCount) throw problem(409, "This file already has a dashboard.");
        }
        for (const [index, card] of planned.entries()) {
          const { rows: [question] } = await client.query(`INSERT INTO questions(collection_id, source_id, name, sql, x, y, chart_type, sql_parameters, on_dashboard, card_position)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9) RETURNING id`,
          [collection.id, sourceId, card.name, privateUpload ? null : card.sql, card.x, card.y, card.chartType, JSON.stringify(parameters), index + 1]);
          if (privateUpload) await client.query(`INSERT INTO private_upload_cards(question_id, table_name, sql, parameters)
            VALUES ($1,$2,$3,$4)`, [question.id, table, card.sql, JSON.stringify(parameters)]);
        }
        if (!privateUpload) await client.query(`INSERT INTO guided_sheet_refresh(collection_id, source_id, table_name, origin)
          VALUES ($1, $2, $3, $4)`, [collection.id, sourceId, table, sheetOrigin ?? { kind: "file" }]);
        return { collectionId: collection.id };
      });
    } catch (error) {
      if (error.code === "23505") throw problem(409, "A dashboard with that name already exists. Choose another name.");
      throw error;
    }
  });
}
