import assert from "node:assert/strict";
import { test } from "node:test";
import { incrementalSnapshot } from "../apps/api/transforms.mjs";

test("incremental batches preserve the inclusive checkpoint and reject duplicates and lower watermarks", () => {
  const base = { columns: ["key", "changed", "amount"], rows: [{ key: "001", changed: "9007199254740993", amount: 25 }] };
  const cursor = { key: "key", watermark: "changed", cursor: "9007199254740993" };
  const snapshot = incrementalSnapshot(base, null, cursor);
  assert.deepEqual(snapshot.columns.map(column => column.type), ["text", "numeric", "numeric"]);
  assert.equal(snapshot.data[0][0], "001");
  assert.throws(() => incrementalSnapshot({ ...base, rows: [...base.rows, ...base.rows] }, null, cursor), /unique/);
  assert.throws(() => incrementalSnapshot({ ...base, rows: [{ ...base.rows[0], changed: "9007199254740992" }] }, null, cursor), /checkpoint/);
  assert.throws(() => incrementalSnapshot({ ...base, truncated: true }, null, cursor), /snapshot size/);
  assert.throws(() => incrementalSnapshot({ ...base, columns: ["changed", "key", "amount"] }, snapshot.columns, cursor), /columns changed/);
});

test("Slack reports validate webhook destinations and send literal text with link previews disabled", async t => {
  const key = "DATAMOON_SLACK_WEBHOOK_URL";
  const previous = process.env[key];
  process.env[key] = "https://hooks.slack.com/services/TEST/CHANNEL/FAKE";
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  const { sendSlackReport, slackWebhookUrl, slackEnabled } = await import("../apps/api/slack-reports.mjs");
  assert.equal(slackEnabled, true);
  assert.equal(slackWebhookUrl("https://hooks.slack.com.evil.test/services/TEST/CHANNEL/FAKE"), null);
  assert.equal(slackWebhookUrl("http://hooks.slack.com/services/TEST/CHANNEL/FAKE"), null);
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.hostname, "hooks.slack.com");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), {
      text: "Report\n\n&lt;!channel&gt; A &amp; B", mrkdwn: false, unfurl_links: false, unfurl_media: false,
    });
    return new Response("ok");
  });
  await sendSlackReport({ subject: "Report", text: "<!channel> A & B" });
  assert.equal(fetch.mock.callCount(), 1);
});
