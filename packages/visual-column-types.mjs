export function mysqlVisualType(type) {
  if (["tinyint", "smallint", "mediumint", "int", "integer", "year"].includes(type)) return "int4";
  if (type === "bigint") return "int8";
  if (["decimal", "numeric"].includes(type)) return "numeric";
  if (["float", "double", "real"].includes(type)) return "float8";
  if (["datetime", "timestamp"].includes(type)) return "timestamp";
  if (["char", "varchar", "enum", "set"].includes(type) || type.endsWith("text")) return "text";
  return type;
}

export function clickhouseVisualType(type) {
  const base = type.replace(/^(?:Nullable|LowCardinality)\(/, "");
  if (base !== type) return clickhouseVisualType(base.slice(0, -1));
  if (/^U?Int\d+$/.test(type)) return "int8";
  if (/^Decimal/.test(type)) return "numeric";
  if (/^(?:BFloat|Float)/.test(type)) return "float8";
  if (/^DateTime/.test(type)) return "timestamp";
  if (/^Date(?:32)?$/.test(type)) return "date";
  if (/^(?:String|FixedString|Enum)/.test(type)) return "text";
  if (type === "Bool") return "bool";
  if (type === "UUID") return "uuid";
  return type;
}
