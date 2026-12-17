-- 玩家进度版本号：教程步骤、等级经验、osu! 绑定状态每变一次就在同一条 UPDATE 里原子加 1。
-- 前端按它判断回包新旧（只收版本更大的完整快照），替代毫秒时间戳 progress_updated_at
-- （时间戳取的是调用方的 Date.now()，和落库顺序不一定一致，绑定也不会更新它）。
ALTER TABLE users ADD COLUMN IF NOT EXISTS progress_version bigint NOT NULL DEFAULT 0;
