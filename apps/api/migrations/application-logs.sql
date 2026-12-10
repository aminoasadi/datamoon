CREATE TABLE IF NOT EXISTS application_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  request_id uuid NOT NULL,
  method text NOT NULL,
  route text NOT NULL,
  status integer NOT NULL
);
CREATE INDEX IF NOT EXISTS application_logs_time ON application_logs(occurred_at DESC, id DESC);
