import assert from "node:assert/strict";
import { test } from "node:test";
import { dbtMetricDrafts } from "../packages/dbt-metric-drafts.mjs";

const manifest = {
  metrics: {
    "metric.shop.net_revenue": {
      name: "net_revenue", label: "Net revenue", type: "simple", original_file_path: "models/revenue.yml",
      type_params: { measure: { name: "net" } }, depends_on: { nodes: ["semantic_model.shop.orders"] },
    },
  },
  semantic_models: {
    "semantic_model.shop.orders": { unique_id: "semantic_model.shop.orders", measures: [{ name: "net", agg: "sum", expr: "net_amount" }] },
    "semantic_model.shop.returns": { unique_id: "semantic_model.shop.returns", measures: [{ name: "net", agg: "sum", expr: "refund" }] },
  },
};

test("imports a simple dbt metric from the specified semantic model and preserves its source path", () => {
  assert.deepEqual(dbtMetricDrafts(manifest), [{
    id: "metric.shop.net_revenue", name: "Net revenue", operation: "sum", measure: "net_amount", path: "models/revenue.yml",
  }]);
});

test("does not approximate dbt expressions, filters, ambiguous measures, or derived metrics", () => {
  for (const patch of [{ type: "derived" }, { filter: { where_sql_template: "net_amount > 0" } }, { depends_on: { nodes: [] } }]) {
    const work = structuredClone(manifest);
    Object.assign(Object.values(work.metrics)[0], patch);
    assert.deepEqual(dbtMetricDrafts(work), []);
  }
  const expression = structuredClone(manifest);
  expression.semantic_models["semantic_model.shop.orders"].measures[0].expr = "gross - discount";
  assert.deepEqual(dbtMetricDrafts(expression), []);
});

test("reads a GitHub artifact at a pinned commit and rejects traversal before fetching", async t => {
  const { registerMetrics } = await import("../apps/api/metrics.mjs");
  const routes = new Map();
  registerMetrics({ get() {} }, null, (path, schema, handler) => routes.set(path, handler));
  const read = routes.get("/api/metrics/dbt-git");
  const body = { repository: "https://github.com/example/analytics", commit: "a".repeat(40), manifestPath: "target/manifest.json" };
  const request = { user: { role: "author" }, body };
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, `https://raw.githubusercontent.com/example/analytics/${body.commit}/target/manifest.json`);
    assert.equal(options.redirect, "error");
    return Response.json(manifest);
  });
  assert.equal((await read(request))[0].id, "metric.shop.net_revenue");
  await assert.rejects(read({ ...request, body: { ...body, manifestPath: "../manifest.json" } }), /repository-relative/);
  await assert.rejects(read({ ...request, user: { role: "viewer" } }), { statusCode: 403 });
  assert.equal(fetch.mock.callCount(), 1);
});
