CREATE TABLE IF NOT EXISTS sql_snippets (
  name text PRIMARY KEY,
  sql text NOT NULL
);

ALTER TABLE sql_snippets ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
