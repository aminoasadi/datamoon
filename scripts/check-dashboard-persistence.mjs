import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const endpoint = new URL("/api/", process.env.DATAMOON_SMOKE_URL);
const { authorCredentials, collectionId } = JSON.parse(await readFile(process.env.DATAMOON_SMOKE_STATE, "utf8"));
const login = await fetch(new URL("login", endpoint), {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(authorCredentials),
});
assert.equal(login.status, 200);
const dashboard = await fetch(new URL("dashboard/run", endpoint), {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: login.headers.get("set-cookie").split(";")[0] },
  body: JSON.stringify({ collectionId, start: "2026-03-01", end: "2026-04-30", category: "Software" }),
});
assert.equal(dashboard.status, 200);
const cards = await dashboard.json();
assert.deepEqual(cards.map(card => [card.name, card.width, card.height]),
  [["Visual revenue", 8, 6], ["Revenue by category", 7, 5]]);
assert.deepEqual(cards[0].result.rows.map(row => row.value), ["2350.00", "1960.00"]);
assert.deepEqual(cards[1].result.rows, [{ category: "Software", revenue: "4310.00" }]);
console.log("Dashboard order, size, filters, and source credentials survived app restart.");
