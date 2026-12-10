import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareSqlParameters } from "../apps/api/sql-parameters.mjs";

const date = { name: "since", type: "date", defaultValue: "2026-03-01", binding: "start" };
const number = { name: "price", type: "number", defaultValue: "123456789012345678.01", binding: "" };

test("binds typed values and reuses a placeholder while respecting SQL literals and comments", () => {
  const sql = "SELECT {{since}}, {{price}}, {{since}}, '{{since}}', '$1' /* {{unknown}} */";
  const prepared = prepareSqlParameters(sql, [date, number], { start: "2026-04-01" });
  assert.equal(prepared.sql, "SELECT ($1::date), ($2::numeric), ($1::date), '{{since}}', '$1' /* {{unknown}} */");
  assert.deepEqual(prepared.values, ["2026-04-01", number.defaultValue]);
  assert.deepEqual(prepared.dateBindings, ["start"]);
  assert.deepEqual(prepareSqlParameters("SELECT {{since}}", [date]).values, [date.defaultValue]);
});

test("rejects missing definitions, incompatible bindings, invalid defaults and mixed syntax", () => {
  assert.throws(() => prepareSqlParameters("SELECT {{since}}"), /Configure SQL parameter/);
  assert.throws(() => prepareSqlParameters("SELECT {{since}}", [{ ...date, binding: "category" }]), /incompatible/);
  assert.throws(() => prepareSqlParameters("SELECT {{since}}", [{ ...date, defaultValue: "2026-02-30" }]), /valid date/);
  assert.throws(() => prepareSqlParameters("SELECT {{since}}, $1", [date]), /positional/);
  assert.throws(() => prepareSqlParameters("SELECT 1", [date]), /remove its parameter/);
});

test("MySQL binds every occurrence and ignores placeholders inside quoted identifiers and comments", () => {
  const parameter = { name: "department", type: "text", defaultValue: "R&D", binding: "category" };
  const sql = "SELECT `{{ignore}}`, {{department}}, {{department}}, '?' # {{ignored}}";
  const prepared = prepareSqlParameters(sql, [parameter], { category: "Support" }, "mysql");
  assert.equal(prepared.sql, "SELECT `{{ignore}}`, ?, ?, '?' # {{ignored}}");
  assert.deepEqual(prepared.values, ["Support", "Support"]);
  assert.equal(prepared.categoryBound, true);
  assert.throws(() => prepareSqlParameters("SELECT ?", [], {}, "mysql"), /named SQL parameters/);
});
