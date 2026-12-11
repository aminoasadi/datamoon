ALTER TABLE email_schedules ADD COLUMN IF NOT EXISTS dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE;
ALTER TABLE email_schedules ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'slack'));
ALTER TABLE email_schedules ADD COLUMN IF NOT EXISTS attachment text NOT NULL DEFAULT 'none' CHECK (attachment IN ('none', 'csv', 'xlsx'));
ALTER TABLE email_schedules ADD COLUMN IF NOT EXISTS filters jsonb NOT NULL DEFAULT '{}';

ALTER TABLE data_transforms ADD COLUMN IF NOT EXISTS incremental_key text;
ALTER TABLE data_transforms ADD COLUMN IF NOT EXISTS watermark_column text;

CREATE TABLE IF NOT EXISTS background_queries (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_revision integer NOT NULL,
  input jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  finished_at timestamptz,
  result jsonb,
  error text
);
CREATE INDEX IF NOT EXISTS background_queries_pending ON background_queries (id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS background_queries_user ON background_queries (user_id, id DESC);
