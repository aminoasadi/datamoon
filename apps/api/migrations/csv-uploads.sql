CREATE UNIQUE INDEX IF NOT EXISTS one_csv_upload_source
  ON sources ((settings->>'managed')) WHERE settings->>'managed' = 'csv';

ALTER TABLE users ADD COLUMN IF NOT EXISTS can_upload_files boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS private_uploads (
  table_name text PRIMARY KEY CHECK (table_name ~ '^guided_private_[0-9a-f]{32}$'),
  owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  collection_id integer UNIQUE REFERENCES collections(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS private_upload_cards (
  question_id integer PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  table_name text NOT NULL REFERENCES private_uploads(table_name) ON DELETE CASCADE,
  sql text NOT NULL,
  parameters jsonb NOT NULL
);
