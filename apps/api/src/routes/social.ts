import { and, asc, count, desc, eq, gte, ilike, isNotNull, isNull, ne, or, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { BLOCK_LIMIT, FOLLOW_LIMIT } from "@choke/shared/chat"
import { ONLINE_WINDOW_MS } from "@choke/shared/plantation"

import { requireSession } from "../auth/guard"
import { blockStateBetween } from "../blocks"
import { db } from "../db/client"
import { userBlocks, userFollows, users } from "../db/schema"
import { relationOf } from "../friends"
import { TxAbort, lockUser, runTx } from "../tx"

const listQuery = z.object({
  q: z.string().trim().max(40).optional(),
  sort: z.enum(["level", "recent"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
})
const playersQuery = listQuery.extend({ scope: z.enum(["all", "online"]).default("all") })
const friendsQuery = listQuery.extend({ scope: z.enum(["all", "friends", "following", "followers"]).default("all") })
const publicIdParams = z.object({ publicId: z.coerce.number().int().positive() })

// 我关注了他 / 他关注了我：两次左连接，一行一个玩家就能带出关系
const out = alias(userFollows, "uf_out")
const back = alias(userFollows, "uf_in")
// 我拉黑了他
const blk = alias(userBlocks, "ub_out")

function searchFilter(q: string | undefined) {
  if (!q) return undefined
  const like = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
  const byName = ilike(users.username, like)
  return /^\d{1,9}$/.test(q) ? or(byName, eq(users.publicId, Number(q))) : byName
}

function playerColumns(viewerId: string) {
  return {
    publicId: users.publicId,
    username: users.username,
    osuId: users.osuId,
    level: users.playerLevel,
    lastSeenAt: users.lastSeenAt,
    isSelf: sql<boolean>`${users.id} = ${viewerId}`,
    following: sql<boolean>`${out.followerId} is not null`,
    followedBy: sql<boolean>`${back.followerId} is not null`,
    blocked: sql<boolean>`${blk.blockerId} is not null`,
  }
}

type PlayerRow = {
  publicId: number
  username: string
  osuId: number | null
  level: number
  lastSeenAt: Date
  isSelf: boolean
  following: boolean
  followedBy: boolean
  blocked: boolean
}

function toPlayer(row: PlayerRow, now: number) {
  return {
    publicId: row.publicId,
    username: row.username,
    osuId: row.osuId,
    level: row.level,
    online: now - row.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
    lastSeenAt: row.lastSeenAt.toISOString(),
    isSelf: row.isSelf,
    relation: relationOf(row.following, row.followedBy),
    /** 我拉黑了他 */
    blocked: row.blocked,
  }
}

function orderBy(sort: "level" | "recent") {
  return sort === "recent"
    ? [desc(users.lastSeenAt), asc(users.publicId)]
    : [desc(users.playerLevel), asc(users.publicId)]
}

function publicPlayers(userId: string) {
  return db
    .select(playerColumns(userId))
    .from(users)
    .leftJoin(out, and(eq(out.followerId, userId), eq(out.followeeId, users.id)))
    .leftJoin(back, and(eq(back.followeeId, userId), eq(back.followerId, users.id)))
    .leftJoin(blk, and(eq(blk.blockerId, userId), eq(blk.blockedId, users.id)))
}

export async function socialRoutes(app: FastifyInstance) {
  // 资料卡只按公开编号查一行，和找人列表使用相同的公开字段。
  app.get("/players/:publicId", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const params = publicIdParams.safeParse(request.params)
    if (!params.success) return reply.code(400).send({ ok: false, error: { code: "invalid_player", message: "玩家编号无效" } })
    const [row] = await publicPlayers(userId)
      .where(and(eq(users.publicId, params.data.publicId), isNull(users.sealedAt)))
      .limit(1)
    if (!row) return reply.code(404).send({ ok: false, error: { code: "not_found", message: "找不到这位玩家" } })
    return { ok: true, data: toPlayer(row, Date.now()) }
  })

  // 玩家列表：scope=all 所有人 / online 当前在线；按等级或最近在线排序，支持按名字或编号搜索
  app.get("/players", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const query = playersQuery.parse(request.query)
    const now = Date.now()
    const cutoff = new Date(now - ONLINE_WINDOW_MS)

    const where = and(
      isNull(users.sealedAt),
      query.scope === "online" ? gte(users.lastSeenAt, cutoff) : undefined,
      searchFilter(query.q),
    )
    const [rows, [filtered], [all], [online]] = await Promise.all([
      publicPlayers(userId)
        .where(where)
        .orderBy(...orderBy(query.sort ?? "level"))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      db.select({ n: count() }).from(users).where(where),
      db.select({ n: count() }).from(users).where(isNull(users.sealedAt)),
      db.select({ n: count() }).from(users).where(and(isNull(users.sealedAt), gte(users.lastSeenAt, cutoff))),
    ])
    return {
      ok: true,
      data: {
        players: rows.map((row) => toPlayer(row, now)),
        total: filtered?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
        counts: { all: all?.n ?? 0, online: online?.n ?? 0 },
      },
    }
  })

  // 好友列表：好友 = 互相关注；已关注 = 只有我关注了他；关注了你 = 只有他关注了我；所有人 = 三者之和
  app.get("/friends", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const query = friendsQuery.parse(request.query)
    const now = Date.now()

    const iFollow = isNotNull(out.followerId)
    const theyFollow = isNotNull(back.followerId)
    const scopeFilter = {
      all: or(iFollow, theyFollow),
      friends: and(iFollow, theyFollow),
      following: and(iFollow, isNull(back.followerId)),
      followers: and(isNull(out.followerId), theyFollow),
    }[query.scope]
    const where = and(isNull(users.sealedAt), ne(users.id, userId), scopeFilter, searchFilter(query.q))

    const [rows, [filtered], [counts]] = await Promise.all([
      db
        .select(playerColumns(userId))
        .from(users)
        .leftJoin(out, and(eq(out.followerId, userId), eq(out.followeeId, users.id)))
        .leftJoin(back, and(eq(back.followeeId, userId), eq(back.followerId, users.id)))
        .leftJoin(blk, and(eq(blk.blockerId, userId), eq(blk.blockedId, users.id)))
        .where(where)
        .orderBy(...orderBy(query.sort ?? "recent"))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      db
        .select({ n: count() })
        .from(users)
        .leftJoin(out, and(eq(out.followerId, userId), eq(out.followeeId, users.id)))
        .leftJoin(back, and(eq(back.followeeId, userId), eq(back.followerId, users.id)))
        .where(where),
      db
        .select({
          all: sql<number>`(count(*) filter (where ${out.followerId} is not null or ${back.followerId} is not null))::int`,
          friends: sql<number>`(count(*) filter (where ${out.followerId} is not null and ${back.followerId} is not null))::int`,
          following: sql<number>`(count(*) filter (where ${out.followerId} is not null and ${back.followerId} is null))::int`,
          followers: sql<number>`(count(*) filter (where ${out.followerId} is null and ${back.followerId} is not null))::int`,
          onlineFriends: sql<number>`(count(*) filter (where ${out.followerId} is not null and ${back.followerId} is not null and ${users.lastSeenAt} >= ${new Date(now - ONLINE_WINDOW_MS).toISOString()}::timestamptz))::int`,
        })
        .from(users)
        .leftJoin(out, and(eq(out.followerId, userId), eq(out.followeeId, users.id)))
        .leftJoin(back, and(eq(back.followeeId, userId), eq(back.followerId, users.id)))
        .where(and(isNull(users.sealedAt), ne(users.id, userId), or(iFollow, theyFollow))),
    ])
    return {
      ok: true,
      data: {
        players: rows.map((row) => toPlayer(row, now)),
        total: filtered?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
        counts: {
          all: counts?.all ?? 0,
          friends: counts?.friends ?? 0,
          following: counts?.following ?? 0,
          followers: counts?.followers ?? 0,
          onlineFriends: counts?.onlineFriends ?? 0,
        },
      },
    }
  })

  // 关注：幂等，已经关注了再点也返回成功
  app.post("/friends/:publicId/follow", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)

    const result = await runTx(reply, async (tx) => {
      // 串行化同一个人的关注操作，上限校验才不会被并发绕过
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.publicId, publicId), isNull(users.sealedAt)))
        .limit(1)
      if (!target) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
      if (target.id === userId) throw new TxAbort(400, "self_follow", "不能关注自己")
      const blocks = await blockStateBetween(userId, target.id, tx)
      if (blocks.byThem) throw new TxAbort(403, "blocked", "对方不接受你的关注")
      if (blocks.byMe) throw new TxAbort(403, "you_blocked", "你已拉黑对方，取消拉黑后才能关注")

      const [existing] = await tx
        .select({ followerId: userFollows.followerId })
        .from(userFollows)
        .where(and(eq(userFollows.followerId, userId), eq(userFollows.followeeId, target.id)))
        .limit(1)
      if (!existing) {
        const [mine] = await tx.select({ n: count() }).from(userFollows).where(eq(userFollows.followerId, userId))
        if ((mine?.n ?? 0) >= FOLLOW_LIMIT) {
          throw new TxAbort(400, "follow_limit", `最多关注 ${FOLLOW_LIMIT} 位玩家`, { limit: FOLLOW_LIMIT })
        }
        await tx.insert(userFollows).values({ followerId: userId, followeeId: target.id }).onConflictDoNothing()
      }
      const [reverse] = await tx
        .select({ followerId: userFollows.followerId })
        .from(userFollows)
        .where(and(eq(userFollows.followerId, target.id), eq(userFollows.followeeId, userId)))
        .limit(1)
      return { relation: relationOf(true, Boolean(reverse)) }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  // 取消关注：幂等
  app.delete("/friends/:publicId/follow", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.publicId, publicId), isNull(users.sealedAt)))
        .limit(1)
      if (!target) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
      await tx
        .delete(userFollows)
        .where(and(eq(userFollows.followerId, userId), eq(userFollows.followeeId, target.id)))
      const [reverse] = await tx
        .select({ followerId: userFollows.followerId })
        .from(userFollows)
        .where(and(eq(userFollows.followerId, target.id), eq(userFollows.followeeId, userId)))
        .limit(1)
      return { relation: relationOf(false, Boolean(reverse)) }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  // 拉黑名单
  app.get("/blocks", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const rows = await db
      .select({
        publicId: users.publicId,
        username: users.username,
        osuId: users.osuId,
        level: users.playerLevel,
        blockedAt: userBlocks.createdAt,
      })
      .from(userBlocks)
      .innerJoin(users, eq(users.id, userBlocks.blockedId))
      .where(eq(userBlocks.blockerId, userId))
      .orderBy(desc(userBlocks.createdAt))
      .limit(BLOCK_LIMIT)
    return {
      ok: true,
      data: {
        players: rows.map((row) => ({ ...row, blockedAt: row.blockedAt.toISOString() })),
        limit: BLOCK_LIMIT,
      },
    }
  })

  // 拉黑：幂等。我看不到他的频道发言，他不能私聊、关注我，他 @ 我也不会提醒我；
  // 双方的关注关系一并解除。管理员不能被拉黑
  app.post("/blocks/:publicId", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: users.id, isAdmin: users.isAdmin })
        .from(users)
        .where(and(eq(users.publicId, publicId), isNull(users.sealedAt)))
        .limit(1)
      if (!target) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
      if (target.id === userId) throw new TxAbort(400, "self_block", "不能拉黑自己")
      if (target.isAdmin) throw new TxAbort(403, "cannot_block_admin", "不能拉黑管理员")

      const [existing] = await tx
        .select({ blockerId: userBlocks.blockerId })
        .from(userBlocks)
        .where(and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, target.id)))
        .limit(1)
      if (!existing) {
        const [mine] = await tx.select({ n: count() }).from(userBlocks).where(eq(userBlocks.blockerId, userId))
        if ((mine?.n ?? 0) >= BLOCK_LIMIT) {
          throw new TxAbort(400, "block_limit", `最多拉黑 ${BLOCK_LIMIT} 位玩家`, { limit: BLOCK_LIMIT })
        }
        await tx.insert(userBlocks).values({ blockerId: userId, blockedId: target.id }).onConflictDoNothing()
      }
      await tx
        .delete(userFollows)
        .where(
          or(
            and(eq(userFollows.followerId, userId), eq(userFollows.followeeId, target.id)),
            and(eq(userFollows.followerId, target.id), eq(userFollows.followeeId, userId)),
          ),
        )
      return { blocked: true }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  // 取消拉黑：幂等。不会恢复之前的关注
  app.delete("/blocks/:publicId", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)

    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.publicId, publicId), isNull(users.sealedAt)))
      .limit(1)
    if (!target) {
      return reply.code(404).send({ ok: false, error: { code: "user_not_found", message: "找不到这位玩家" } })
    }
    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, target.id)))
    return { ok: true, data: { blocked: false } }
  })
}
