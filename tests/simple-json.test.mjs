import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonToCsv } from "../apps/web/src/simple-json.mjs";

test("converts flat JSON records with a shared header and escaped fields", () => {
  assert.equal(
    jsonToCsv('\uFEFF[{"date":"2026-01-01","amount":0,"note":"a, \\"quote\\""},{"amount":2,"active":false,"note":null}]'),
    '"date","amount","note","active"\n"2026-01-01","0","a, ""quote""",""\n"","2","","false"',
  );
});

test("rejects nested values and invalid inputs", () => {
  assert.throws(() => jsonToCsv('[{"items":[]}]'), /Record 1, column "items"/);
  assert.throws(() => jsonToCsv('{"amount":2}'), /array/);
  assert.throws(() => jsonToCsv('[{"amount":'), /valid JSON/);
});
