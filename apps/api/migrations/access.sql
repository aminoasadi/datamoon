CREATE TABLE IF NOT EXISTS users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'author', 'viewer'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS collections (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE
);
INSERT INTO collections(name) VALUES ('General') ON CONFLICT DO NOTHING;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS collection_id integer REFERENCES collections(id);
UPDATE questions SET collection_id = (SELECT id FROM collections WHERE name = 'General') WHERE collection_id IS NULL;
ALTER TABLE questions ALTER COLUMN collection_id SET NOT NULL;
CREATE TABLE IF NOT EXISTS collection_access (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, collection_id)
);
CREATE TABLE IF NOT EXISTS source_access (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, source_id)
);
