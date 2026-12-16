import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { transaction } from "./access.mjs";

const baseSchema = `
  CREATE TABLE IF NOT EXISTS sources (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL,
    settings jsonb NOT NULL
  );
  ALTER TABLE sources ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
  CREATE TABLE IF NOT EXISTS questions (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source_id integer NOT NULL REFERENCES sources(id),
    name text NOT NULL,
    sql text NOT NULL,
    x text NOT NULL,
    y text NOT NULL,
    on_dashboard boolean NOT NULL DEFAULT false
  );
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS visual_query jsonb;
  ALTER TABLE questions ALTER COLUMN sql DROP NOT NULL;
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS chart_type text NOT NULL DEFAULT 'bar';
  ALTER TABLE questions ADD COLUMN IF NOT EXISTS chart_options jsonb NOT NULL DEFAULT '{}';
`;

const migrations = [
  "access.sql",
  "groups.sql",
  "session-management.sql",
  "invitation-email.sql",
  "dashboard-layout.sql",
  "sql-snippets.sql",
  "sql-parameters.sql",
  "dashboard-tabs.sql",
  "linked-filters.sql",
  "independent-dashboards.sql",
  "dashboard-sharing.sql",
  "cross-filter.sql",
  "metadata-sync.sql",
  "csv-uploads.sql",
  "email-schedules.sql",
  "job-runs.sql",
  "models.sql",
  "metric-versions.sql",
  "openrouter.sql",
  "question-health.sql",
  "transforms.sql",
  "profile-settings.sql",
  "application-logs.sql",
  "reporting-and-query-runs.sql",
  "glossary.sql",
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS workspace_mode text CHECK (workspace_mode IN ('simple', 'advanced'))`,
  "guided-sheet-refresh.sql",
  "guided-file-replacement.sql",
];

export async function initializeSchema(db) {
  const statements = [baseSchema, ...await Promise.all(migrations.map(migration =>
    migration.endsWith(".sql") ? readFile(new URL(`./migrations/${migration}`, import.meta.url), "utf8") : migration
  ))];
  const version = createHash("sha256").update(JSON.stringify(statements)).digest("hex");
  await transaction(db, async client => {
    await client.query("SELECT pg_advisory_xact_lock(700413750)");
    await client.query(`CREATE TABLE IF NOT EXISTS datamoon_schema_state (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
      version text NOT NULL
    )`);
    const { rows } = await client.query("SELECT version FROM datamoon_schema_state");
    if (rows[0]?.version === version) return;
    for (const sql of statements) await client.query(sql);
    await client.query(`INSERT INTO datamoon_schema_state(version) VALUES ($1)
      ON CONFLICT (singleton) DO UPDATE SET version = excluded.version`, [version]);
  });
}
