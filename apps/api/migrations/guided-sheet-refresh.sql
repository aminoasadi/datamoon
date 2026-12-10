CREATE TABLE IF NOT EXISTS guided_sheet_refresh (
  collection_id integer PRIMARY KEY REFERENCES collections(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  table_name text NOT NULL UNIQUE CHECK (table_name ~ '^guided_[a-z0-9_]+$'),
  origin jsonb NOT NULL,
  refreshed_at timestamptz
);

ALTER TABLE guided_sheet_refresh ADD COLUMN IF NOT EXISTS interval_minutes integer CHECK (interval_minutes BETWEEN 5 AND 10080);
ALTER TABLE guided_sheet_refresh ADD COLUMN IF NOT EXISTS next_run timestamptz;
ALTER TABLE guided_sheet_refresh ADD COLUMN IF NOT EXISTS last_attempt timestamptz;
ALTER TABLE guided_sheet_refresh ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE guided_sheet_refresh ADD COLUMN IF NOT EXISTS google_refresh_credential text;
