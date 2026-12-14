import { and, eq, inArray, or } from "drizzle-orm"

import { db } from "./db/client"
import { userFollows } from "./db/schema"

type Exec = Pick<typeof db, "select">

/**
 * 好友关系的对外接口：互相关注才是好友。
 * 种植园目前封存（只对管理员开放），开放时把它的 assertFriend 和邻居列表改成调用这里，
 * 再把 plantation_friends 里的旧邻居迁成互相关注即可；现在种植园仍读它自己的表，没有动。
 */
export async function areFriends(userId: string, otherId: string, exec: Exec = db): Promise<boolean> {
  if (userId === otherId) return false
  const rows = await exec
    .select({ followerId: userFollows.followerId })
    .from(userFollows)
    .where(
      or(
        and(eq(userFollows.followerId, userId), eq(userFollows.followeeId, otherId)),
        and(eq(userFollows.followerId, otherId), eq(userFollows.followeeId, userId)),
      ),
    )
  return rows.length === 2
}

/** 我所有好友的用户 id（互相关注的人） */
export async function friendIdsOf(userId: string, exec: Exec = db): Promise<string[]> {
  const mine = await exec
    .select({ id: userFollows.followeeId })
    .from(userFollows)
    .where(eq(userFollows.followerId, userId))
  if (mine.length === 0) return []
  const back = await exec
    .select({ id: userFollows.followerId })
    .from(userFollows)
    .where(
      and(
        eq(userFollows.followeeId, userId),
        inArray(
          userFollows.followerId,
          mine.map((row) => row.id),
        ),
      ),
    )
  return back.map((row) => row.id)
}

export interface Relation {
  /** 我关注了对方 */
  following: boolean
  /** 对方关注了我 */
  followedBy: boolean
  /** 互相关注 */
  friend: boolean
}

export function relationOf(following: boolean, followedBy: boolean): Relation {
  return { following, followedBy, friend: following && followedBy }
}
