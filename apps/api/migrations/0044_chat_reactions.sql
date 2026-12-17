-- 给消息贴表情。scope = channel（频道消息，message_id 对应 chat_messages.id）/ dm（私聊消息，对应 direct_messages.id）。
-- emoji 是表情编号（见 packages/shared/src/chat-faces.ts）；同一个人对同一条消息的同一种表情只算一次。
-- 按项目约定不加外键：消息软删除后这些行留着不显示，用户注销也不连带删除。
CREATE TABLE IF NOT EXISTS chat_reactions (
  scope text NOT NULL,
  message_id bigint NOT NULL,
  user_id text NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS chat_reactions_message_idx ON chat_reactions (scope, message_id);
