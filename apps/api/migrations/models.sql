CREATE TABLE IF NOT EXISTS models (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id),
  source_id integer NOT NULL REFERENCES sources(id),
  name text NOT NULL,
  sql text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS models_collection_name ON models(collection_id, lower(name));

ALTER TABLE models ADD COLUMN IF NOT EXISTS metric_definition jsonb;
