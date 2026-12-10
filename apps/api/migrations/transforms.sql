CREATE TABLE IF NOT EXISTS data_transforms (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  source_id integer NOT NULL REFERENCES sources(id),
  model_id integer REFERENCES models(id) ON DELETE RESTRICT,
  sql text,
  output_table text NOT NULL UNIQUE,
  output_source_id integer REFERENCES sources(id),
  output_columns jsonb,
  interval_minutes integer CHECK (interval_minutes BETWEEN 1 AND 43200),
  next_run timestamptz,
  queued_manually boolean NOT NULL DEFAULT false,
  last_status text,
  last_run timestamptz,
  last_success timestamptz,
  row_count integer,
  CHECK ((model_id IS NULL) <> (sql IS NULL))
);
CREATE INDEX IF NOT EXISTS data_transforms_due ON data_transforms (next_run) WHERE next_run IS NOT NULL;
ALTER TABLE job_runs DROP CONSTRAINT IF EXISTS job_runs_kind_check;
ALTER TABLE job_runs ADD CONSTRAINT job_runs_kind_check CHECK (kind IN ('metadata', 'alert', 'dashboard', 'transform'));
