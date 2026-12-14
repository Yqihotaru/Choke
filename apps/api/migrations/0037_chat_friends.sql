-- 聊天与好友：关注关系、频道消息、私聊、已读游标、禁言。
-- 关注是单向的：互相关注 = 好友，单向 = 已关注 / 关注了你（不用再存一张好友表）。
CREATE TABLE IF NOT EXISTS user_follows (
  follower_id text NOT NULL,
  followee_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);

CREATE INDEX IF NOT EXISTS user_follows_followee_idx ON user_follows (followee_id, follower_id);

-- 频道消息。kind = text（玩家发言）/ pull（开包播报）；card 是发出时的卡牌快照；mentions 是被 @ 到的用户 id 数组。
-- 删除是软删除，留下谁删的，方便管理员复查。
CREATE TABLE IF NOT EXISTS chat_messages (
  id bigserial PRIMARY KEY,
  channel text NOT NULL,
  sender_id text NOT NULL,
  kind text NOT NULL DEFAULT 'text',
  body text NOT NULL DEFAULT '',
  card jsonb,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  deleted_by text
);

CREATE INDEX IF NOT EXISTS chat_messages_channel_idx ON chat_messages (channel, id DESC);

CREATE TABLE IF NOT EXISTS direct_messages (
  id bigserial PRIMARY KEY,
  sender_id text NOT NULL,
  recipient_id text NOT NULL,
  body text NOT NULL DEFAULT '',
  card jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS direct_messages_pair_idx ON direct_messages (sender_id, recipient_id, id DESC);
CREATE INDEX IF NOT EXISTS direct_messages_inbox_idx ON direct_messages (recipient_id, sender_id, id DESC);

-- 已读游标：scope 是 'channel:<频道>' 或 'dm:<对方用户 id>'，last_read_id 之前的都算已读。
CREATE TABLE IF NOT EXISTS chat_read_cursors (
  user_id text NOT NULL,
  scope text NOT NULL,
  last_read_id bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, scope)
);

CREATE TABLE IF NOT EXISTS chat_mutes (
  user_id text PRIMARY KEY,
  muted_until timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '',
  muted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
