-- 与图鉴默认顺序一致，未收集分页逐张查持有索引，满页即可结束。
CREATE INDEX IF NOT EXISTS cards_codex_order_idx ON cards (
  card_type,
  (CASE rarity WHEN 'C' THEN 0 WHEN 'UC' THEN 1 WHEN 'R' THEN 2
    WHEN 'E' THEN 3 WHEN 'L' THEN 4 WHEN 'Mythic' THEN 5
    WHEN 'Prismatic' THEN 6 ELSE -1 END) DESC,
  pp DESC NULLS LAST, id
);
