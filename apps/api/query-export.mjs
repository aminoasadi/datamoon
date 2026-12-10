import writeXlsxFile from "write-excel-file/node";
import { problem } from "./access.mjs";

export const exportRowLimit = 10_000;
export const exportFormat = { type: "string", enum: ["csv", "xlsx"] };
const mediaTypes = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function scalar(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "string" || typeof value === "boolean") return value;
  return JSON.stringify(value);
}

function csvCell(value) {
  let text = String(value ?? "");
  // Preserve ordinary numbers, but prevent spreadsheet applications from treating text as a formula.
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  if (typeof value === "string" && (/^[\t\r\n]/.test(text) ||
      (/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(text) && !numeric.test(text)))) {
    text = "'" + text;
  }
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function excelCell(value) {
  if (typeof value === "number" && Number(value.toPrecision(15)) !== value) return String(value);
  if (typeof value === "string" && (value.length > 32767 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value))) {
    throw problem(422, "A value exceeds Excel’s cell limits. Download as CSV to preserve it.");
  }
  return value;
}

export async function encodeExport(result, format) {
  const values = [result.columns, ...result.rows.map(row => result.columns.map(column => scalar(row[column])))];
  if (format === "csv") return Buffer.from("\uFEFF" + values.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n");
  if (result.columns.length > 16384) throw problem(422, "This result has too many columns for Excel. Download as CSV.");
  const workbook = writeXlsxFile(values.map(row => row.map(excelCell)), { sheet: "Results" });
  return workbook.toBuffer();
}

export async function sendExport(reply, result, format, name) {
  const filename = (name ?? "query-results").replace(/[<>:"/\\|?*\p{C}]/gu, "_").trim().slice(0, 100) || "query-results";
  const payload = await encodeExport(result, format);
  const encoded = encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g,
    char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return reply.type(mediaTypes[format]).header("cache-control", "no-store")
    .header("content-disposition", `attachment; filename="datamoon-results.${format}"; filename*=UTF-8''${encoded}.${format}`)
    .header("x-datamoon-truncated", String(result.truncated))
    .send(payload);
}
