import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "../apps/api/csv-uploads.mjs";
import { dashboardTemplates, dashboardTemplateSample, templateDefaults } from "../apps/web/src/dashboard-templates.mjs";

const template = id => dashboardTemplates.find(item => item.id === id);

test("selects the expense amount and category over unrelated columns", () => {
  const columns = [["record_id", "numeric"], ["memo", "text"], ["expense_amount", "numeric"],
    ["expense_category", "text"], ["expense_date", "date"]].map(([name, type]) => ({ name, type }));
  assert.deepEqual(templateDefaults(template("expenses"), columns), {
    date: "expense_date", category: "expense_category", amount: "expense_amount",
    calculation: "sum", cards: ["total", "trend", "comparison", "table"],
  });
});

test("uses business column names in Persian and avoids guessing a measure from ambiguous fields", () => {
  const columns = [["شماره", "numeric"], ["مبلغ فروش", "numeric"], ["محصول", "text"]]
    .map(([name, type]) => ({ name, type }));
  assert.equal(templateDefaults(template("sales"), columns).amount, "مبلغ فروش");
  assert.equal(templateDefaults(template("expenses"), columns).calculation, "count");
  assert.equal(templateDefaults(template("support"), columns).amount, "");
});

test("every template sample imports and supplies its intended dashboard defaults", () => {
  const csvs = new Set();
  for (const item of dashboardTemplates) {
    const csv = dashboardTemplateSample(item.id);
    assert.ok(!csvs.has(csv), item.id);
    csvs.add(csv);
    const { columns, data } = parseCsv(Buffer.from(csv));
    assert.equal(data.length, 4, item.id);
    const defaults = templateDefaults(item, columns);
    assert.deepEqual(defaults.cards, ["total", "trend", "comparison", ...(item.table ? ["table"] : [])], item.id);
    assert.equal(defaults.calculation, item.count ? "count" : item.average ? "avg" : "sum", item.id);
    if (item.measure) assert.equal(defaults.amount.replaceAll("_", " "), item.measure[0], item.id);
  }
});
