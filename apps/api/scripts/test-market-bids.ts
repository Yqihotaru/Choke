/**
 * 市场求购单的服务端测试：下单冻结金币、撤单 / 过期退款、卖家一键成交（过户 + 扣成交税 + 记账）、
 * 并发只成交一次、不能卖给自己、锁定 / 卡组 / 已挂单的卡不能成交、公开列表与单卡概览。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only market-bids
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("market-bids")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { users, cards, ledgerEntries, marketBids, userCards, deckSlots } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { marketTradeTax, MARKET_BID_MAX_ACTIVE, MARKET_LISTING_TTL_MS } = await import("@choke/shared/economy")
const { marketRoutes } = await import("../src/routes/market")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(marketRoutes)
await app.ready()

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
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
  const id = `bid-test-${seq}`
  await db
    .insert(users)
    .values({ id, username: id, email: `${id}@test.local`, osuId: 900_000 + seq, tutorialDone: true, playerLevel: 60, ...patch })
  return id
}

let cardSeq = 0
async function newCard(rarity = "R") {
  cardSeq += 1
  const id = `mb-${cardSeq}`
  await db.insert(cards).values({ id, name: `求购测试卡 ${cardSeq}`, rarity, job: "warrior", no: 1, total: 1 })
  return id
}
const give = async (userId: string, cardId: string) =>
  (await db.transaction((tx) => grantCard(tx, { userId, cardId, foil: false }))).userCardId

const entriesOf = (userId: string) => db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, userId))
const sumOf = async (userId: string, kind: string, ref?: string) =>
  (await entriesOf(userId))
    .filter((e) => e.kind === kind && (ref === undefined || e.ref === ref))
    .reduce((sum, e) => sum + e.delta, 0)
const coinsOf = async (userId: string) => (await db.select().from(users).where(eq(users.id, userId)))[0]!.coins
const ownerOf = async (userCardId: number) =>
  (await db.select().from(userCards).where(eq(userCards.id, userCardId)))[0]?.userId

const placeBid = (userId: string, cardId: string, price: number) =>
  call(userId, "POST", `/users/${userId}/market/bids`, { cardId, price })
const fillBid = (userId: string, bidId: number, userCardId: number) =>
  call(userId, "POST", `/users/${userId}/market/bids/${bidId}/fill`, { userCardId })

console.log("market bid tests")

await test("下单：金币冻结、记一条冻结流水、列表里能看到", async () => {
  const buyer = await newUser({ coins: 1000 })
  const cardId = await newCard()
  const res = await placeBid(buyer, cardId, 300)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.coins, 700)
  assert.equal(await coinsOf(buyer), 700)
  const entry = (await entriesOf(buyer)).find((e) => e.source === "market-bid-escrow")
  assert.equal(entry?.delta, -300)

  const mine = await call(buyer, "GET", `/users/${buyer}/market/bids`)
  assert.equal(mine.status, 200)
  assert.equal(mine.body.data.length, 1)
  assert.equal(mine.body.data[0].price, 300)
  assert.equal(mine.body.data[0].card.id, cardId)
  assert.ok(Date.parse(mine.body.data[0].expiresAt) > Date.now())
})

await test("下单被拒：金币不够不扣钱、同卡不能重复求购、不能求购本体卡、不存在的卡", async () => {
  const buyer = await newUser({ coins: 100 })
  const cardId = await newCard()
  const poor = await placeBid(buyer, cardId, 500)
  assert.equal(poor.status, 400)
  assert.equal(poor.body.error.code, "not_enough_coins")
  assert.equal(await coinsOf(buyer), 100)
  assert.equal((await entriesOf(buyer)).length, 0)

  assert.equal((await placeBid(buyer, cardId, 50)).status, 200)
  const dup = await placeBid(buyer, cardId, 60)
  assert.equal(dup.status, 400)
  assert.equal(dup.body.error.code, "already_bid")
  assert.equal(await coinsOf(buyer), 50)

  await db.insert(cards).values({ id: "hero-mb", name: "本体", rarity: "R", job: "warrior", no: 1, total: 1, cardType: "hero" })
  assert.equal((await placeBid(buyer, "hero-mb", 10)).body.error.code, "hero_not_tradable")
  assert.equal((await placeBid(buyer, "no-such-card", 10)).status, 404)
  const bad = await placeBid(buyer, cardId, 0)
  assert.equal(bad.status, 400)
})

await test("每人同时挂的求购单有上限", async () => {
  const buyer = await newUser({ coins: 100_000 })
  for (let i = 0; i < MARKET_BID_MAX_ACTIVE; i += 1) {
    assert.equal((await placeBid(buyer, await newCard(), 10)).status, 200)
  }
  const over = await placeBid(buyer, await newCard(), 10)
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "too_many_bids")
})

await test("撤单：原额退回，只能撤自己的，撤过不能再撤", async () => {
  const buyer = await newUser({ coins: 500 })
  const other = await newUser({ coins: 500 })
  const cardId = await newCard()
  const placed = await placeBid(buyer, cardId, 200)
  const bidId = placed.body.data.id

  const stolen = await call(other, "DELETE", `/users/${other}/market/bids/${bidId}`)
  assert.equal(stolen.status, 404)
  assert.equal(await coinsOf(buyer), 300)

  const removed = await call(buyer, "DELETE", `/users/${buyer}/market/bids/${bidId}`)
  assert.equal(removed.status, 200, JSON.stringify(removed.body))
  assert.equal(removed.body.data.refunded, 200)
  assert.equal(await coinsOf(buyer), 500)
  assert.equal(await sumOf(buyer, "coins"), 0)
  assert.equal((await call(buyer, "DELETE", `/users/${buyer}/market/bids/${bidId}`)).status, 404)
  // 撤掉以后可以重新出价
  assert.equal((await placeBid(buyer, cardId, 150)).status, 200)
})

await test("成交：卡过户给买家，卖家拿 95% 货款，买家不再多扣，账对得上", async () => {
  const buyer = await newUser({ coins: 1000 })
  const seller = await newUser({ coins: 0 })
  const cardId = await newCard()
  const copy = await give(seller, cardId)
  const placed = await placeBid(buyer, cardId, 300)
  const bidId = placed.body.data.id

  const filled = await fillBid(seller, bidId, copy)
  assert.equal(filled.status, 200, JSON.stringify(filled.body))
  assert.equal(filled.body.data.price, 300)
  assert.equal(filled.body.data.tradeTax, marketTradeTax(300))
  assert.equal(filled.body.data.proceeds, 285)

  assert.equal(await ownerOf(copy), buyer)
  assert.equal(await coinsOf(buyer), 700)
  assert.equal(await coinsOf(seller), 285)
  assert.equal(await sumOf(buyer, "coins"), -300)
  assert.equal(await sumOf(buyer, "card", cardId), 1)
  assert.equal(await sumOf(seller, "coins"), 285)
  assert.equal(await sumOf(seller, "card", cardId), -1)
  assert.ok((await entriesOf(buyer)).some((e) => e.source === "market-buy" && e.kind === "card"))
  assert.ok((await entriesOf(seller)).some((e) => e.source === "market-sell" && e.kind === "coins"))

  const [row] = await db.select().from(marketBids).where(eq(marketBids.id, bidId))
  assert.equal(row!.status, "filled")
  // 成交进了成交史，价格带随之生效
  const history = await call(seller, "GET", `/market/history?cardId=${cardId}`)
  assert.equal(history.body.data.sales[0].price, 300)
  assert.equal(history.body.data.priceBand.avgPrice, 300)
  // 同一条求购单不能成交第二次
  const copy2 = await give(seller, cardId)
  const again = await fillBid(seller, bidId, copy2)
  assert.equal(again.status, 404)
  assert.equal(await ownerOf(copy2), seller)
})

await test("成交被拒：自己的求购单、不是这张卡、锁定 / 在卡组 / 已挂单的卡、别人的卡", async () => {
  const buyer = await newUser({ coins: 1000 })
  const seller = await newUser({ coins: 1000 })
  const cardId = await newCard()
  const otherCardId = await newCard()
  const bidId = (await placeBid(buyer, cardId, 200)).body.data.id

  const own = await give(buyer, cardId)
  const self = await fillBid(buyer, bidId, own)
  assert.equal(self.body.error.code, "own_bid")
  assert.equal(await ownerOf(own), buyer)

  const wrong = await give(seller, otherCardId)
  assert.equal((await fillBid(seller, bidId, wrong)).body.error.code, "wrong_card")

  const protectedCopy = await give(seller, cardId)
  await db.update(userCards).set({ isProtected: true }).where(eq(userCards.id, protectedCopy))
  assert.equal((await fillBid(seller, bidId, protectedCopy)).body.error.code, "card_protected")

  const deckCopy = await give(seller, cardId)
  await db.insert(deckSlots).values({ userId: seller, slot: 1, userCardId: deckCopy })
  assert.equal((await fillBid(seller, bidId, deckCopy)).body.error.code, "in_deck")

  const listedCopy = await give(seller, cardId)
  const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: listedCopy, price: 5000 })
  assert.equal(listed.status, 200, JSON.stringify(listed.body))
  assert.equal((await fillBid(seller, bidId, listedCopy)).body.error.code, "already_listed")

  const notMine = await fillBid(seller, bidId, own)
  assert.equal(notMine.body.error.code, "card_not_found")

  // 被拒的几次都回滚了：求购单还在 active，买家的钱还冻着
  const [row] = await db.select().from(marketBids).where(eq(marketBids.id, bidId))
  assert.equal(row!.status, "active")
  assert.equal(await coinsOf(buyer), 800)

  const sellable = await call(seller, "GET", `/users/${seller}/market/sellable?cardId=${cardId}`)
  assert.equal(sellable.status, 200, JSON.stringify(sellable.body))
  assert.equal(sellable.body.data.owned, 3)
  assert.equal(sellable.body.data.eligible.length, 0)
})

await test("可卖清单：只列出能直接成交的实例", async () => {
  const seller = await newUser({ coins: 100 })
  const cardId = await newCard()
  const free = await give(seller, cardId)
  const locked = await give(seller, cardId)
  await db.update(userCards).set({ isProtected: true }).where(eq(userCards.id, locked))
  const res = await call(seller, "GET", `/users/${seller}/market/sellable?cardId=${cardId}`)
  assert.equal(res.body.data.owned, 2)
  assert.deepEqual(
    res.body.data.eligible.map((c: { userCardId: number }) => c.userCardId),
    [free],
  )
  const stranger = await call(null, "GET", `/users/${seller}/market/sellable?cardId=${cardId}`)
  assert.equal(stranger.status, 401)
})

await test("并发：两个卖家同时抢同一条求购单，只成交一次", async () => {
  const buyer = await newUser({ coins: 1000 })
  const a = await newUser({ coins: 0 })
  const b = await newUser({ coins: 0 })
  const cardId = await newCard()
  const copyA = await give(a, cardId)
  const copyB = await give(b, cardId)
  const bidId = (await placeBid(buyer, cardId, 400)).body.data.id

  const [ra, rb] = await Promise.all([fillBid(a, bidId, copyA), fillBid(b, bidId, copyB)])
  assert.deepEqual([ra.status, rb.status].sort(), [200, 404])
  const owners = [await ownerOf(copyA), await ownerOf(copyB)]
  assert.equal(owners.filter((id) => id === buyer).length, 1)
  assert.equal((await coinsOf(a)) + (await coinsOf(b)), 380)
  assert.equal(await coinsOf(buyer), 600)
})

await test("在售价不高于出价时不让挂求购，提示直接购买", async () => {
  const seller = await newUser({ coins: 1000 })
  const buyer = await newUser({ coins: 1000 })
  const cardId = await newCard()
  const copy = await give(seller, cardId)
  const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: copy, price: 300 })
  assert.equal(listed.status, 200, JSON.stringify(listed.body))

  const crossed = await placeBid(buyer, cardId, 300)
  assert.equal(crossed.status, 400)
  assert.equal(crossed.body.error.code, "listing_available")
  assert.equal(crossed.body.error.listingId, listed.body.data.id)
  assert.equal(crossed.body.error.price, 300)
  assert.equal(await coinsOf(buyer), 1000)

  assert.equal((await placeBid(buyer, cardId, 299)).status, 200)
  // 自己的在售不算：自己挂着 300 时，自己出 400 的求购不被拦
  const sellerBid = await placeBid(seller, cardId, 400)
  assert.equal(sellerBid.status, 200, JSON.stringify(sellerBid.body))
})

await test("有成交样本后，求购出价不再受 ±40% 价格带限制", async () => {
  const buyer = await newUser({ coins: 5000 })
  const seller = await newUser()
  const cardId = await newCard()
  const copy = await give(seller, cardId)
  const first = await placeBid(buyer, cardId, 1000)
  assert.equal((await fillBid(seller, first.body.data.id, copy)).status, 200)

  const high = await placeBid(buyer, cardId, 1500)
  assert.equal(high.status, 200)
  const buyer2 = await newUser({ coins: 5000 })
  const low = await placeBid(buyer2, cardId, 500)
  assert.equal(low.status, 200)
})

await test("过期：7 天后冻结金币自动退回，成交也不再受理", async () => {
  const buyer = await newUser({ coins: 1000 })
  const seller = await newUser()
  const cardA = await newCard()
  const cardB = await newCard()
  const copy = await give(seller, cardB)
  const staleBid = (await placeBid(buyer, cardA, 200)).body.data.id
  const staleFillBid = (await placeBid(buyer, cardB, 100)).body.data.id
  assert.equal(await coinsOf(buyer), 700)

  const old = new Date(Date.now() - MARKET_LISTING_TTL_MS - 60_000)
  await db.update(marketBids).set({ createdAt: old }).where(eq(marketBids.id, staleFillBid))
  // 成交时碰到已过期的求购单：先把冻结金币退给买家，再回错，卡不动
  const late = await fillBid(seller, staleFillBid, copy)
  assert.equal(late.status, 400)
  assert.equal(late.body.error.code, "bid_expired")
  assert.equal(await ownerOf(copy), seller)
  assert.equal(await coinsOf(buyer), 800)

  await db.update(marketBids).set({ createdAt: old }).where(eq(marketBids.id, staleBid))
  // 下一次下单会强制清扫一遍：过期的先退款，旧求购单不再占唯一索引
  const replaced = await placeBid(buyer, cardA, 250)
  assert.equal(replaced.status, 200, JSON.stringify(replaced.body))
  assert.equal(await coinsOf(buyer), 1000 - 250)
  const [expired] = await db.select().from(marketBids).where(eq(marketBids.id, staleBid))
  assert.equal(expired!.status, "expired")
  assert.equal(await sumOf(buyer, "coins"), -250)
  assert.ok((await entriesOf(buyer)).filter((e) => e.source === "market-bid-refund").length >= 2)
})

await test("公开列表：分页、按品质 / 价格排序；单卡概览给出最高价和同品质行情", async () => {
  const cardId = await newCard("E")
  const rival = await newCard("E")
  const buyers = [await newUser({ coins: 1000 }), await newUser({ coins: 1000 }), await newUser({ coins: 1000 })]
  const prices = [120, 300, 200]
  for (const [i, id] of buyers.entries()) assert.equal((await placeBid(id, cardId, prices[i]!)).status, 200)
  assert.equal((await placeBid(buyers[0]!, rival, 90)).status, 200)

  const viewer = await newUser()
  const page = await call(viewer, "GET", "/market/bids/page?rarity=E&sort=desc&limit=2")
  assert.equal(page.status, 200, JSON.stringify(page.body))
  assert.equal(page.body.data.total, 4)
  assert.deepEqual(page.body.data.rows.map((r: { price: number }) => r.price), [300, 200])
  assert.equal(page.body.data.rows[0].card.id, cardId)
  assert.equal(page.body.data.rows[0].buyerName, buyers[1])

  const asc = await call(viewer, "GET", "/market/bids/page?rarity=E&sort=asc&limit=1&offset=1")
  assert.equal(asc.body.data.rows[0].price, 120)
  const none = await call(viewer, "GET", "/market/bids/page?rarity=Mythic")
  assert.equal(none.body.data.total, 0)

  const summary = await call(viewer, "GET", `/market/bids/summary?cardId=${cardId}`)
  assert.equal(summary.status, 200, JSON.stringify(summary.body))
  assert.equal(summary.body.data.card.count, 3)
  assert.equal(summary.body.data.card.highest, 300)
  assert.deepEqual(summary.body.data.card.bids.map((b: { price: number }) => b.price), [300, 200, 120])
  assert.equal(summary.body.data.rarity.count, 4)
  assert.equal(summary.body.data.rarity.highest, 300)
  assert.equal(summary.body.data.rarity.average, Math.round((120 + 300 + 200 + 90) / 4))

  assert.equal((await call(viewer, "GET", "/market/bids/summary?cardId=nope")).status, 404)
  assert.equal((await call(null, "GET", "/market/bids/page")).status, 401)
  assert.equal((await call(viewer, "GET", "/market/bids/page?q=abc%00def")).status, 400)
})

await test("没解锁市场的号不能下单、撤单、成交", async () => {
  const locked = await newUser({ coins: 1000, osuId: null, playerLevel: 1, tutorialDone: false })
  const cardId = await newCard()
  const res = await placeBid(locked, cardId, 100)
  assert.equal(res.status, 403)
  assert.equal(res.body.error.code, "feature_locked")
  assert.equal(await coinsOf(locked), 1000)
  const fill = await fillBid(locked, 1, 1)
  assert.equal(fill.status, 403)
  const cancel = await call(locked, "DELETE", `/users/${locked}/market/bids/1`)
  assert.equal(cancel.status, 403)
})

console.log(`${passed} market bid tests passed`)
await cleanup()
