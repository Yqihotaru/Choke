-- 种植园个人签名：好友侧栏展示，玩家自己修改（0026 已在开发库执行过，故单独成文件）
ALTER TABLE plantation_states ADD COLUMN IF NOT EXISTS signature text NOT NULL DEFAULT '';
