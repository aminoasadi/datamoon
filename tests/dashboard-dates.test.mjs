import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardDates } from "../apps/api/dashboard-dates.mjs";

test("rolling dates include today in the workspace time zone and advance with the calendar", () => {
  const now = new Date("2028-02-29T22:00:00Z");
  assert.deepEqual(dashboardDates(null, null, "last7", now), { start: "2028-02-23", end: "2028-02-29" });
  assert.deepEqual(dashboardDates("2000-01-01", null, "last30", now, "Asia/Tehran"), { start: "2028-02-01", end: "2028-03-01" });
  assert.deepEqual(dashboardDates(null, null, "last90", new Date("2028-03-01T22:00:00Z"), "Asia/Tehran"),
    { start: "2027-12-04", end: "2028-03-02" });
  assert.deepEqual(dashboardDates("2028-02-29", null, "custom", now), { start: "2028-02-29", end: null });
});
