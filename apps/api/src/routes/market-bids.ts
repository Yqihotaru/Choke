import { and, asc, avg, count, desc, eq, gt, gte, ilike, inArray, lte, max, ne, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { MARKET_BID_MAX_ACTIVE, MARKET_LISTING_TTL_MS, marketTradeTax } from "@choke/shared/economy"
import { RARITIES } from "@choke/shared/types"

import { requireSelf, requireSession } from "../auth/guard"
import { CARD_TYPES } from "../card-types"
import { db } from "../db/client"
import { listedUserCardIds, lockedUserCardIds } from "../expedition/locks"
import { cards, deckSlots, marketBids, marketListings, userCardModSlots, userCards, users } from "../db/schema"
import { recordLedger } from "../ledger"
import { recordQuestEvent } from "../quest-events"
import { MARKET_MAX_PRICE } from "../shared/cards"
import { TxAbort, lockUser, runTx, type Tx } from "../tx"
import { requireFeature } from "../unlocks"
import {
  assertCardTradable,
  cardColumns,
  cardDefColumns,
  loadCard,
} from "./market-shared"

const publicBidColumns = {
  id: marketBids.id,
  price: marketBids.price,
  buyerId: marketBids.buyerId,
  buyerName: users.username,
  buyerPublicId: users.publicId,
  createdAt: marketBids.createdAt,
  card: cardDefColumns,
}

function publicBidQuery(where: ReturnType<typeof and>) {
  return db
    .select(publicBidColumns)
    .from(marketBids)
    .innerJoin(cards, eq(cards.id, marketBids.cardId))
    .innerJoin(users, eq(users.id, marketBids.buyerId))
    .where(where)
}

function bidExpiry(createdAt: Date) {
  return new Date(createdAt.getTime() + MARKET_LISTING_TTL_MS).toISOString()
}

function withExpiry<T extends { createdAt: Date }>({ createdAt, ...bid }: T) {
  return { ...bid, expiresAt: bidExpiry(createdAt) }
}

function activeBidFilters() {
  return [eq(marketBids.status, "active"), gt(marketBids.createdAt, new Date(Date.now() - MARKET_LISTING_TTL_MS))]
}

const paramsSchema = z.object({ userId: z.string() })
const bidParams = z.object({ userId: z.string(), bidId: z.coerce.number().int().positive() })
const pageQuery = z.object({
  // NUL 字节 PostgreSQL 文本存不下（SQLSTATE 22021），在这里拦成 400，不让它变成 500
  q: z.string().trim().max(64).refine((value) => !value.includes("\0"), "搜索词不能包含空字符").optional(),
  rarity: z.enum(RARITIES).optional(),
  type: z.enum([CARD_TYPES.pool, CARD_TYPES.mirror]).optional(),
  sort: z.enum(["new", "asc", "desc"]).default("new"),
  limit: z.coerce.number().int().min(1).max(60).default(16),
  offset: z.coerce.number().int().min(0).default(0),
})

/** 求购单冻结的价款原额退回买家（撤单、过期、账号封存都走这里） */
async function refundEscrow(tx: Tx, buyerId: string, bidId: number, price: number) {
  const [wallet] = await tx
    .update(users)
    .set({ coins: sql`${users.coins} + ${price}` })
    .where(eq(users.id, buyerId))
    .returning({ coins: users.coins })
  await recordLedger(tx, buyerId, [{ kind: "coins", delta: price }], {
    source: "market-bid-refund",
    sourceRef: String(bidId),
  })
  return wallet?.coins
}

let lastExpirySweepAt = 0
const EXPIRY_SWEEP_INTERVAL_MS = 60_000

async function expireStaleBids(force = false) {
  const now = Date.now()
  if (!force && now - lastExpirySweepAt < EXPIRY_SWEEP_INTERVAL_MS) return
  const expireBefore = new Date(now - MARKET_LISTING_TTL_MS)
  await db.transaction(async (tx) => {
    const expired = await tx
      .update(marketBids)
      .set({ status: "expired" })
      .where(and(eq(marketBids.status, "active"), lte(marketBids.createdAt, expireBefore)))
      .returning({ id: marketBids.id, buyerId: marketBids.buyerId, price: marketBids.price })
    for (const row of expired) await refundEscrow(tx, row.buyerId, row.id, row.price)
  })
  // 落库成功后才推进节流时间：事务失败时下一次请求还会重试
  lastExpirySweepAt = now
}

export async function marketBidRoutes(app: FastifyInstance) {
  app.get("/market/bids/page", async (request, reply) => {
    if (!requireSession(request, reply)) return
    const parsed = pageQuery.safeParse(request.query)
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "求购筛选参数不合法" } })
    }
    const { q, rarity, type, sort, limit, offset } = parsed.data
    await expireStaleBids()
    const filters = activeBidFilters()
    if (q) filters.push(ilike(cards.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`))
    if (rarity) filters.push(eq(cards.rarity, rarity))
    if (type) filters.push(eq(cards.cardType, type))
    const where = and(...filters)
    const stable = desc(marketBids.id)
    const order = sort === "asc" ? [asc(marketBids.price), stable] : sort === "desc" ? [desc(marketBids.price), stable] : [stable]
    const [rows, [totals]] = await Promise.all([
      publicBidQuery(where).orderBy(...order).limit(limit).offset(offset),
      db
        .select({ total: count() })
        .from(marketBids)
        .innerJoin(cards, eq(cards.id, marketBids.cardId))
        .where(where),
    ])
    return { ok: true, data: { rows: rows.map(withExpiry), total: totals?.total ?? 0, limit, offset } }
  })

  // 单卡求购概览：同卡最高的几条求购单 + 同品质的求购行情，给上架弹窗做参考
  app.get("/market/bids/summary", async (request, reply) => {
    if (!requireSession(request, reply)) return
    const parsed = z.object({ cardId: z.string().min(1).max(128) }).safeParse(request.query)
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "缺少卡 id" } })
    }
    const { cardId } = parsed.data
    await expireStaleBids()
    const [card] = await db.select({ rarity: cards.rarity }).from(cards).where(eq(cards.id, cardId)).limit(1)
    if (!card) {
      return reply.code(404).send({ ok: false, error: { code: "not_found", message: "没有这张卡" } })
    }
    const sameCard = and(...activeBidFilters(), eq(marketBids.cardId, cardId))
    const [top, [cardTotals], [rarityTotals]] = await Promise.all([
      db
        .select({
          id: marketBids.id,
          price: marketBids.price,
          buyerId: marketBids.buyerId,
          buyerName: users.username,
          createdAt: marketBids.createdAt,
        })
        .from(marketBids)
        .innerJoin(users, eq(users.id, marketBids.buyerId))
        .where(sameCard)
        .orderBy(desc(marketBids.price), asc(marketBids.id))
        .limit(5),
      db.select({ count: count(), highest: max(marketBids.price) }).from(marketBids).where(sameCard),
      db
        .select({ count: count(), highest: max(marketBids.price), average: avg(marketBids.price) })
        .from(marketBids)
        .innerJoin(cards, eq(cards.id, marketBids.cardId))
        .where(and(...activeBidFilters(), eq(cards.rarity, card.rarity))),
    ])
    return {
      ok: true,
      data: {
        card: {
          count: cardTotals?.count ?? 0,
          highest: cardTotals?.highest ?? null,
          bids: top.map(withExpiry),
        },
        rarity: {
          count: rarityTotals?.count ?? 0,
          highest: rarityTotals?.highest ?? null,
          average: rarityTotals?.average == null ? null : Math.round(Number(rarityTotals.average)),
        },
      },
    }
  })

  app.get("/users/:userId/market/bids", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    await expireStaleBids()
    const rows = await publicBidQuery(and(eq(marketBids.buyerId, userId), ...activeBidFilters())).orderBy(desc(marketBids.id))
    return { ok: true, data: rows.map(withExpiry) }
  })

  // 我手里能立刻卖给求购单的同一张卡的实例：排除锁定、在卡组、出征中、已挂单的；低等级的排前面
  app.get("/users/:userId/market/sellable", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const parsed = z.object({ cardId: z.string().min(1).max(128) }).safeParse(request.query)
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "缺少卡 id" } })
    }
    const { cardId } = parsed.data
    if (cardId.startsWith("hero-")) return { ok: true, data: { owned: 0, eligible: [] } }

    const owned = await db
      .select(cardColumns)
      .from(userCards)
      .innerJoin(cards, eq(cards.id, userCards.cardId))
      .where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)))
      .orderBy(asc(userCards.level), asc(userCards.id))
    const ids = owned.map((row) => row.userCardId)
    const [listed, locked, inDeck] = await Promise.all([
      listedUserCardIds(db, ids),
      lockedUserCardIds(db, userId),
      ids.length === 0
        ? []
        : db
            .select({ id: deckSlots.userCardId })
            .from(deckSlots)
            .where(and(eq(deckSlots.userId, userId), inArray(deckSlots.userCardId, ids))),
    ])
    const deckIds = new Set(inDeck.map((row) => row.id))
    const eligible = owned.filter(
      (row) => !row.isProtected && !listed.has(row.userCardId) && !locked.has(row.userCardId) && !deckIds.has(row.userCardId),
    )
    return { ok: true, data: { owned: owned.length, eligible } }
  })

  app.post("/users/:userId/market/bids", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const body = z
      .object({
        cardId: z.string().min(1).max(128),
        price: z.number().int().min(1).max(MARKET_MAX_PRICE),
      })
      .safeParse(request.body)
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "价格或卡 id 不合法" } })
    }
    const { cardId, price } = body.data

    // 先把已过期还没清扫的求购单结算掉：它们占着「同卡只能一条」的唯一索引和数量上限
    await expireStaleBids(true)
    const placed = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)

      const [card] = await tx
        .select({ id: cards.id, cardType: cards.cardType })
        .from(cards)
        .where(eq(cards.id, cardId))
        .limit(1)
      if (!card) throw new TxAbort(404, "not_found", "没有这张卡")
      if (card.cardType === "hero" || card.id.startsWith("hero-")) {
        throw new TxAbort(400, "hero_not_tradable", "本体卡不能求购")
      }

      const mine = await tx
        .select({ id: marketBids.id, cardId: marketBids.cardId })
        .from(marketBids)
        .where(and(eq(marketBids.buyerId, userId), eq(marketBids.status, "active")))
      if (mine.some((row) => row.cardId === cardId)) {
        throw new TxAbort(400, "already_bid", "你已经在求购这张卡了，先撤掉旧的求购单")
      }
      if (mine.length >= MARKET_BID_MAX_ACTIVE) {
        throw new TxAbort(400, "too_many_bids", `同时最多挂 ${MARKET_BID_MAX_ACTIVE} 条求购单`)
      }

      // 在售价不高于出价就不必求购：直接买更快，也避免挂单与求购单互相交叉（自己的挂单买不了，不算）
      const [cheaper] = await tx
        .select({ id: marketListings.id, price: marketListings.price })
        .from(marketListings)
        .innerJoin(userCards, eq(userCards.id, marketListings.userCardId))
        .where(
          and(
            eq(userCards.cardId, cardId),
            eq(marketListings.status, "active"),
            ne(marketListings.sellerId, userId),
            gt(marketListings.createdAt, new Date(Date.now() - MARKET_LISTING_TTL_MS)),
            lte(marketListings.price, price),
          ),
        )
        .orderBy(asc(marketListings.price), asc(marketListings.id))
        .limit(1)
      if (cheaper) {
        throw new TxAbort(
          400,
          "listing_available",
          `市场上已有 ${cheaper.price} 金币的在售同卡，直接购买即可`,
          { listingId: cheaper.id, price: cheaper.price },
        )
      }

      const [wallet] = await tx
        .update(users)
        .set({ coins: sql`${users.coins} - ${price}` })
        .where(and(eq(users.id, userId), gte(users.coins, price)))
        .returning({ coins: users.coins })
      if (!wallet) {
        const [u] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
        const coins = u?.coins ?? 0
        throw new TxAbort(400, "not_enough_coins", `金币不足：求购需要冻结 ${price} 金币，当前 ${coins}`, {
          need: price,
          coins,
        })
      }

      let created: typeof marketBids.$inferSelect | undefined
      try {
        ;[created] = await tx.insert(marketBids).values({ buyerId: userId, cardId, price }).returning()
      } catch (err) {
        if ((err as { code?: string })?.code === "23505") {
          throw new TxAbort(400, "already_bid", "你已经在求购这张卡了，先撤掉旧的求购单")
        }
        throw err
      }
      await recordLedger(tx, userId, [{ kind: "coins", delta: -price }], {
        source: "market-bid-escrow",
        sourceRef: String(created!.id),
      })
      return { created: created!, coins: wallet.coins }
    })
    if (!placed) return

    return {
      ok: true,
      data: {
        id: placed.created.id,
        cardId,
        price,
        coins: placed.coins,
        expiresAt: bidExpiry(placed.created.createdAt),
      },
    }
  })

  app.delete("/users/:userId/market/bids/:bidId", async (request, reply) => {
    const params = bidParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return

    const removed = await runTx(reply, async (tx) => {
      const [cancelled] = await tx
        .update(marketBids)
        .set({ status: "cancelled" })
        .where(and(eq(marketBids.id, params.bidId), eq(marketBids.buyerId, userId), eq(marketBids.status, "active")))
        .returning({ id: marketBids.id, price: marketBids.price })
      if (!cancelled) throw new TxAbort(404, "not_found", "没有这条求购单")
      const coins = await refundEscrow(tx, userId, cancelled.id, cancelled.price)
      return { id: cancelled.id, refunded: cancelled.price, coins }
    })
    if (!removed) return
    return { ok: true, data: removed }
  })

  // 卖家把手里的一张同卡直接卖给求购单：先把求购单从 active 抢成 filled，再按序锁双方、过户、结算；
  // 任何一步失败都整体回滚，并发只会有一个卖家抢到。价款在下单时已冻结，这里只付给卖家（扣成交税）
  app.post("/users/:userId/market/bids/:bidId/fill", async (request, reply) => {
    const params = bidParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const body = z.object({ userCardId: z.number().int().positive() }).safeParse(request.body)
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "卡 id 不合法" } })
    }

    await expireStaleBids()
    const sold = await runTx(reply, async (tx) => {
      const [bid] = await tx
        .update(marketBids)
        .set({ status: "filled" })
        .where(and(eq(marketBids.id, params.bidId), eq(marketBids.status, "active")))
        .returning({
          buyerId: marketBids.buyerId,
          cardId: marketBids.cardId,
          price: marketBids.price,
          createdAt: marketBids.createdAt,
        })
      if (!bid) {
        const [stale] = await tx
          .select({ status: marketBids.status })
          .from(marketBids)
          .where(eq(marketBids.id, params.bidId))
          .limit(1)
        if (stale?.status === "expired") {
          throw new TxAbort(400, "bid_expired", "这条求购单已超过 7 天，已自动取消")
        }
        throw new TxAbort(404, "not_found", "这条求购单已经不存在")
      }
      if (Date.now() - bid.createdAt.getTime() > MARKET_LISTING_TTL_MS) {
        // 目标求购单自己过期了：同一个事务里取消并退回冻结金币，返回哨兵让事务先提交再回错，免得退款一起回滚
        await lockUser(tx, bid.buyerId)
        await tx.update(marketBids).set({ status: "expired" }).where(eq(marketBids.id, params.bidId))
        await refundEscrow(tx, bid.buyerId, params.bidId, bid.price)
        return { expired: true as const }
      }
      if (bid.buyerId === userId) {
        throw new TxAbort(400, "own_bid", "不能把卡卖给自己的求购单")
      }

      // 按 userId 字典序依次加锁，避免买卖双方互相成交时死锁
      for (const lockId of [userId, bid.buyerId].sort()) {
        await lockUser(tx, lockId)
      }

      const card = await loadCard(userId, body.data.userCardId, tx)
      if (!card) throw new TxAbort(404, "card_not_found", "卡不在这个账号的卡册里")
      if (card.id !== bid.cardId) {
        throw new TxAbort(400, "wrong_card", "这张卡不是这条求购单要的卡")
      }
      await assertCardTradable(tx, userId, card, "出售")

      const moved = await tx
        .update(userCards)
        .set({ userId: bid.buyerId })
        .where(and(eq(userCards.id, card.userCardId), eq(userCards.userId, userId)))
        .returning({ id: userCards.id })
      if (moved.length === 0) {
        throw new TxAbort(409, "card_moved", "你已经不再持有这张卡")
      }

      const tradeTax = marketTradeTax(bid.price)
      const sellerProceeds = Math.max(0, bid.price - tradeTax)
      const [sellerWallet] = await tx
        .update(users)
        .set({ coins: sql`${users.coins} + ${sellerProceeds}` })
        .where(eq(users.id, userId))
        .returning({ coins: users.coins })
      await tx.delete(deckSlots).where(eq(deckSlots.userCardId, card.userCardId))
      // 过户时卸下卖家装在卡上的 MOD 胚子，胚子留在卖家背包里，避免随卡跨号转移
      await tx.delete(userCardModSlots).where(eq(userCardModSlots.userCardId, card.userCardId))
      // 求购成交也记一条 sold 的成交记录，成交史和价格带就不用分两处统计
      await tx.insert(marketListings).values({
        sellerId: userId,
        userCardId: card.userCardId,
        price: bid.price,
        deposit: 0,
        status: "sold",
      })

      const origin = { source: "market-buy", sourceRef: `bid-${params.bidId}` }
      // 买家的金币在下单冻结时已记过账，这里只记收到卡
      await recordLedger(tx, bid.buyerId, [{ kind: "card", ref: card.id, delta: 1, userCardId: card.userCardId }], origin)
      await recordLedger(
        tx,
        userId,
        [
          { kind: "coins", delta: sellerProceeds },
          { kind: "card", ref: card.id, delta: -1, userCardId: card.userCardId },
        ],
        { ...origin, source: "market-sell" },
      )
      await recordQuestEvent(tx, bid.buyerId, "market-buy")
      await recordQuestEvent(tx, userId, "market-sell")
      return {
        expired: false as const,
        price: bid.price,
        tradeTax,
        sellerProceeds,
        coins: sellerWallet?.coins,
        cardName: card.name,
      }
    })
    if (!sold) return
    if (sold.expired) {
      return reply.code(400).send({
        ok: false,
        error: { code: "bid_expired", message: "这条求购单已超过 7 天，已自动取消" },
      })
    }

    return {
      ok: true,
      data: {
        price: sold.price,
        tradeTax: sold.tradeTax,
        proceeds: sold.sellerProceeds,
        coins: sold.coins,
        cardName: sold.cardName,
      },
    }
  })
}
