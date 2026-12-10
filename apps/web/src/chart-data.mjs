export const secondaryLabels = {
  combo: "Line value",
  pivot: "Column groups",
  sankey: "Destination",
};

export const axisLabels = {
  combo: ["Category", "Bar value"],
  scatter: ["X value", "Y value"],
  map: ["Longitude", "Latitude"],
  sankey: ["Source node", "Flow weight"],
  pivot: ["Row groups", "Value"],
  "box-plot": ["Group", "Observation"],
};

export const usesTarget = type => type === "gauge" || type === "progress";
export const usesRecord = type => type === "table" || type === "detail";
export const usesSingleValue = type => type === "kpi" || usesTarget(type);
export const numericValue = value => {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
export function savedChartOptions(type, { secondary, target }) {
  if (secondaryLabels[type] && secondary) return { secondary };
  if (usesTarget(type)) return { target: Number(target) };
  return {};
}
const label = value => value == null ? "Empty" : String(value);

export function chartConfigIssue(type, columns, x, y, { secondary, target } = {}) {
  if (!usesRecord(type) && (!columns.includes(y) || (!usesSingleValue(type) && !columns.includes(x)))) {
    return "Select the fields for this chart.";
  }
  if (secondaryLabels[type] && (!columns.includes(secondary) || secondary === x || secondary === y)) {
    return `Select a third field for ${secondaryLabels[type].toLowerCase()}.`;
  }
  if (usesTarget(type) && target !== undefined && !(target > 0)) return "Enter a target greater than zero.";
  return null;
}

function quantile(values, fraction) {
  const offset = (values.length - 1) * fraction;
  const left = Math.floor(offset);
  return values[left] + (values[Math.ceil(offset)] - values[left]) * (offset - left);
}

function pivot(rows, x, secondary, y) {
  const groups = new Map();
  const columns = new Set();
  for (const row of rows) {
    const value = numericValue(row[y]);
    if (value === null) continue;
    const column = `${secondary}: ${label(row[secondary])}`;
    const group = label(row[x]);
    if (!groups.has(group)) groups.set(group, new Map());
    const cells = groups.get(group);
    cells.set(column, (cells.get(column) ?? 0) + value);
    columns.add(column);
  }
  // An SQL field name can contain punctuation also used by a pivot header.
  let rowHeader = x;
  while (columns.has(rowHeader)) rowHeader += " (row)";
  return { columns: [rowHeader, ...columns], rows: [...groups].map(([group, cells]) =>
    Object.fromEntries([[rowHeader, group], ...cells])) };
}

function sankey(rows, x, secondary, y) {
  const graph = new Map();
  for (const row of rows) {
    const weight = numericValue(row[y]);
    if (weight === null || weight <= 0 || row[x] == null || row[secondary] == null) continue;
    const source = label(row[x]);
    const target = label(row[secondary]);
    if (!graph.has(source)) graph.set(source, new Map());
    if (!graph.has(target)) graph.set(target, new Map());
    const edges = graph.get(source);
    edges.set(target, (edges.get(target) ?? 0) + weight);
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) return false;
    if (visited.has(node)) return true;
    visiting.add(node);
    if (![...graph.get(node).keys()].every(visit)) return false;
    visiting.delete(node);
    visited.add(node);
    return true;
  }
  if (![...graph.keys()].every(visit)) return { message: "Sankey flows must not contain cycles or link a node to itself." };
  const links = [...graph].flatMap(([source, edges]) => [...edges].map(([target, value]) => ({ source, target, value })));
  return links.length ? { nodes: [...graph.keys()].map(name => ({ name })), links } : { message: "Sankey needs positive flow weights." };
}

export function prepareChart(type, result, x, y, options = {}) {
  const { columns, rows } = result;
  const issue = chartConfigIssue(type, columns, x, y, options);
  if (issue) return { message: issue };
  if (!rows.length) return { message: "No rows match the query." };
  if (type === "pivot") return { table: pivot(rows, x, options.secondary, y) };
  if (type === "sankey") return sankey(rows, x, options.secondary, y);

  if (type === "map" || type === "scatter") {
    const coordinates = rows.map(row => [numericValue(row[x]), numericValue(row[y])])
      .filter(([a, b]) => a !== null && b !== null &&
        (type !== "map" || (Math.abs(a) <= 180 && Math.abs(b) <= 90)));
    return coordinates.length ? { coordinates } :
      { message: type === "map" ? "Map needs valid longitude and latitude values." : "Scatter needs numeric X and Y values." };
  }

  if (type === "combo") {
    const points = rows.map(row => ({
      label: label(row[x]), value: numericValue(row[y]), secondary: numericValue(row[options.secondary]),
    }));
    return points.some(point => point.value !== null) && points.some(point => point.secondary !== null)
      ? { points } : { message: "Combo needs two numeric series." };
  }

  const points = rows.map(row => ({ label: label(row[x]), value: numericValue(row[y]) }))
    .filter(point => point.value !== null);
  if (!points.length) return { message: "No numeric values for this chart." };
  if (usesTarget(type)) {
    return rows.length === 1 ? { value: points[0].value, target: options.target ?? 100 }
      : { message: "This chart needs exactly one result row." };
  }
  if (type === "box-plot") {
    const groups = new Map();
    for (const { label, value } of points) {
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(value);
    }
    const boxes = [...groups].map(([name, values]) => {
      values.sort((a, b) => a - b);
      return { name, value: [values[0], quantile(values, .25), quantile(values, .5), quantile(values, .75), values.at(-1)] };
    });
    return { boxes };
  }
  if (type === "waterfall") {
    let running = 0;
    return { steps: points.map(({ label, value }) => {
      const start = running;
      running += value;
      return { label, start, end: running, delta: value };
    }) };
  }
  if (["pie", "treemap", "funnel"].includes(type)) {
    if (points.some(point => point.value < 0)) return { message: "This chart needs non-negative values." };
    if (!points.some(point => point.value > 0)) return { message: "This chart needs at least one positive value." };
  }
  return { points };
}
