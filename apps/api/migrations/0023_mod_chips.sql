-- MOD 胚子系统（Design/MOD 系统 v0.1.md §8）：
-- 1) 删掉旧的 user_cards.mods 残留（旧 MOD 触发 / 共鸣逻辑已废弃）；
-- 2) 新增胚子实例、卡上槽位、胚子挂单三张表；
-- 3) users 上加升级素材计数。
ALTER TABLE user_cards DROP COLUMN IF EXISTS mods;

ALTER TABLE users ADD COLUMN IF NOT EXISTS mod_material integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS user_mod_chips (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  kind text NOT NULL,
  stars integer NOT NULL,
  level integer NOT NULL DEFAULT 0,
  subs jsonb NOT NULL,
  bound boolean NOT NULL DEFAULT false,
  obtained_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_mod_chips_user_idx ON user_mod_chips (user_id);

CREATE TABLE IF NOT EXISTS user_card_mod_slots (
  user_card_id integer NOT NULL,
  slot integer NOT NULL,
  chip_id integer NOT NULL,
  PRIMARY KEY (user_card_id, slot)
);
CREATE UNIQUE INDEX IF NOT EXISTS user_card_mod_slots_chip_idx ON user_card_mod_slots (chip_id);

CREATE TABLE IF NOT EXISTS mod_chip_listings (
  id serial PRIMARY KEY,
  seller_id text NOT NULL,
  chip_id integer NOT NULL,
  price integer NOT NULL,
  deposit integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mod_chip_listings_status_idx ON mod_chip_listings (status);
CREATE UNIQUE INDEX IF NOT EXISTS mod_chip_listings_active_chip_idx ON mod_chip_listings (chip_id) WHERE status = 'active';
