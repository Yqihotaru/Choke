ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS is_protected boolean NOT NULL DEFAULT false;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false;
