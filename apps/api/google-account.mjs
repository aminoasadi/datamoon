import { aiCredentials } from "./openrouter.mjs";
import { createHash, randomBytes } from "node:crypto";
import { problem, requireRole, sessionToken } from "./access.mjs";
import { csvEnabled } from "./csv-uploads.mjs";
import { readWorkbook, workbookType } from "./google-sheets.mjs";

const scope = "https://www.googleapis.com/auth/drive.readonly";
const sheetsMime = "application/vnd.google-apps.spreadsheet";
const callbackPath = "/api/guided/google-account/callback";
const root = "/api/guided/google-account";
const random = () => randomBytes(32).toString("base64url");

export function registerGoogleAccount(app, db, post, { origin, localPort, key }) {
  const clientId = process.env.DATAMOON_GOOGLE_CLIENT_ID;
  const secret = process.env.DATAMOON_GOOGLE_CLIENT_SECRET;
  const credentials = aiCredentials(key, "google-sheet-refresh");
  const configured = Boolean(clientId && secret && csvEnabled);
  const override = process.env.DATAMOON_GOOGLE_OAUTH_TEST_ORIGIN;
  const test = override ? new URL(override) : null;
  if (test && (test.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(test.hostname) || test.href !== test.origin + "/")) {
    throw Error("Google OAuth test origin must be loopback HTTP.");
  }

  const pending = new Map();
  const access = new Map();
  const authorizationUrl = new URL("/o/oauth2/v2/auth", test ?? "https://accounts.google.com");
  const tokenUrl = new URL("/token", test ?? "https://oauth2.googleapis.com");
  const driveBase = test ?? "https://www.googleapis.com";
  const callbackUrl = req => new URL(callbackPath, origin ?? `http://${req.headers.host ?? "127.0.0.1:" + localPort}`).href;
  const handshake = (value, age) => `dm_google_state=${value}; Path=${callbackPath}; Max-Age=${age}; HttpOnly; SameSite=Lax${origin ? "; Secure" : ""}`;
  function validToken(value) { return typeof value === "string" && /^[\x21-\x7e]{1,4096}$/.test(value); }
  function prune() {
    for (const entries of [pending, access]) {
      for (const [key, item] of entries) if (item.expires <= Date.now()) entries.delete(key);
    }
  }
  function admin(req) {
    requireRole(req, "admin");
    prune();
    return sessionToken(req);
  }

  app.get(root, async req => {
    const session = admin(req);
    return { configured, connected: access.has(session) };
  });

  post(root + "/start", { collectionId: { type: "integer", nullable: true, minimum: 1, maximum: 2147483647, default: null }, scheduled: { type: "boolean", default: false } }, async (req, reply) => {
    const session = admin(req);
    if (!configured) throw problem(503, "Google account connection is not configured.");
    for (const [state, entry] of pending) if (entry.session === session) pending.delete(state);
    if (pending.size >= 1000) throw problem(429, "Too many active connections. Try again shortly.");
    const state = random();
    const verifier = random();
    const { collectionId, scheduled } = req.body;
    if (scheduled) {
      const { rowCount } = await db.query(`SELECT 1 FROM guided_sheet_refresh WHERE collection_id = $1 AND origin->>'kind' = 'private'`, [collectionId]);
      if (!rowCount) throw problem(404, "Choose a private Google Sheets dashboard.");
    }
    const callback = callbackUrl(req);
    pending.set(state, { session, verifier, callback, collectionId, scheduled, expires: Date.now() + 600_000 });
    const url = new URL(authorizationUrl);
    url.search = new URLSearchParams({
      client_id: clientId, redirect_uri: callback, response_type: "code", state, scope,
      access_type: scheduled ? "offline" : "online", prompt: scheduled ? "consent select_account" : "select_account",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    });
    reply.header("Set-Cookie", handshake(state, 600));
    return { url: url.href };
  });

  app.get(callbackPath, async (req, reply) => {
    prune();
    const { state, code } = req.query;
    const cookieState = req.headers.cookie?.match(/(?:^|;\s*)dm_google_state=([\w-]{43})(?:;|$)/)?.[1];
    reply.header("Set-Cookie", handshake("", 0)).header("Referrer-Policy", "no-referrer");
    const entry = state === cookieState && pending.get(state);
    if (!entry || entry.callback !== callbackUrl(req)) return reply.redirect("/?googleSheets=failed");
    pending.delete(state);
    function finish(success) {
      const params = new URLSearchParams();
      if (entry.collectionId) params.set("collection", entry.collectionId);
      params.set("googleSheets", entry.collectionId ? (success ? "refresh" : "refresh-failed") : (success ? "connected" : "failed"));
      return reply.redirect(`/?${params}`);
    }
    if (typeof code !== "string" || !code || code.length > 2048) return finish(false);
    try {
      const checked = await db.query(`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.role = 'admin'`, [entry.session]);
      if (!checked.rowCount) return finish(false);
      const response = await fetch(tokenUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
        body: new URLSearchParams({ client_id: clientId, client_secret: secret, redirect_uri: entry.callback,
          code, code_verifier: entry.verifier, grant_type: "authorization_code" }),
      });
      if (!response.ok) return finish(false);
      const token = await response.json();
      if (!validToken(token.access_token) ||
          !token.scope?.split(" ").includes(scope) || !Number.isFinite(token.expires_in) || token.expires_in <= 0) {
        return finish(false);
      }
      if (entry.scheduled) {
        if (!validToken(token.refresh_token)) return finish(false);
        await db.query(`UPDATE guided_sheet_refresh SET google_refresh_credential = $2, last_error = NULL,
          next_run = CASE WHEN interval_minutes IS NULL THEN NULL ELSE now() END
          WHERE collection_id = $1 AND origin->>'kind' = 'private'`,
        [entry.collectionId, credentials.seal(entry.collectionId, token.refresh_token)]);
      }
      if (access.size >= 1000 && !access.has(entry.session)) return finish(false);
      access.set(entry.session, { token: token.access_token, expires: Date.now() + Math.min(token.expires_in, 3600) * 1000 });
      return finish(true);
    } catch {
      return finish(false);
    }
  });

  post(root + "/disconnect", {}, async req => {
    const session = admin(req);
    access.delete(session);
    for (const [state, entry] of pending) if (entry.session === session) pending.delete(state);
    return { configured, connected: false };
  });

  async function drive(req, url) {
    const session = admin(req);
    const entry = access.get(session);
    if (!entry) throw problem(409, "Connect your Google account again.");
    let response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${entry.token}` }, redirect: "error", signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw problem(502, "Google Drive is unavailable. Try again shortly.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401) {
        access.delete(session);
        throw problem(409, "Your Google connection expired. Reconnect and try again.");
      }
      throw problem(422, "Google Drive did not allow access to this list or workbook.");
    }
    return response;
  }

  app.get(root + "/files", { schema: { querystring: { type: "object", properties: {
    pageToken: { type: "string", maxLength: 1000 },
  } } } }, async req => {
    const url = new URL("/drive/v3/files", driveBase);
    url.search = new URLSearchParams({
      q: `mimeType = '${sheetsMime}' and trashed = false`,
      fields: "nextPageToken,files(id,name)", orderBy: "modifiedTime desc", pageSize: "100",
    });
    if (req.query.pageToken) url.searchParams.set("pageToken", req.query.pageToken);
    const result = await (await drive(req, url)).json();
    return { files: result.files ?? [], nextPageToken: result.nextPageToken ?? null };
  });

  app.get(root + "/files/:id", { schema: { params: { type: "object", required: ["id"],
    properties: { id: { type: "string", pattern: "^[A-Za-z0-9_-]{1,200}$" } } } } }, async (req, reply) => {
    const url = new URL(`/drive/v3/files/${req.params.id}/export`, driveBase);
    url.searchParams.set("mimeType", workbookType);
    const workbook = await readWorkbook(await drive(req, url));
    if (!workbook) throw problem(422, "This file could not be opened as a Google Sheets workbook.");
    return reply.type(workbookType).send(workbook);
  });
  return async function scheduledWorkbook(entry) {
    if (!configured || !entry.google_refresh_credential) throw problem(409, "Reconnect Google to authorize scheduled refresh.");
    const token = credentials.unseal(entry.collection_id, entry.google_refresh_credential);
    const result = await fetch(tokenUrl, { method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, refresh_token: token, grant_type: "refresh_token" }),
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw problem(409, "Google could not renew access. Reconnect the account or try again later.");
    }
    const { access_token: renewed } = await result.json();
    if (!validToken(renewed)) throw problem(422, "Google did not return a usable access token.");
    const url = new URL(`/drive/v3/files/${encodeURIComponent(entry.origin.locator)}/export`, driveBase);
    url.searchParams.set("mimeType", workbookType);
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${renewed}` } });
    if (!response.ok) {
      await response.body?.cancel();
      throw problem(422, "Google Drive did not allow access to the workbook.");
    }
    const workbook = await readWorkbook(response);
    if (!workbook) throw problem(422, "Google returned an invalid workbook.");
    return workbook;
  };

}
