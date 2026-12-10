const maxRows = 50_000;
const maxColumns = 100;
const maxBytes = 5 * 1024 * 1024;
const csvCell = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';

export function jsonToCsv(text) {
  let records;
  try {
    records = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("Choose a valid JSON file.");
  }

  if (!Array.isArray(records) || !records.length || records.length > maxRows) {
    throw Error("Use an array of 1 to 50,000 records.");
  }

  const columns = new Set();
  for (const [index, record] of records.entries()) {
    if (record === null || typeof record !== "object" || Array.isArray(record)) {
      throw Error(`Record ${index + 1} must be a JSON object.`);
    }
    for (const [column, value] of Object.entries(record)) {
      if (value !== null && (typeof value === "object" || (typeof value === "number" && !Number.isFinite(value)))) {
        throw Error(`Record ${index + 1}, column "${column}" must contain a text, number, boolean, or null value.`);
      }
      columns.add(column);
      if (columns.size > maxColumns) throw Error("Use a JSON file with up to 100 columns.");
    }
  }
  if (!columns.size) throw Error("The JSON file has no columns.");

  const names = [...columns];
  const encoder = new TextEncoder();
  const lines = [names.map(csvCell).join(",")];
  let bytes = encoder.encode(lines[0]).length;
  for (const record of records) {
    const line = names.map(name => csvCell(Object.hasOwn(record, name) ? record[name] : null)).join(",");
    bytes += 1 + encoder.encode(line).length;
    if (bytes > maxBytes) throw Error("The converted JSON exceeds the 5 MiB upload limit.");
    lines.push(line);
  }
  return lines.join("\n");
}
