import { and, eq, inArray, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { NPC_RECYCLE_DAILY_LIMIT, npcRecycleValue } from "@choke/shared/economy"
import { SHARDS_PER_DISMANTLE, shardItemId, type ItemStack } from "@choke/shared/items"
import { resetDayKey } from "@choke/shared/reset"

import { requireSelf } from "../../auth/guard"
import { essenceOf, isHeroCardId, refundExpOf, type Rarity } from "../../shared/cards"
import { db } from "../../db/client"
import { listedUserCardIds, lockedUserCardIds } from "../../expedition/locks"
import { cards, ledgerEntries, userCards, users } from "../../db/schema"
import { grantItems, loadItems, mergeStacks } from "../../items"
import { recordLedger, type LedgerEntryInput } from "../../ledger"
import { recordQuestEvent } from "../../quest-events"
import { TxAbort, lockUser, runTx, type Tx } from "../../tx"
import { requireFeature } from "../../unlocks"
import { removeUserCard, paramsSchema, loadCard } from "./shared"

async function countRecycledToday(executor: Tx | typeof db, userId: string, dayKey: string): Promise<number> {
  const [row] = await executor
    .select({ count: sql<number>`count(*)::int` })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.userId, userId),
        eq(ledgerEntries.kind, "card"),
        eq(ledgerEntries.source, "npc-recycle"),
        eq(ledgerEntries.sourceRef, dayKey),
      ),
    )
  return row?.count ?? 0
}

export function registerDismantleRecycleRoutes(app: FastifyInstance) {
  /**
   * 通用分解：任意卡 → 4 个同品质碎片（闪卡另给精华），已投入经验按 refundRate 返还到经验池。与「融合升命座」不同，这里不需要同名卡。
     * 除本体卡外任何卡都能分解，包括最后一张。
   */
  app.post("/users/:userId/cards/:userCardId/dismantle", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "dismantle"))) return
    const { userCardId } = params

    const dismantled = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const target = await loadCard(userId, userCardId, tx)
      if (!target) {
        throw new TxAbort(404, "not_found", "这不是你账号里的卡")
      }
      if (isHeroCardId(target.id)) {
        throw new TxAbort(400, "hero_protected", "本体卡不能分解")
      }

      const rarity = target.rarity as Rarity
      const essenceGained = essenceOf(rarity, target.foil)
      const coinsGained = 0
      const expGained = refundExpOf(target.level, target.exp, rarity, false)

      if (!(await removeUserCard(tx, userId, userCardId))) {
        throw new TxAbort(404, "not_found", "这不是你账号里的卡")
      }

      const itemsGained: ItemStack[] = [{ itemId: shardItemId(rarity), count: SHARDS_PER_DISMANTLE }]
      await grantItems(tx, userId, itemsGained)

      const [wallet] = await tx
        .update(users)
        .set({
          essence: sql`${users.essence} + ${essenceGained}`,
          expPool: sql`${users.expPool} + ${expGained}`,
        })
        .where(eq(users.id, userId))
        .returning({ essence: users.essence, coins: users.coins, expPool: users.expPool })
      await recordLedger(
        tx,
        userId,
        [
          { kind: "card", ref: target.id, delta: -1, userCardId },
          ...itemsGained.map(({ itemId, count }) => ({ kind: "item" as const, ref: itemId, delta: count })),
          { kind: "essence", delta: essenceGained },
          { kind: "expPool", delta: expGained },
        ],
        { source: "dismantle", sourceRef: String(userCardId) },
      )
      await recordQuestEvent(tx, userId, "dismantle")
      return {
        essence: wallet?.essence ?? 0,
        coins: wallet?.coins ?? 0,
        expPool: wallet?.expPool ?? 0,
        essenceGained,
        coinsGained,
        expGained,
        itemsGained,
        items: await loadItems(userId, tx),
      }
    })
    if (!dismantled) return

    return {
      ok: true,
      data: {
        removedUserCardId: userCardId,
        itemsGained: dismantled.itemsGained,
        essenceGained: dismantled.essenceGained,
        coinsGained: dismantled.coinsGained,
        expGained: dismantled.expGained,
        items: dismantled.items,
        essence: dismantled.essence,
        coins: dismantled.coins,
        expPool: dismantled.expPool,
      },
    }
  })

  /** 批量分解：一次最多 60 张非本体且未出征锁定的卡，合并发放同品质碎片与闪卡精华 */
  app.post("/users/:userId/cards/dismantle", async (request, reply) => {
    const { userId: paramUserId } = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "dismantle"))) return

    const body = z
      .object({
        userCardIds: z.array(z.number().int().positive()).min(1).max(60),
      })
      .refine((b) => new Set(b.userCardIds).size === b.userCardIds.length, "卡不能重复")
      .parse(request.body)

    const dismantled = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)

      const targets = await tx
        .select({
          id: userCards.id,
          cardId: userCards.cardId,
          foil: userCards.foil,
          level: userCards.level,
          exp: userCards.exp,
          isProtected: userCards.isProtected,
          rarity: cards.rarity,
          cardType: cards.cardType,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.userId, userId), inArray(userCards.id, body.userCardIds)))

      if (targets.length !== body.userCardIds.length) {
        throw new TxAbort(404, "not_found", "有卡不在这个账号的卡册里")
      }
      if (targets.some((t) => t.cardType === "hero" || isHeroCardId(t.cardId))) {
        throw new TxAbort(400, "hero_protected", "本体卡不能分解")
      }

      const lockedIds = await lockedUserCardIds(tx, userId)
      const listedIds = await listedUserCardIds(tx, body.userCardIds)

      const skipped: { userCardId: number; reason: "in_expedition" | "card_listed" | "card_protected" }[] = []
      const rawItems: ItemStack[] = []
      let essenceGained = 0
      const coinsGained = 0
      let expGained = 0
      const ledger: LedgerEntryInput[] = []
      const removedUserCardIds: number[] = []
      for (const target of targets) {
        if (target.isProtected) {
          skipped.push({ userCardId: target.id, reason: "card_protected" })
          continue
        }
        if (lockedIds.has(target.id)) {
          skipped.push({ userCardId: target.id, reason: "in_expedition" })
          continue
        }
        if (listedIds.has(target.id)) {
          skipped.push({ userCardId: target.id, reason: "card_listed" })
          continue
        }
        await removeUserCard(tx, userId, target.id)
        removedUserCardIds.push(target.id)
        const rarity = target.rarity as Rarity
        rawItems.push({ itemId: shardItemId(rarity), count: SHARDS_PER_DISMANTLE })
        essenceGained += essenceOf(rarity, target.foil)
        expGained += refundExpOf(target.level, target.exp, rarity, false)
        ledger.push({ kind: "card", ref: target.cardId, delta: -1, userCardId: target.id })
      }

      const itemsGained = mergeStacks(rawItems)
      if (itemsGained.length > 0) {
        await grantItems(tx, userId, itemsGained)
        for (const { itemId, count } of itemsGained) {
          ledger.push({ kind: "item", ref: itemId, delta: count })
        }
      }

      let essence: number
      let coins: number
      let expPool: number
      if (essenceGained > 0 || expGained > 0) {
        const [wallet] = await tx
          .update(users)
          .set({
            essence: sql`${users.essence} + ${essenceGained}`,
            expPool: sql`${users.expPool} + ${expGained}`,
          })
          .where(eq(users.id, userId))
          .returning({ essence: users.essence, coins: users.coins, expPool: users.expPool })
        essence = wallet?.essence ?? 0
        coins = wallet?.coins ?? 0
        expPool = wallet?.expPool ?? 0
        if (essenceGained > 0) ledger.push({ kind: "essence", delta: essenceGained })
        if (expGained > 0) ledger.push({ kind: "expPool", delta: expGained })
      } else {
        const [wallet] = await tx
          .select({ essence: users.essence, coins: users.coins, expPool: users.expPool })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
        essence = wallet?.essence ?? 0
        coins = wallet?.coins ?? 0
        expPool = wallet?.expPool ?? 0
      }

      if (removedUserCardIds.length > 0) {
        await recordLedger(tx, userId, ledger, { source: "dismantle", sourceRef: "batch" })
        await recordQuestEvent(tx, userId, "dismantle", { amount: removedUserCardIds.length })
      }

      return {
        removedUserCardIds,
        skipped,
        itemsGained,
        essenceGained,
        coinsGained,
        expGained,
        items: await loadItems(userId, tx),
        essence,
        coins,
        expPool,
      }
    })
    if (!dismantled) return

    return { ok: true, data: dismantled }
  })

  /** 查询今日 NPC 回收额度 */
  app.get("/users/:userId/cards/recycle", async (request, reply) => {
    const { userId: paramUserId } = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "npc-recycle"))) return

    const dayKey = resetDayKey(Date.now())
    const usedToday = await countRecycledToday(db, userId, dayKey)
    return {
      ok: true,
      data: {
        dailyLimit: NPC_RECYCLE_DAILY_LIMIT,
        usedToday,
        remaining: Math.max(0, NPC_RECYCLE_DAILY_LIMIT - usedToday),
      },
    }
  })

  /** 回收：批量把多余卡换金币（每日前 50 张全价，超出后 25% 折价保底 1 金币，不封顶；本体卡和出征锁定卡不可回收） */
  app.post("/users/:userId/cards/recycle", async (request, reply) => {
    const { userId: paramUserId } = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "npc-recycle"))) return

    const body = z
      .object({
        userCardIds: z.array(z.number().int().positive()).min(1).max(60),
      })
      .refine((b) => new Set(b.userCardIds).size === b.userCardIds.length, "卡不能重复")
      .parse(request.body)

    const dayKey = resetDayKey(Date.now())
    const recycled = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const usedToday = await countRecycledToday(tx, userId, dayKey)

      const targets = await tx
        .select({
          id: userCards.id,
          cardId: userCards.cardId,
          level: userCards.level,
          exp: userCards.exp,
          isProtected: userCards.isProtected,
          rarity: cards.rarity,
          cardType: cards.cardType,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.userId, userId), inArray(userCards.id, body.userCardIds)))

      if (targets.length !== body.userCardIds.length) {
        throw new TxAbort(404, "not_found", "有卡不在这个账号的卡册里")
      }
      if (targets.some((t) => t.cardType === "hero" || isHeroCardId(t.cardId))) {
        throw new TxAbort(400, "hero_protected", "本体卡不能回收")
      }

      const lockedIds = await lockedUserCardIds(tx, userId)
      const listedIds = await listedUserCardIds(tx, body.userCardIds)

      const skipped: { userCardId: number; reason: "in_expedition" | "card_listed" | "card_protected" }[] = []
      let coinsGained = 0
      const expGained = 0
      let recycledCount = 0
      const ledger: LedgerEntryInput[] = []
      for (const target of targets) {
        if (target.isProtected) {
          skipped.push({ userCardId: target.id, reason: "card_protected" })
          continue
        }
        if (lockedIds.has(target.id)) {
          skipped.push({ userCardId: target.id, reason: "in_expedition" })
          continue
        }
        if (listedIds.has(target.id)) {
          skipped.push({ userCardId: target.id, reason: "card_listed" })
          continue
        }
        await removeUserCard(tx, userId, target.id)
        const isOverflow = usedToday + recycledCount >= NPC_RECYCLE_DAILY_LIMIT
        recycledCount += 1
        coinsGained += npcRecycleValue(target.rarity as Rarity, target.level, target.exp, false, isOverflow)
        ledger.push({ kind: "card", ref: target.cardId, delta: -1, userCardId: target.id })
      }

      let coins: number
      let expPool: number
      if (coinsGained > 0) {
        const [wallet] = await tx
          .update(users)
          .set({
            coins: sql`${users.coins} + ${coinsGained}`,
          })
          .where(eq(users.id, userId))
          .returning({ coins: users.coins, expPool: users.expPool })
        coins = wallet?.coins ?? 0
        expPool = wallet?.expPool ?? 0
        ledger.push({ kind: "coins", delta: coinsGained })
      } else {
        const [wallet] = await tx
          .select({ coins: users.coins, expPool: users.expPool })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
        coins = wallet?.coins ?? 0
        expPool = wallet?.expPool ?? 0
      }

      if (recycledCount > 0) {
        await recordLedger(tx, userId, ledger, { source: "npc-recycle", sourceRef: dayKey })
      }

      const nextUsed = usedToday + recycledCount
      return {
        recycledCount,
        skipped,
        coinsGained,
        expGained,
        coins,
        expPool,
        usedToday: nextUsed,
        remaining: Math.max(0, NPC_RECYCLE_DAILY_LIMIT - nextUsed),
        dailyLimit: NPC_RECYCLE_DAILY_LIMIT,
      }
    })
    if (!recycled) return

    return { ok: true, data: recycled }
  })
}
