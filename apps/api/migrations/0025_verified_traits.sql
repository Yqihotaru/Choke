-- 本人问卷认领的特质：写在卡定义上（同一 osu 账号的所有卡都覆盖），NULL 表示未认领。
-- 冷却时间记在同一行，改认领时用它判断 30 天冷却。
ALTER TABLE cards ADD COLUMN IF NOT EXISTS verified_trait_id text;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS verified_trait_updated_at timestamptz;
