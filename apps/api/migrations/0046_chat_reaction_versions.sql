-- 每条消息表情状态的版本：贴 / 撤真的改了数据就在同一事务里 +1（改之前已锁住消息行，见 chat/reactions.ts）。
-- 推送、贴表情回包、历史记录都带这个版本，客户端只收比手上更新的快照，旧快照不会盖掉新状态。
-- 没有这一行的消息版本当 0（从没人贴过）。scope / message_id 和 chat_reactions（0044）一致，按项目约定不加外键。
-- 可以重复执行。
CREATE TABLE IF NOT EXISTS chat_reaction_versions (
  scope text NOT NULL,
  message_id bigint NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, message_id)
);
