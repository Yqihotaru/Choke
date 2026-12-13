-- 市场求购单：买家按卡定义（card_id）出价，下单时整笔价款冻结（从金币里扣掉），
-- 成交 / 撤单 / 7 天过期时结算或原额退回；成交税由卖家承担，求购方不收税。
CREATE TABLE IF NOT EXISTS market_bids (
  id serial PRIMARY KEY,
  buyer_id text NOT NULL,
  card_id text NOT NULL,
  price integer NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_bids_status_idx ON market_bids (status);
CREATE INDEX IF NOT EXISTS market_bids_card_price_idx ON market_bids (card_id, price DESC) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS market_bids_buyer_idx ON market_bids (buyer_id) WHERE status = 'active';
-- 同一个买家对同一张卡同时只能有一条 active 求购；filled / cancelled / expired 留作历史
CREATE UNIQUE INDEX IF NOT EXISTS market_bids_active_buyer_card_idx ON market_bids (buyer_id, card_id) WHERE status = 'active';
