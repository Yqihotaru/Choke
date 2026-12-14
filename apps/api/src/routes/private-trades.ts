import { and, count, desc, eq, gt, ilike, inArray, lte, notInArray, or, sql } from "drizzle-orm"
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { z } from "zod"

import {
  MARKET_MAX_PRICE,
  PRIVATE_TRADE_MAX_CARDS,
  PRIVATE_TRADE_MAX_PENDING,
  PRIVATE_TRADE_NOTE_MAX,
  PRIVATE_TRADE_TTL_MS,
  marketTradeTax,
  privateTradeFloorViolation,
  privateTradeInitiationFee,
  tradeFloorPrice,
} from "@choke/shared/economy"
import { RARITIES, type Rarity } from "@choke/shared/types"
import { lockReason } from "@choke/shared/unlocks"

import { requireSelf } from "../auth/guard"
import { db } from "../db/client"
import { lockedUserCardIds } from "../expedition/locks"
import { cards, deckSlots, marketListings, privateTrades, userCardModSlots, userCards, users } from "../db/schema"
import { recordLedger, type LedgerEntryInput } from "../ledger"
import { TxAbort, lockUser, runTx, type Tx } from "../tx"
import { loadUnlockContext, requireFeature } from "../unlocks"
import { assertCardTradable, cardColumns, listingCardColumns, type LoadedCard } from "./market-shared"

type TradeRow = typeof privateTrades.$inferSelect

const paramsSchema = z.object({ userId: z.string() })
const tradeParams = z.object({ userId: z.string(), tradeId: z.coerce.number().int().positive() })

const cardIdList = z.array(z.number().int().positive()).max(PRIVATE_TRADE_MAX_CARDS).default([])
const createBody = z
  .object({
    recipientPublicId: z.number().int().positive().optional(),
    recipientUserId: z.string().min(1).max(128).optional(),
    giveCardIds: cardIdList,
    wantCardIds: cardIdList,
    /** 正数：我付给对方；负数：对方付给我 */
    coins: z.number().int().min(-MARKET_MAX_PRICE).max(MARKET_MAX_PRICE).default(0),
    note: z
      .string()
      .trim()
      .max(PRIVATE_TRADE_NOTE_MAX)
      .refine((value) => !value.includes("\0"), "附言不能包含空字符")
      .default(""),
  })
  .refine((body) => (body.recipientPublicId == null) !== (body.recipientUserId == null), {
    message: "recipientPublicId 和 recipientUserId 二选一",
  })

const cardsQuery = z.object({
  publicId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(64).refine((value) => !value.includes("\0"), "搜索词不能包含空字符").optional(),
  rarity: z.enum(RARITIES).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).default(0),
})

const tradeCardColumns = { ...listingCardColumns, cardType: cards.cardType, ownerId: userCards.userId }

/** 发起方冻结的金币原额退回（撤回、拒绝、过期、账号封存都走这里）；发起手续费不退 */
async function refundEscrow(tx: Tx, trade: Pick<TradeRow, "id" | "initiatorId" | "coins">) {
  const amount = Math.max(trade.coins, 0)
  if (amount <= 0) return
  await tx
    .update(users)
    .set({ coins: sql`${users.coins} + ${amount}` })
    .where(eq(users.id, trade.initiatorId))
  await recordLedger(tx, trade.initiatorId, [{ kind: "coins", delta: amount }], {
    source: "private-trade-refund",
    sourceRef: String(trade.id),
  })
}

let lastExpirySweepAt = 0
const EXPIRY_SWEEP_INTERVAL_MS = 60_000

/** 惰性清理：超过 48 小时没处理的交易标成 expired，并退回冻结金币 */
async function expireStaleTrades(force = false) {
  const now = Date.now()
  if (!force && now - lastExpirySweepAt < EXPIRY_SWEEP_INTERVAL_MS) return
  await db.transaction(async (tx) => {
    const expired = await tx
      .update(privateTrades)
      .set({ status: "expired", resolvedAt: new Date(now) })
      .where(and(eq(privateTrades.status, "pending"), lte(privateTrades.expiresAt, new Date(now))))
      .returning({ id: privateTrades.id, initiatorId: privateTrades.initiatorId, coins: privateTrades.coins })
    // 按发起方排序再退款：和成交时「按 userId 排序加锁」保持同一个加锁顺序，避免死锁
    expired.sort((a, b) => (a.initiatorId < b.initiatorId ? -1 : a.initiatorId > b.initiatorId ? 1 : a.id - b.id))
    for (const row of expired) await refundEscrow(tx, row)
  })
  // 落库成功后才推进节流时间：事务失败时下一次请求还会重试
  lastExpirySweepAt = now
}

/** 账号封存时把这个账号牵涉的待处理交易全部取消，并退回发起方冻结金币 */
export async function cancelPrivateTradesOfUser(tx: Tx, userId: string, now = Date.now()) {
  const cancelled = await tx
    .update(privateTrades)
    .set({ status: "cancelled", resolvedAt: new Date(now) })
    .where(
      and(
        eq(privateTrades.status, "pending"),
        or(eq(privateTrades.initiatorId, userId), eq(privateTrades.recipientId, userId)),
      ),
    )
    .returning({ id: privateTrades.id, initiatorId: privateTrades.initiatorId, coins: privateTrades.coins })
  cancelled.sort((a, b) => (a.initiatorId < b.initiatorId ? -1 : a.initiatorId > b.initiatorId ? 1 : a.id - b.id))
  for (const row of cancelled) await refundEscrow(tx, row)
}

/* ============================ 视图 ============================ */

type TradeCard = Awaited<ReturnType<typeof loadTradeCards>>[number]

async function loadTradeCards(exec: Tx | typeof db, userCardIds: number[]) {
  if (userCardIds.length === 0) return []
  const rows = await exec
    .select(tradeCardColumns)
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(inArray(userCards.id, userCardIds))
  return rows.map(({ cardType, ownerId, ...row }) => ({
    ...row,
    cardType,
    ownerId,
    floor: tradeFloorPrice(row.rarity as Rarity, cardType) ?? 0,
  }))
}

/** 把交易行转成「站在 viewer 视角」的视图：give 是我给出的卡，receive 是我收到的卡，coins 为正是我收到、为负是我付出 */
async function buildViews(viewerId: string, rows: TradeRow[]) {
  if (rows.length === 0) return []
  const cardIds = [...new Set(rows.flatMap((row) => [...row.initiatorCardIds, ...row.recipientCardIds]))]
  const userIds = [...new Set(rows.flatMap((row) => [row.initiatorId, row.recipientId]))]
  const [cardRows, userRows] = await Promise.all([
    loadTradeCards(db, cardIds),
    db.select({ id: users.id, username: users.username, publicId: users.publicId }).from(users).where(inArray(users.id, userIds)),
  ])
  const cardById = new Map(cardRows.map((card) => [card.userCardId, card]))
  const userById = new Map(userRows.map((user) => [user.id, user]))
  const pick = (ids: number[]) => ids.map((id) => cardById.get(id)).filter((card): card is TradeCard => card != null)

  return rows.map((row) => {
    const isInitiator = row.initiatorId === viewerId
    const counterpart = userById.get(isInitiator ? row.recipientId : row.initiatorId)
    const gross = isInitiator ? -row.coins : row.coins
    const received = Math.max(gross, 0)
    return {
      id: row.id,
      role: isInitiator ? ("initiator" as const) : ("recipient" as const),
      status: row.status,
      counterpart: { publicId: counterpart?.publicId ?? 0, username: counterpart?.username ?? "已注销的玩家" },
      give: pick(isInitiator ? row.initiatorCardIds : row.recipientCardIds),
      receive: pick(isInitiator ? row.recipientCardIds : row.initiatorCardIds),
      coins: gross,
      /** 我收到金币时要被扣的成交税 */
      tradeTax: marketTradeTax(received),
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    }
  })
}

/* ============================ 校验 ============================ */

async function loadOwnedCards(tx: Tx, ownerId: string, ids: number[]): Promise<LoadedCard[]> {
  if (ids.length === 0) return []
  const rows = await tx
    .select(cardColumns)
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(and(eq(userCards.userId, ownerId), inArray(userCards.id, ids)))
  return rows
}

function floorOf(card: LoadedCard): number {
  return tradeFloorPrice(card.rarity as Rarity, card.cardType) ?? 0
}

function assertNotHero(card: LoadedCard) {
  if (card.cardType === "hero" || card.id.startsWith("hero-")) {
    throw new TxAbort(400, "hero_not_tradable", "本体卡不能交易")
  }
}

/** 一张卡此刻能不能被交易走；提示语里的「你 / 对方」由 who 决定 */
async function assertTradableBy(tx: Tx, ownerId: string, card: LoadedCard, who: "mine" | "theirs") {
  assertNotHero(card)
  try {
    await assertCardTradable(tx, ownerId, card, "交易")
  } catch (error) {
    if (!(error instanceof TxAbort) || who === "mine") throw error
    throw new TxAbort(400, "partner_card_unavailable", `对方的「${card.name}」暂时不能交易（锁定、在卡组、出征或已在别处挂着）`, {
      userCardId: card.userCardId,
    })
  }
}

async function partnerUnlocked(tx: Tx | typeof db, userId: string) {
  const ctx = await loadUnlockContext(userId, tx)
  return ctx != null && lockReason("market", ctx) == null
}

/* ============================ 路由 ============================ */

export async function privateTradeRoutes(app: FastifyInstance) {
  // 我发起的 / 收到的待处理交易 + 最近的历史
  app.get("/users/:userId/private-trades", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    await expireStaleTrades()

    const involved = or(eq(privateTrades.initiatorId, userId), eq(privateTrades.recipientId, userId))
    const [pending, history] = await Promise.all([
      db
        .select()
        .from(privateTrades)
        .where(and(involved, eq(privateTrades.status, "pending"), gt(privateTrades.expiresAt, new Date())))
        .orderBy(desc(privateTrades.id)),
      db
        .select()
        .from(privateTrades)
        .where(and(involved, sql`${privateTrades.status} <> 'pending'`))
        .orderBy(desc(privateTrades.id))
        .limit(20),
    ])
    const views = await buildViews(userId, [...pending, ...history])
    const pendingIds = new Set(pending.map((row) => row.id))
    const pendingViews = views.filter((view) => pendingIds.has(view.id))
    return {
      ok: true,
      data: {
        incoming: pendingViews.filter((view) => view.role === "recipient"),
        outgoing: pendingViews.filter((view) => view.role === "initiator"),
        history: views.filter((view) => !pendingIds.has(view.id)),
      },
    }
  })

  // 小红点：有多少笔别人发给我、还没处理的请求
  app.get("/users/:userId/private-trades/summary", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const [row] = await db
      .select({ incoming: count() })
      .from(privateTrades)
      .where(
        and(
          eq(privateTrades.recipientId, userId),
          eq(privateTrades.status, "pending"),
          gt(privateTrades.expiresAt, new Date()),
        ),
      )
    return { ok: true, data: { incoming: row?.incoming ?? 0 } }
  })

  // 挑卡用：自己（不带 publicId）或对方（带 publicId）此刻能拿来交易的卡
  app.get("/users/:userId/private-trades/cards", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const parsed = cardsQuery.safeParse(request.query)
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "筛选参数不合法" } })
    }
    const { publicId, q, rarity, limit, offset } = parsed.data

    let owner: { id: string; username: string; publicId: number; isSelf: boolean }
    if (publicId == null) {
      const [me] = await db
        .select({ id: users.id, username: users.username, publicId: users.publicId })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      if (!me) return reply.code(401).send({ ok: false, error: { code: "unauthorized", message: "用户不存在" } })
      owner = { ...me, isSelf: true }
    } else {
      if (!(await requireFeature(reply, userId, "market"))) return
      const [found] = await db
        .select({ id: users.id, username: users.username, publicId: users.publicId, sealedAt: users.sealedAt })
        .from(users)
        .where(eq(users.publicId, publicId))
        .limit(1)
      if (!found || found.sealedAt) {
        return reply.code(404).send({ ok: false, error: { code: "not_found", message: "找不到这位玩家" } })
      }
      if (found.id === userId) {
        return reply.code(400).send({ ok: false, error: { code: "self_trade", message: "不能和自己交易" } })
      }
      if (!(await partnerUnlocked(db, found.id))) {
        return reply
          .code(400)
          .send({ ok: false, error: { code: "partner_locked", message: "对方还没有解锁市场，暂时不能和 TA 交易" } })
      }
      owner = { id: found.id, username: found.username, publicId: found.publicId, isSelf: false }
    }

    const expeditionLocked = [...(await lockedUserCardIds(db, owner.id))]
    const filters = [
      eq(userCards.userId, owner.id),
      inArray(cards.cardType, ["pool", "mirror"]),
      eq(userCards.isProtected, false),
      sql`not exists (select 1 from ${deckSlots} where ${deckSlots.userCardId} = ${userCards.id})`,
      sql`not exists (select 1 from ${marketListings} where ${marketListings.userCardId} = ${userCards.id} and ${marketListings.status} = 'active')`,
      sql`not exists (select 1 from ${privateTrades} where ${privateTrades.status} = 'pending' and ${privateTrades.expiresAt} > now() and ${privateTrades.initiatorCardIds} @> jsonb_build_array(${userCards.id}))`,
    ]
    if (expeditionLocked.length > 0) filters.push(notInArray(userCards.id, expeditionLocked))
    if (q) filters.push(ilike(cards.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`))
    if (rarity) filters.push(eq(cards.rarity, rarity))
    const where = and(...filters)

    const [rows, [totals]] = await Promise.all([
      db
        .select(tradeCardColumns)
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(where)
        .orderBy(desc(userCards.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: count() }).from(userCards).innerJoin(cards, eq(cards.id, userCards.cardId)).where(where),
    ])
    return {
      ok: true,
      data: {
        owner: { publicId: owner.publicId, username: owner.username, isSelf: owner.isSelf },
        // 对方的内部用户 id 不外传，只留 publicId
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        rows: rows.map(({ ownerId: _ownerId, ...row }) => ({
          ...row,
          floor: tradeFloorPrice(row.rarity as Rarity, row.cardType) ?? 0,
        })),
        total: totals?.total ?? 0,
        limit,
        offset,
      },
    }
  })

  // 发起交易：锁住我给出的卡，冻结我要付的金币，收发起手续费
  app.post("/users/:userId/private-trades", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const parsed = createBody.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "交易参数不合法" } })
    }
    const body = parsed.data
    if (new Set(body.giveCardIds).size !== body.giveCardIds.length || new Set(body.wantCardIds).size !== body.wantCardIds.length) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "同一张卡不能重复放入" } })
    }
    if (body.giveCardIds.length + body.wantCardIds.length === 0) {
      return reply
        .code(400)
        .send({ ok: false, error: { code: "no_cards", message: "至少要有一张卡参与交易，不能只转金币" } })
    }

    // 先把已过期没清扫的交易结算掉：它们占着待处理上限，冻结的金币也该先退回
    await expireStaleTrades(true)
    const created = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)

      const [recipient] = await tx
        .select({ id: users.id, sealedAt: users.sealedAt })
        .from(users)
        .where(body.recipientPublicId != null ? eq(users.publicId, body.recipientPublicId) : eq(users.id, body.recipientUserId!))
        .limit(1)
      if (!recipient || recipient.sealedAt) throw new TxAbort(404, "not_found", "找不到这位玩家")
      if (recipient.id === userId) throw new TxAbort(400, "self_trade", "不能和自己交易")
      if (!(await partnerUnlocked(tx, recipient.id))) {
        throw new TxAbort(400, "partner_locked", "对方还没有解锁市场，暂时不能和 TA 交易")
      }

      const [pendingCount] = await tx
        .select({ n: count() })
        .from(privateTrades)
        .where(and(eq(privateTrades.initiatorId, userId), eq(privateTrades.status, "pending")))
      if ((pendingCount?.n ?? 0) >= PRIVATE_TRADE_MAX_PENDING) {
        throw new TxAbort(400, "too_many_trades", `同时最多有 ${PRIVATE_TRADE_MAX_PENDING} 笔待处理的私下交易`)
      }

      const giveCards = await loadOwnedCards(tx, userId, body.giveCardIds)
      if (giveCards.length !== body.giveCardIds.length) {
        throw new TxAbort(404, "card_not_found", "你给出的卡有不在你卡册里的")
      }
      for (const card of giveCards) await assertTradableBy(tx, userId, card, "mine")

      const wantCards = await loadOwnedCards(tx, recipient.id, body.wantCardIds)
      if (wantCards.length !== body.wantCardIds.length) {
        throw new TxAbort(404, "card_not_found", "想要的卡有不在对方卡册里的")
      }
      for (const card of wantCards) await assertTradableBy(tx, recipient.id, card, "theirs")

      const giveValue = giveCards.reduce((sum, card) => sum + floorOf(card), 0)
      const wantValue = wantCards.reduce((sum, card) => sum + floorOf(card), 0)
      const violation = privateTradeFloorViolation(giveValue, wantValue, body.coins)
      if (violation) {
        const message =
          violation.side === "initiator"
            ? `按底价算你还差 ${violation.shortBy} 金币：对方的卡底价合计 ${wantValue}，你给出的卡加金币只有 ${wantValue - violation.shortBy}`
            : `你给出的卡底价合计 ${giveValue}，对方给出的对价还差 ${violation.shortBy}：请让对方补金币，或者少放几张你的卡`
        throw new TxAbort(400, "below_floor", message, { side: violation.side, shortBy: violation.shortBy })
      }

      const fee = privateTradeInitiationFee(body.coins)
      const escrow = Math.max(body.coins, 0)
      const need = fee + escrow
      const [wallet] = await tx
        .update(users)
        .set({ coins: sql`${users.coins} - ${need}` })
        .where(and(eq(users.id, userId), sql`${users.coins} >= ${need}`))
        .returning({ coins: users.coins })
      if (!wallet) {
        const [me] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
        const have = me?.coins ?? 0
        throw new TxAbort(
          400,
          "not_enough_coins",
          `金币不足：需要 ${need}（手续费 ${fee}${escrow > 0 ? `，冻结 ${escrow}` : ""}），当前 ${have}`,
          { need, coins: have },
        )
      }

      const [trade] = await tx
        .insert(privateTrades)
        .values({
          initiatorId: userId,
          recipientId: recipient.id,
          initiatorCardIds: body.giveCardIds,
          recipientCardIds: body.wantCardIds,
          coins: body.coins,
          note: body.note,
          expiresAt: new Date(Date.now() + PRIVATE_TRADE_TTL_MS),
        })
        .returning()
      const origin = { sourceRef: String(trade!.id) }
      await recordLedger(tx, userId, [{ kind: "coins", delta: -fee }], { source: "private-trade-tax", ...origin })
      await recordLedger(tx, userId, [{ kind: "coins", delta: -escrow }], { source: "private-trade-escrow", ...origin })
      return { trade: trade!, coins: wallet.coins, fee, escrow }
    })
    if (!created) return

    const [view] = await buildViews(userId, [created.trade])
    return { ok: true, data: { trade: view, coins: created.coins, fee: created.fee, escrow: created.escrow } }
  })

  // 接收方接受：一个事务里原子地过户双方的卡、结算金币、扣成交税
  app.post("/users/:userId/private-trades/:tradeId/accept", async (request, reply) => {
    const params = tradeParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return

    const done = await runTx(reply, async (tx) => {
      const [found] = await tx.select().from(privateTrades).where(eq(privateTrades.id, params.tradeId)).limit(1)
      if (!found || found.recipientId !== userId) throw new TxAbort(404, "not_found", "没有这笔交易")
      if (found.status !== "pending") {
        throw new TxAbort(400, "trade_closed", "这笔交易已经结束了")
      }

      // 按 userId 字典序依次加锁，避免双方同时操作时死锁
      for (const lockId of [found.initiatorId, found.recipientId].sort()) {
        await lockUser(tx, lockId)
      }

      if (found.expiresAt.getTime() <= Date.now()) {
        // 过期了：同一个事务里标记并退款，返回哨兵让事务先提交再回错，免得退款一起回滚
        const [expired] = await tx
          .update(privateTrades)
          .set({ status: "expired", resolvedAt: new Date() })
          .where(and(eq(privateTrades.id, found.id), eq(privateTrades.status, "pending")))
          .returning({ id: privateTrades.id })
        if (expired) await refundEscrow(tx, found)
        return { expired: true as const }
      }

      // 先把状态抢成 completed：并发只会有一个请求拿到，也让发起方的卡不再被这笔交易自己锁着
      const [trade] = await tx
        .update(privateTrades)
        .set({ status: "completed", resolvedAt: new Date() })
        .where(and(eq(privateTrades.id, found.id), eq(privateTrades.status, "pending")))
        .returning()
      if (!trade) throw new TxAbort(400, "trade_closed", "这笔交易已经结束了")

      const giveCards = await loadOwnedCards(tx, trade.initiatorId, trade.initiatorCardIds)
      const wantCards = await loadOwnedCards(tx, trade.recipientId, trade.recipientCardIds)
      if (giveCards.length !== trade.initiatorCardIds.length || wantCards.length !== trade.recipientCardIds.length) {
        throw new TxAbort(409, "card_moved", "有卡已经不在原主人手里了，这笔交易没法成交，请拒绝它")
      }
      for (const card of giveCards) await assertTradableBy(tx, trade.initiatorId, card, "theirs")
      for (const card of wantCards) await assertTradableBy(tx, trade.recipientId, card, "mine")

      // coins > 0：发起方付（已冻结），接收方收；coins < 0：接收方付，发起方收
      const amount = Math.abs(trade.coins)
      const tax = marketTradeTax(amount)
      const payeeId = trade.coins > 0 ? trade.recipientId : trade.initiatorId
      const proceeds = Math.max(0, amount - tax)
      let recipientCoins: number | undefined
      if (trade.coins < 0) {
        const [payer] = await tx
          .update(users)
          .set({ coins: sql`${users.coins} - ${amount}` })
          .where(and(eq(users.id, trade.recipientId), sql`${users.coins} >= ${amount}`))
          .returning({ coins: users.coins })
        if (!payer) {
          const [me] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
          const have = me?.coins ?? 0
          throw new TxAbort(400, "not_enough_coins", `金币不足：这笔交易需要你付 ${amount}，当前 ${have}`, {
            need: amount,
            coins: have,
          })
        }
        recipientCoins = payer.coins
      }
      if (amount > 0) {
        const [payee] = await tx
          .update(users)
          .set({ coins: sql`${users.coins} + ${proceeds}` })
          .where(eq(users.id, payeeId))
          .returning({ coins: users.coins })
        if (payeeId === trade.recipientId) recipientCoins = payee?.coins
      }
      if (recipientCoins == null) {
        const [me] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
        recipientCoins = me?.coins
      }

      const movedToRecipient = await tx
        .update(userCards)
        .set({ userId: trade.recipientId })
        .where(and(inArray(userCards.id, trade.initiatorCardIds), eq(userCards.userId, trade.initiatorId)))
        .returning({ id: userCards.id })
      const movedToInitiator =
        trade.recipientCardIds.length === 0
          ? []
          : await tx
              .update(userCards)
              .set({ userId: trade.initiatorId })
              .where(and(inArray(userCards.id, trade.recipientCardIds), eq(userCards.userId, trade.recipientId)))
              .returning({ id: userCards.id })
      if (
        movedToRecipient.length !== trade.initiatorCardIds.length ||
        movedToInitiator.length !== trade.recipientCardIds.length
      ) {
        throw new TxAbort(409, "card_moved", "卡牌状态刚刚变化了，请刷新后重试")
      }
      const movedIds = [...trade.initiatorCardIds, ...trade.recipientCardIds]
      if (movedIds.length > 0) {
        await tx.delete(deckSlots).where(inArray(deckSlots.userCardId, movedIds))
        // 过户时卸下 MOD 芯片，芯片留在原持有者背包里，避免随卡跨号转移
        await tx.delete(userCardModSlots).where(inArray(userCardModSlots.userCardId, movedIds))
      }

      const origin = { sourceRef: String(trade.id) }
      const cardEntry = (card: LoadedCard, delta: 1 | -1): LedgerEntryInput => ({
        kind: "card",
        ref: card.id,
        delta,
        userCardId: card.userCardId,
      })
      const initiatorEntries: LedgerEntryInput[] = [
        ...giveCards.map((card) => cardEntry(card, -1)),
        ...wantCards.map((card) => cardEntry(card, 1)),
      ]
      const recipientEntries: LedgerEntryInput[] = [
        ...giveCards.map((card) => cardEntry(card, 1)),
        ...wantCards.map((card) => cardEntry(card, -1)),
      ]
      // 发起方付的金币在创建时冻结过并记过账，这里只记收款方到账和接收方付款
      if (trade.coins < 0) {
        initiatorEntries.push({ kind: "coins", delta: proceeds })
        recipientEntries.push({ kind: "coins", delta: -amount })
      } else if (trade.coins > 0) {
        recipientEntries.push({ kind: "coins", delta: proceeds })
      }
      const initiatorCardEntries = initiatorEntries.filter((entry) => entry.kind === "card")
      const initiatorCoinEntries = initiatorEntries.filter((entry) => entry.kind === "coins")
      await recordLedger(tx, trade.initiatorId, initiatorCardEntries, { source: "private-trade-out", ...origin })
      await recordLedger(tx, trade.initiatorId, initiatorCoinEntries, { source: "private-trade-in", ...origin })
      for (const entry of recipientEntries) {
        const source = entry.delta > 0 ? "private-trade-in" : "private-trade-out"
        await recordLedger(tx, trade.recipientId, [entry], { source, ...origin })
      }
      // 不记任务事件：私下交易不计入市场买卖类任务，免得被刷
      return { expired: false as const, trade, tax, coins: recipientCoins }
    })
    if (!done) return
    if (done.expired) {
      return reply.code(400).send({
        ok: false,
        error: { code: "trade_expired", message: "这笔交易已超过 48 小时，已自动取消" },
      })
    }

    const [view] = await buildViews(userId, [done.trade])
    return { ok: true, data: { trade: view, tradeTax: done.tax, coins: done.coins } }
  })

  // 接收方拒绝 / 发起方撤回：状态改掉，冻结金币退回，发起手续费不退
  const closeTrade = (role: "recipient" | "initiator", status: "rejected" | "cancelled") => async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const params = tradeParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return

    const closed = await runTx(reply, async (tx) => {
      const [found] = await tx.select().from(privateTrades).where(eq(privateTrades.id, params.tradeId)).limit(1)
      const mine = role === "recipient" ? found?.recipientId === userId : found?.initiatorId === userId
      if (!found || !mine) throw new TxAbort(404, "not_found", "没有这笔交易")
      await lockUser(tx, found.initiatorId)
      const [trade] = await tx
        .update(privateTrades)
        .set({ status, resolvedAt: new Date() })
        .where(and(eq(privateTrades.id, found.id), eq(privateTrades.status, "pending")))
        .returning()
      if (!trade) throw new TxAbort(400, "trade_closed", "这笔交易已经结束了")
      await refundEscrow(tx, trade)
      const [me] = await tx.select({ coins: users.coins }).from(users).where(eq(users.id, userId)).limit(1)
      return { trade, coins: me?.coins }
    })
    if (!closed) return
    const [view] = await buildViews(userId, [closed.trade])
    return { ok: true, data: { trade: view, coins: closed.coins } }
  }

  app.post("/users/:userId/private-trades/:tradeId/reject", closeTrade("recipient", "rejected"))
  app.delete("/users/:userId/private-trades/:tradeId", closeTrade("initiator", "cancelled"))
}
