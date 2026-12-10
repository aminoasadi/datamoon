export const numeric = new Set(["int2", "int4", "int8", "float4", "float8", "numeric"]);
export const temporal = new Set(["date", "timestamp", "timestamptz"]);
export const categoryColumns = new Set(["text", "varchar", "bpchar"]);
export const filterable = new Set([...numeric, ...temporal, "text", "varchar", "bpchar", "bool", "uuid"]);
export const aggregations = [["count", "Count rows"], ["sum", "Sum"], ["avg", "Average"]];
export const operators = [["eq", "Equals"], ["neq", "Does not equal"], ["gt", "Greater than"],
  ["gte", "At least"], ["lt", "Less than"], ["lte", "At most"]];
export const grains = [["none", "Exact value"], ["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"]];
export const sortOptions = [["group_asc", "Group ascending"], ["value_desc", "Highest value first"]];
