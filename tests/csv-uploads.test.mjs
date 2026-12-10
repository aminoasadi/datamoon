import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "../apps/api/csv-uploads.mjs";

test("imports quoted UTF-8 headers, multiline values, and conservative types", () => {
  const csv = '\uFEFF"دسته,بندی",amount,day,active,code,empty\r\n"دو\nخط",32.50,2026-03-01,true,001,\r\nOther,-2,2026-03-02,false,002,';
  const { columns, data } = parseCsv(Buffer.from(csv));
  assert.deepEqual(columns, [
    { name: "دسته,بندی", type: "text" }, { name: "amount", type: "numeric" },
    { name: "day", type: "date" }, { name: "active", type: "boolean" },
    { name: "code", type: "text" }, { name: "empty", type: "text" },
  ]);
  assert.equal(data[0][0], "دو\nخط");
  assert.equal(data[0][4], "001");
});

test("rejects malformed and ambiguous CSVs before creating a table", () => {
  assert.throws(() => parseCsv(Buffer.from("a,b\n1")), /inconsistent columns/);
  assert.throws(() => parseCsv(Buffer.from("a, a\n1,2")), /unique/);
  assert.throws(() => parseCsv(Buffer.from("header\n")), /at least one/);
  assert.throws(() => parseCsv(Buffer.from([0xff])), /UTF-8/);
});

test("builds typed snapshots and retains the established schema for empty refreshes", async () => {
  const { snapshotTable } = await import("../apps/api/csv-uploads.mjs");
  const snapshot = snapshotTable({ columns: ["amount", "note"], rows: [{ amount: "123.4500", note: "" }] });
  assert.deepEqual(snapshot.columns, [{ name: "amount", type: "numeric" }, { name: "note", type: "text" }]);
  assert.deepEqual(snapshot.data, [["123.4500", ""]]);
  assert.deepEqual(snapshotTable({ columns: ["amount", "note"], rows: [] }, snapshot.columns).columns, snapshot.columns);
  assert.throws(() => snapshotTable({ columns: ["amount"], rows: [], truncated: true }), { statusCode: 422 });
});
