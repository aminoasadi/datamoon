import { createHash } from "node:crypto";

const ttlSeconds = Number(process.env.DATAMOON_QUERY_CACHE_SECONDS ?? 60);
export const queryCacheSeconds = Number.isInteger(ttlSeconds) && ttlSeconds >= 0 && ttlSeconds <= 3600 ? ttlSeconds : 60;

export function queryCacheKey(parts) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function createQueryCache({ ttl = queryCacheSeconds * 1000, now = Date.now, maxEntries = 200,
  maxBytes = 16 * 1024 * 1024 } = {}) {
  const entries = new Map();
  const pending = new Map();
  let bytes = 0;

  function discard(key) {
    const entry = entries.get(key);
    if (entry) bytes -= entry.size;
    entries.delete(key);
  }

  return async function read(key, load, { fresh = false } = {}) {
    if (!ttl) return { result: await load(), hit: false };
    if (fresh) discard(key);
    const current = entries.get(key);
    if (current && current.expires > now()) {
      entries.delete(key);
      entries.set(key, current);
      return { result: current.result, hit: true, at: current.at };
    }
    discard(key);

    if (!fresh && pending.has(key)) return pending.get(key);

    const work = Promise.resolve().then(load).then(result => {
      const at = now();
      if (pending.get(key) === work) {
        const size = Buffer.byteLength(JSON.stringify(result));
        if (size <= maxBytes) {
          entries.set(key, { result, at, size, expires: at + ttl });
          bytes += size;
          while (entries.size > maxEntries || bytes > maxBytes) discard(entries.keys().next().value);
        }
      }
      return { result, hit: false, at };
    }).finally(() => {
      if (pending.get(key) === work) pending.delete(key);
    });
    pending.set(key, work);
    return work;
  };
}

export const readCachedQuery = createQueryCache();
