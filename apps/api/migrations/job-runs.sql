CREATE TABLE IF NOT EXISTS job_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('metadata', 'alert', 'dashboard')),
  job_id integer NOT NULL,
  label text NOT NULL,
  status text NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('manual', 'scheduled')),
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS job_runs_finished_idx ON job_runs (finished_at DESC);
ALTER TABLE email_schedules ADD COLUMN IF NOT EXISTS queued_manually boolean NOT NULL DEFAULT false;

ALTER TABLE job_runs ADD COLUMN IF NOT EXISTS model_label text;
