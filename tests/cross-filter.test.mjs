import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCrossFilter } from "../apps/api/cross-filter.mjs";

test("cross-filtering an existing parent clears its linked selections only for target cards", () => {
  const base = { category: "Software", start: null, end: null,
    parameterFilters: { "text:team": "Product", "number:minimum": "100" } };
  const filtered = applyCrossFilter(base, "category", "Services", ["text:team"]);
  assert.deepEqual(filtered, { ...base, category: "Services", parameterFilters: { "number:minimum": "100" } });
  assert.equal(base.parameterFilters["text:team"], "Product");
  assert.deepEqual(applyCrossFilter(base, "category", "Software", ["text:team"]), base);
});

test("supports typed named overrides and validates values", () => {
  const base = { parameterFilters: {} };
  assert.deepEqual(applyCrossFilter(base, "boolean:active", "false").parameterFilters, { "boolean:active": "false" });
  assert.throws(() => applyCrossFilter(base, "number:minimum", "many"), /valid number/);
  assert.throws(() => applyCrossFilter(base, "start", "2026-02-30"), /valid date/);
});
