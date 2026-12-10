CREATE TABLE IF NOT EXISTS glossary_terms (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  owner_id integer REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL,
  definition text NOT NULL,
  synonyms text[] NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS glossary_terms_name ON glossary_terms(collection_id, lower(name));
