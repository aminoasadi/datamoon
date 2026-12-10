import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { csvReaderUrl } from "./csv-uploads.mjs";
import { connectorFor, sourceEngine } from "./connectors.mjs";
import { collectCatalog, registerMetadataSync, storeCatalog, tableNames } from "./metadata-sync.mjs";
import { problem, requireRole, transaction } from "./access.mjs";

const text = { type: "string", minLength: 1, maxLength: 200 };
const passwordField = { type: "string", maxLength: 2048 };
const versionField = { type: "integer", minimum: 1, maximum: 2147483647 };
const fields = {
  name: text, host: text, port: { type: "integer", minimum: 1, maximum: 65535 },
  database: text, user: text, ssl: { type: "boolean" }, restricted: { type: "boolean", default: false },
};

export function registerSources(app, db, post, key) {
  function seal(password) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
  }

  function unseal(value) {
    const payload = Buffer.from(value, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
    decipher.setAuthTag(payload.subarray(12, 28));
    return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
  }

  async function getSource(id) {
    if (!/^[1-9]\d*$/.test(String(id)) || Number(id) > 2147483647) throw problem(404, "Connection not found.");
    const { rows } = await db.query("SELECT id, name, revision, settings FROM sources WHERE id = $1", [id]);
    if (!rows.length) throw problem(404, "Connection not found.");
    return rows[0];
  }

  function credentials({ settings }) {
    if (settings.managed === "csv") {
      if (!csvReaderUrl) throw problem(503, "CSV storage is not configured.");
      return { engine: "postgres", connectionString: csvReaderUrl };
    }
    return { ...settings, password: unseal(settings.password) };
  }
  const syncMetadata = registerMetadataSync(app, db, credentials);

  async function dependencies(id) {
    const { rows } = await db.query(`SELECT q.id, q.name, c.name AS collection,
      q.visual_query IS NOT NULL AS "isVisual", q.on_dashboard AS "onDashboard", false AS "isModel"
      FROM questions q JOIN collections c ON c.id = q.collection_id WHERE q.source_id = $1
      UNION ALL
      SELECT m.id, m.name, c.name AS collection, false, false, true
      FROM models m JOIN collections c ON c.id = m.collection_id WHERE m.source_id = $1
      ORDER BY collection, name, id`, [id]);
    return rows;
  }

  function assertRevision(current, revision) {
    if (current.revision !== revision) throw problem(409, "This connection changed. Reopen it and try again.");
  }

  function clean({ name, host, port, database, user, ssl, restricted }, engine) {
    if (![name, host, database, user].every(value => value.trim())) {
      throw problem(400, "Enter a connection name, host, database, and username.");
    }
    if (restricted && engine !== "postgres") throw problem(400, "Scoped credentials are available for PostgreSQL.");
    return { name: name.trim(), settings: { host: host.trim(), port, database, user, ssl, engine, restricted } };
  }

  post("/api/sources", { ...fields, engine: { ...sourceEngine, default: "postgres" }, password: passwordField }, async req => {
    requireRole(req, "admin");
    const { name, settings } = clean(req.body, req.body.engine);
    const password = req.body.password;
    const catalog = await collectCatalog({ ...settings, password });
    return transaction(db, async client => {
      const { rows } = await client.query("INSERT INTO sources(name, settings) VALUES ($1, $2) RETURNING id, name",
        [name, { ...settings, password: seal(password) }]);
      await storeCatalog(client, rows[0].id, catalog);
      return { ...rows[0], engine: settings.engine, tables: tableNames(catalog.catalog) };
    });
  });

  app.get("/api/admin/sources/:id", async req => {
    requireRole(req, "admin");
    const { id, name, revision, settings: { host, port, database, user, ssl, restricted = false, engine = "postgres" } } = await getSource(req.params.id);
    return { id, name, revision, host, port, database, user, ssl, restricted, engine, dependencies: await dependencies(id) };
  });

  post("/api/admin/sources/:id/test", {}, async req => {
    requireRole(req, "admin");
    const source = await getSource(req.params.id);
    const tables = await connectorFor(source.settings).discover(credentials(source));
    return { name: source.name, tableCount: tables.length };
  });

  post("/api/admin/sources/:id/sync", {}, async req => {
    requireRole(req, "admin");
    const { id } = await getSource(req.params.id);
    const status = await syncMetadata(id);
    if (!status) throw problem(409, "Metadata sync is already running. Try again shortly.");
    return status;
  });

  post("/api/admin/sources/:id/update", {
    ...fields, restricted: { type: ["boolean", "null"], default: null }, revision: versionField, password: { ...passwordField, nullable: true },
  }, async req => {
    requireRole(req, "admin");
    const source = await getSource(req.params.id);
    if (source.settings.managed === "csv") throw problem(400, "CSV storage is managed by DataMoon.");
    assertRevision(source, req.body.revision);
    const { name, settings } = clean({ ...req.body, restricted: req.body.restricted ?? source.settings.restricted ?? false }, source.settings.engine ?? "postgres");
    const keepPassword = req.body.password === null;
    const password = keepPassword ? unseal(source.settings.password) : req.body.password;
    const catalog = await collectCatalog({ ...settings, password });
    return transaction(db, async client => {
      const { rows } = await client.query(`UPDATE sources SET name = $1, settings = $2, revision = revision + 1
        WHERE id = $3 AND revision = $4 RETURNING id, name`,
      [name, { ...settings, password: keepPassword ? source.settings.password : seal(password) }, source.id, source.revision]);
      if (!rows.length) throw problem(409, "This connection changed. Reopen it and try again.");
      await storeCatalog(client, source.id, catalog);
      return { ...rows[0], tableCount: catalog.tableCount };
    });
  });

  post("/api/admin/sources/:id/remove", { revision: versionField }, async req => {
    requireRole(req, "admin");
    const source = await getSource(req.params.id);
    if (source.settings.managed === "csv") throw problem(400, "CSV storage is managed by DataMoon.");
    assertRevision(source, req.body.revision);
    const conflict = () => problem(409, "Saved charts or models depend on this connection. Review the current dependencies before removing it.");
    if ((await dependencies(source.id)).length) throw conflict();
    try {
      const result = await db.query("DELETE FROM sources WHERE id = $1 AND revision = $2", [source.id, source.revision]);
      if (!result.rowCount) throw problem(409, "This connection changed. Reopen it and try again.");
    } catch (error) {
      // The questions foreign key covers a chart saved after the dependency check.
      if (error.code === "23503") throw conflict();
      throw error;
    }
    return { ok: true };
  });

  return { sourceSettings: async id => credentials(await getSource(id)), syncMetadata };
}
