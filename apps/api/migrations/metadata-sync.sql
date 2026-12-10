ALTER TABLE sources
  ADD COLUMN IF NOT EXISTS metadata_catalog jsonb,
  ADD COLUMN IF NOT EXISTS metadata_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS metadata_tables integer,
  ADD COLUMN IF NOT EXISTS metadata_columns integer,
  ADD COLUMN IF NOT EXISTS metadata_last_attempt timestamptz,
  ADD COLUMN IF NOT EXISTS metadata_last_success timestamptz,
  ADD COLUMN IF NOT EXISTS metadata_last_change timestamptz,
  ADD COLUMN IF NOT EXISTS metadata_failed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS metadata_next_sync timestamptz NOT NULL DEFAULT now();
