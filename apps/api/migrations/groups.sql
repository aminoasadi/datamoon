ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

CREATE TABLE IF NOT EXISTS access_groups (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS access_groups_name ON access_groups (lower(name));

CREATE TABLE IF NOT EXISTS group_members (
  group_id integer NOT NULL REFERENCES access_groups(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_by_user ON group_members (user_id, group_id);

CREATE TABLE IF NOT EXISTS group_collection_access (
  group_id integer NOT NULL REFERENCES access_groups(id) ON DELETE CASCADE,
  collection_id integer NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, collection_id)
);
CREATE TABLE IF NOT EXISTS group_source_access (
  group_id integer NOT NULL REFERENCES access_groups(id) ON DELETE CASCADE,
  source_id integer NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, source_id)
);

CREATE OR REPLACE VIEW effective_collection_access AS
  SELECT user_id, collection_id, NULL::integer AS group_id FROM collection_access
  UNION ALL
  SELECT member.user_id, grant_row.collection_id, member.group_id FROM group_members member
    JOIN group_collection_access grant_row USING (group_id);
CREATE OR REPLACE VIEW effective_source_access AS
  SELECT user_id, source_id, NULL::integer AS group_id FROM source_access
  UNION ALL
  SELECT member.user_id, grant_row.source_id, member.group_id FROM group_members member
    JOIN group_source_access grant_row USING (group_id);

CREATE TABLE IF NOT EXISTS user_invitations (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('author', 'viewer')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS invitation_groups (
  invitation_id integer NOT NULL REFERENCES user_invitations(id) ON DELETE CASCADE,
  group_id integer NOT NULL REFERENCES access_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (invitation_id, group_id)
);
