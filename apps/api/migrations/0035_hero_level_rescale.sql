-- 本体卡等级上限由 12 改为 80，经验改按 Prismatic 表 + 普通卡曲线。
-- 已有本体卡按「投入经验不变」折算：
--   旧：投入 = 稀有度满级总量 × (等级 - 1) / 11 + 当前经验（旧上限 12 级，线性）
--   新：在 Prismatic 总量 550000 的普通曲线上找到最高的、累计经验不超过投入的等级，余量留作当前经验
-- 下面的曲线点与稀有度总量是迁移当时 content/progression.json 的快照，之后改配置不影响这个文件。
WITH curve (lvl, frac) AS (
  VALUES (1, 0::numeric), (15, 0.02), (25, 0.06), (40, 0.2), (60, 0.45), (70, 0.68), (80, 1)
),
seg AS (
  SELECT lvl AS l0, frac AS f0,
         lead(lvl) OVER (ORDER BY lvl) AS l1,
         lead(frac) OVER (ORDER BY lvl) AS f1
  FROM curve
),
lv AS (
  SELECT 1 AS lvl, 0::numeric AS total
  UNION ALL
  SELECT g, round(550000 * (s.f0 + (s.f1 - s.f0) * (g - s.l0)::numeric / (s.l1 - s.l0)))
  FROM generate_series(2, 80) AS g
  JOIN seg s ON g > s.l0 AND g <= s.l1
),
old AS (
  SELECT uc.id,
         round(
           CASE c.rarity
             WHEN 'C' THEN 20000
             WHEN 'UC' THEN 30000
             WHEN 'R' THEN 40000
             WHEN 'E' THEN 220000
             WHEN 'L' THEN 340000
             WHEN 'Mythic' THEN 420000
             ELSE 550000
           END * (least(greatest(uc.level, 1), 12) - 1) / 11.0
         ) + uc.exp AS invested
  FROM user_cards uc
  JOIN cards c ON c.id = uc.card_id
  WHERE c.card_type = 'hero' OR uc.card_id LIKE 'hero-%'
),
target AS (
  SELECT o.id, o.invested,
         (SELECT max(lv.lvl) FROM lv WHERE lv.total <= o.invested) AS new_level
  FROM old o
)
UPDATE user_cards uc
SET level = t.new_level,
    exp = CASE
      WHEN t.new_level >= 80 THEN 0
      ELSE (t.invested - (SELECT lv.total FROM lv WHERE lv.lvl = t.new_level))::int
    END
FROM target t
WHERE uc.id = t.id;
