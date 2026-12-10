const maxRows = 50001;
const maxColumns = 100;
const maxExpandedBytes = 32 * 1024 * 1024;

// Check central-directory sizes before ExcelJS opens the worksheet XML.
export function checkWorkbookSize(buffer) {
  const view = new DataView(buffer);
  let footer = view.byteLength - 22;
  const endSearch = Math.max(0, footer - 65535);
  while (footer >= endSearch && !(view.getUint32(footer, true) === 0x06054b50 &&
    footer + 22 + view.getUint16(footer + 20, true) === view.byteLength)) footer--;
  if (footer < endSearch) throw Error("This file is not a readable Excel workbook.");
  const entries = view.getUint16(footer + 10, true);
  let offset = view.getUint32(footer + 16, true);
  let expanded = 0;
  if (entries > 256) throw Error("The workbook contains too many parts.");
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > footer || view.getUint32(offset, true) !== 0x02014b50) throw Error("Invalid workbook archive.");
    expanded += view.getUint32(offset + 24, true);
    if (expanded > maxExpandedBytes) throw Error("The expanded workbook exceeds 32 MiB.");
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
}

function cellText(value) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("formula" in value || "sharedFormula" in value) return cellText(value.result);
  if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join("");
  return typeof value.text === "string" ? value.text : "";
}

export function worksheetCsv(sheet, header) {
  if (!sheet || !Number.isInteger(header) || header < 1 || header >= sheet.rowCount) throw Error("Choose a header row above at least one data row.");
  if (sheet.columnCount > maxColumns || sheet.rowCount - header + 1 > maxRows) {
    throw Error("Choose a worksheet with up to 100 columns and 50,000 data rows.");
  }
  const rows = [];
  for (let index = header; index <= sheet.rowCount; index++) {
    const row = sheet.getRow(index);
    const values = Array.from({ length: sheet.columnCount }, (_, col) => cellText(row.getCell(col + 1).value));
    if (index === header || values.some(Boolean)) rows.push(values.map(value => '"' + value.replaceAll('"', '""') + '"').join(","));
  }
  const csv = rows.join("\n");
  if (new Blob([csv]).size > 5 * 1024 * 1024) throw Error("The converted worksheet exceeds 5 MiB.");
  return csv;
}
