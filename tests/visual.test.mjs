import assert from "node:assert/strict";
import { test } from "node:test";
import { compileVisual } from "../packages/postgres/visual.mjs";

const columns = [
  { name: 'ordered_at', type: 'date' },
  { name: 'amount', type: 'numeric' },
  { name: 'category', type: 'text' },
];
const query = {
  schema: 'sales', table: 'orders', groupBy: 'ordered_at', grain: 'month',
  aggregation: 'sum', measure: 'amount', filters: [], dashboardDate: 'ordered_at',
  sort: 'group_asc', limit: 50,
};

test("binds filter values and inclusive dashboard date range", () => {
  const value = "Quoted ' category";
  const {sql, values} = compileVisual({ ...query, filters: [{column: 'category', operator: 'eq', value}] },
    columns, { start: '2026-03-01', end: '2026-04-30' });
  assert.match(sql, /date_trunc\('month', "ordered_at"\)/);
  assert.match(sql, /"category" = \$1 AND "ordered_at" >= \$2::date AND "ordered_at" < \(\$3::date \+ 1\)/);
  assert.deepEqual(values, [value, '2026-03-01', '2026-04-30', 50]);
  assert.ok(!sql.includes(value));
});

test("supports count and average while rejecting incompatible columns and operators", () => {
  assert.match(compileVisual({ ...query, aggregation: 'count' }, columns).sql, /count\(\*\)/);
  assert.match(compileVisual({ ...query, aggregation: 'avg' }, columns).sql, /avg\("amount"\)/);
  assert.throws(() => compileVisual({ ...query, measure: 'category' }, columns), /does not support/);
  assert.throws(() => compileVisual({ ...query, groupBy: 'unavailable' }, columns), /does not support/);
  assert.throws(() => compileVisual({ ...query, filters: [{column: 'category', operator: 'unknown', value: 'A'}] }, columns),
    /supported filter operator/);
});

test("qualifies both sides of a join and binds the joined dashboard category", () => {
  const joinedColumns = [{ name: "category", type: "text" }, { name: "team", type: "text" }];
  const visual = {
    ...query, groupBy: "joined:team", grain: "", measure: "base:amount",
    dashboardDate: "base:ordered_at", dashboardCategory: "joined:category",
    join: { schema: "sales", table: "categories", type: "left", baseColumn: "category", joinedColumn: "category" },
  };
  const { sql, values } = compileVisual(visual, columns, { joinedColumns, category: "Software" });
  assert.match(sql, /LEFT JOIN "sales"."categories" AS "joined" ON "base"."category" = "joined"."category"/);
  assert.match(sql, /SELECT "joined"."team" AS "group", sum\("base"."amount"\)/);
  assert.match(sql, /WHERE "joined"."category" = \$1/);
  assert.deepEqual(values, ["Software", 50]);
  assert.match(compileVisual({ ...visual, join: { ...visual.join, type: "inner" } }, columns, { joinedColumns }).sql, /INNER JOIN/);
  assert.throws(() => compileVisual({ ...visual, join: { ...visual.join, joinedColumn: "missing" } }, columns,
    { joinedColumns }), /does not support/);
});

test("drills into one bucket with the original constraints and contributing rows", () => {
  const visual = {
    ...query, dashboardCategory: "category",
    filters: [{ column: "amount", operator: "gt", value: "500" }],
  };
  const detail = compileVisual(visual, columns, {
    start: "2026-03-01", end: "2026-04-30", category: "Software", drillKey: "2026-03-01",
  });
  assert.match(detail.sql, /"ordered_at" >= \$2::date.*"category" = \$4.*IS NOT DISTINCT FROM \$5 AND "amount" IS NOT NULL/);
  assert.doesNotMatch(detail.sql, /GROUP BY/);
  assert.deepEqual(detail.values, ["500", "2026-03-01", "2026-04-30", "Software", "2026-03-01"]);
  assert.deepEqual(detail.detailColumns, ["ordered_at", "amount", "category"]);
  const emptyGroup = compileVisual({ ...visual, aggregation: "count" }, columns, { drillKey: null });
  assert.equal(emptyGroup.values.at(-1), null);
  assert.doesNotMatch(emptyGroup.sql, /"amount" IS NOT NULL/);
});

test("uses each staged output, preserves the first limit, and binds post-aggregation filters", () => {
  const visual = { ...query, stages: [
    { kind: "filter", filters: [{ column: "value", operator: "gt", value: "4000" }] },
    { kind: "summarize", groupBy: "group", grain: "year", aggregation: "sum", measure: "value", sort: "group_asc" },
  ] };
  const { sql, values } = compileVisual(visual, columns);
  assert.match(sql, /LIMIT \$1::integer\), "stage_2" AS \(SELECT "group", "value" FROM "stage_1" WHERE "value" > \$2\)/);
  assert.match(sql, /date_trunc\('year', "group"::date\)::date::text AS "group", sum\("value"\)/);
  assert.deepEqual(values, [50, "4000"]);
  const drill = compileVisual(visual, columns, { drillKey: "2026-01-01" });
  assert.match(drill.sql, /FROM "stage_2" WHERE date_trunc\('year', "group"::date\)::date::text IS NOT DISTINCT FROM \$3/);
  assert.deepEqual(drill.detailColumns, ["Group", "Value"]);
  assert.throws(() => compileVisual({ ...visual, stages: [{ kind: "filter",
    filters: [{ column: "amount", operator: "gt", value: "1" }] }] }, columns), /previous stage/);
});
