import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectDependencies } from "../apps/api/dependency-diagnostics.mjs";

test("tracks SQL references without counting comments, strings or duplicates", () => {
  const sql = "SELECT '{{snippet: ignored}}' FROM {{model: 1}} JOIN {{model: 2}} JOIN {{model: 3}} {{snippet: missing}} {{snippet: missing}} -- {{model: 4}}";
  const models = new Map([[1, { sourceId: 1, name: "Orders" }], [2, { sourceId: 2, name: "Other" }]]);
  const rows = inspectDependencies({ sql, sourceId: 1 }, models, new Set(), new Map());
  assert.deepEqual(rows.map(row => row.status), ["Available", "Different source", "Missing model", "Missing snippet"]);
});

test("checks visual joins against the source catalog and distinguishes no sync from missing tables", () => {
  const question = { sourceId: 1, visual: { schema: "public", table: "orders", join: { schema: "public", table: "old_customers" } } };
  const tables = new Map([[1, new Set(['["public","orders"]'])]]);
  assert.deepEqual(inspectDependencies(question, new Map(), new Set(), tables).map(row => row.status), ["Available", "Missing table"]);
  tables.clear();
  assert.equal(inspectDependencies(question, new Map(), new Set(), tables)[0].status, "Sync needed");
});
