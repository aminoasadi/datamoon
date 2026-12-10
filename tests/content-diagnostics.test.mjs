import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeContent } from "../apps/api/content-diagnostics.mjs";

test("diagnoses duplicates only within a collection and respects tracked references and alerts", () => {
  const base = { name: "Orders", hasCatalog: true, collectionId: 1, sourceId: 1, onDashboard: true };
  const report = analyzeContent([
    { ...base, id: 10, sql: "SELECT * FROM {{model: 4}} WHERE {{snippet: active}} -- {{snippet: unused}}" },
    { ...base, id: 11, name: " orders ", onDashboard: false, hasAlert: true },
    { ...base, id: 12, collectionId: 2, onDashboard: false, hasCatalog: false },
  ], [{ id: 4, name: "Model", sourceId: 1 }], [{ name: "active" }, { name: "unused" }]);
  assert.deepEqual(report.findings.map(({ kind, id, name }) => [kind, id, name]), [
    ["Standalone question", 12, "Orders"], ["Metadata missing", 12, "Orders"],
    ["Duplicate question name", 10, "Orders"], ["Duplicate question name", 11, " orders "],
    ["Unreferenced SQL snippet", undefined, "unused"],
  ]);
});

test("withholds unreferenced findings when saved SQL could not be scanned", () => {
  const report = analyzeContent([{ name: "Legacy", sql: "SELECT '", hasCatalog: true, onDashboard: true }], [{ id: 1 }], [{ name: "snippet" }]);
  assert.equal(report.skippedSql, 1);
  assert.deepEqual(report.findings, []);
});
