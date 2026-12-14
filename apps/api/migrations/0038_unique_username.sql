-- 用户名唯一（不分大小写）。已封存的账号不占名字（它们当作不存在）。
-- 先把现有重名改掉再建索引：绑定了 osu! 的保留原名，其余按注册先后保留第一个，剩下的改成「名字#公开编号」。
WITH ranked AS (
  SELECT id, public_id, username,
         row_number() OVER (
           PARTITION BY lower(username)
           ORDER BY (osu_id IS NULL), created_at, public_id
         ) AS rn
  FROM users
  WHERE sealed_at IS NULL
)
UPDATE users u
SET username = r.username || '#' || r.public_id
FROM ranked r
WHERE u.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uniq
  ON users (lower(username))
  WHERE sealed_at IS NULL;
