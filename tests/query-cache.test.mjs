import assert from "node:assert/strict";
import { test } from "node:test";
import { createQueryCache, queryCacheKey } from "../apps/api/query-cache.mjs";

test("reuses results until expiration and refresh bypasses the cached result", async () => {
  let time = 0;
  let runs = 0;
  const read = createQueryCache({ ttl: 10, now: () => time });
  const load = () => ++runs;
  assert.equal((await read("card", load)).result, 1);
  assert.equal((await read("card", load)).hit, true);
  assert.equal((await read("card", load, { fresh: true })).result, 2);
  time = 11;
  assert.equal((await read("card", load)).result, 3);
  assert.notEqual(queryCacheKey([1, "Software"]), queryCacheKey([1, "Services"]));
});

test("shares an in-flight load and never caches a failure", async () => {
  const read = createQueryCache({ ttl: 50 });
  let runs = 0;
  const [a, b] = await Promise.all([read("card", () => ++runs), read("card", () => ++runs)]);
  assert.equal(a.result, b.result);
  assert.equal(runs, 1);
  await assert.rejects(read("failure", () => { throw new Error("offline"); }), /offline/);
  assert.equal((await read("failure", () => "online")).result, "online");
});
