import assert from "node:assert/strict";
import { test } from "node:test";
import { alertMatches } from "../apps/api/email-schedules.mjs";

test("matches a numeric result in any row and ignores blanks, null and text", () => {
  const result = { columns: ["amount"], rows: [{ amount: null }, { amount: "" }, { amount: "not a number" }, { amount: "32.50" }] };
  assert.equal(alertMatches(result, "amount", "gt", 32), true);
  assert.equal(alertMatches(result, "amount", "gte", 32.5), true);
  assert.equal(alertMatches(result, "amount", "lt", 0), false);
  assert.equal(alertMatches(result, "amount", "gt", 100), false);
  assert.throws(() => alertMatches(result, "different", "gt", 0), /missing/);
});
