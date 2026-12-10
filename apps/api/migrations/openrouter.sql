CREATE TABLE IF NOT EXISTS ai_openrouter_settings (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sealed_key text NOT NULL,
  model text NOT NULL
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_daily_limit integer CHECK (ai_daily_limit BETWEEN 1 AND 100000);

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  calls integer NOT NULL DEFAULT 1 CHECK (calls > 0),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS ai_instance_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true,
  share_rows boolean NOT NULL DEFAULT true
);
INSERT INTO ai_instance_policy (singleton) VALUES (true) ON CONFLICT DO NOTHING;

ALTER TABLE ai_instance_policy ADD COLUMN IF NOT EXISTS default_model text NOT NULL DEFAULT 'openrouter/auto';
ALTER TABLE ai_instance_policy ADD COLUMN IF NOT EXISTS allow_personal_models boolean NOT NULL DEFAULT true;
ALTER TABLE ai_instance_policy ADD COLUMN IF NOT EXISTS execute_queries boolean NOT NULL DEFAULT true;
ALTER TABLE ai_instance_policy ADD COLUMN IF NOT EXISTS suggestions_collection_id integer REFERENCES collections(id) ON DELETE SET NULL;
