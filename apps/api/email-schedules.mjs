import { sendSlackReport, slackEnabled } from "./slack-reports.mjs";
import { encodeExport } from "./query-export.mjs";
import { recordQuestionHealth } from "./question-health.mjs";
import { recordJob } from "./jobs.mjs";
import { mailEnabled, sendMail } from "./mail.mjs";
import { allowed, problem, requireAccess, requireRole, requireShareableCollections, transaction } from "./access.mjs";

export const emailSchedulesEnabled = mailEnabled || slackEnabled;
const sendEnabled = channel => channel === "slack" ? slackEnabled : mailEnabled;
const id = { type: "integer", minimum: 1, maximum: 2147483647 };
const limit = (length, fallback) => ({ type: "string", maxLength: length, default: fallback });
const comparisons = { gt: (a, b) => a > b, gte: (a, b) => a >= b,
  lt: (a, b) => a < b, lte: (a, b) => a <= b };
const fields = `id, kind, collection_id AS "collectionId", recipient_id AS "recipientId",
  question_id AS "questionId", dashboard_id AS "dashboardId", channel, attachment, filters, metric, comparison, threshold, minutes, enabled,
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

export function registerEmailSchedules(app, db, post, run, { readDashboard, requireDashboard, reportFilterFields, dashboardIdField }) {
  async function getRecipient(userId, collectionId) {
    const { rows: [user] } = await db.query("SELECT id, email, role FROM users WHERE id = $1", [userId]);
    if (!user) throw problem(404, "Recipient account not found.");
    await requireAccess(db, user, "collection", collectionId);
    return user;
  }

  app.get("/api/email-schedules/:collectionId", {
    schema: { params: { type: "object", required: ["collectionId"], properties: { collectionId: id } },
      querystring: { type: "object", properties: { dashboardId: dashboardIdField } } },
  }, async req => {
    requireRole(req, "admin");
    const { collectionId } = req.params;
    await requireDashboard(db, req.user, collectionId, req.query.dashboardId);
    const [schedules, users] = await Promise.all([
      db.query(`SELECT ${fields} FROM email_schedules WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer ORDER BY id`, [collectionId, req.query.dashboardId]),
      db.query(`SELECT u.id, u.email, u.display_name AS name FROM users u WHERE u.role = 'admin' OR EXISTS
        (SELECT 1 FROM effective_collection_access ca WHERE ca.user_id = u.id AND ca.collection_id = $1) ORDER BY u.display_name`, [collectionId]),
    ]);
    return { schedules: schedules.rows, recipients: users.rows, channels: { email: mailEnabled, slack: slackEnabled } };
  });

  post("/api/email-schedules", { collectionId: id, recipientId: id, dashboardId: dashboardIdField,
    channel: { enum: ["email", "slack"], default: "email" },
    attachment: { enum: ["none", "csv", "xlsx"], default: "none" },
    filters: { type: "object", default: {}, additionalProperties: false, properties: reportFilterFields },
    kind: { type: "string", enum: ["alert", "dashboard"] },
    questionId: { ...id, nullable: true, default: null }, metric: limit(250, ""),
    comparison: { type: "string", enum: Object.keys(comparisons), default: "gt" },
    threshold: { type: "number", default: 0 },
    minutes: { type: "integer", minimum: 1, maximum: 43200 },
    firstRun: { type: "string", maxLength: 30, nullable: true, default: null },
  }, async req => {
    requireRole(req, "admin");
    const { collectionId, dashboardId, recipientId, kind, questionId, metric, comparison, threshold, minutes, firstRun,
      channel, attachment, filters } = req.body;
    if (!sendEnabled(channel)) throw problem(400, channel === "slack" ? "Slack reports are not configured." : "SMTP is not configured.");
    if ((kind === "alert" && (dashboardId || channel !== "email" || attachment !== "none")) ||
        (channel === "slack" && attachment !== "none")) throw problem(400, "This delivery option is unavailable for this schedule.");
    if (kind === "dashboard" && (!filters.relativeRange || filters.relativeRange === "custom") && filters.start && filters.end && filters.start > filters.end) {
      throw problem(400, "Start date must be on or before end date.");
    }
    await requireDashboard(db, req.user, collectionId, dashboardId);
    if (channel === "slack") await requireShareableCollections(db, [collectionId]);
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
      (collection_id, recipient_id, kind, question_id, metric, comparison, threshold, minutes, next_run, dashboard_id, channel, attachment, filters)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::integer, COALESCE($9::timestamptz, now() + $8::integer * interval '1 minute'),
        $10, $11, $12, $13)
      RETURNING ${fields}`, [collectionId, recipientId, kind, kind === "alert" ? questionId : null,
      kind === "alert" ? metric.trim() : null, comparison, threshold, minutes, start, dashboardId, channel, attachment, filters]);
    return schedule;
  });

  post("/api/email-schedules/state", { scheduleId: id, action: { type: "string", enum: ["pause", "resume", "run"] } },
    async req => {
      requireRole(req, "admin");
      const { scheduleId, action } = req.body;
      const { rows: [current] } = await db.query("SELECT channel FROM email_schedules WHERE id = $1", [scheduleId]);
      if (!current) throw problem(404, "Schedule not found.");
      if (action !== "pause" && !sendEnabled(current.channel)) throw problem(400, "The schedule’s delivery channel is not configured.");
      const { rows: [schedule] } = await db.query(`UPDATE email_schedules
        SET enabled = $2 <> 'pause', queued_manually = $2 = 'run', next_run = CASE WHEN $2 = 'run' THEN now()
          WHEN $2 = 'resume' THEN now() + minutes * interval '1 minute' ELSE next_run END
        WHERE id = $1 RETURNING ${fields}`, [scheduleId, action]);
      if (!schedule) throw problem(404, "Schedule not found.");
      return schedule;
    });

  async function report(job, recipient, link) {
    if (job.channel === "slack") await requireShareableCollections(db, [job.collectionId]);
    const { rows: [dashboard] } = await db.query(`SELECT COALESCE(d.name, c.name) AS name FROM collections c
      LEFT JOIN dashboards d ON d.id = $2 AND d.collection_id = c.id WHERE c.id = $1`, [job.collectionId, job.dashboardId]);
    const { rows: tabs } = await db.query("SELECT id, name FROM dashboard_tabs WHERE collection_id = $1 AND dashboard_id IS NOT DISTINCT FROM $2::integer",
      [job.collectionId, job.dashboardId]);
    const names = new Map(tabs.map(tab => [tab.id, tab.name]));
    const filters = { start: null, end: null, relativeRange: "custom", category: null, parameterFilters: {}, ...job.filters,
      collectionId: job.collectionId, dashboardId: job.dashboardId };
    const result = await readDashboard(recipient, filters, {
      report: true, maxCards: 21, rowLimit: job.attachment === "none" ? 501 : 2000,
    });
    const cards = result.slice(0, 20).filter(card => card.result);
    if (!cards.length) throw problem(403, "The recipient cannot access a chart for this schedule.");
    const notes = [];
    if (result.some(card => card.error)) notes.push("Some charts could not be loaded.");
    if (result.length > 20) notes.push("Open the dashboard to view the remaining charts.");
    if (job.attachment !== "none" && cards.some(card => card.result.truncated)) notes.push("Some attachments reached the row or data limit.");
    if (job.dashboardId) link.searchParams.set("dashboard", job.dashboardId);
    const sections = cards.map(card => summarize(`${names.get(card.tabId) ?? "Overview"} · ${card.name}`, card.result));
    const attachments = [];
    let bytes = 0;
    if (job.attachment !== "none") {
      for (const card of cards) {
        const content = await encodeExport(card.result, job.attachment);
        bytes += content.length;
        if (bytes > 8 * 1024 * 1024) throw problem(422, "Scheduled report attachments exceed 8 MiB.");
        const filename = cell(card.name).replace(/[^\p{L}\p{N} _-]/gu, "_");
        attachments.push({ filename: `${card.id}-${filename || "chart"}.${job.attachment}`, content });
      }
    }
    const current = await getRecipient(job.recipientId, job.collectionId);
    if (current.role !== recipient.role) throw problem(403, "The report recipient’s access changed.");
    for (const card of cards) await requireAccess(db, current, "source", card.sourceId);
    const subject = `DataMoon dashboard · ${dashboard.name}`;
    const text = [link.href, ...sections, ...notes].join("\n\n");
    if (job.channel === "slack") await sendSlackReport({ subject, text });
    else await sendMail({ to: current.email, subject, text, attachments });
    return { status: "Sent", matched: job.condition_met };
  }

  async function deliver(job) {
    const recipient = await getRecipient(job.recipientId, job.collectionId);
    const link = new URL("/", process.env.DATAMOON_EMAIL_BASE_URL || process.env.DATAMOON_PUBLIC_ORIGIN ||
      `http://127.0.0.1:${process.env.DATAMOON_LOCAL_PORT ?? process.env.PORT ?? 4173}`);
    link.searchParams.set("collection", job.collectionId);
    if (job.kind === "dashboard") return report(job, recipient, link);
    const { rows } = await db.query(`SELECT id, name, source_id AS "sourceId", sql, visual_query AS visual, sql_parameters AS parameters
      FROM questions WHERE collection_id = $1 AND id = $2`, [job.collectionId, job.questionId]);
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
      sections.push(summarize(card.name, result));
    }
    if (cards.length > 20) sections.push("Open the dashboard to view the remaining charts.");
    if (job.kind === "alert") sections.unshift(`Condition met: ${job.metric} ${job.comparison} ${job.threshold}`);
    await requireAccess(db, recipient, "collection", job.collectionId);
    for (const card of cards.slice(0, 20)) await requireAccess(db, recipient, "source", card.sourceId);
    await sendMail({ to: recipient.email,
      subject: `DataMoon alert · ${cards[0].name}`,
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
        outcome = { status: error.statusCode === 403 ? "Recipient access blocked" : error.statusCode === 422 ? "Attachment limit exceeded" : "Failed", matched: job.condition_met, failed: true };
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
  if (app.scheduledWorkers) {
    app.scheduledWorkers.push(tick);
    return;
  }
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
