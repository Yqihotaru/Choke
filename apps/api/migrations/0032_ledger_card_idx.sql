-- 为卡牌全服统计、个人撕卡数与单卡流转历史提供索引
CREATE INDEX IF NOT EXISTS ledger_kind_ref_idx ON ledger_entries (kind, ref);
CREATE INDEX IF NOT EXISTS ledger_user_card_idx ON ledger_entries (user_card_id) WHERE user_card_id IS NOT NULL;
