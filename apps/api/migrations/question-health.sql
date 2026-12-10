CREATE TABLE IF NOT EXISTS question_health (
  question_id integer PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL,
  error_reason text,
  failure_count integer NOT NULL DEFAULT 1 CHECK (failure_count > 0)
);
