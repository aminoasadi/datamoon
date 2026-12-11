import { problem } from "./access.mjs";
import { mysqlDialect, namePattern, sqlReferences } from "./sql-references.mjs";

const casts = { text: "text", number: "numeric", date: "date", boolean: "boolean" };
const mysqlCasts = { text: null, number: "DECIMAL(65,30)", date: "DATE", boolean: "SIGNED" };
const clickhouseCasts = { text: "String", number: "Decimal(76, 24)", date: "Date32", boolean: "Bool" };
const allowedBindings = { text: ["category"], number: [], date: ["start", "end"], boolean: [] };

export const parameterSchema = {
  type: "array", maxItems: 20,
  items: {
    type: "object", additionalProperties: false, required: ["name", "type", "defaultValue", "binding"],
    properties: {
      name: { type: "string", pattern: `^${namePattern}$` },
      type: { type: "string", enum: Object.keys(casts) },
      defaultValue: { type: "string", maxLength: 2000, nullable: true },
      binding: { type: "string", enum: ["", "start", "end", "category", "custom"] },
    },
  },
};

export const parameterFilterKey = ({ name, type }) => `${type}:${name}`;
export const parameterFilterSchema = {
  type: "object", default: {}, maxProperties: 200,
  propertyNames: { pattern: `^(text|number|date|boolean):${namePattern}$` },
  additionalProperties: { type: "string", maxLength: 2000 },
};

export function typedValue({ name, type }, defaultValue, label) {
  if (defaultValue === null || type === "text") return defaultValue;
  const valid = type === "number" ? /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(defaultValue)
    : type === "boolean" ? ["true", "false"].includes(defaultValue)
      : /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(defaultValue) &&
        new Date(defaultValue).toJSON()?.slice(0, 10) === defaultValue;
  if (!valid) throw problem(400, `Enter a valid ${type} ${label} for "${name}".`);
  return defaultValue;
}

export function prepareSqlParameters(sql, parameters = [], filters = {}, dialect = "postgres") {
  const isMySQL = mysqlDialect(dialect);
  const isClickHouse = dialect === "clickhouse";
  if (!isMySQL && !isClickHouse && !parameters.length && !sql.includes("{{")) return null;
  const references = sqlReferences(sql, dialect);
  const named = references.filter(reference => reference.kind === "named");
  if ((isMySQL || isClickHouse) && references.some(reference => reference.kind === "positional")) {
    throw problem(400, isClickHouse ? "Use named SQL parameters on ClickHouse." : "Use named SQL parameters on MySQL.");
  }
  if (!named.length && !parameters.length) return isMySQL || isClickHouse ? { sql, values: [] } : null;
  if (references.some(reference => reference.kind === "positional")) {
    throw problem(400, "Use named parameters or positional parameters in a query.");
  }

  const definitions = new Map();
  for (const parameter of parameters) {
    const { name, type, binding } = parameter;
    if (definitions.has(name)) throw problem(400, `Parameter "${name}" is defined more than once.`);
    if (binding && binding !== "custom" && !allowedBindings[type].includes(binding)) {
      throw problem(400, `Parameter "${name}" has an incompatible dashboard filter.`);
    }
    const fallback = typedValue(parameter, parameter.defaultValue, "default");
    const override = binding === "custom" ? filters.custom?.[parameterFilterKey(parameter)] : binding ? filters[binding] : null;
    const value = override == null || override === "" ? fallback : typedValue(parameter, override, "filter value");
    definitions.set(name, { cast: (isMySQL ? mysqlCasts : isClickHouse ? clickhouseCasts : casts)[type], binding,
      value: isMySQL && type === "boolean" && value !== null ? Number(value === "true") : value });
  }

  const values = [];
  const indexes = new Map();
  const bindings = new Set();
  let expanded = "";
  let offset = 0;
  for (const { name, start, end } of named) {
    const definition = definitions.get(name);
    if (!definition) throw problem(400, `Configure SQL parameter "${name}" before running the query.`);
    if (isMySQL) {
      values.push(definition.value);
      indexes.set(name, values.length);
    } else if (!indexes.has(name)) {
      indexes.set(name, values.push(definition.value));
    }
    if (definition.binding) bindings.add(definition.binding);
    // A native text marker lets MySQL infer the comparison column's collation.
    const placeholder = isMySQL
      ? (definition.cast ? `CAST(? AS ${definition.cast})` : "?")
      : isClickHouse ? `{dm${indexes.get(name)}:Nullable(${definition.cast})}`
        : `($${indexes.get(name)}::${definition.cast})`;
    expanded += sql.slice(offset, start) + placeholder;
    offset = end;
  }
  for (const name of definitions.keys()) {
    if (!indexes.has(name)) throw problem(400, `Use {{${name}}} in the SQL query or remove its parameter settings.`);
  }
  const dateBindings = ["start", "end"].filter(binding => bindings.has(binding));
  return { sql: expanded + sql.slice(offset), values, dateBindings, categoryBound: bindings.has("category") };
}
