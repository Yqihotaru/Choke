-- 卡特质：每张卡抽卡时从 content/traits.json 掷一个纯数值词条，之后固定，不可重洗。
-- 旧卡没有抽过特质，保持 NULL（无特质），不回填。
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS trait_id text;
