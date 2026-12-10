CREATE TABLE IF NOT EXISTS email_schedules (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  recipient_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id integer REFERENCES questions(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('alert', 'dashboard')),
  metric text,
  comparison text,
  threshold numeric,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 43200),
  enabled boolean NOT NULL DEFAULT true,
  next_run timestamptz NOT NULL,
  last_run timestamptz,
  last_sent timestamptz,
  last_status text,
  condition_met boolean NOT NULL DEFAULT false,
  CHECK (kind <> 'alert' OR (question_id IS NOT NULL AND metric IS NOT NULL AND comparison IS NOT NULL AND threshold IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS email_schedules_due ON email_schedules (next_run) WHERE enabled;
