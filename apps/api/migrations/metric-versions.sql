ALTER TABLE models ADD COLUMN IF NOT EXISTS metric_revision integer;
CREATE TABLE IF NOT EXISTS metric_versions (
  metric_id integer NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  definition jsonb NOT NULL,
  sql text NOT NULL,
  proposed_by integer REFERENCES users(id) ON DELETE SET NULL,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  decision text CHECK (decision IN ('approved', 'rejected', 'baseline')),
  PRIMARY KEY (metric_id, revision)
);
CREATE UNIQUE INDEX IF NOT EXISTS metric_one_pending ON metric_versions(metric_id) WHERE decision IS NULL;
