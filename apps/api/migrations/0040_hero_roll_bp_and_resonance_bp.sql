-- 本体卡个体值固定 105%（1050 千分比）；吞噬共鸣变动时作废本体卡的缓存 bp
UPDATE user_cards
SET roll_bp = 1050, bp = NULL
WHERE card_id LIKE 'hero-%' AND roll_bp <> 1050;

CREATE OR REPLACE FUNCTION hero_resonance_bp_invalidate() RETURNS trigger AS $$
DECLARE
  target_user_id text;
BEGIN
  target_user_id := COALESCE(NEW.user_id, OLD.user_id);
  UPDATE user_cards
  SET bp = NULL
  WHERE user_id = target_user_id AND card_id LIKE 'hero-%';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS hero_resonance_bp_invalidate ON hero_resonance;
CREATE TRIGGER hero_resonance_bp_invalidate
  AFTER INSERT OR UPDATE OR DELETE ON hero_resonance
  FOR EACH ROW EXECUTE FUNCTION hero_resonance_bp_invalidate();
