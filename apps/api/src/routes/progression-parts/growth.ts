import { and, eq, gte, inArray, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { rollHoloEffect } from "@choke/shared/holo"
import { shardItemId } from "@choke/shared/items"
import { breakthroughCoinCost, cardFeedExpValue, shardFeedExpPerUnit } from "@choke/shared/progression"
import { RARITIES } from "@choke/shared/types"

import { requireSelf } from "../../auth/guard"
import { FOIL_COST, FOIL_REROLL_COST, essenceOf, expToNext, isHeroCardId, levelCap, type Rarity } from "../../shared/cards"
import { listedUserCardIds } from "../../expedition/locks"
import { cards, userCards, users } from "../../db/schema"
import { expRoomOf } from "../../card-exp"
import { loadItems, spendItems } from "../../items"
import { recordLedger, type LedgerEntryInput } from "../../ledger"
import { recordQuestEvent } from "../../quest-events"
import { TxAbort, lockUser, runTx } from "../../tx"
import { requireFeature } from "../../unlocks"
import { paramsSchema, loadCard, removeUserCard } from "./shared"

export function registerGrowthRoutes(app: FastifyInstance) {
  app.post("/users/:userId/cards/:userCardId/level", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const body = z
      .object({
        count: z.number().int().min(1).max(200).optional(),
        usePool: z.boolean().optional(),
      })
      .optional()
      .parse(request.body ?? undefined)
    const maxSteps = body?.count ?? 1
    const usePool = Boolean(body?.usePool)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const target = await loadCard(userId, userCardId, tx)
      if (!target) {
        throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      }
      const hero = isHeroCardId(target.id)
      const cap = levelCap(hero)
      if (target.level >= cap) {
        throw new TxAbort(400, "max_level", "已经满级")
      }

      const [u] = await tx
        .select({ coins: users.coins, expPool: users.expPool })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      let curCoins = u?.coins ?? 0
      let curPool = u?.expPool ?? 0
      let curLevel = target.level
      let curExp = target.exp
      let steps = 0
      let totalCardExpSpent = 0
      let totalPoolExpSpent = 0
      let totalCoinCost = 0

      while (steps < maxSteps && curLevel < cap) {
        const need = expToNext(curLevel, target.rarity as Rarity, hero)
        const coinCost = breakthroughCoinCost(curLevel)
        const needFromPool = Math.max(0, need - curExp)
        if (needFromPool > 0 && (!usePool || curPool < needFromPool)) {
          if (steps === 0) {
            throw new TxAbort(
              400,
              usePool ? "not_enough_exp_pool" : "not_enough_exp",
              usePool
                ? `经验池不足：${curExp + curPool} / ${need}`
                : `经验不足：${curExp} / ${need}`,
              { need, exp: curExp, expPool: curPool },
            )
          }
          break
        }
        if (coinCost > 0 && curCoins < coinCost) {
          if (steps === 0) {
            throw new TxAbort(400, "not_enough_coins", `突破金币不足：${curCoins} / ${coinCost}`, {
              need: coinCost,
              coins: curCoins,
            })
          }
          break
        }
        const usedFromCard = Math.min(curExp, need)
        curExp -= usedFromCard
        curPool -= needFromPool
        curCoins -= coinCost
        curLevel += 1
        steps += 1
        totalCardExpSpent += usedFromCard
        totalPoolExpSpent += needFromPool
        totalCoinCost += coinCost
      }

      const [leveled] = await tx
        .update(userCards)
        .set({ level: curLevel, exp: curExp })
        .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId), eq(userCards.level, target.level)))
        .returning({ id: userCards.id })
      if (!leveled) {
        throw new TxAbort(409, "conflict", "卡牌状态刚刚变化了，请刷新后重试")
      }

      if (totalPoolExpSpent > 0 || totalCoinCost > 0) {
        await tx
          .update(users)
          .set({
            expPool: curPool,
            coins: curCoins,
          })
          .where(eq(users.id, userId))
      }

      if (totalPoolExpSpent > 0) {
        await recordLedger(
          tx,
          userId,
          [{ kind: "expPool", delta: -totalPoolExpSpent, userCardId }],
          { source: "exp-allocate", sourceRef: String(userCardId) },
        )
      }
      if (totalCoinCost > 0) {
        await recordLedger(tx, userId, [{ kind: "coins", delta: -totalCoinCost }], {
          source: "breakthrough",
          sourceRef: String(userCardId),
        })
      }

      await recordQuestEvent(tx, userId, "card-level", { value: curLevel })
      return {
        coins: curCoins,
        expPool: curPool,
        spent: totalCardExpSpent + totalPoolExpSpent,
        coinsSpent: totalCoinCost,
        levelsGained: steps,
        items: await loadItems(userId, tx),
      }
    })
    if (!result) return

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        spent: result.spent,
        coinsSpent: result.coinsSpent,
        levelsGained: result.levelsGained,
        coins: result.coins,
        expPool: result.expPool,
        items: result.items,
      },
    }
  })

  /** 从经验池分经验给一张卡；分多少自己定，最多分到这张卡满级 */
  app.post("/users/:userId/exp-pool/allocate", async (request, reply) => {
    const params = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const body = z
      .object({ userCardId: z.number().int().positive(), amount: z.number().int().min(1).max(10_000_000) })
      .parse(request.body)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: userCards.id, cardId: userCards.cardId, level: userCards.level, exp: userCards.exp, rarity: cards.rarity })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.id, body.userCardId), eq(userCards.userId, userId)))
        .limit(1)
      if (!target) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      if ((await listedUserCardIds(tx, [target.id])).size > 0) {
        throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能分配经验，先下架或撤回")
      }

      const room = expRoomOf(target)
      if (room <= 0) throw new TxAbort(400, "max_level", "已经满级，不需要经验了")
      if (body.amount > room) {
        throw new TxAbort(400, "exp_over_cap", `这张卡最多还能吃 ${room} 点经验`, { room })
      }

      const [wallet] = await tx
        .update(users)
        .set({ expPool: sql`${users.expPool} - ${body.amount}` })
        .where(and(eq(users.id, userId), gte(users.expPool, body.amount)))
        .returning({ expPool: users.expPool })
      if (!wallet) {
        const [u] = await tx.select({ expPool: users.expPool }).from(users).where(eq(users.id, userId)).limit(1)
        const have = u?.expPool ?? 0
        throw new TxAbort(400, "not_enough_exp_pool", `经验池不足：${have} / ${body.amount}`, {
          need: body.amount,
          expPool: have,
        })
      }
      await tx
        .update(userCards)
        .set({ exp: sql`${userCards.exp} + ${body.amount}` })
        .where(eq(userCards.id, target.id))
      await recordLedger(tx, userId, [{ kind: "expPool", delta: -body.amount, userCardId: target.id }], {
        source: "exp-allocate",
        sourceRef: String(target.id),
      })
      return { expPool: wallet.expPool }
    })
    if (!result) return

    return {
      ok: true,
      data: { card: await loadCard(userId, body.userCardId), spent: body.amount, expPool: result.expPool },
    }
  })

  /** 碎片喂卡经验：按碎片与卡面稀有度差值折算经验，加到卡上（不自动突破） */
  app.post("/users/:userId/cards/:userCardId/feed-shards", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const body = z
      .object({
        shardRarity: z.enum(RARITIES),
        count: z.number().int().min(1).max(10_000),
      })
      .parse(request.body)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: userCards.id, cardId: userCards.cardId, level: userCards.level, exp: userCards.exp, rarity: cards.rarity })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))
        .limit(1)
      if (!target) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      if ((await listedUserCardIds(tx, [target.id])).size > 0) {
        throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能喂经验，先下架或撤回")
      }

      const room = expRoomOf(target)
      if (room <= 0) throw new TxAbort(400, "max_level", "已经满级，不需要经验了")

      const perUnit = shardFeedExpPerUnit(body.shardRarity, target.rarity as Rarity)
      const maxNeed = Math.ceil(room / perUnit)
      if (body.count > maxNeed) {
        throw new TxAbort(400, "exp_over_cap", `这张卡最多还能吃 ${maxNeed} 片该品质碎片`, {
          maxCount: maxNeed,
          room,
        })
      }

      const itemId = shardItemId(body.shardRarity)
      await spendItems(tx, userId, [{ itemId, count: body.count }])

      const expGained = Math.min(room, perUnit * body.count)
      await tx
        .update(userCards)
        .set({ exp: sql`${userCards.exp} + ${expGained}` })
        .where(eq(userCards.id, target.id))
      await recordLedger(tx, userId, [{ kind: "item", ref: itemId, delta: -body.count, userCardId: target.id }], {
        source: "feed-shards",
        sourceRef: String(target.id),
      })
      return { expGained, items: await loadItems(userId, tx) }
    })
    if (!result) return

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        items: result.items,
        expGained: result.expGained,
      },
    }
  })

  /** 直接吞噬多余卡牌喂经验：每张卡等效 5 片同品质碎片 + 狗粮卡返还经验，闪卡额外返还精华 */
  app.post("/users/:userId/cards/:userCardId/feed-cards", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const body = z
      .object({
        fodderIds: z.array(z.number().int().positive()).min(1).max(200),
      })
      .parse(request.body)

    const uniqueIds = [...new Set(body.fodderIds)]
    if (uniqueIds.includes(userCardId)) {
      throw new TxAbort(400, "cannot_feed_self", "不能把当前要升级的卡当作经验材料")
    }

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [target] = await tx
        .select({ id: userCards.id, cardId: userCards.cardId, level: userCards.level, exp: userCards.exp, rarity: cards.rarity })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))
        .limit(1)
      if (!target) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      if ((await listedUserCardIds(tx, [target.id])).size > 0) {
        throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能喂经验，先下架或撤回")
      }

      const room = expRoomOf(target)
      if (room <= 0) throw new TxAbort(400, "max_level", "已经满级，不需要经验了")

      const fodders = await tx
        .select({
          id: userCards.id,
          cardId: userCards.cardId,
          level: userCards.level,
          exp: userCards.exp,
          foil: userCards.foil,
          rarity: cards.rarity,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.userId, userId), inArray(userCards.id, uniqueIds)))

      if (fodders.length !== uniqueIds.length) {
        throw new TxAbort(404, "fodder_not_found", "部分要消耗的卡牌不在你的卡册里")
      }

      let rawExpGained = 0
      let essenceGained = 0
      const ledgerItems: LedgerEntryInput[] = []
      for (const f of fodders) {
        if (isHeroCardId(f.cardId)) {
          throw new TxAbort(400, "hero_protected", "本体卡不能作为经验材料消耗")
        }
        await removeUserCard(tx, userId, f.id)
        rawExpGained += cardFeedExpValue(f.rarity as Rarity, f.level, f.exp, target.rarity as Rarity)
        essenceGained += essenceOf(f.rarity as Rarity, f.foil)
        ledgerItems.push({ kind: "card", ref: f.cardId, delta: -1, userCardId: f.id })
      }

      const expGained = Math.min(room, rawExpGained)
      await tx
        .update(userCards)
        .set({ exp: sql`${userCards.exp} + ${expGained}` })
        .where(eq(userCards.id, target.id))

      let nextEssence: number | undefined
      if (essenceGained > 0) {
        const [wallet] = await tx
          .update(users)
          .set({ essence: sql`${users.essence} + ${essenceGained}` })
          .where(eq(users.id, userId))
          .returning({ essence: users.essence })
        nextEssence = wallet?.essence
        ledgerItems.push({ kind: "essence", delta: essenceGained })
      }

      await recordLedger(tx, userId, ledgerItems, {
        source: "feed-cards",
        sourceRef: String(target.id),
      })

      return { expGained, essenceGained, essence: nextEssence, consumedIds: uniqueIds }
    })
    if (!result) return

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        expGained: result.expGained,
        essenceGained: result.essenceGained,
        ...(result.essence !== undefined ? { essence: result.essence } : {}),
        consumedIds: result.consumedIds,
      },
    }
  })

  app.post("/users/:userId/cards/:userCardId/enhance", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "foil"))) return
    const { userCardId } = params
    const body = z
      .object({ action: z.enum(["foil", "reroll"]) })
      .parse(request.body)
    const reroll = body.action === "reroll"

    const cost = reroll ? FOIL_REROLL_COST : FOIL_COST

    const enhanced = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const target = await loadCard(userId, userCardId, tx)
      if (!target) {
        throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      }
      if ((await listedUserCardIds(tx, [userCardId])).size > 0) {
        throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能镀闪或重抽，先下架或撤回")
      }
      if (reroll ? !target.foil : target.foil) {
        throw reroll
          ? new TxAbort(400, "not_foil", "只有闪卡能重抽特效")
          : new TxAbort(400, "already_foil", "这张卡已经是闪卡")
      }

      const [wallet] = await tx
        .update(users)
        .set({ essence: sql`${users.essence} - ${cost}` })
        .where(and(eq(users.id, userId), gte(users.essence, cost)))
        .returning({ essence: users.essence })
      if (!wallet) {
        const [user] = await tx
          .select({ essence: users.essence })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
        const essence = user?.essence ?? 0
        throw new TxAbort(400, "not_enough_essence", `精华不足：${essence} / ${cost}`, {
          need: cost,
          essence,
        })
      }
      const flipped = await tx
        .update(userCards)
        .set(
          reroll
            ? { foilEffect: rollHoloEffect(Math.random, target.foilEffect) }
            : { foil: true, foilEffect: rollHoloEffect(Math.random) },
        )
        .where(
          and(
            eq(userCards.id, userCardId),
            eq(userCards.userId, userId),
            eq(userCards.foil, reroll),
          ),
        )
        .returning({ id: userCards.id })
      if (flipped.length === 0) {
        throw reroll
          ? new TxAbort(400, "not_foil", "只有闪卡能重抽特效")
          : new TxAbort(400, "already_foil", "这张卡已经是闪卡")
      }
      await recordLedger(tx, userId, [{ kind: "essence", delta: -cost }], {
        source: reroll ? "foil-reroll" : "foil",
        sourceRef: String(userCardId),
      })
      return wallet
    })
    if (!enhanced) return
    const wallet = enhanced

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        cost,
        essence: wallet?.essence ?? 0,
        action: body.action,
      },
    }
  })
}
