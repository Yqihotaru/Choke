import { eq, sql, type SQL } from "drizzle-orm"

import { db } from "./db/client"
import { chatMessages, userBlocks } from "./db/schema"

type Exec = Pick<typeof db, "select">

/** 谁拉黑了我：往他们那边推消息、提醒 @ 之前要绕开 */
export async function blockerIdsOf(userId: string, exec: Exec = db): Promise<Set<string>> {
  const rows = await exec
    .select({ id: userBlocks.blockerId })
    .from(userBlocks)
    .where(eq(userBlocks.blockedId, userId))
  return new Set(rows.map((row) => row.id))
}

/** 我拉黑了谁 */
export async function blockedIdsOf(userId: string, exec: Exec = db): Promise<string[]> {
  const rows = await exec
    .select({ id: userBlocks.blockedId })
    .from(userBlocks)
    .where(eq(userBlocks.blockerId, userId))
  return rows.map((row) => row.id)
}

/** 两个人之间的拉黑情况：我拉黑了他 / 他拉黑了我 */
export async function blockStateBetween(userId: string, otherId: string, exec: Exec = db) {
  const rows = await exec
    .select({ blockerId: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      sql`(${userBlocks.blockerId} = ${userId} and ${userBlocks.blockedId} = ${otherId})
        or (${userBlocks.blockerId} = ${otherId} and ${userBlocks.blockedId} = ${userId})`,
    )
  return {
    byMe: rows.some((row) => row.blockerId === userId),
    byThem: rows.some((row) => row.blockerId === otherId),
  }
}

/**
 * 频道消息里对 viewer 可见的条件：被 viewer 拉黑的人的玩家发言要藏起来。
 * 开包播报（kind = pull）是系统写的，不算他的发言，不藏。
 */
export function visibleToViewer(viewerId: string): SQL {
  return sql`not (${chatMessages.kind} = 'text' and ${chatMessages.senderId} in (
    select ${userBlocks.blockedId} from ${userBlocks} where ${userBlocks.blockerId} = ${viewerId}
  ))`
}
