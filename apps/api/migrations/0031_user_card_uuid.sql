-- 每张卡牌实例的公开唯一 UUID（用于 /cards/:uuid 公开详情页与分享，不暴露自增主键）
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS uuid uuid DEFAULT gen_random_uuid();

UPDATE user_cards SET uuid = gen_random_uuid() WHERE uuid IS NULL;

ALTER TABLE user_cards ALTER COLUMN uuid SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS user_cards_uuid_idx ON user_cards (uuid);
