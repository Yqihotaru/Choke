-- 聊天消息撤回 + 引用回复（频道和私聊都有）。可以重复执行。
-- recalled_at：发言人自己撤回的时间（发出后 2 分钟内，见 packages/shared/src/chat.ts 的 CHAT_RECALL_WINDOW_MS）。
--   和管理员删除（chat_messages.deleted_at）分开：撤回的消息照样出现在历史里，只显示「xxx 撤回了一条消息」；
--   正文、卡牌留在库里给举报和管理取证，消息视图不再返回。
-- reply_to_id：引用回复的那条消息。频道只能引用同频道的、私聊只能引用同一对话里的，由服务端校验。
-- 按项目约定不加外键：原消息被撤回或删除后，引用方显示「原消息已撤回 / 已删除」。
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS recalled_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reply_to_id bigint;
ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS recalled_at timestamptz;
ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS reply_to_id bigint;
