import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { lockPermissionChanges, permissionReviewFields, reviewPermissionChanges } from "./permissions.mjs";
import { registerSessionManagement } from "./session-management.mjs";
import { registerOidc } from "./oidc.mjs";
import { registerPeople } from "./people.mjs";

const scrypt = promisify(derive);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const sessionAge = 7 * 24 * 60 * 60;
const cookieName = "datamoon_session";
const digest = value => createHash("sha256").update(value).digest("hex");
const emailSchema = { type: "string", minLength: 3, maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" };
const passwordSchema = { type: "string", minLength: 12, maxLength: 256 };
const nameSchema = { type: "string", minLength: 1, maxLength: 120 };
const idList = { type: "array", maxItems: 1000, uniqueItems: true, items: { type: "integer", minimum: 1 } };
const userFields = 'id, email, display_name AS name, role';
const authorRoles = new Set(["admin", "author"]);

export function problem(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const bytes = await scrypt(password, salt, 64, scryptOptions);
  return `${salt.toString("hex")}:${bytes.toString("hex")}`;
}

async function matchesPassword(password, hash) {
  const [salt, expected] = hash ? hash.split(":") : ["0".repeat(32), "0".repeat(128)];
  const bytes = await scrypt(password, Buffer.from(salt, "hex"), 64, scryptOptions);
  return timingSafeEqual(bytes, Buffer.from(expected, "hex")) && Boolean(hash);
}

export function sessionToken(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)datamoon_session=([a-f0-9]{64})(?=;|$)/)?.[1];
  return token && digest(token);
}

function cookie(value, age, secure) {
  return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
}

export function requireRole(req, role) {
  if (role === "admin" ? req.user.role !== "admin" : !authorRoles.has(req.user.role)) {
    throw problem(403, role === "admin" ? "Administrator access is required." : "Author access is required.");
  }
}

export function collectionAccess(alias, admin, userId) {
  return `(${admin}::boolean OR COALESCE(
    (SELECT u.owner_id = ${userId} FROM private_uploads u WHERE u.collection_id = ${alias}.id),
    EXISTS (SELECT 1 FROM effective_collection_access ca WHERE ca.user_id = ${userId} AND ca.collection_id = ${alias}.id)))`;
}

export const shareableCollection = alias =>
  `NOT EXISTS (SELECT 1 FROM private_uploads u WHERE u.collection_id = ${alias}.id)`;

export async function requireShareableCollections(db, ids) {
  if (!ids.length) return;
  const { rowCount } = await db.query(`SELECT 1 FROM collections c
    WHERE c.id = ANY($1) AND NOT (${shareableCollection("c")})`, [ids]);
  if (rowCount) throw problem(400, "Private file dashboards cannot be shared.");
}

export async function allowed(db, user, scope, value) {
  if (!Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > 2147483647) return false;
  const tables = {
    collection: ["collections", "effective_collection_access", "collection_id"],
    source: ["sources", "effective_source_access", "source_id"],
  };
  const [table, grants, key] = tables[scope];
  const access = scope === "collection"
    ? collectionAccess("resource", "$2", "$3")
    : `($2::boolean OR EXISTS (SELECT 1 FROM ${grants} g WHERE g.${key} = resource.id AND g.user_id = $3))`;
  const result = await db.query(`SELECT 1 FROM ${table} resource WHERE resource.id = $1 AND ${access}`,
    [value, user.role === "admin", user.id]);
  return result.rowCount > 0;
}

export async function requireAccess(db, user, scope, id) {
  if (!await allowed(db, user, scope, id)) {
    throw problem(403, scope === "source" ? "You do not have access to this data source." : "You do not have access to this collection.");
  }
}

export async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function addUser(client, { name, email, role }, passwordHash) {
  if (!name.trim()) throw problem(400, "Enter a display name.");
  const { rows } = await client.query(`INSERT INTO users (display_name, email, role, password_hash)
    VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING ${userFields}`,
    [name.trim(), email.toLowerCase(), role, passwordHash]);
  if (!rows.length) throw problem(409, "An account already uses that email.");
  return rows[0];
}

export async function registerAccess(app, db, post, { secure, origin, localOrigin, setupToken }) {
  if (setupToken && !/^[a-f0-9]{64}$/.test(setupToken)) {
    throw new Error("DATAMOON_SETUP_TOKEN must be 32 random bytes in lowercase hex.");
  }
  const setupTokenDigest = setupToken ? Buffer.from(digest(setupToken), "hex") : null;
  const { rows: [{ configured }] } = await db.query("SELECT EXISTS (SELECT 1 FROM users) AS configured");
  if (origin && !configured && !setupTokenDigest) {
    throw new Error("Create the first administrator locally or configure DATAMOON_SETUP_TOKEN.");
  }

  async function signIn(reply, user, method = "local", client = db) {
    const token = randomBytes(32).toString("hex");
    await client.query("DELETE FROM sessions WHERE expires_at <= now()");
    await client.query("UPDATE users SET last_login_at = now() WHERE id = $1", [user.id]);
    await client.query("INSERT INTO sessions (token_hash, user_id, expires_at, created_at, method) VALUES ($1, $2, now() + $3 * interval '1 second', now(), $4)",
      [digest(token), user.id, sessionAge, method]);
    reply.header("Set-Cookie", cookie(token, sessionAge, secure));
    return { user };
  }

  registerSessionManagement(app, db, post, sessionToken);
  const oidcEnabled = registerOidc(app, db, post, { secure, origin: origin ?? localOrigin, signIn });
  app.decorateRequest("user", null);
  const anonymous = new Set(["POST /api/shared-dashboard", "GET /api/session", "POST /api/setup", "POST /api/login", "POST /api/invitations/info", "POST /api/invitations/accept", "GET /api/auth/oidc/start", "GET /api/auth/oidc/callback", "GET /api/guided/google-account/callback"]);
  app.addHook("preHandler", async (req, reply) => {
    if (!req.routeOptions.url?.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    const token = sessionToken(req);
    if (token) {
      const { rows } = await db.query(`SELECT u.id, u.email, u.display_name AS name, u.role, u.can_upload_files AS "canUploadFiles"
        FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [token]);
      req.user = rows[0] ?? null;
    }
    if (!req.user && !anonymous.has(`${req.method} ${req.routeOptions.url}`)) {
      throw problem(401, "Sign in to continue.");
    }
  });

  app.get("/api/session", async req => {
    const { rows: [{ configured }] } = await db.query("SELECT EXISTS (SELECT 1 FROM users) AS configured");
    return { user: req.user, needsSetup: !configured, oidcEnabled,
      ...(!configured && origin && setupTokenDigest ? { setupTokenRequired: true } : {}) };
  });

  // Global concurrency bound protects the event loop and memory from password work.
  let activeChecks = 0;
  let windowStart = 0;
  let failures = 0;
  async function authenticate(work, throttle = false) {
    const now = Date.now();
    if (now - windowStart >= 60_000) {
      windowStart = now;
      failures = 0;
    }
    if (activeChecks >= 2 || (throttle && failures >= 12)) throw problem(429, "Too many attempts. Try again shortly.");
    activeChecks++;
    try {
      return await work();
    } catch (error) {
      if (throttle && [400, 401].includes(error.statusCode)) failures++;
      throw error;
    } finally {
      activeChecks--;
    }
  }

  const timeZoneField = { type: "string", maxLength: 100, default: "" };
  function checkTimeZone(value, personal = false) {
    if (!value || value === "device" || (personal && value === "workspace")) return;
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      if (!/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(value)) throw new RangeError();
    } catch {
      throw problem(400, "Choose a valid time zone.");
    }
  }

  const workspaceAppearance = { enum: ["system", "light", "dark"] };
  app.get("/api/preferences", async req => {
    const { rows: [preferences] } = await db.query(`SELECT u.appearance, u.time_zone AS "timeZone", w.name AS "workspaceName",
      w.time_zone AS "workspaceTimeZone",
      w.appearance AS "workspaceAppearance", s.method = 'local' AS "canChangePassword"
      FROM users u JOIN sessions s ON s.user_id = u.id AND s.token_hash = $2 CROSS JOIN workspace_settings w WHERE u.id = $1`,
    [req.user.id, sessionToken(req)]);
    return preferences;
  });

  post("/api/profile", { name: nameSchema, appearance: { enum: ["workspace", ...workspaceAppearance.enum] }, timeZone: timeZoneField }, async req => {
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a display name.");
    checkTimeZone(req.body.timeZone, true);
    const { rows: [profile] } = await db.query(`UPDATE users SET display_name = $1, appearance = $2,
      time_zone = COALESCE(NULLIF($3, ''), time_zone) WHERE id = $4
      RETURNING display_name AS name, appearance, time_zone AS "timeZone"`, [name, req.body.appearance, req.body.timeZone, req.user.id]);
    return profile;
  });

  post("/api/profile/password", { current: { type: "string", minLength: 1, maxLength: 256 }, password: passwordSchema }, async req =>
    authenticate(async () => {
      const token = sessionToken(req);
      const { rows: [account] } = await db.query(`SELECT u.password_hash, s.method FROM users u
        JOIN sessions s ON s.user_id = u.id AND s.token_hash = $2 WHERE u.id = $1`, [req.user.id, token]);
      if (account?.method !== "local") throw problem(403, "Manage your password with your identity provider.");
      if (!await matchesPassword(req.body.current, account.password_hash)) throw problem(400, "Current password is incorrect.");
      const hash = await hashPassword(req.body.password);
      return transaction(db, async client => {
        const { rowCount } = await client.query(`UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3`,
          [hash, req.user.id, account.password_hash]);
        if (!rowCount) throw problem(409, "Your password changed. Try again with the current password.");
        await client.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [req.user.id, token]);
        return { ok: true };
      });
    }, true));

  post("/api/admin/settings/general", { name: nameSchema, appearance: workspaceAppearance, timeZone: timeZoneField }, async req => {
    requireRole(req, "admin");
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a workspace name.");
    checkTimeZone(req.body.timeZone);
    const { rows: [settings] } = await db.query(`UPDATE workspace_settings SET name = $1, appearance = $2,
      time_zone = COALESCE(NULLIF($3, ''), time_zone)
      RETURNING name AS "workspaceName", appearance AS "workspaceAppearance", time_zone AS "workspaceTimeZone"`,
    [name, req.body.appearance, req.body.timeZone]);
    return settings;
  });

  registerPeople(app, db, post, { emailSchema, passwordSchema, nameSchema, idList, digest,
    createUser: async (client, details, password) => addUser(client, details, await hashPassword(password)),
    authenticate, signIn,
  });

  post("/api/setup", {
    name: nameSchema, email: emailSchema, password: passwordSchema,
    setupToken: { type: "string", maxLength: 64, default: "" },
  }, async (req, reply) => {
    if (origin && (!setupTokenDigest || !timingSafeEqual(Buffer.from(digest(req.body.setupToken), "hex"), setupTokenDigest))) {
      throw problem(403, "Enter the workspace setup code.");
    }
    return authenticate(() => transaction(db, async client => {
      await client.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
      const existing = await client.query("SELECT 1 FROM users LIMIT 1");
      if (existing.rowCount) throw problem(409, "The workspace is already configured.");
      const user = await addUser(client, { ...req.body, role: "admin" }, await hashPassword(req.body.password));
      return signIn(reply, user, "local", client);
    }));
  });

  post("/api/login", { email: emailSchema, password: { type: "string", minLength: 1, maxLength: 256 } }, async (req, reply) => {
    return authenticate(async () => {
      const { rows } = await db.query(`SELECT ${userFields}, password_hash FROM users WHERE email = $1`,
        [req.body.email.toLowerCase()]);
      const record = rows[0];
      if (!await matchesPassword(req.body.password, record?.password_hash)) {
        throw problem(401, "Email or password is incorrect.");
      }
      const { password_hash, ...user } = record;
      return transaction(db, async client => {
        const { rowCount } = await client.query("SELECT 1 FROM users WHERE id = $1 AND password_hash = $2 FOR UPDATE",
          [user.id, password_hash]);
        if (!rowCount) throw problem(401, "Email or password is incorrect.");
        return signIn(reply, user, "local", client);
      });
    }, true);
  });

  post("/api/logout", {}, async (req, reply) => {
    await db.query("DELETE FROM sessions WHERE token_hash = $1", [sessionToken(req)]);
    reply.header("Set-Cookie", cookie("", 0, secure));
    return { ok: true };
  });

  app.get("/api/admin/access", async req => {
    requireRole(req, "admin");
    const [users, collections, sources] = await Promise.all([
      db.query(`SELECT ${userFields},
        ARRAY(SELECT collection_id FROM collection_access WHERE user_id = users.id ORDER BY collection_id) AS "collectionIds",
        ARRAY(SELECT source_id FROM source_access WHERE user_id = users.id ORDER BY source_id) AS "sourceIds"
        FROM users ORDER BY id`),
      db.query(`SELECT id, name FROM collections c WHERE ${shareableCollection("c")} ORDER BY id`),
      db.query("SELECT id, name FROM sources ORDER BY id"),
    ]);
    return { users: users.rows, collections: collections.rows, sources: sources.rows };
  });

  post("/api/admin/users", {
    name: nameSchema, email: emailSchema, password: passwordSchema,
    role: { enum: ["admin", "author", "viewer"] },
  }, async req => {
    requireRole(req, "admin");
    return authenticate(async () => addUser(db, req.body, await hashPassword(req.body.password)));
  });

  post("/api/admin/collections", { name: nameSchema }, async req => {
    requireRole(req, "admin");
    const name = req.body.name.trim();
    if (!name) throw problem(400, "Enter a collection name.");
    const { rows } = await db.query("INSERT INTO collections(name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id, name", [name]);
    if (!rows.length) throw problem(409, "A collection already uses that name.");
    return rows[0];
  });

  post("/api/admin/grants", {
    userId: { type: "integer", minimum: 1 }, collectionIds: idList, sourceIds: idList, ...permissionReviewFields,
  }, async req => {
    requireRole(req, "admin");
    const { userId, collectionIds, sourceIds } = req.body;
    return transaction(db, async client => {
      await lockPermissionChanges(client);
      const { rows } = await client.query("SELECT role FROM users WHERE id = $1 FOR UPDATE", [userId]);
      if (!rows.length) throw problem(404, "Account not found.");
      if (rows[0].role === "admin") throw problem(400, "Administrators already have full access.");
      await requireShareableCollections(client, collectionIds);
      const review = await reviewPermissionChanges(client, "user", req.body);
      if (review) return review;
      await client.query("DELETE FROM collection_access WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM source_access WHERE user_id = $1", [userId]);
      await client.query("INSERT INTO collection_access SELECT $1, unnest($2::integer[])", [userId, collectionIds]);
      await client.query("INSERT INTO source_access SELECT $1, unnest($2::integer[])", [userId, sourceIds]);
      return { ok: true };
    });
  });
}
