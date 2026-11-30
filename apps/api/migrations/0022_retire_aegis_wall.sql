-- 下线坦克技能「绝对守护」(tank_aegis_wall)：它只做 +1 档防御，1AP 的【防御】按钮就能做到，纯属冗余。
-- 存量卡上的它换成同职业的另一个技能，优先级 磐石誓约 > 反震壁垒 > 重盾破阵，跳过卡上已有的。
UPDATE user_cards SET skill_refs = (
  SELECT jsonb_agg(CASE WHEN e->>'skillId' = 'tank_aegis_wall' THEN jsonb_set(e, '{skillId}', '"tank_iron_oath"') ELSE e END ORDER BY ord)
  FROM jsonb_array_elements(skill_refs) WITH ORDINALITY AS t(e, ord)
)
WHERE skill_refs @> '[{"skillId":"tank_aegis_wall"}]'::jsonb
  AND NOT skill_refs @> '[{"skillId":"tank_iron_oath"}]'::jsonb;

UPDATE user_cards SET skill_refs = (
  SELECT jsonb_agg(CASE WHEN e->>'skillId' = 'tank_aegis_wall' THEN jsonb_set(e, '{skillId}', '"tank_thorns_matrix"') ELSE e END ORDER BY ord)
  FROM jsonb_array_elements(skill_refs) WITH ORDINALITY AS t(e, ord)
)
WHERE skill_refs @> '[{"skillId":"tank_aegis_wall"}]'::jsonb
  AND NOT skill_refs @> '[{"skillId":"tank_thorns_matrix"}]'::jsonb;

UPDATE user_cards SET skill_refs = (
  SELECT jsonb_agg(CASE WHEN e->>'skillId' = 'tank_aegis_wall' THEN jsonb_set(e, '{skillId}', '"tank_gold_crush"') ELSE e END ORDER BY ord)
  FROM jsonb_array_elements(skill_refs) WITH ORDINALITY AS t(e, ord)
)
WHERE skill_refs @> '[{"skillId":"tank_aegis_wall"}]'::jsonb
  AND NOT skill_refs @> '[{"skillId":"tank_gold_crush"}]'::jsonb;
