-- 种植园主状态：已开垦块数、每日抽鞭子与偷菜计数、打工席（最多2个）+ 看门狗（slot=2）、被咬后的肿手截止时间
CREATE TABLE IF NOT EXISTS plantation_states (
  user_id text PRIMARY KEY,
  unlocked_plots integer NOT NULL DEFAULT 4,
  whip_day text NOT NULL DEFAULT '',
  whip_used integer NOT NULL DEFAULT 0,
  steal_day text NOT NULL DEFAULT '',
  steal_used integer NOT NULL DEFAULT 0,
  swollen_until bigint NOT NULL DEFAULT 0,
  workers jsonb NOT NULL DEFAULT '[]'::jsonb,
  guard_user_card_id integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 农田地块：每格独立记录作物、种下时间、抽鞭子累计加速毫秒数，以及被偷走的累计比例与偷过的邻居
CREATE TABLE IF NOT EXISTS plantation_plots (
  user_id text NOT NULL,
  slot integer NOT NULL,
  crop_id text NOT NULL,
  planted_at bigint NOT NULL,
  boost_ms bigint NOT NULL DEFAULT 0,
  stolen_percent integer NOT NULL DEFAULT 0,
  stolen_by jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (user_id, slot)
);

-- 种植园动态日记：播种、督促吐槽、收获战报、偷菜与被咬
CREATE TABLE IF NOT EXISTS plantation_logs (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  kind text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS plantation_logs_user_id_idx ON plantation_logs (user_id, id DESC);

-- 邻居关系：双向各存一行，串门与偷菜只认这张表
CREATE TABLE IF NOT EXISTS plantation_friends (
  user_id text NOT NULL,
  friend_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, friend_user_id)
);
