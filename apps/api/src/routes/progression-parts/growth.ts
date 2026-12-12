import { and, eq, gte, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { rollHoloEffect } from "@choke/shared/holo"
import { breakthroughCoinCost } from "@choke/shared/progression"

import { requireSelf } from "../../auth/guard"
import { FOIL_COST, FOIL_REROLL_COST, expToNext, isHeroCardId, levelCap, type Rarity } from "../../shared/cards"
import { listedUserCardIds } from "../../expedition/locks"
import { cards, userCards, users } from "../../db/schema"
import { expRoomOf } from "../../card-exp"
import { loadItems } from "../../items"
import { recordLedger } from "../../ledger"
import { recordQuestEvent } from "../../quest-events"
import { TxAbort, lockUser, runTx } from "../../tx"
import { requireFeature } from "../../unlocks"
import { paramsSchema, loadCard } from "./shared"

export function registerGrowthRoutes(app: FastifyInstance) {
  app.post("/users/:userId/cards/:userCardId/level", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const target = await loadCard(userId, userCardId)
    if (!target) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "卡不在这个账号的卡册里" },
      })
    }

    const hero = isHeroCardId(target.id)
    const cap = levelCap(hero)
    if (target.level >= cap) {
      return reply.code(400).send({
        ok: false,
        error: { code: "max_level", message: "已经满级" },
      })
    }

    const need = expToNext(target.level, target.rarity as Rarity, hero)
    if (target.exp < need) {
      return reply.code(400).send({
        ok: false,
        error: {
          code: "not_enough_exp",
          message: `经验不足：${target.exp} / ${need}`,
          need,
          exp: target.exp,
        },
      })
    }

    const coinCost = breakthroughCoinCost(target.level, hero)
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      if (coinCost > 0) {
        const [wallet] = await tx
          .update(users)
          .set({ coins: sql`${users.coins} - ${coinCost}` })
          .where(and(eq(users.id, userId), gte(users.coins, coinCost)))
          .returning({ coins: users.coins })
        if (!wallet) {
          const [u] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
          const coins = u?.coins ?? 0
          throw new TxAbort(400, "not_enough_coins", `突破金币不足：${coins} / ${coinCost}`, {
            need: coinCost,
            coins,
          })
        }
      }

      const [leveled] = await tx
        .update(userCards)
        .set({ level: sql`${userCards.level} + 1`, exp: sql`${userCards.exp} - ${need}` })
        .where(
          and(
            eq(userCards.id, userCardId),
            eq(userCards.userId, userId),
            eq(userCards.level, target.level),
            gte(userCards.exp, need),
          ),
        )
        .returning({ id: userCards.id })
      if (!leveled) {
        throw new TxAbort(409, "conflict", "卡牌状态刚刚变化了，请刷新后重试")
      }

      if (coinCost > 0) {
        await recordLedger(tx, userId, [{ kind: "coins", delta: -coinCost }], {
          source: "breakthrough",
          sourceRef: String(userCardId),
        })
      }

      const [u] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
      await recordQuestEvent(tx, userId, "card-level", { value: target.level + 1 })
      return { coins: u?.coins ?? 0, items: await loadItems(userId, tx) }
    })
    if (!result) return

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        spent: need,
        coinsSpent: coinCost,
        coins: result.coins,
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
        throw new TxAbort(400, "card_listed", "挂在市场上的卡不能分配经验，先下架")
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

    const target = await loadCard(userId, userCardId)
    if (!target) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "卡不在这个账号的卡册里" },
      })
    }

    if (reroll ? !target.foil : target.foil) {
      return reply.code(400).send(
        reroll
          ? { ok: false, error: { code: "not_foil", message: "只有闪卡能重抽特效" } }
          : { ok: false, error: { code: "already_foil", message: "这张卡已经是闪卡" } },
      )
    }

    const cost = reroll ? FOIL_REROLL_COST : FOIL_COST

    const enhanced = await runTx(reply, async (tx) => {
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
