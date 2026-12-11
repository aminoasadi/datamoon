export const simpleChartNumericTypes = new Set([
  "int2", "int4", "int8", "float4", "float8", "numeric",
  "tinyint", "smallint", "mediumint", "int", "integer", "bigint", "float", "double", "decimal", "real",
]);

export const simpleChartCategoryTypes = new Set([
  ...simpleChartNumericTypes, "text", "varchar", "bpchar", "char", "tinytext", "mediumtext", "longtext",
  "date", "timestamp", "timestamptz", "datetime", "bool", "boolean", "uuid", "enum", "year",
]);
