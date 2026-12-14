-- 拉黑与举报。
-- 拉黑：blocker 不想再看到 blocked 的发言，也不接收对方的私聊、关注和 @。
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id text NOT NULL,
  blocked_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks (blocked_id, blocker_id);

-- 举报。kind = channel（频道消息）/ dm（私聊消息）/ player（玩家本人）。
-- evidence 是举报当时存下的被举报消息和前后几条（见 ReportEvidenceLine），管理员只看这份，不翻别人的私聊。
-- status = open / dismissed（驳回）/ actioned（已处理，action 记做了什么）。
CREATE TABLE IF NOT EXISTS chat_reports (
  id bigserial PRIMARY KEY,
  reporter_id text NOT NULL,
  kind text NOT NULL,
  target_user_id text NOT NULL,
  target_name text NOT NULL DEFAULT '',
  message_id bigint,
  channel text,
  reason text NOT NULL,
  note text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open',
  action text,
  handled_by text,
  handled_at timestamptz,
  handled_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 同一个人不能重复举报同一条消息；对同一个玩家，上一条还没处理完之前不能再举报
CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_message_uniq
  ON chat_reports (reporter_id, kind, message_id) WHERE message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_player_open_uniq
  ON chat_reports (reporter_id, target_user_id) WHERE kind = 'player' AND status = 'open';
CREATE INDEX IF NOT EXISTS chat_reports_status_idx ON chat_reports (status, id DESC);
CREATE INDEX IF NOT EXISTS chat_reports_reporter_idx ON chat_reports (reporter_id, created_at DESC);
