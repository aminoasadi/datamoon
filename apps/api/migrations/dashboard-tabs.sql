CREATE TABLE IF NOT EXISTS dashboard_tabs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  name text NOT NULL
);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS dashboard_tab_id integer REFERENCES dashboard_tabs(id) ON DELETE SET NULL;
