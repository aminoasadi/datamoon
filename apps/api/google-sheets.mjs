import { problem, requireRole } from "./access.mjs";
import { csvEnabled, maxCsvBytes } from "./csv-uploads.mjs";

export const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const firstHost = "docs.google.com";

export function sheetsExportUrl(link) {
  let url;
  try { url = new URL(link.trim()); } catch { throw problem(400, "Paste a Google Sheets link."); }
  const match = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{1,200})(?:\/|$)/.exec(url.pathname);
  if (url.origin !== "https://docs.google.com" || url.username || url.password || !match) {
    throw problem(400, "Paste a Google Sheets spreadsheet link from docs.google.com.");
  }
  return new URL(`https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`);
}

function allowedRedirect(url) {
  return url.protocol === "https:" && !url.port && !url.username && !url.password &&
    (url.hostname === firstHost || /^doc-[a-z0-9-]+-sheets\.googleusercontent\.com$/.test(url.hostname));
}

export async function fetchSheetsWorkbook(link, { fetcher = fetch, testOrigin } = {}) {
  let url = sheetsExportUrl(link);
  const signal = AbortSignal.timeout(12000);
  if (testOrigin) url = new URL(url.pathname + url.search, testOrigin);
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetcher(url, { redirect: "manual", signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get("location");
        if (!location || attempt === 3) break;
        const destination = new URL(location, url);
        if (!allowedRedirect(destination)) break;
        url = destination;
        continue;
      }
      if (!response.ok || !response.body || response.headers.get("content-type")?.includes("text/html")) {
        await response.body?.cancel();
        break;
      }
      const file = await readWorkbook(response);
      if (file) return file;
      break;
    }
  } catch (error) {
    if (error.statusCode) throw error;
    throw problem(502, "Could not reach Google Sheets. Try again shortly.");
  }
  throw problem(422, "Could not download this workbook. Check that the link allows viewing and downloading.");
}

export async function readWorkbook(response) {
  if (!response.body) return null;
  if (Number(response.headers.get("content-length")) > maxCsvBytes) {
    await response.body.cancel();
    throw problem(413, "The Google Sheets workbook exceeds 5 MiB.");
  }
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxCsvBytes) {
        await reader.cancel();
        throw problem(413, "The Google Sheets workbook exceeds 5 MiB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const file = Buffer.concat(chunks, size);
  return file.length >= 4 && file.readUInt32LE(0) === 0x04034b50 ? file : null;
}

export function sheetsTestOrigin() {
  const testUrl = process.env.DATAMOON_GOOGLE_SHEETS_TEST_ORIGIN;
  const testOrigin = testUrl ? new URL(testUrl) : null;
  if (testOrigin && (testOrigin.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(testOrigin.hostname) ||
      testOrigin.username || testOrigin.password || testOrigin.href !== testOrigin.origin + "/")) {
    throw Error("Google Sheets test origin must be a loopback HTTP origin.");
  }
  return testOrigin;
}

export function registerGoogleSheets(app) {
  const testOrigin = sheetsTestOrigin();
  app.post("/api/guided/google-sheets", {
    bodyLimit: 8192,
    schema: { body: { type: "object", required: ["url"], additionalProperties: false,
      properties: { url: { type: "string", minLength: 1, maxLength: 2000 } } } },
  }, async (req, reply) => {
    requireRole(req, "admin");
    if (!csvEnabled) throw problem(503, "File storage is not configured.");
    const workbook = await fetchSheetsWorkbook(req.body.url, { testOrigin });
    return reply.type(workbookType).send(workbook);
  });
}
