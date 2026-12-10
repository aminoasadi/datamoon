ALTER TABLE users ADD COLUMN IF NOT EXISTS appearance text NOT NULL DEFAULT 'workspace'
  CHECK (appearance IN ('workspace', 'system', 'light', 'dark'));

CREATE TABLE IF NOT EXISTS workspace_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  name text NOT NULL DEFAULT 'DataMoon',
  appearance text NOT NULL DEFAULT 'light' CHECK (appearance IN ('system', 'light', 'dark'))
);
INSERT INTO workspace_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

ALTER TABLE users ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'workspace';
ALTER TABLE workspace_settings ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'device';
