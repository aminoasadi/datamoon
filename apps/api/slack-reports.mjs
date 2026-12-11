const webhook = process.env.DATAMOON_SLACK_WEBHOOK_URL;

export function slackWebhookUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["hooks.slack.com", "hooks.slack-gov.com"].includes(url.hostname) &&
      !url.port && !url.username && !url.password && !url.search && !url.hash &&
      /^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/.test(url.pathname) ? url : null;
  } catch {
    return null;
  }
}

export const slackEnabled = Boolean(slackWebhookUrl(webhook));

export async function sendSlackReport({ subject, text }) {
  const url = slackWebhookUrl(webhook);
  if (!url) throw new Error("Slack reports are not configured.");
  // Slack interprets angle brackets even in plain messages.
  const plain = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const response = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: plain(`${subject}\n\n${text}`.slice(0, 12000)), mrkdwn: false, unfurl_links: false, unfurl_media: false }),
  });
  if (!response.ok || (await response.text()).trim() !== "ok") throw new Error("Slack did not accept the scheduled report.");
}
