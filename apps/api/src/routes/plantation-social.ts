import { and, eq } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import {
  CROPS,
  DAILY_STEAL_LIMIT,
  DAILY_WHIP_LIMIT,
  DOG_BITE_PENALTY_GOLD,
  MAX_PLOTS,
  MAX_STEAL_PERCENT,
  ONLINE_WINDOW_MS,
  SINGLE_STEAL_PERCENT,
  SWOLLEN_HAND_MS,
  computeStealLoot,
  evaluatePlot,
  type CropId,
  type FriendFarmView,
  type FriendSummary,
} from "@choke/shared/plantation"
import { periodKey } from "@choke/shared/reset"

import { requireAdmin } from "../auth/admin"
import { requireSelf } from "../auth/guard"
import { plantationFriends, plantationPlots, plantationStates, users } from "../db/schema"
import { recordLedger } from "../ledger"
import { TxAbort, lockUser, runTx, type Tx } from "../tx"
import {
  addLog,
  applyWhip,
  buildView,
  ensureState,
  grantGain,
  loadContext,
  loadPlotRows,
  lockPair,
  readWallet,
  snapshotPlots,
  type Context,
} from "./plantation"

const paramsSchema = z.object({ userId: z.string() })
const friendParamsSchema = z.object({ userId: z.string(), friendId: z.string() })
const slotBodySchema = z.object({ slot: z.number().int().min(0).max(MAX_PLOTS - 1) })
const addFriendBodySchema = z.object({ publicId: z.number().int().positive() })

async function assertFriend(tx: Tx, userId: string, friendId: string) {
  const [row] = await tx
    .select({ friendUserId: plantationFriends.friendUserId })
    .from(plantationFriends)
    .where(and(eq(plantationFriends.userId, userId), eq(plantationFriends.friendUserId, friendId)))
    .limit(1)
  if (!row) throw new TxAbort(403, "not_friend", "对方还不是你的邻居")
}

async function nameOf(tx: Tx, userId: string) {
  const [row] = await tx.select({ username: users.username }).from(users).where(eq(users.id, userId)).limit(1)
  return row?.username ?? "邻居"
}

/** 好友的可偷 / 可帮抽数量（和前端街区看板的计数规则一致） */
function countActions(ctx: Context, plotRows: Awaited<ReturnType<typeof loadPlotRows>>, now: number) {
  const snaps = snapshotPlots(plotRows, ctx.state.unlockedPlots, ctx.speedBonus, now)
  let stealableCount = 0
  let whippableCount = 0
  for (const snap of snaps) {
    if (!snap.unlocked || !snap.cropId) continue
    if (snap.ready) {
      if (snap.stolenPercent < MAX_STEAL_PERCENT) stealableCount += 1
    } else {
      whippableCount += 1
    }
  }
  return { stealableCount, whippableCount }
}

export async function plantationSocialRoutes(app: FastifyInstance) {
  app.addHook("preHandler", async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return reply
  })
  app.get("/users/:userId/plantation/friends", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const edges = await tx
        .select({ friendUserId: plantationFriends.friendUserId })
        .from(plantationFriends)
        .where(eq(plantationFriends.userId, userId))
      const friends: FriendSummary[] = []
      for (const edge of edges) {
        const [user] = await tx
          .select({ id: users.id, username: users.username, publicId: users.publicId, lastSeenAt: users.lastSeenAt })
          .from(users)
          .where(eq(users.id, edge.friendUserId))
          .limit(1)
        if (!user) continue
        const ctx = await loadContext(tx, user.id)
        const counts = countActions(ctx, await loadPlotRows(tx, user.id), now)
        const online = now - user.lastSeenAt.getTime() < ONLINE_WINDOW_MS
        friends.push({
          userId: user.id,
          publicId: user.publicId,
          name: user.username,
          signature: ctx.state.signature,
          online,
          ...counts,
        })
      }
      return { friends }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/friends", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = addFriendBodySchema.parse(request.body)
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: users.id, username: users.username, publicId: users.publicId })
        .from(users)
        .where(eq(users.publicId, body.publicId))
        .limit(1)
      if (!target) throw new TxAbort(404, "user_not_found", "没有这个 Choke! 编号的玩家")
      if (target.id === userId) throw new TxAbort(400, "self_friend", "不能加自己当邻居")

      const [exists] = await tx
        .select({ friendUserId: plantationFriends.friendUserId })
        .from(plantationFriends)
        .where(and(eq(plantationFriends.userId, userId), eq(plantationFriends.friendUserId, target.id)))
        .limit(1)
      if (exists) throw new TxAbort(400, "already_friend", "已经是邻居了")

      await tx
        .insert(plantationFriends)
        .values([
          { userId, friendUserId: target.id },
          { userId: target.id, friendUserId: userId },
        ])
        .onConflictDoNothing()
      await ensureState(tx, target.id)
      const me = await nameOf(tx, userId)
      await addLog(tx, userId, "friend", `和 ${target.username} 结成了邻居`)
      await addLog(tx, target.id, "friend", `${me} 把你加为了邻居`)
      return { added: true }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.get("/users/:userId/plantation/friends/:friendId", async (request, reply) => {
    const { userId: paramUserId, friendId } = friendParamsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockPair(tx, userId, friendId)
      await assertFriend(tx, userId, friendId)
      const viewer = await loadContext(tx, userId)
      const friend = await loadContext(tx, friendId)
      const [user] = await tx
        .select({ username: users.username, publicId: users.publicId })
        .from(users)
        .where(eq(users.id, friendId))
        .limit(1)
      if (!user) throw new TxAbort(404, "not_found", "邻居不存在")
      const day = periodKey("daily", now)
      const view: FriendFarmView = {
        userId: friendId,
        publicId: user.publicId,
        name: user.username,
        plots: snapshotPlots(await loadPlotRows(tx, friendId), friend.state.unlockedPlots, friend.speedBonus, now),
        workers: friend.workers,
        guard: friend.guard,
        speedBonus: friend.speedBonus,
        yieldBonus: friend.yieldBonus,
        whipRemaining: Math.max(0, DAILY_WHIP_LIMIT - (viewer.state.whipDay === day ? viewer.state.whipUsed : 0)),
        stealRemaining: Math.max(0, DAILY_STEAL_LIMIT - (viewer.state.stealDay === day ? viewer.state.stealUsed : 0)),
        swollenUntil: viewer.state.swollenUntil,
      }
      return view
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/friends/:friendId/whip", async (request, reply) => {
    const { userId: paramUserId, friendId } = friendParamsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = slotBodySchema.parse(request.body)
    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockPair(tx, userId, friendId)
      await assertFriend(tx, userId, friendId)
      const { quote, boostedMs } = await applyWhip(tx, userId, friendId, body.slot, now)
      const viewer = await loadContext(tx, userId)
      const view = await buildView(tx, userId, viewer, now)
      return { plantation: view, quote, boostedMs }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/friends/:friendId/steal", async (request, reply) => {
    const { userId: paramUserId, friendId } = friendParamsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = slotBodySchema.parse(request.body)
    const now = Date.now()
    const day = periodKey("daily", now)

    const result = await runTx(reply, async (tx) => {
      await lockPair(tx, userId, friendId)
      await assertFriend(tx, userId, friendId)
      const viewer = await loadContext(tx, userId)
      const friend = await loadContext(tx, friendId)
      if (viewer.state.swollenUntil > now) {
        throw new TxAbort(400, "hand_swollen", "手还肿着，过一会儿再来偷菜吧")
      }
      const used = viewer.state.stealDay === day ? viewer.state.stealUsed : 0
      if (used >= DAILY_STEAL_LIMIT) throw new TxAbort(400, "steal_limit_reached", "今日偷菜次数用完啦，明天再来")

      const [row] = await tx
        .select()
        .from(plantationPlots)
        .where(and(eq(plantationPlots.userId, friendId), eq(plantationPlots.slot, body.slot)))
        .limit(1)
      if (!row) throw new TxAbort(400, "no_crop", "这块田还没有作物")
      const cropId = row.cropId as CropId
      const snap = evaluatePlot(
        body.slot,
        true,
        { cropId, plantedAt: row.plantedAt, boostMs: row.boostMs, stolenPercent: row.stolenPercent, stolenBy: row.stolenBy },
        friend.speedBonus,
        now,
      )
      if (!snap.ready) throw new TxAbort(400, "not_ready", "作物还没有成熟，偷不了")
      if (row.stolenPercent >= MAX_STEAL_PERCENT) {
        throw new TxAbort(400, "plot_protected", `主人已设防（达 ${MAX_STEAL_PERCENT}% 上限），偷不动了`)
      }

      const thiefName = await nameOf(tx, userId)
      const friendName = await nameOf(tx, friendId)
      const cropName = CROPS[cropId].name

      await tx
        .update(plantationStates)
        .set({ stealDay: day, stealUsed: used + 1, updatedAt: new Date() })
        .where(eq(plantationStates.userId, userId))

      const dog = friend.guard
      const caught = dog !== null && Math.random() < dog.interceptRate

      if (caught) {
        const wallet = await readWallet(tx, userId)
        const penalty = Math.min(wallet.coins, DOG_BITE_PENALTY_GOLD)
        if (penalty > 0) {
          await tx
            .update(users)
            .set({ coins: wallet.coins - penalty })
            .where(eq(users.id, userId))
          await recordLedger(tx, userId, [{ kind: "coins", delta: -penalty }], {
            source: "plantation-bite",
            sourceRef: `friend:${friendId}:slot${body.slot}`,
          })
        }
        const swollenUntil = now + SWOLLEN_HAND_MS
        await tx
          .update(plantationStates)
          .set({ swollenUntil, updatedAt: new Date() })
          .where(eq(plantationStates.userId, userId))
        await addLog(
          tx,
          userId,
          "bite",
          `企图偷走 ${friendName} 的 ${cropName}，被看门狗【${dog.name}】一口咬住，赔了 ${penalty} 金币并肿了手！`,
        )
        await addLog(tx, friendId, "guard-bite", `看门狗【${dog.name}】咬住了 ${thiefName}，想偷你的 ${cropName}`)

        const nextViewer = await loadContext(tx, userId)
        return {
          bitten: true as const,
          penalty,
          dogName: dog.name,
          dogCardId: dog.cardId,
          cropName,
          friendName,
          swollenUntil,
          stealRemaining: Math.max(0, DAILY_STEAL_LIMIT - (used + 1)),
          plantation: await buildView(tx, userId, nextViewer, now),
        }
      }

      const percent = Math.min(SINGLE_STEAL_PERCENT, MAX_STEAL_PERCENT - row.stolenPercent)
      const loot = computeStealLoot(cropId, percent, viewer.yieldBonus)
      const stolenBy = row.stolenBy.includes(thiefName) ? row.stolenBy : [...row.stolenBy, thiefName]
      await tx
        .update(plantationPlots)
        .set({ stolenPercent: row.stolenPercent + percent, stolenBy })
        .where(and(eq(plantationPlots.userId, friendId), eq(plantationPlots.slot, body.slot)))

      await grantGain(
        tx,
        userId,
        { coins: loot.coins, expPool: loot.expPool, normalPacks: 0, displayPp: loot.displayPp },
        "plantation-steal",
        `${friendId}:slot${body.slot}`,
      )
      await addLog(
        tx,
        userId,
        "steal",
        `趁 ${friendName} 的看门狗走神，顺走了 ${loot.displayPp}pp 的 ${cropName}（到手 ${loot.coins} 金币 / ${loot.expPool} 经验池）`,
      )
      await addLog(tx, friendId, "stolen", `${thiefName} 顺走了你第 ${body.slot + 1} 块田 ${percent}% 的 ${cropName}`)

      const nextViewer = await loadContext(tx, userId)
      return {
        bitten: false as const,
        percent,
        loot,
        friendName,
        stealRemaining: Math.max(0, DAILY_STEAL_LIMIT - (used + 1)),
        plantation: await buildView(tx, userId, nextViewer, now),
      }
    })
    if (!result) return
    return { ok: true, data: result }
  })
}
