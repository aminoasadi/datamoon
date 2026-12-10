import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectQuery } from "../packages/postgres/index.mjs";

test("discovers real PostgreSQL placeholders without interpreting comments or strings", async () => {
  assert.equal(await inspectQuery("SELECT '$2' AS literal, $1::date /* $8 */"), 1);
  assert.equal(await inspectQuery("SELECT $2::date, $1::date, $1::date"), 2);
  assert.equal(await inspectQuery("SELECT 1"), 0);
  assert.equal(await inspectQuery("SELECT $1::date, $2::date, $3::text"), 3);
});

test("rejects multiple statements, non-SELECT statements, and unsupported placeholders", async () => {
  await assert.rejects(inspectQuery("SELECT 1; SELECT 2"), /single SELECT/);
  await assert.rejects(inspectQuery("UPDATE orders SET amount = 0"), /single SELECT/);
  await assert.rejects(inspectQuery("SELECT $2::date"), /Start date/);
  await assert.rejects(inspectQuery("SELECT $3::date"), /Start date/);
  await assert.rejects(inspectQuery("SELECT $1::date, $2::date, $3::text, $4::text"), /contiguous parameters/);
});
