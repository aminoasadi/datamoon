import assert from "node:assert/strict";
import { test } from "node:test";
import chartTypes from "../packages/chart-types.json" with { type: "json" };
import { chartConfigIssue, prepareChart } from "../apps/web/src/chart-data.mjs";

const data = rows => ({ columns: ["group", "value", "destination"], rows });

test("shares twenty stable chart identifiers and requires the extra field", () => {
  assert.equal(new Set(chartTypes.map(([id]) => id)).size, 20);
  assert.match(chartConfigIssue("combo", data([]).columns, "group", "value", { secondary: "value" }), /third field/);
  assert.match(chartConfigIssue("gauge", data([]).columns, "group", "value", { target: 0 }), /greater than zero/);
});

test("waterfall keeps running totals, including negative values", () => {
  const visual = prepareChart("waterfall", data([{ group: "Open", value: 10 }, { group: "Refund", value: -7 }]),
    "group", "value");
  assert.deepEqual(visual.steps.map(({ start, end }) => [start, end]), [[0, 10], [10, 3]]);
});

test("pivot sums repeated cells and box plot computes quartiles", () => {
  const result = data([1, 2, 3, 4, 5].map(value => ({ group: "A", value, destination: "East" })));
  const pivot = prepareChart("pivot", result, "group", "value", { secondary: "destination" }).table;
  assert.equal(pivot.rows[0]["destination: East"], 15);
  assert.deepEqual(prepareChart("box-plot", result, "group", "value").boxes[0].value, [1, 2, 3, 4, 5]);
});

test("Sankey combines duplicate flows, rejects cycles, and map drops invalid coordinates", () => {
  const rows = [{ group: "A", destination: "B", value: 2 }, { group: "A", destination: "B", value: 3 }];
  const options = { secondary: "destination" };
  assert.deepEqual(prepareChart("sankey", data(rows), "group", "value", options).links,
    [{ source: "A", target: "B", value: 5 }]);
  assert.match(prepareChart("sankey", data([...rows, { group: "B", destination: "A", value: 1 }]),
    "group", "value", options).message, /cycles/);
  const map = prepareChart("map", data([{ group: 51, value: 35 }, { group: 210, value: 35 }]), "group", "value");
  assert.deepEqual(map.coordinates, [[51, 35]]);
});
