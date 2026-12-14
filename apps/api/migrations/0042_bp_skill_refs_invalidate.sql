-- 技能（skill_refs）和职业（cards.job）进入 BP 公式后，变更时将对应卡的缓存 bp 置 NULL 重算。
DROP TRIGGER IF EXISTS user_cards_bp_invalidate ON user_cards;
CREATE TRIGGER user_cards_bp_invalidate
  BEFORE UPDATE OF level, constellation, roll_bp, trait_id, card_id, skill_refs ON user_cards
  FOR EACH ROW
  WHEN (
    OLD.level IS DISTINCT FROM NEW.level
    OR OLD.constellation IS DISTINCT FROM NEW.constellation
    OR OLD.roll_bp IS DISTINCT FROM NEW.roll_bp
    OR OLD.trait_id IS DISTINCT FROM NEW.trait_id
    OR OLD.card_id IS DISTINCT FROM NEW.card_id
    OR OLD.skill_refs IS DISTINCT FROM NEW.skill_refs
  )
  EXECUTE FUNCTION user_cards_bp_invalidate();

DROP TRIGGER IF EXISTS cards_bp_invalidate ON cards;
CREATE TRIGGER cards_bp_invalidate
  AFTER UPDATE OF rarity, card_type, verified_trait_id, job ON cards
  FOR EACH ROW
  WHEN (
    OLD.rarity IS DISTINCT FROM NEW.rarity
    OR OLD.card_type IS DISTINCT FROM NEW.card_type
    OR OLD.verified_trait_id IS DISTINCT FROM NEW.verified_trait_id
    OR OLD.job IS DISTINCT FROM NEW.job
  )
  EXECUTE FUNCTION cards_bp_invalidate();

-- 清空全部存量缓存，下次翻看卡册或排序时按新四段式 BP 公式懒重算
UPDATE user_cards SET bp = NULL;
