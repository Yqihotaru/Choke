-- 私下定向交易：发起方点名一位玩家，双方各放 0–5 张卡 + 单向金币，48 小时内对方接受才成交。
-- 创建时发起方的卡被锁住（pending 且未过期期间不能分解 / 挂市场 / 进卡组 / 出征），付出的金币整笔冻结；
-- 撤回 / 拒绝 / 过期都解锁并退回冻结金币，发起手续费不退。coins 为正表示发起方付给接收方，为负表示接收方付给发起方。
CREATE TABLE IF NOT EXISTS private_trades (
  id serial PRIMARY KEY,
  initiator_id text NOT NULL,
  recipient_id text NOT NULL,
  initiator_card_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  recipient_card_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  coins integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS private_trades_initiator_idx ON private_trades (initiator_id, id DESC);
CREATE INDEX IF NOT EXISTS private_trades_recipient_idx ON private_trades (recipient_id, id DESC);
CREATE INDEX IF NOT EXISTS private_trades_pending_idx ON private_trades (expires_at) WHERE status = 'pending';
