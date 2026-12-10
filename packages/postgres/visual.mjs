export const numericTypes = new Set(["int2", "int4", "int8", "float4", "float8", "numeric"]);
export const dateTypes = new Set(["date", "timestamp", "timestamptz"]);
export const categoryTypes = new Set(["text", "varchar", "bpchar"]);
export const filterTypes = new Set([...numericTypes, ...dateTypes, "text", "varchar", "bpchar", "bool", "uuid"]);

const comparisons = new Map([
  ["eq", "="], ["neq", "<>"], ["gt", ">"], ["gte", ">="], ["lt", "<"], ["lte", "<="],
]);
const aggregates = new Map([["count", "count"], ["sum", "sum"], ["avg", "avg"]]);
const arithmetic = new Map([["add", "+"], ["subtract", "-"], ["multiply", "*"], ["divide", "/"]]);
const grains = new Set(["day", "week", "month", "year"]);
const identify = name => '"' + name.replaceAll('"', '""') + '"';

export function visualFields(columns, joinedColumns) {
  const withSide = (fields, side) => fields.map(column => ({
    ...column, name: `${side}:${column.name}`, column: column.name, side,
    label: `${side === "base" ? "Base table" : "Joined table"} · ${column.name}`,
  }));
  return joinedColumns ? [...withSide(columns, "base"), ...withSide(joinedColumns, "joined")] : columns;
}

const sortClause = sort => sort === "value_desc" ? '"value" DESC, "group" ASC' : '"group" ASC';

function filterConditions(filters, field, bind) {
  return filters.map(({ column, operator, value }) => {
    const sqlOperator = comparisons.get(operator);
    if (!sqlOperator) throw new Error("Choose a supported filter operator.");
    return `${field(column, filterTypes)} ${sqlOperator} ${bind(value)}`;
  });
}

function compileStages(query, columns, options) {
  const { stages, ...initial } = query;
  const { drillKey } = options;
  const base = compileVisual(initial, columns, { ...options, drillKey: undefined });
  const baseField = visualFields(columns, options.joinedColumns).find(column => column.name === query.groupBy);
  let types = new Map([["group", query.grain ? "date" : baseField.type], ["value", "numeric"]]);
  let groupIsDateText = Boolean(query.grain);
  let sort = initial.sort;
  const values = base.values;
  const ctes = [`"stage_1" AS (${base.sql})`];
  const bind = value => `$${values.push(value)}`;

  for (const [index, stage] of stages.entries()) {
    const input = `"stage_${index + 1}"`;
    const inputFields = [...types.keys()];
    function field(name, accepted) {
      if (!types.has(name) || (accepted && !accepted.has(types.get(name)))) {
        throw new Error(`The previous stage does not have a supported "${name}" field.`);
      }
      return name === "group" && groupIsDateText ? '"group"::date' : identify(name);
    }

    const conditions = stage.kind === "filter" ? filterConditions(stage.filters, field, bind) : [];
    let projection = inputFields.map(identify).join(", ");
    let groupClause = "";
    let grouping = field("group");
    let measure = "*";
    if (stage.kind === "summarize") {
      grouping = field(stage.groupBy);
      if (stage.grain) {
        if (!grains.has(stage.grain)) throw new Error("Choose a supported date grouping.");
        grouping = `date_trunc('${stage.grain}', ${field(stage.groupBy, dateTypes)})::date::text`;
      }
      if (!aggregates.has(stage.aggregation)) throw new Error("Choose a supported aggregation.");
      measure = stage.aggregation === "count" ? "*" : field(stage.measure, numericTypes);
      projection = `${grouping} AS "group", ${aggregates.get(stage.aggregation)}(${measure}) AS "value"`;
      groupClause = " GROUP BY 1";
    }

    if (stage.kind === "expression") {
      const { name, left, operator, right } = stage;
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(name) ||
          ["group", "value", "drill_key", "constructor", "prototype"].includes(name.toLowerCase()) ||
          types.has(name)) throw new Error("Choose a unique, valid calculated column name.");
      if (!arithmetic.has(operator)) throw new Error("Choose a supported arithmetic operator.");
      const lhs = `${field(left, numericTypes)}::numeric`;
      const rhs = right.kind === "field" ? `${field(right.field, numericTypes)}::numeric` : `${bind(right.value)}::numeric`;
      const divisor = operator === "divide" ? `NULLIF(${rhs}, 0)` : rhs;
      projection += `, (${lhs} ${arithmetic.get(operator)} ${divisor}) AS ${identify(name)}`;
    }

    if (drillKey !== undefined && index === stages.length - 1) {
      conditions.push(`${grouping} IS NOT DISTINCT FROM ${bind(drillKey)}`);
      if (measure !== "*") conditions.push(`${measure} IS NOT NULL`);
      const details = inputFields.map((name, i) => `${identify(name)} AS c${i}`).join(", ");
      return { sql: `WITH ${ctes.join(", ")} SELECT ${details}
        FROM ${input} WHERE ${conditions.join(" AND ")} LIMIT 501`, values, detailColumns: ["Group", "Value", ...inputFields.slice(2)] };
    }

    if (stage.kind === "summarize") {
      types = new Map([["group", stage.grain ? "date" : types.get(stage.groupBy)], ["value", "numeric"]]);
      groupIsDateText = Boolean(stage.grain);
      sort = stage.sort;
    }
    if (stage.kind === "expression") types.set(stage.name, "numeric");
    const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
    ctes.push(`"stage_${index + 2}" AS (SELECT ${projection} FROM ${input}${where}${groupClause})`);
  }

  const outputFields = [...types.keys()];
  return { sql: `WITH ${ctes.join(", ")} SELECT ${outputFields.map(identify).join(", ")}, "group"::text AS "drill_key"
    FROM "stage_${stages.length + 1}" ORDER BY ${sortClause(sort)}`, values, outputFields };
}

export function compileVisual(query, columns, options = {}) {
  if (query.stages?.length) return compileStages(query, columns, options);
  const { start = null, end = null, category = null, joinedColumns, drillKey } = options;
  const available = new Map(visualFields(columns, joinedColumns).map(column => [column.name, column]));
  const joinTypes = new Map([["left", "LEFT JOIN"], ["inner", "INNER JOIN"]]);
  function field(name, types) {
    const column = available.get(name);
    if (!column || (types && !types.has(column.type))) {
      throw new Error(`Column "${name}" does not support this operation.`);
    }
    return column.side ? `${identify(column.side)}.${identify(column.column)}` : identify(name);
  }
  if (!aggregates.has(query.aggregation)) throw new Error("Choose a supported aggregation.");
  let grouping = field(query.groupBy);
  if (query.grain) {
    if (!grains.has(query.grain)) throw new Error("Choose a supported date grouping.");
    grouping = `date_trunc('${query.grain}', ${field(query.groupBy, dateTypes)})::date::text`;
  }
  const measure = query.aggregation === "count" ? "*" : field(query.measure, numericTypes);
  const values = [];
  function bind(value) {
    values.push(value);
    return `$${values.length}`;
  }
  const conditions = filterConditions(query.filters, field, bind);
  if (query.dashboardDate) {
    const dateColumn = field(query.dashboardDate, dateTypes);
    if (start) conditions.push(`${dateColumn} >= ${bind(start)}::date`);
    if (end) conditions.push(`${dateColumn} < (${bind(end)}::date + 1)`);
  }
  if (query.dashboardCategory) {
    const categoryColumn = field(query.dashboardCategory, categoryTypes);
    if (category !== null) conditions.push(`${categoryColumn} = ${bind(category)}`);
  }

  const sort = sortClause(query.sort);
  const table = `${identify(query.schema)}.${identify(query.table)}`;
  let from = table;
  if (query.join) {
    const join = query.join;
    if (!joinTypes.has(join.type)) throw new Error("Choose a supported join type.");
    from = `${table} AS "base" ${joinTypes.get(join.type)} ${identify(join.schema)}.${identify(join.table)} AS "joined"`
      + ` ON ${field(`base:${join.baseColumn}`)} = ${field(`joined:${join.joinedColumn}`)}`;
  }
  if (drillKey !== undefined) {
    conditions.push(`${grouping} IS NOT DISTINCT FROM ${bind(drillKey)}`);
    if (measure !== "*") conditions.push(`${measure} IS NOT NULL`);
    const fields = [...available.values()];
    const projection = fields.map((column, index) => `${field(column.name)} AS "c${index}"`).join(", ");
    return {
      sql: `SELECT ${projection} FROM ${from} WHERE ${conditions.join(" AND ")} LIMIT 501`,
      values,
      detailColumns: fields.map(column => column.label ?? column.name),
    };
  }
  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  const sql = `SELECT ${grouping} AS "group", ${aggregates.get(query.aggregation)}(${measure}) AS "value", (${grouping})::text AS "drill_key"
    FROM ${from}${where}
    GROUP BY 1 ORDER BY ${sort} LIMIT ${bind(query.limit)}::integer`;
  return { sql, values };
}
