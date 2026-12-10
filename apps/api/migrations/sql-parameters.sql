ALTER TABLE questions ADD COLUMN IF NOT EXISTS sql_parameters jsonb NOT NULL DEFAULT '[]';
