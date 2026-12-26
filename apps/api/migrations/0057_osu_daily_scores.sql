-- 每个重置日每位玩家只保留一条最好成绩。通过记录仍由 osu_score_claims 管理。
CREATE TABLE IF NOT EXISTS osu_daily_scores (
  day_key text NOT NULL,
  user_id text NOT NULL,
  score_id bigint NOT NULL UNIQUE,
  beatmap_id integer NOT NULL,
  version text,
  stars double precision,
  accuracy double precision NOT NULL,
  rank text NOT NULL,
  pp double precision,
  max_combo integer,
  total_score bigint,
  statistics jsonb,
  perfect_combo boolean,
  mods jsonb NOT NULL,
  ended_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day_key, user_id)
);
CREATE INDEX IF NOT EXISTS osu_daily_scores_rank_idx
  ON osu_daily_scores (day_key, pp DESC NULLS LAST, accuracy DESC, ended_at, score_id);
