import assert from "node:assert/strict";
import { test } from "node:test";
import { aiCredentials, parsePlan } from "../apps/api/openrouter.mjs";

test("stored OpenRouter keys are authenticated and scoped to one user", () => {
  const credentials = aiCredentials(Buffer.alloc(32, 7));
  const key = "fake-openrouter-test-key";
  const sealed = credentials.seal(7, key);
  assert.equal(credentials.unseal(7, sealed), key);
  assert.notEqual(credentials.seal(7, key), sealed);
  assert.throws(() => credentials.unseal(8, sealed));
  const corrupted = Buffer.from(sealed, "base64");
  corrupted[28] ^= 1;
  assert.throws(() => credentials.unseal(7, corrupted.toString("base64")));
});

test("OpenRouter plans allow one query or up to three dashboard cards", () => {
  const card = { name: "Revenue", sql: "SELECT 1 AS revenue", chartType: "kpi", x: "revenue", y: "revenue" };
  const plan = JSON.stringify({ name: "Revenue", cards: [card, card] });
  assert.deepEqual(parsePlan("```json\n" + plan + "\n```", "dashboard").cards, [card, card]);
  assert.throws(() => parsePlan(plan, "answer"), { statusCode: 422 });
  assert.throws(() => parsePlan('{"cards":[{}]}', "dashboard"), { statusCode: 422 });
  assert.deepEqual(parsePlan('{"message":"Which month?","cards":[]}', "query").cards, []);
});
