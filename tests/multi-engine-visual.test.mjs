import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareSqlParameters } from "../apps/api/sql-parameters.mjs";
import { compileVisual } from "../packages/postgres/visual.mjs";
import { clickhouseVisualType, mysqlVisualType } from "../packages/visual-column-types.mjs";

const visual = {
  schema: "demo", table: "orders", groupBy: "ordered_at", grain: "week", aggregation: "sum",
  measure: "amount", filters: [{ column: "amount", operator: "gte", value: "10.50" }],
  dashboardDate: "ordered_at", dashboardCategory: "category", sort: "group_asc", limit: 50,
};
const columns = [{ name: "ordered_at", type: "timestamp" }, { name: "amount", type: "numeric" }, { name: "category", type: "text" }];
const filters = { start: "2026-01-01", end: "2026-01-31", category: "a'b" };

test("MySQL and MariaDB compile grouped visual queries with ordered bindings and an inclusive end date", () => {
  const { sql, values } = compileVisual(visual, columns, { ...filters, dialect: "mysql" });
  assert.match(sql, /WEEKDAY\(`ordered_at`\)/);
  assert.match(sql, /DATE_ADD\(CAST\(\? AS DATE\), INTERVAL 1 DAY\)/);
  assert.deepEqual(values, ["10.50", "2026-01-01", "2026-01-31", "a'b"]);
  assert.equal(mysqlVisualType("decimal"), "numeric");
});

test("ClickHouse compiles typed server-side bindings and understands nullable native column types", () => {
  const { sql, values } = compileVisual(visual, columns, { ...filters, dialect: "clickhouse" });
  assert.match(sql, /dateTrunc\('week', "base"\."ordered_at"\)/);
  assert.match(sql, /addDays\(\{dm3: Date32\}, 1\)/);
  assert.match(sql, /"category" = \{dm4: String\}/);
  assert.deepEqual(values, ["10.50", "2026-01-01", "2026-01-31", "a'b"]);
  assert.equal(clickhouseVisualType("LowCardinality(Nullable(String))"), "text");
  assert.equal(clickhouseVisualType("DateTime64(3, 'UTC')"), "timestamp");
});

test("ClickHouse named SQL parameters preserve literal text and reuse typed bindings", () => {
  const parameter = { name: "tag", type: "text", defaultValue: null, binding: "category" };
  const result = prepareSqlParameters("SELECT '{{ignored}}' AS label, {{tag}} AS a, {{tag}} AS b", [parameter], filters, "clickhouse");
  assert.equal(result.sql, "SELECT '{{ignored}}' AS label, {dm1:Nullable(String)} AS a, {dm1:Nullable(String)} AS b");
  assert.deepEqual(result.values, ["a'b"]);
  assert.equal(result.categoryBound, true);
  assert.throws(() => prepareSqlParameters("SELECT $1", [], {}, "clickhouse"), /named SQL parameters/);
});

test("ClickHouse sends read-only HTTP requests and preserves precision and result metadata", async t => {
  const { executeBound, discoverColumns } = await import("../packages/clickhouse/index.mjs");
  const settings = { host: "clickhouse.test", port: 8443, ssl: true, database: "demo", user: "test_reader", password: "test_only" };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    const result = init.body.includes("system.columns")
      ? { meta: [{ name: "name" }, { name: "type" }], data: [["value", "Nullable(Decimal(38, 2))"]] }
      : { meta: [{ name: "value" }], data: [["9007199254740993"], ["9007199254740994"]] };
    return Response.json(result);
  });
  assert.deepEqual(await discoverColumns(settings, "demo", "orders"), [{ name: "value", type: "numeric" }]);
  const result = await executeBound(settings, {
    sql: "SELECT {dm1:Nullable(String)} AS value", values: ["quote'\\tab\tline\n"], categoryBound: true,
  }, 1);
  assert.deepEqual(result.rows, [{ value: "9007199254740993" }]);
  assert.equal(result.truncated, true);
  assert.equal(result.categoryBound, true);
  const { url, init } = calls[1];
  assert.equal(url.origin, "https://clickhouse.test:8443");
  assert.equal(url.searchParams.get("readonly"), "1");
  assert.equal(url.searchParams.get("param_dm1"), "quote'\\\\tab\\tline\\n");
  assert.equal(url.searchParams.has("password"), false);
  assert.equal(init.headers.Authorization, "Basic " + Buffer.from("test_reader:test_only").toString("base64"));
  assert.equal(init.redirect, "error");
  assert.match(init.body, /LIMIT 2$/);
});
