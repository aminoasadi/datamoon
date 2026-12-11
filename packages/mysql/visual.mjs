import { compileVisual, visualFields, categoryTypes } from "../postgres/visual.mjs";
import { mysqlVisualType } from "../visual-column-types.mjs";
import { discoverColumns, executeBound } from "./index.mjs";

async function visualColumns(settings, query) {
  const read = (schema, table) => discoverColumns(settings, schema, table)
    .then(columns => columns.map(column => ({ ...column, type: mysqlVisualType(column.type) })));
  return Promise.all([read(query.schema, query.table), query.join && read(query.join.schema, query.join.table)]);
}

export async function discoverVisualFields(settings, query) {
  return visualFields(...await visualColumns(settings, query));
}

export async function executeVisual(settings, query, start, end, category, drillKey, rowLimit) {
  const [columns, joinedColumns] = await visualColumns(settings, query);
  const prepared = compileVisual(query, columns, { dialect: "mysql", start, end, category, drillKey, joinedColumns });
  const dateBindings = query.dashboardDate ? ["start", "end"] : [];
  return executeBound(settings, { ...prepared, dateBindings, categoryBound: Boolean(query.dashboardCategory) }, rowLimit);
}

const quote = name => "`" + name.replaceAll("`", "``") + "`";

export async function linkedFilterValues(settings, link, parentValue, field) {
  const { schema, table, parentColumn, childColumn } = link;
  const columns = await discoverVisualFields(settings, link);
  const isText = name => columns.some(column => column.name === name && categoryTypes.has(column.type));
  if (parentColumn === childColumn || !isText(parentColumn) || !isText(childColumn)) {
    throw new Error("Choose two distinct text columns from the lookup table.");
  }
  const selected = quote(field === "parent" ? parentColumn : childColumn);
  const parent = quote(parentColumn);
  const conditions = field === "parent" ? "" : `AND ${parent} = ?`;
  const result = await executeBound(settings, {
    sql: `SELECT DISTINCT ${selected} AS value FROM ${quote(schema)}.${quote(table)}
      WHERE CHAR_LENGTH(${selected}) BETWEEN 1 AND 500 AND CHAR_LENGTH(${parent}) BETWEEN 1 AND 500
      ${conditions} ORDER BY value`,
    values: field === "parent" ? [] : [parentValue],
  });
  return { values: result.rows.map(row => row.value), truncated: result.truncated };
}
