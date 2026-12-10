import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeExport } from "../apps/api/query-export.mjs";

test("CSV preserves column order, Unicode and multiline cells, and escapes formula-like text", async () => {
  const csv = await encodeExport({
    columns: ["title", "amount", "cell", "empty"],
    rows: [
      { amount: "-10.05", title: 'فارسی, "quoted"\nline', cell: " =1+1", empty: null },
      { title: "Plain", amount: 0, cell: true, empty: null },
    ],
  }, "csv");
  assert.equal(String(csv), '\uFEFFtitle,amount,cell,empty\r\n"فارسی, ""quoted""\nline",-10.05,\' =1+1,\r\nPlain,0,true,\r\n');
});
