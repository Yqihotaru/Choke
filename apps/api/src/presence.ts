import { and, eq, lt, sql } from "drizzle-orm"

import { db } from "./db/client"
import { users } from "./db/schema"
import type { Tx } from "./tx"

/** 距上次记录不到这么久就不再写库；在线判定窗口是 2 分钟，这点误差可以忽略 */
export const BEAT_WRITE_INTERVAL_MS = 15_000

/**
 * 记一次心跳：只把“最后在线时间”往前推（多个标签页同时发也不会倒退）。
 * 先读一次，距上次记录不到 15 秒就不写（写会和这个用户的其他事务抢同一行的锁）。
 * 用户不存在返回 false。
 */
export async function recordBeat(
  userId: string,
  now: number = Date.now(),
  executor: Tx | typeof db = db,
): Promise<boolean> {
  const [row] = await executor
    .select({ lastSeenAt: users.lastSeenAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) return false
  if (now - row.lastSeenAt.getTime() < BEAT_WRITE_INTERVAL_MS) return true

  const nowIso = new Date(now).toISOString()
  await executor
    .update(users)
    .set({ lastSeenAt: sql`greatest(${users.lastSeenAt}, ${nowIso}::timestamptz)` })
    .where(and(eq(users.id, userId), lt(users.lastSeenAt, new Date(now - BEAT_WRITE_INTERVAL_MS))))
  return true
}
