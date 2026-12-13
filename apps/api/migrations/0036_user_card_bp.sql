-- 卡实例的战力（BP）落库，卡册按战力排序 / 筛选直接走 SQL 和索引，不再每翻一页把整本卡重算一遍。
-- 战力公式在 packages/shared（battlePowerOf），数据库里不重复实现：这一列由 API 按需算好写入，
-- 数据库只负责「输入变了就把它作废」：下面的触发器把受影响卡的 bp 置为 NULL，
-- 读取前 ensureUserCardBp 只补算 bp 为 NULL 的那几张。所以新增、迁移、升级、换胚子、改认领特质……
-- 不管从哪条写入路径改了战力的输入，都不会漏。迁移本身不回填，旧卡在所有者下次翻卡册时补算。
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS bp integer;

-- 补算时只找 bp 为 NULL 的卡
CREATE INDEX IF NOT EXISTS user_cards_bp_stale_idx ON user_cards (user_id) WHERE bp IS NULL;
-- 按最低战力筛选 / 按战力排序
CREATE INDEX IF NOT EXISTS user_cards_user_bp_idx ON user_cards (user_id, bp);

-- 战力的输入在 user_cards 本身：等级、命座、个体值、特质、卡种。
-- 同一条语句自己写了 bp（补算、回填）时保留它给的值。
CREATE OR REPLACE FUNCTION user_cards_bp_invalidate() RETURNS trigger AS $$
BEGIN
  IF NEW.bp IS NOT DISTINCT FROM OLD.bp THEN
    NEW.bp := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_cards_bp_invalidate ON user_cards;
CREATE TRIGGER user_cards_bp_invalidate
  BEFORE UPDATE OF level, constellation, roll_bp, trait_id, card_id ON user_cards
  FOR EACH ROW
  WHEN (
    OLD.level IS DISTINCT FROM NEW.level
    OR OLD.constellation IS DISTINCT FROM NEW.constellation
    OR OLD.roll_bp IS DISTINCT FROM NEW.roll_bp
    OR OLD.trait_id IS DISTINCT FROM NEW.trait_id
    OR OLD.card_id IS DISTINCT FROM NEW.card_id
  )
  EXECUTE FUNCTION user_cards_bp_invalidate();

-- 战力的输入还包括卡上装备的胚子：槽位增删改，或者胚子自己被强化
CREATE OR REPLACE FUNCTION user_card_slots_bp_invalidate() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE user_cards SET bp = NULL WHERE id = OLD.user_card_id;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    UPDATE user_cards SET bp = NULL WHERE id = NEW.user_card_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_card_slots_bp_invalidate ON user_card_mod_slots;
CREATE TRIGGER user_card_slots_bp_invalidate
  AFTER INSERT OR UPDATE OR DELETE ON user_card_mod_slots
  FOR EACH ROW EXECUTE FUNCTION user_card_slots_bp_invalidate();

CREATE OR REPLACE FUNCTION user_mod_chips_bp_invalidate() RETURNS trigger AS $$
BEGIN
  UPDATE user_cards SET bp = NULL
  WHERE id IN (SELECT user_card_id FROM user_card_mod_slots WHERE chip_id = NEW.id);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS user_mod_chips_bp_invalidate ON user_mod_chips;
CREATE TRIGGER user_mod_chips_bp_invalidate
  AFTER UPDATE OF kind, stars, level, subs ON user_mod_chips
  FOR EACH ROW
  WHEN (
    OLD.kind IS DISTINCT FROM NEW.kind
    OR OLD.stars IS DISTINCT FROM NEW.stars
    OR OLD.level IS DISTINCT FROM NEW.level
    OR OLD.subs IS DISTINCT FROM NEW.subs
  )
  EXECUTE FUNCTION user_mod_chips_bp_invalidate();

-- 还有卡池侧：稀有度、卡种、本人认领的特质变了，所有持有这张卡的实例都要重算
CREATE OR REPLACE FUNCTION cards_bp_invalidate() RETURNS trigger AS $$
BEGIN
  UPDATE user_cards SET bp = NULL WHERE card_id = NEW.id;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS cards_bp_invalidate ON cards;
CREATE TRIGGER cards_bp_invalidate
  AFTER UPDATE OF rarity, card_type, verified_trait_id ON cards
  FOR EACH ROW
  WHEN (
    OLD.rarity IS DISTINCT FROM NEW.rarity
    OR OLD.card_type IS DISTINCT FROM NEW.card_type
    OR OLD.verified_trait_id IS DISTINCT FROM NEW.verified_trait_id
  )
  EXECUTE FUNCTION cards_bp_invalidate();
