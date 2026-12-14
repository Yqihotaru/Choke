import { randomInt } from "node:crypto"

import { and, eq, isNull, ne, sql } from "drizzle-orm"

import { db } from "./db/client"
import { isUniqueViolation } from "./db/errors"
import { users } from "./db/schema"
import type { Tx } from "./tx"

type Exec = Tx | typeof db

/** 用户名在库里唯一（不分大小写，封存账号不占名字），见 migrations/0038 */
export async function isUsernameTaken(name: string, exec: Exec = db): Promise<boolean> {
  const [row] = await exec
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.username}) = lower(${name})`, isNull(users.sealedAt)))
    .limit(1)
  return Boolean(row)
}

/** 想要的名字被占了就在后面补 `#四位数字`，直到没人用；最长 24 个字符 */
export async function pickFreeUsername(base: string, exec: Exec = db): Promise<string> {
  const trimmed = base.trim().slice(0, 24) || "player"
  if (!(await isUsernameTaken(trimmed, exec))) return trimmed
  for (let i = 0; i < 20; i += 1) {
    const candidate = `${trimmed.slice(0, 19)}#${randomInt(1000, 10000)}`
    if (!(await isUsernameTaken(candidate, exec))) return candidate
  }
  return `${trimmed.slice(0, 12)}#${randomInt(100_000, 1_000_000)}`
}

/**
 * osu! 登录把 osu! 上的名字写进来之前调用：别的账号（邮箱号、游客、还没来得及同步改名的旧 osu! 号）
 * 占着这个名字，就把它们改成「名字#公开编号」，名字让给正在登录的人。
 * exceptUserId 是登录的这个人自己（新号传 null）。
 */
export async function freeUsername(name: string, exceptUserId: string | null, exec: Exec): Promise<void> {
  await exec
    .update(users)
    .set({ username: sql`${users.username} || '#' || ${users.publicId}` })
    .where(
      and(
        sql`lower(${users.username}) = lower(${name})`,
        isNull(users.sealedAt),
        exceptUserId ? ne(users.id, exceptUserId) : undefined,
      ),
    )
}

/** 两个人同一瞬间抢同一个名字会撞唯一索引；重做一遍就能看到对方已经落库，再让一次 */
export async function withUsernameRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= 2 || !isUniqueViolation(error)) throw error
    }
  }
}

/** osu! 登录：把老用户的名字同步成 osu! 上现在的名字 */
export async function syncOsuUsername(userId: string, osuName: string): Promise<void> {
  await withUsernameRetry(() =>
    db.transaction(async (tx) => {
      await freeUsername(osuName, userId, tx)
      await tx.update(users).set({ username: osuName }).where(eq(users.id, userId))
    }),
  )
}
