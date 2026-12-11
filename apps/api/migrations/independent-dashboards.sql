CREATE TABLE IF NOT EXISTS dashboards (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  name text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS dashboards_collection_name ON dashboards (collection_id, lower(name));

ALTER TABLE questions ADD COLUMN IF NOT EXISTS dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE;
ALTER TABLE dashboard_tabs ADD COLUMN IF NOT EXISTS dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE;
ALTER TABLE dashboard_filter_links ADD COLUMN IF NOT EXISTS dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE;
ALTER TABLE dashboard_filter_links DROP CONSTRAINT IF EXISTS dashboard_filter_links_collection_id_child_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_filter_links_default_key
  ON dashboard_filter_links (collection_id, child_key) WHERE dashboard_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_filter_links_named_key
  ON dashboard_filter_links (dashboard_id, child_key) WHERE dashboard_id IS NOT NULL;
DROP INDEX IF EXISTS dashboard_tabs_collection_name;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_tabs_default_name
  ON dashboard_tabs (collection_id, lower(name)) WHERE dashboard_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dashboard_tabs_named_name
  ON dashboard_tabs (dashboard_id, lower(name)) WHERE dashboard_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS questions_dashboard_cards ON questions (collection_id, dashboard_id) WHERE on_dashboard;

CREATE TABLE IF NOT EXISTS dashboard_views (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE,
  owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  filters jsonb NOT NULL
);
ALTER TABLE dashboard_views ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS dashboard_views_owner ON dashboard_views (collection_id, dashboard_id, owner_id, created_at DESC);
