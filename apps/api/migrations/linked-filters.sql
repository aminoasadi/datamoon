CREATE TABLE IF NOT EXISTS dashboard_filter_links (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  parent_key text NOT NULL,
  child_key text NOT NULL,
  schema_name text NOT NULL,
  table_name text NOT NULL,
  parent_column text NOT NULL,
  child_column text NOT NULL,
  UNIQUE (collection_id, child_key)
);
