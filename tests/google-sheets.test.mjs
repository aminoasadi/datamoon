import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchSheetsWorkbook, sheetsExportUrl } from "../apps/api/google-sheets.mjs";

test("normalizes a Google Sheets URL to the workbook export endpoint", () => {
  assert.equal(sheetsExportUrl("https://docs.google.com/spreadsheets/d/sheet-123/edit?x=y#gid=12").href,
    "https://docs.google.com/spreadsheets/d/sheet-123/export?format=xlsx");
  for (const url of ["http://docs.google.com/spreadsheets/d/a/edit", "https://docs.google.com.example.net/spreadsheets/d/a/edit",
    "https://docs.google.com@localhost/spreadsheets/d/a/edit", "https://docs.google.com/spreadsheets/d/%2Fa/edit"]) {
    assert.throws(() => sheetsExportUrl(url), { statusCode: 400 });
  }
});

test("does not follow off-site redirects from Sheets", async () => {
  let calls = 0;
  await assert.rejects(fetchSheetsWorkbook("https://docs.google.com/spreadsheets/d/a/edit", {
    fetcher: async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/fixture" } });
    },
  }), { statusCode: 422 });
  assert.equal(calls, 1);
});
