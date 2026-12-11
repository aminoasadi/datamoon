CREATE TABLE IF NOT EXISTS viewer_data_policies (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  schema_name text NOT NULL,
  table_name text NOT NULL,
  columns text[] NOT NULL,
  row_filter jsonb,
  PRIMARY KEY (user_id, source_id, schema_name, table_name)
);

CREATE TABLE IF NOT EXISTS dashboard_shares (
  id uuid PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  dashboard_id integer REFERENCES dashboards(id) ON DELETE CASCADE,
  viewer_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('guest', 'embed')),
  frame_origin text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS dashboard_shares_dashboard ON dashboard_shares (collection_id, dashboard_id);
