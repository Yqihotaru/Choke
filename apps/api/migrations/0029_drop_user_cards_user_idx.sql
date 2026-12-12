-- user_cards_user_idx (user_id) 被 user_cards_user_obtained_idx (user_id, obtained_at) 和 user_cards_user_card_idx (user_id, card_id) 的前缀覆盖，删掉以减少写入开销
DROP INDEX IF EXISTS user_cards_user_idx;
