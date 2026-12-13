/**
 * 私下定向交易的服务端测试：发起时锁卡 + 冻结金币 + 收手续费、防倾销底价、禁止纯金币赠送、
 * 接受时双方卡过户并清掉卡组 / 结算金币 / 扣成交税、撤回 / 拒绝 / 过期退款、并发只成交一次、
 * 被锁的卡不能挂市场 / 分解 / 重复交易、挑卡列表和小红点。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only private-trades
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("private-trades")

const { eq, inArray } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { users, cards, ledgerEntries, userCards, deckSlots, privateTrades } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const {
  PRIVATE_TRADE_MAX_PENDING,
  PRIVATE_TRADE_SWAP_FEE,
  PRIVATE_TRADE_TTL_MS,
  marketTradeTax,
  privateTradeInitiationFee,
  tradeFloorPrice,
} = await import("@choke/shared/economy")
const { marketRoutes } = await import("../src/routes/market")
const { privateTradeRoutes } = await import("../src/routes/private-trades")
const { progressionRoutes } = await import("../src/routes/progression")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(marketRoutes)
await app.register(privateTradeRoutes)
await app.register(progressionRoutes)
await app.ready()

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (error) {
    console.error(`FAIL  ${name}`)
    console.error(error)
    await cleanup()
    process.exit(1)
  }
}

async function cleanup() {
  await app.close().catch(() => {})
  await dropTestDb()
}

interface Reply {
  status: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
}
const call = async (
  userId: string | null,
  method: "GET" | "POST" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<Reply> => {
  const res = await app.inject({
    method,
    url,
    payload: payload as never,
    headers: userId ? { cookie: `${COOKIE_NAME}=${makeSession(userId)}` } : {},
  })
  return { status: res.statusCode, body: res.json() }
}

let seq = 0
async function newUser(patch: Partial<typeof users.$inferInsert> = {}) {
  seq += 1
  const id = `pt-test-${seq}`
  await db
    .insert(users)
    .values({ id, username: id, email: `${id}@test.local`, osuId: 700_000 + seq, tutorialDone: true, playerLevel: 60, ...patch })
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return { id, publicId: row!.publicId }
}

let cardSeq = 0
async function newCard(rarity = "R", cardType = "pool") {
  cardSeq += 1
  const id = `pt-${cardSeq}`
  await db.insert(cards).values({ id, name: `私下交易测试卡 ${cardSeq}`, rarity, job: "warrior", no: 1, total: 1, cardType })
  return id
}
const give = async (userId: string, cardId: string) =>
  (await db.transaction((tx) => grantCard(tx, { userId, cardId, foil: false }))).userCardId
const own = async (userId: string, rarity = "R", cardType = "pool") => give(userId, await newCard(rarity, cardType))

const entriesOf = (userId: string) => db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, userId))
const sumOf = async (userId: string, kind: string) =>
  (await entriesOf(userId)).filter((e) => e.kind === kind).reduce((sum, e) => sum + e.delta, 0)
const coinsOf = async (userId: string) => (await db.select().from(users).where(eq(users.id, userId)))[0]!.coins
const ownerOf = async (userCardId: number) =>
  (await db.select().from(userCards).where(eq(userCards.id, userCardId)))[0]?.userId
const statusOf = async (tradeId: number) =>
  (await db.select().from(privateTrades).where(eq(privateTrades.id, tradeId)))[0]?.status

type Who = { id: string; publicId: number }
const propose = (from: Who, to: Who, body: { give?: number[]; want?: number[]; coins?: number; note?: string }) =>
  call(from.id, "POST", `/users/${from.id}/private-trades`, {
    recipientPublicId: to.publicId,
    giveCardIds: body.give ?? [],
    wantCardIds: body.want ?? [],
    coins: body.coins ?? 0,
    ...(body.note === undefined ? {} : { note: body.note }),
  })
const accept = (who: Who, tradeId: number) => call(who.id, "POST", `/users/${who.id}/private-trades/${tradeId}/accept`)
const reject = (who: Who, tradeId: number) => call(who.id, "POST", `/users/${who.id}/private-trades/${tradeId}/reject`)
const cancel = (who: Who, tradeId: number) => call(who.id, "DELETE", `/users/${who.id}/private-trades/${tradeId}`)

console.log("private trade tests")

await test("底价：卡池卡 = 回收价 ×2，镜像卡 ×4，本体卡不能交易", () => {
  assert.equal(tradeFloorPrice("C", "pool"), 4)
  assert.equal(tradeFloorPrice("L", "pool"), 100)
  assert.equal(tradeFloorPrice("Prismatic", "pool"), 600)
  assert.equal(tradeFloorPrice("L", "mirror"), 200)
  assert.equal(tradeFloorPrice("L", "hero"), null)
  assert.equal(privateTradeInitiationFee(0), PRIVATE_TRADE_SWAP_FEE)
  assert.equal(privateTradeInitiationFee(19), PRIVATE_TRADE_SWAP_FEE)
  assert.equal(privateTradeInitiationFee(100), 2)
})

await test("发起：锁住我给出的卡、收手续费，没有金币流转时收固定手续费", async () => {
  const a = await newUser({ coins: 100 })
  const b = await newUser({ coins: 100 })
  const mine = await own(a.id, "R")
  const theirs = await own(b.id, "R")
  const res = await propose(a, b, { give: [mine], want: [theirs], note: "换一换" })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.fee, PRIVATE_TRADE_SWAP_FEE)
  assert.equal(res.body.data.escrow, 0)
  assert.equal(await coinsOf(a.id), 100 - PRIVATE_TRADE_SWAP_FEE)
  assert.equal(res.body.data.trade.role, "initiator")
  assert.equal(res.body.data.trade.counterpart.publicId, b.publicId)
  assert.equal(res.body.data.trade.give.length, 1)
  assert.equal(res.body.data.trade.receive.length, 1)
  assert.equal(res.body.data.trade.note, "换一换")
  assert.equal((await entriesOf(a.id)).find((e) => e.source === "private-trade-tax")?.delta, -PRIVATE_TRADE_SWAP_FEE)

  const mineList = await call(a.id, "GET", `/users/${a.id}/private-trades`)
  assert.equal(mineList.body.data.outgoing.length, 1)
  assert.equal(mineList.body.data.incoming.length, 0)
  const theirList = await call(b.id, "GET", `/users/${b.id}/private-trades`)
  assert.equal(theirList.body.data.incoming.length, 1)
  assert.equal(theirList.body.data.incoming[0].give[0].userCardId, theirs)
  assert.equal(theirList.body.data.incoming[0].receive[0].userCardId, mine)
})

await test("被拒：纯金币赠送、空交易、自己、不存在的玩家、本体卡、别人的卡", async () => {
  const a = await newUser({ coins: 1000 })
  const b = await newUser({ coins: 1000 })
  const mine = await own(a.id, "R")
  const theirs = await own(b.id, "R")

  const pure = await propose(a, b, { coins: 500 })
  assert.equal(pure.status, 400)
  assert.equal(pure.body.error.code, "no_cards")
  assert.equal((await propose(a, b, {})).body.error.code, "no_cards")

  const self = await propose(a, a, { give: [mine], coins: -50 })
  assert.equal(self.body.error.code, "self_trade")
  const ghost = await call(a.id, "POST", `/users/${a.id}/private-trades`, {
    recipientPublicId: 987_654_321,
    giveCardIds: [mine],
    coins: -50,
  })
  assert.equal(ghost.status, 404)

  const heroCard = await own(a.id, "R", "hero")
  assert.equal((await propose(a, b, { give: [heroCard], coins: -50 })).body.error.code, "hero_not_tradable")
  // 想要的卡必须在对方手里，给出的卡必须在自己手里
  assert.equal((await propose(a, b, { give: [theirs], coins: -50 })).status, 404)
  assert.equal((await propose(a, b, { want: [mine], coins: 50 })).status, 404)
  assert.equal(await coinsOf(a.id), 1000)
  assert.equal((await entriesOf(a.id)).length, 0)
})

await test("防倾销：以卡换卡要补足底价差，单向卖卡不能低于底价", async () => {
  const a = await newUser({ coins: 1000 })
  const b = await newUser({ coins: 1000 })
  const rareE = await own(a.id, "E") // 底价 40
  const legendL = await own(b.id, "L") // 底价 100

  const short = await propose(a, b, { give: [rareE], want: [legendL], coins: 59 })
  assert.equal(short.status, 400)
  assert.equal(short.body.error.code, "below_floor")
  assert.equal(short.body.error.side, "initiator")
  assert.equal(short.body.error.shortBy, 1)
  assert.equal(await coinsOf(a.id), 1000)

  const ok = await propose(a, b, { give: [rareE], want: [legendL], coins: 60 })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))

  // 单向卖卡：L 卡(100) 只收 1 金币是倾销
  const c = await newUser({ coins: 0 })
  const d = await newUser({ coins: 1000 })
  const legend2 = await own(c.id, "L")
  const dump = await propose(c, d, { give: [legend2], coins: -1 })
  assert.equal(dump.status, 400)
  assert.equal(dump.body.error.code, "below_floor")
  assert.equal(dump.body.error.side, "recipient")
  // 免费送也不行
  assert.equal((await propose(c, d, { give: [legend2] })).body.error.code, "below_floor")
  // 镜像卡底价翻倍：L 镜像卡要 200
  const mirror = await own(c.id, "L", "mirror")
  assert.equal((await propose(c, d, { give: [mirror], coins: -199 })).body.error.code, "below_floor")
})

await test("单向买卖：接收方付款，卖家到账扣成交税，卡过户，账对得上", async () => {
  const seller = await newUser({ coins: 50 })
  const buyer = await newUser({ coins: 500 })
  const card = await own(seller.id, "E") // 底价 40
  const placed = await propose(seller, buyer, { give: [card], coins: -40 })
  assert.equal(placed.status, 200, JSON.stringify(placed.body))
  const tradeId = placed.body.data.trade.id
  // 40 金币达到免税阈值：发起手续费 = 2% 挂牌税
  const fee = privateTradeInitiationFee(-40)
  assert.equal(fee, 1)
  assert.equal(await coinsOf(seller.id), 50 - fee)

  const done = await accept(buyer, tradeId)
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(done.body.data.tradeTax, marketTradeTax(40))
  assert.equal(await ownerOf(card), buyer.id)
  assert.equal(await coinsOf(buyer.id), 460)
  assert.equal(await coinsOf(seller.id), 50 - fee + 40 - marketTradeTax(40))
  assert.equal(await statusOf(tradeId), "completed")

  assert.equal(await sumOf(buyer.id, "coins"), -40)
  assert.equal(await sumOf(buyer.id, "card"), 1)
  assert.equal(await sumOf(seller.id, "card"), -1)
  assert.equal(await sumOf(seller.id, "coins"), -fee + 40 - marketTradeTax(40))
  assert.ok((await entriesOf(buyer.id)).some((e) => e.source === "private-trade-out" && e.kind === "coins"))
  assert.ok((await entriesOf(buyer.id)).some((e) => e.source === "private-trade-in" && e.kind === "card"))
  assert.ok((await entriesOf(seller.id)).some((e) => e.source === "private-trade-in" && e.kind === "coins"))

  // 结束的交易不能再接受 / 撤回
  assert.equal((await accept(buyer, tradeId)).body.error.code, "trade_closed")
  assert.equal((await cancel(seller, tradeId)).body.error.code, "trade_closed")
  const history = await call(buyer.id, "GET", `/users/${buyer.id}/private-trades`)
  assert.equal(history.body.data.incoming.length, 0)
  assert.equal(history.body.data.history[0].status, "completed")
})

await test("单向买卡：发起方金币冻结，接收方成交时拿到扣税后的货款，卡进发起方", async () => {
  const buyer = await newUser({ coins: 500 })
  const seller = await newUser({ coins: 0 })
  const card = await own(seller.id, "L") // 底价 100
  const placed = await propose(buyer, seller, { want: [card], coins: 120 })
  assert.equal(placed.status, 200, JSON.stringify(placed.body))
  const fee = privateTradeInitiationFee(120)
  assert.equal(placed.body.data.escrow, 120)
  assert.equal(await coinsOf(buyer.id), 500 - fee - 120)

  const done = await accept(seller, placed.body.data.trade.id)
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(await ownerOf(card), buyer.id)
  assert.equal(await coinsOf(seller.id), 120 - marketTradeTax(120))
  assert.equal(await coinsOf(buyer.id), 500 - fee - 120)
  assert.equal(await sumOf(buyer.id, "coins"), -fee - 120)
})

await test("以卡换卡：双方过户，卡组占用被清掉，等级经验保留", async () => {
  const a = await newUser({ coins: 100 })
  const b = await newUser({ coins: 100 })
  const mine = await own(a.id, "R")
  const theirs = await own(b.id, "R")
  await db.update(userCards).set({ level: 12, exp: 345 }).where(eq(userCards.id, theirs))
  await db.insert(deckSlots).values({ userId: b.id, slot: 1, userCardId: theirs })

  // 在卡组里的卡此刻不能被点名交易
  const blocked = await propose(a, b, { give: [mine], want: [theirs] })
  assert.equal(blocked.status, 400)
  assert.equal(blocked.body.error.code, "partner_card_unavailable")
  await db.delete(deckSlots).where(eq(deckSlots.userCardId, theirs))

  const placed = await propose(a, b, { give: [mine], want: [theirs] })
  assert.equal(placed.status, 200, JSON.stringify(placed.body))
  // 报价后接收方把想要的卡放进了卡组：接受时被拦下，交易保持待处理
  await db.insert(deckSlots).values({ userId: b.id, slot: 1, userCardId: theirs })
  const stuck = await accept(b, placed.body.data.trade.id)
  assert.equal(stuck.status, 400)
  assert.equal(await statusOf(placed.body.data.trade.id), "pending")
  assert.equal(await ownerOf(theirs), b.id)
  await db.delete(deckSlots).where(eq(deckSlots.userCardId, theirs))

  // 发起方的卡进了卡组也一样会被拦下
  await db.insert(deckSlots).values({ userId: a.id, slot: 1, userCardId: mine })
  assert.equal((await accept(b, placed.body.data.trade.id)).status, 400)
  await db.delete(deckSlots).where(eq(deckSlots.userCardId, mine))

  const done = await accept(b, placed.body.data.trade.id)
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(await ownerOf(mine), b.id)
  assert.equal(await ownerOf(theirs), a.id)
  const [moved] = await db.select().from(userCards).where(eq(userCards.id, theirs))
  assert.equal(moved?.level, 12)
  assert.equal(moved?.exp, 345)
  assert.equal((await db.select().from(deckSlots).where(inArray(deckSlots.userCardId, [mine, theirs]))).length, 0)
  assert.equal(await sumOf(a.id, "card"), 0)
})

await test("接受时金币不够：整笔回滚，交易仍是待处理；不相干的人不能接受 / 拒绝 / 撤回", async () => {
  const seller = await newUser({ coins: 50 })
  const poor = await newUser({ coins: 10 })
  const bystander = await newUser({ coins: 500 })
  const card = await own(seller.id, "E")
  const placed = await propose(seller, poor, { give: [card], coins: -40 })
  const tradeId = placed.body.data.trade.id
  const failed = await accept(poor, tradeId)
  assert.equal(failed.status, 400)
  assert.equal(failed.body.error.code, "not_enough_coins")
  assert.equal(await statusOf(tradeId), "pending")
  assert.equal(await ownerOf(card), seller.id)
  assert.equal(await coinsOf(poor.id), 10)

  assert.equal((await accept(bystander, tradeId)).status, 404)
  assert.equal((await reject(bystander, tradeId)).status, 404)
  assert.equal((await cancel(bystander, tradeId)).status, 404)
  // 发起方自己不能替对方接受
  assert.equal((await accept(seller, tradeId)).status, 404)
})

await test("撤回 / 拒绝：解锁卡、退回冻结金币，发起手续费不退", async () => {
  const buyer = await newUser({ coins: 1000 })
  const seller = await newUser({ coins: 0 })
  const card = await own(seller.id, "L")
  const fee = privateTradeInitiationFee(150)

  const first = await propose(buyer, seller, { want: [card], coins: 150 })
  assert.equal(await coinsOf(buyer.id), 1000 - fee - 150)
  const cancelled = await cancel(buyer, first.body.data.trade.id)
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body))
  assert.equal(await coinsOf(buyer.id), 1000 - fee)
  assert.equal(await statusOf(first.body.data.trade.id), "cancelled")

  const second = await propose(buyer, seller, { want: [card], coins: 150 })
  assert.equal(await coinsOf(buyer.id), 1000 - 2 * fee - 150)
  const rejected = await reject(seller, second.body.data.trade.id)
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body))
  assert.equal(await coinsOf(buyer.id), 1000 - 2 * fee)
  assert.equal(await statusOf(second.body.data.trade.id), "rejected")
  assert.equal((await reject(seller, second.body.data.trade.id)).body.error.code, "trade_closed")
  assert.equal(await sumOf(buyer.id, "coins"), -2 * fee)
  assert.ok((await entriesOf(buyer.id)).some((e) => e.source === "private-trade-refund" && e.delta === 150))
})

await test("锁卡：待处理期间不能挂市场、分解、再发起别的交易；撤回后解锁", async () => {
  const a = await newUser({ coins: 500 })
  const b = await newUser({ coins: 500 })
  const c = await newUser({ coins: 500 })
  const card = await own(a.id, "E")
  const placed = await propose(a, b, { give: [card], coins: -40 })
  assert.equal(placed.status, 200, JSON.stringify(placed.body))

  const listed = await call(a.id, "POST", `/users/${a.id}/market/list`, { userCardId: card, price: 80 })
  assert.equal(listed.status, 400)
  assert.equal(listed.body.error.code, "in_private_trade")

  const again = await propose(a, c, { give: [card], coins: -40 })
  assert.equal(again.status, 400)
  assert.equal(again.body.error.code, "in_private_trade")

  const dismantled = await call(a.id, "POST", `/users/${a.id}/cards/dismantle`, { userCardIds: [card] })
  assert.equal(dismantled.status, 200, JSON.stringify(dismantled.body))
  assert.equal(dismantled.body.data.skipped?.[0]?.reason, "card_listed")
  assert.equal(await ownerOf(card), a.id)

  // 挑卡列表里不再出现被锁的卡
  const pickable = await call(a.id, "GET", `/users/${a.id}/private-trades/cards`)
  assert.equal(pickable.status, 200)
  assert.ok(!pickable.body.data.rows.some((row: { userCardId: number }) => row.userCardId === card))

  assert.equal((await cancel(a, placed.body.data.trade.id)).status, 200)
  const relisted = await call(a.id, "POST", `/users/${a.id}/market/list`, { userCardId: card, price: 80 })
  assert.equal(relisted.status, 200, JSON.stringify(relisted.body))
  // 挂在市场上的卡也不能再发起私下交易
  const blocked = await propose(a, b, { give: [card], coins: -40 })
  assert.equal(blocked.status, 400)
  assert.equal(blocked.body.error.code, "already_listed")
})

await test("过期：接受时发现过期会取消并退款；清扫会退回超过 48 小时的冻结金币，卡立刻解锁", async () => {
  const buyer = await newUser({ coins: 1000 })
  const seller = await newUser({ coins: 0 })
  const card = await own(seller.id, "L")
  const fee = privateTradeInitiationFee(130)
  const past = new Date(Date.now() - 60_000)

  const first = await propose(buyer, seller, { want: [card], coins: 130 })
  await db.update(privateTrades).set({ expiresAt: past }).where(eq(privateTrades.id, first.body.data.trade.id))
  const late = await accept(seller, first.body.data.trade.id)
  assert.equal(late.status, 400)
  assert.equal(late.body.error.code, "trade_expired")
  assert.equal(await statusOf(first.body.data.trade.id), "expired")
  assert.equal(await coinsOf(buyer.id), 1000 - fee)
  assert.equal(await ownerOf(card), seller.id)

  // 发起方的卡：过期的那一刻起就不再被锁，不用等清扫
  const mine = await own(buyer.id, "E")
  const second = await propose(buyer, seller, { give: [mine], coins: -40 })
  assert.equal(second.status, 200, JSON.stringify(second.body))
  const ttl = Date.parse(second.body.data.trade.expiresAt) - Date.parse(second.body.data.trade.createdAt)
  assert.ok(Math.abs(ttl - PRIVATE_TRADE_TTL_MS) < 5_000)
  await db.update(privateTrades).set({ expiresAt: past }).where(eq(privateTrades.id, second.body.data.trade.id))
  const relisted = await call(buyer.id, "POST", `/users/${buyer.id}/market/list`, { userCardId: mine, price: 80 })
  assert.equal(relisted.status, 200, JSON.stringify(relisted.body))

  // 带冻结金币的过期单被清扫（发起新交易会强制清扫一次）
  const third = await propose(buyer, seller, { want: [card], coins: 130 })
  const before = await coinsOf(buyer.id)
  await db.update(privateTrades).set({ expiresAt: past }).where(eq(privateTrades.id, third.body.data.trade.id))
  const fourth = await propose(buyer, seller, { want: [card], coins: 131 })
  assert.equal(fourth.status, 200, JSON.stringify(fourth.body))
  assert.equal(await statusOf(third.body.data.trade.id), "expired")
  assert.equal(await statusOf(second.body.data.trade.id), "expired")
  assert.equal(await coinsOf(buyer.id), before + 130 - privateTradeInitiationFee(131) - 131)
})

await test("并发：同一笔交易两个请求同时接受，只成交一次", async () => {
  const seller = await newUser({ coins: 0 })
  const buyer = await newUser({ coins: 1000 })
  const card = await own(seller.id, "L")
  const placed = await propose(buyer, seller, { want: [card], coins: 150 })
  const results = await Promise.all([accept(seller, placed.body.data.trade.id), accept(seller, placed.body.data.trade.id)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400])
  assert.equal(await ownerOf(card), buyer.id)
  assert.equal(await coinsOf(seller.id), 150 - marketTradeTax(150))
})

await test("每人同时挂的待处理交易有上限", async () => {
  const a = await newUser({ coins: 100_000 })
  const b = await newUser({ coins: 0 })
  for (let i = 0; i < PRIVATE_TRADE_MAX_PENDING; i += 1) {
    const card = await own(a.id, "C")
    assert.equal((await propose(a, b, { give: [card], coins: -4 })).status, 200)
  }
  const over = await propose(a, b, { give: [await own(a.id, "C")], coins: -4 })
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "too_many_trades")
})

await test("准入：没解锁市场的人不能发起，也不能被点名", async () => {
  const locked = await newUser({ coins: 500, osuId: null })
  const ready = await newUser({ coins: 500 })
  const lockedCard = await own(locked.id, "R")
  const readyCard = await own(ready.id, "R")
  const fromLocked = await propose(locked, ready, { give: [lockedCard], coins: -16 })
  assert.equal(fromLocked.status, 403)
  assert.equal(fromLocked.body.error.code, "feature_locked")
  const toLocked = await propose(ready, locked, { give: [readyCard], coins: -16 })
  assert.equal(toLocked.status, 400)
  assert.equal(toLocked.body.error.code, "partner_locked")
  assert.equal((await call(null, "GET", "/users/x/private-trades")).status, 401)
  assert.equal((await call(ready.id, "GET", `/users/${locked.id}/private-trades`)).status, 403)
})

await test("挑卡列表和小红点：对方的可交易卡、搜索、待处理请求数", async () => {
  const a = await newUser({ coins: 500 })
  const b = await newUser({ coins: 500 })
  const free = await own(b.id, "R")
  const inDeck = await own(b.id, "R")
  const protectedCard = await own(b.id, "R")
  const heroCard = await own(b.id, "R", "hero")
  await db.insert(deckSlots).values({ userId: b.id, slot: 1, userCardId: inDeck })
  await db.update(userCards).set({ isProtected: true }).where(eq(userCards.id, protectedCard))

  const listing = await call(a.id, "GET", `/users/${a.id}/private-trades/cards?publicId=${b.publicId}`)
  assert.equal(listing.status, 200, JSON.stringify(listing.body))
  assert.equal(listing.body.data.owner.publicId, b.publicId)
  assert.equal(listing.body.data.owner.isSelf, false)
  const ids = listing.body.data.rows.map((row: { userCardId: number }) => row.userCardId)
  assert.deepEqual(ids, [free])
  assert.equal(listing.body.data.rows[0].floor, 16)
  assert.ok(!ids.includes(inDeck) && !ids.includes(protectedCard) && !ids.includes(heroCard))

  const none = await call(a.id, "GET", `/users/${a.id}/private-trades/cards?publicId=${b.publicId}&rarity=L`)
  assert.equal(none.body.data.rows.length, 0)
  assert.equal((await call(a.id, "GET", `/users/${a.id}/private-trades/cards?publicId=${a.publicId}`)).status, 400)
  assert.equal((await call(a.id, "GET", `/users/${a.id}/private-trades/cards?publicId=999999999`)).status, 404)
  const self = await call(a.id, "GET", `/users/${a.id}/private-trades/cards`)
  assert.equal(self.body.data.owner.isSelf, true)

  assert.equal((await call(b.id, "GET", `/users/${b.id}/private-trades/summary`)).body.data.incoming, 0)
  const mine = await own(a.id, "R")
  const placed = await propose(a, b, { give: [mine], coins: -16 })
  assert.equal(placed.status, 200, JSON.stringify(placed.body))
  assert.equal((await call(b.id, "GET", `/users/${b.id}/private-trades/summary`)).body.data.incoming, 1)
  assert.equal((await call(a.id, "GET", `/users/${a.id}/private-trades/summary`)).body.data.incoming, 0)
  await reject(b, placed.body.data.trade.id)
  assert.equal((await call(b.id, "GET", `/users/${b.id}/private-trades/summary`)).body.data.incoming, 0)
})

console.log(`\n${passed} passed`)
await cleanup()
