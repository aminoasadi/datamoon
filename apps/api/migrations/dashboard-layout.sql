ALTER TABLE questions ADD COLUMN IF NOT EXISTS card_position bigint;
UPDATE questions SET card_position = id WHERE card_position IS NULL;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS card_width integer NOT NULL DEFAULT 6 CHECK (card_width BETWEEN 3 AND 12);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS card_height integer NOT NULL DEFAULT 4 CHECK (card_height BETWEEN 3 AND 8);
