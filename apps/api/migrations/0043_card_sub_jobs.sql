-- 为每张卡实例增加静态子职业（sub_job）与单卡已解锁子职业列表（unlocked_sub_jobs）
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS sub_job text;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS unlocked_sub_jobs jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 回填存量卡：按大职业赋予默认子职业，并写入该卡已解锁集合
UPDATE user_cards AS uc
SET
  sub_job = CASE c.job
    WHEN 'tank' THEN 'bulwark'
    WHEN 'warrior' THEN 'berserker'
    WHEN 'mage' THEN 'warlock'
    WHEN 'support' THEN 'dancer'
    ELSE NULL
  END,
  unlocked_sub_jobs = CASE c.job
    WHEN 'tank' THEN '["bulwark"]'::jsonb
    WHEN 'warrior' THEN '["berserker"]'::jsonb
    WHEN 'mage' THEN '["warlock"]'::jsonb
    WHEN 'support' THEN '["dancer"]'::jsonb
    ELSE '[]'::jsonb
  END
FROM cards AS c
WHERE uc.card_id = c.id AND uc.sub_job IS NULL;

-- 切换子职业会改变四维权重，触发缓存 bp 作废
DROP TRIGGER IF EXISTS user_cards_bp_invalidate ON user_cards;
CREATE TRIGGER user_cards_bp_invalidate
  BEFORE UPDATE OF level, constellation, roll_bp, trait_id, card_id, skill_refs, sub_job ON user_cards
  FOR EACH ROW
  WHEN (
    OLD.level IS DISTINCT FROM NEW.level
    OR OLD.constellation IS DISTINCT FROM NEW.constellation
    OR OLD.roll_bp IS DISTINCT FROM NEW.roll_bp
    OR OLD.trait_id IS DISTINCT FROM NEW.trait_id
    OR OLD.card_id IS DISTINCT FROM NEW.card_id
    OR OLD.skill_refs IS DISTINCT FROM NEW.skill_refs
    OR OLD.sub_job IS DISTINCT FROM NEW.sub_job
  )
  EXECUTE FUNCTION user_cards_bp_invalidate();
