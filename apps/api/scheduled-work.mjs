import { createHash, timingSafeEqual } from "node:crypto";
import { waitUntil } from "@vercel/functions";

export function registerScheduledWork(app) {
  const workers = [];
  app.decorate("scheduledWorkers", workers);
  const secret = process.env.CRON_SECRET;
  const digest = value => createHash("sha256").update(value).digest();
  const expected = secret && digest(`Bearer ${secret}`);
  let running;
  let lastRun = 0;

  function run() {
    if (running) return running;
    lastRun = Date.now();
    running = Promise.allSettled(workers.map(work => work())).then(outcomes => {
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") console.error("DataMoon scheduled job failed", outcome.reason?.code);
      }
    }).finally(() => { running = undefined; });
    return running;
  }

  app.get("/internal/vercel-cron", async (req, reply) => {
    if (!expected || !timingSafeEqual(digest(req.headers.authorization ?? ""), expected)) {
      return reply.code(401).send({ message: "Invalid scheduler credentials." });
    }
    await run();
    return { status: "ok" };
  });

  app.addHook("onResponse", async req => {
    if (req.user && (req.method === "POST" || Date.now() - lastRun >= 5000)) waitUntil(run());
  });
}
