import { recordQuestionHealth } from "./question-health.mjs";
import { recordJob } from "./jobs.mjs";
import { mailEnabled, sendMail } from "./mail.mjs";
import { allowed, problem, requireAccess, requireRole, transaction } from "./access.mjs";

export const emailSchedulesEnabled = mailEnabled;
const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const limit = (length, fallback) => ({ type: "string", maxLength: length, default: fallback });
const comparisons = { gt: (a, b) => a > b, gte: (a, b) => a >= b,
  lt: (a, b) => a < b, lte: (a, b) => a <= b };
const fields = `id, kind, collection_id AS "collectionId", recipient_id AS "recipientId",
  question_id AS "questionId", metric, comparison, threshold, minutes, enabled,
  next_run AS "nextRun", last_run AS "lastRun", last_sent AS "lastSent", last_status AS "lastStatus"`;

export function alertMatches(result, metric, comparison, threshold) {
  if (!result.columns.includes(metric)) throw problem(400, "The alert column is missing from the query result.");
  const compare = comparisons[comparison];
  return result.rows.some(row => {
    const value = row[metric];
    if (typeof value !== "number" && (typeof value !== "string" ||
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))) return false;
    const number = Number(value);
    return Number.isFinite(number) && compare(number, Number(threshold));
  });
}

const cell = value => String(value ?? "").replace(/[\r\n\t]/g, " ").slice(0, 160);
function summarize(name, result) {
  return [name, result.columns.map(cell).join(" | "),
    ...result.rows.slice(0, 5).map(row => result.columns.map(column => cell(row[column])).join(" | ")),
    ...(result.rows.length > 5 || result.truncated ? ["Open the dashboard for more rows."] : []),
  ].join("\n");
}

export function registerEmailSchedules(app, db, post, run) {
  async function getRecipient(userId, collectionId) {
    const { rows: [user] } = await db.query("SELECT id, email, role FROM users WHERE id = $1", [userId]);
    if (!user) throw problem(404, "Recipient account not found.");
    await requireAccess(db, user, "collection", collectionId);
    return user;
  }

  app.get("/api/email-schedules/:collectionId", {
    schema: { params: { type: "object", required: ["collectionId"], properties: { collectionId: id } } },
  }, async req => {
    requireRole(req, "admin");
    const { collectionId } = req.params;
    await requireAccess(db, req.user, "collection", collectionId);
    const [schedules, users] = await Promise.all([
      db.query(`SELECT ${fields} FROM email_schedules WHERE collection_id = $1 ORDER BY id`, [collectionId]),
      db.query(`SELECT u.id, u.email, u.display_name AS name FROM users u WHERE u.role = 'admin' OR EXISTS
        (SELECT 1 FROM effective_collection_access ca WHERE ca.user_id = u.id AND ca.collection_id = $1) ORDER BY u.display_name`, [collectionId]),
    ]);
    return { schedules: schedules.rows, recipients: users.rows };
  });

  post("/api/email-schedules", { collectionId: id, recipientId: id,
    kind: { type: "string", enum: ["alert", "dashboard"] },
    questionId: { ...id, nullable: true, default: null }, metric: limit(250, ""),
    comparison: { type: "string", enum: Object.keys(comparisons), default: "gt" },
    threshold: { type: "number", default: 0 },
    minutes: { type: "integer", minimum: 1, maximum: 43200 },
    firstRun: { type: "string", maxLength: 30, nullable: true, default: null },
  }, async req => {
    requireRole(req, "admin");
    if (!emailSchedulesEnabled) throw problem(400, "SMTP is not configured.");
    const { collectionId, recipientId, kind, questionId, metric, comparison, threshold, minutes, firstRun } = req.body;
    await requireAccess(db, req.user, "collection", collectionId);
    const recipient = await getRecipient(recipientId, collectionId);
    if (kind === "alert") {
      if (!questionId || !metric.trim()) throw problem(400, "Choose a saved question and numeric result column.");
      const { rows: [card] } = await db.query("SELECT source_id FROM questions WHERE id = $1 AND collection_id = $2",
        [questionId, collectionId]);
      if (!card) throw problem(404, "Saved question not found.");
      await requireAccess(db, recipient, "source", card.source_id);
    }
    const start = firstRun ? new Date(firstRun) : null;
    if (start && (!Number.isFinite(start.getTime()) || start.getTime() < Date.now() - 60000)) {
      throw problem(400, "Choose a valid first run time.");
    }
    const { rows: [schedule] } = await db.query(`INSERT INTO email_schedules
      (collection_id, recipient_id, kind, question_id, metric, comparison, threshold, minutes, next_run)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::integer, COALESCE($9::timestamptz, now() + $8::integer * interval '1 minute'))
      RETURNING ${fields}`, [collectionId, recipientId, kind, kind === "alert" ? questionId : null,
      kind === "alert" ? metric.trim() : null, comparison, threshold, minutes, start]);
    return schedule;
  });

  post("/api/email-schedules/state", { scheduleId: id, action: { type: "string", enum: ["pause", "resume", "run"] } },
    async req => {
      requireRole(req, "admin");
      if (!emailSchedulesEnabled && req.body.action !== "pause") throw problem(400, "SMTP is not configured.");
      const { scheduleId, action } = req.body;
      const { rows: [schedule] } = await db.query(`UPDATE email_schedules
        SET enabled = $2 <> 'pause', queued_manually = $2 = 'run', next_run = CASE WHEN $2 = 'run' THEN now()
          WHEN $2 = 'resume' THEN now() + minutes * interval '1 minute' ELSE next_run END
        WHERE id = $1 RETURNING ${fields}`, [scheduleId, action]);
      if (!schedule) throw problem(404, "Schedule not found.");
      return schedule;
    });

  async function deliver(job) {
    const recipient = await getRecipient(job.recipientId, job.collectionId);
    const { rows: [collection] } = await db.query("SELECT name FROM collections WHERE id = $1", [job.collectionId]);
    const { rows } = await db.query(`SELECT q.id, q.name, q.source_id AS "sourceId", q.sql,
        q.visual_query AS visual, q.sql_parameters AS parameters, t.name AS tab
      FROM questions q LEFT JOIN dashboard_tabs t ON t.id = q.dashboard_tab_id
      WHERE q.collection_id = $1 AND CASE WHEN $2::integer IS NULL THEN q.on_dashboard AND q.dashboard_id IS NULL ELSE q.id = $2 END
      ORDER BY q.dashboard_tab_id NULLS FIRST, COALESCE(q.card_position, q.id), q.id`,
    [job.collectionId, job.kind === "alert" ? job.questionId : null]);
    const link = new URL("/", process.env.DATAMOON_EMAIL_BASE_URL ?? process.env.DATAMOON_PUBLIC_ORIGIN ??
      `http://127.0.0.1:${process.env.DATAMOON_LOCAL_PORT ?? process.env.PORT ?? 4173}`);
    link.searchParams.set("collection", job.collectionId);
    const sections = [];
    const visible = await Promise.all(rows.map(async card => await allowed(db, recipient, "source", card.sourceId) ? card : null));
    const cards = visible.filter(Boolean);
    if (!cards.length) throw problem(403, "The recipient cannot access a chart for this schedule.");
    let matched = false;
    for (const card of cards.slice(0, 20)) {
      const checkedAt = new Date();
      let result;
      try {
        result = await run(recipient, card.sourceId, card, null, null);
      } catch (error) {
        if (error.statusCode !== 403) await recordQuestionHealth(db, card.id, checkedAt, error);
        throw error;
      }
      await recordQuestionHealth(db, card.id, checkedAt);
      if (job.kind === "alert") {
        matched = alertMatches(result, job.metric, job.comparison, job.threshold);
        if (!matched && result.truncated) return { status: "Result truncated; narrow the query", matched: job.condition_met };
        if (!matched || job.condition_met) return { status: matched ? "Already matched" : "Condition not met", matched };
      }
      const name = job.kind === "dashboard" ? `${card.tab ?? "Overview"} · ${card.name}` : card.name;
      sections.push(summarize(name, result));
    }
    if (cards.length > 20) sections.push("Open the dashboard to view the remaining charts.");
    if (job.kind === "alert") sections.unshift(`Condition met: ${job.metric} ${job.comparison} ${job.threshold}`);
    await requireAccess(db, recipient, "collection", job.collectionId);
    for (const card of cards.slice(0, 20)) await requireAccess(db, recipient, "source", card.sourceId);
    await sendMail({ to: recipient.email,
      subject: job.kind === "alert" ? `DataMoon alert · ${cards[0].name}` : `DataMoon dashboard · ${collection.name}`,
      text: [link.href, ...sections].join("\n\n") });
    return { status: "Sent", matched };
  }

  async function tick() {
    return transaction(db, async client => {
      const { rows: [job] } = await client.query(`SELECT ${fields}, condition_met, queued_manually FROM email_schedules
        WHERE enabled AND next_run <= now() ORDER BY next_run, id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!job) return false;
      const startedAt = new Date();
      let outcome;
      try {
        outcome = await deliver(job);
      } catch (error) {
        outcome = { status: error.statusCode === 403 ? "Recipient access blocked" : "Failed", matched: job.condition_met, failed: true };
      }
      await client.query(`UPDATE email_schedules SET last_run = clock_timestamp(), last_status = $2, queued_manually = false,
        last_sent = CASE WHEN $2 = 'Sent' THEN clock_timestamp() ELSE last_sent END,
        condition_met = $3, next_run = clock_timestamp() + (CASE WHEN $4 THEN LEAST(minutes, 5) ELSE minutes END) * interval '1 minute'
        WHERE id = $1`, [job.id, outcome.status, outcome.matched, Boolean(outcome.failed)]);
      const { rows: [label] } = await client.query(`SELECT COALESCE(
        (SELECT name FROM questions WHERE id = $1), (SELECT name FROM collections WHERE id = $2)) AS name`,
      [job.questionId, job.collectionId]);
      await recordJob(client, { kind: job.kind, id: job.id, label: label.name ?? "Schedule",
        manual: job.queued_manually, status: outcome.status, startedAt });
      return true;
    });
  }

  if (!emailSchedulesEnabled) return;
  let timer;
  let running;
  let closed = false;
  function schedule(delay) {
    timer = setTimeout(() => {
      running = tick().catch(() => false).then(work => {
        if (!closed) schedule(work ? 100 : 3000);
      });
    }, delay);
    timer.unref();
  }
  app.addHook("onReady", async () => { schedule(0); });
  app.addHook("preClose", async () => { closed = true; clearTimeout(timer); await running; });
}
