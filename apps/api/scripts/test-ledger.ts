/**
 * 流水的服务端测试：每一种会改货币 / 道具 / 卡包 / 卡牌的操作都要记账，
 * 而且账和余额对得上；只能看自己的流水；翻页和按类别筛选。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test:ledger
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("ledger")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { users, cards, ledgerEntries, userPacks, userCards, userModChips, userCardModSlots, modChipListings } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { grantPacks } = await import("../src/packs/inventory")
const { isHoloEffect } = await import("@choke/shared/holo")
const { FOIL_REROLL_COST } = await import("@choke/shared/economy")
const { ledgerRoutes } = await import("../src/routes/ledger")
const { progressionRoutes } = await import("../src/routes/progression")
const { modChipRoutes } = await import("../src/routes/mod-chips")
const { marketRoutes } = await import("../src/routes/market")
const { packRoutes } = await import("../src/routes/packs")
const { shardItemId, SHARDS_PER_DISMANTLE } = await import("@choke/shared/items")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
for (const routes of [ledgerRoutes, progressionRoutes, marketRoutes, modChipRoutes, packRoutes]) {
  await app.register(routes)
}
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
const call = async (userId: string | null, method: "GET" | "POST" | "DELETE", url: string, payload?: unknown): Promise<Reply> => {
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
  const id = `ledger-test-${seq}`
  await db
    .insert(users)
    .values({ id, username: id, email: `${id}@test.local`, osuId: 800_000 + seq, tutorialDone: true, playerLevel: 60, ...patch })
  return id
}

const RARITIES = ["C", "UC", "R", "E", "L", "Mythic", "Prismatic"]
for (const rarity of RARITIES) {
  await db.insert(cards).values({ id: `lt-${rarity}`, name: `测试卡 ${rarity}`, rarity, job: "warrior", no: 1, total: 1 })
}
const give = async (userId: string, cardId: string, foil = false) =>
  (await db.transaction((tx) => grantCard(tx, { userId, cardId, foil }))).userCardId

const entriesOf = (userId: string) => db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, userId))
const sumOf = async (userId: string, kind: string, ref?: string) =>
  (await entriesOf(userId))
    .filter((e) => e.kind === kind && (ref === undefined || e.ref === ref))
    .reduce((sum, e) => sum + e.delta, 0)
const userOf = async (userId: string) => (await db.select().from(users).where(eq(users.id, userId)))[0]!

console.log("ledger tests")

await test("开包：卡包 −1，每张卡 +1，带上卡的实例 id", async () => {
  const userId = await newUser()
  await db.insert(userPacks).values({ userId, pool: "normal", count: 2 })
  const res = await call(userId, "POST", "/packs/normal/open", {})
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const entries = await entriesOf(userId)
  assert.equal(entries.filter((e) => e.kind === "pack").reduce((s, e) => s + e.delta, 0), -1)
  const cardRows = entries.filter((e) => e.kind === "card")
  assert.equal(cardRows.length, res.body.data.results.length + (res.body.data.bonus ? 1 : 0))
  assert.ok(cardRows.every((e) => e.delta === 1 && e.userCardId !== null && e.source === "pack-open"))
  assert.deepEqual(
    cardRows.map((e) => e.userCardId).sort(),
    [...res.body.data.results, ...(res.body.data.bonus ? [res.body.data.bonus] : [])].map((c: { userCardId: number }) => c.userCardId).sort(),
  )
})

await test("分解：卡 −1、碎片 +4、精华 +n", async () => {
  const userId = await newUser({ essence: 0 })
  const card = await give(userId, "lt-E", true)
  const res = await call(userId, "POST", `/users/${userId}/cards/${card}/dismantle`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(await sumOf(userId, "card", "lt-E"), -1)
  assert.equal(await sumOf(userId, "item", shardItemId("E")), SHARDS_PER_DISMANTLE)
  assert.equal(await sumOf(userId, "essence"), (await userOf(userId)).essence)
  assert.ok((await userOf(userId)).essence > 0)
})

await test("融合：吃掉的同名卡 −1", async () => {
  const userId = await newUser()
  const keep = await give(userId, "lt-R")
  await give(userId, "lt-R")
  const res = await call(userId, "POST", `/users/${userId}/cards/${keep}/constellation`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const rows = (await entriesOf(userId)).filter((e) => e.source === "fuse")
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0]!.kind, rows[0]!.ref, rows[0]!.delta], ["card", "lt-R", -1])
})

await test("闪卡强化：精华 −n", async () => {
  const userId = await newUser({ essence: 10_000 })
  const card = await give(userId, "lt-R")
  const res = await call(userId, "POST", `/users/${userId}/cards/${card}/enhance`, { action: "foil" })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(await sumOf(userId, "essence"), -res.body.data.cost)
})

await test("闪卡特效：镀闪时随机一种；重抽换成另一种、扣重抽费用；非闪卡不能重抽", async () => {
  const userId = await newUser({ essence: 10_000 })
  const card = await give(userId, "lt-R")

  const early = await call(userId, "POST", `/users/${userId}/cards/${card}/enhance`, { action: "reroll" })
  assert.equal(early.status, 400)
  assert.equal(early.body.error.code, "not_foil")

  const foil = await call(userId, "POST", `/users/${userId}/cards/${card}/enhance`, { action: "foil" })
  assert.equal(foil.status, 200, JSON.stringify(foil.body))
  const first = foil.body.data.card.foilEffect
  assert.ok(isHoloEffect(first), `镀闪后应带特效，拿到 ${first}`)

  const again = await call(userId, "POST", `/users/${userId}/cards/${card}/enhance`, { action: "reroll" })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.equal(again.body.data.cost, FOIL_REROLL_COST)
  assert.ok(isHoloEffect(again.body.data.card.foilEffect))
  assert.notEqual(again.body.data.card.foilEffect, first)
  assert.equal(await sumOf(userId, "essence"), -(foil.body.data.cost + FOIL_REROLL_COST))
})

await test("分配经验池：池子 −n、卡经验 +n，流水带卡实例；超过满级和池子不够都拒绝", async () => {
  const userId = await newUser({ expPool: 500 })
  const card = await give(userId, "lt-R")
  const res = await call(userId, "POST", `/users/${userId}/exp-pool/allocate`, { userCardId: card, amount: 200 })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.expPool, 300)
  assert.equal(res.body.data.card.exp, 200)
  assert.equal((await userOf(userId)).expPool, 300)
  const rows = (await entriesOf(userId)).filter((e) => e.source === "exp-allocate")
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0]!.kind, rows[0]!.delta, rows[0]!.userCardId], ["expPool", -200, card])

  const tooMuch = await call(userId, "POST", `/users/${userId}/exp-pool/allocate`, { userCardId: card, amount: 301 })
  assert.equal(tooMuch.status, 400)
  assert.equal(tooMuch.body.error.code, "not_enough_exp_pool")
  assert.equal((await userOf(userId)).expPool, 300)

  const rich = await newUser({ expPool: 10_000_000 })
  const other = await give(rich, "lt-C")
  const over = await call(rich, "POST", `/users/${rich}/exp-pool/allocate`, { userCardId: other, amount: 10_000_000 })
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "exp_over_cap")
  assert.equal((await userOf(rich)).expPool, 10_000_000)

  const stranger = await call(rich, "POST", `/users/${rich}/exp-pool/allocate`, { userCardId: card, amount: 1 })
  assert.equal(stranger.status, 404)
})

await test("市场：买家扣金币得卡，卖家扣 2% 上架税 + 5% 押金，成交后退押金并收 95% 货款", async () => {
  const seller = await newUser({ coins: 100 })
  const buyer = await newUser({ coins: 1000 })
  const card = await give(seller, "lt-UC")
  const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: card, price: 300 })
  assert.equal(listed.status, 200, JSON.stringify(listed.body))
  assert.equal(listed.body.data.listTax, 6)
  assert.equal(listed.body.data.deposit, 15)
  const bought = await call(buyer, "POST", `/users/${buyer}/market/buy/${listed.body.data.id}`)
  assert.equal(bought.status, 200, JSON.stringify(bought.body))
  assert.equal(bought.body.data.tradeTax, 15)
  // 成交响应丢失后重复提交，不能二次扣款或重复发放。
  const again = await call(buyer, "POST", `/users/${buyer}/market/buy/${listed.body.data.id}`)
  assert.equal(again.status, 404)
  assert.equal(again.body.error.code, "not_found")

  assert.equal(await sumOf(buyer, "coins"), -300)
  assert.equal(await sumOf(buyer, "card", "lt-UC"), 1)
  assert.equal(await sumOf(seller, "coins"), 285 - 6)
  assert.equal(await sumOf(seller, "card", "lt-UC"), -1)
  assert.equal((await userOf(buyer)).coins + (await userOf(seller)).coins, 1100 - 6 - 15)
  assert.equal((await entriesOf(buyer))[0]!.source, "market-buy")
  const sellerSources = new Set((await entriesOf(seller)).map((e) => e.source))
  assert.ok(sellerSources.has("market-tax") && sellerSources.has("market-deposit") && sellerSources.has("market-deposit-refund") && sellerSources.has("market-sell"))
})

await test("买不起时市场购买不记账", async () => {
  const seller = await newUser({ coins: 100 })
  const buyer = await newUser({ coins: 5 })
  const card = await give(seller, "lt-UC")
  const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: card, price: 300 })
  const bought = await call(buyer, "POST", `/users/${buyer}/market/buy/${listed.body.data.id}`)
  assert.equal(bought.status, 400)
  assert.equal((await entriesOf(buyer)).length, 0)
  assert.equal((await entriesOf(seller)).filter((e) => e.source === "market-sell").length, 0)
})

await test("同一张卡并发分解，只退一次碎片、只扣一张卡", async () => {
  const user = await newUser()
  const card = await give(user, "lt-E")
  const replies = await Promise.all(Array.from({ length: 4 }, () => call(user, "POST", `/users/${user}/cards/${card}/dismantle`)))
  assert.equal(replies.filter((r) => r.status === 200).length, 1)
  assert.ok(replies.every((r) => [200, 404, 409].includes(r.status)))
  assert.equal(await sumOf(user, "card", "lt-E"), -1)
  assert.equal(await sumOf(user, "item", shardItemId("E")), SHARDS_PER_DISMANTLE)
})

async function giveChip(userId: string) {
  const [chip] = await db.insert(userModChips).values({
    userId, kind: "HD", stars: 2, subs: [{ stat: "atk", init: 0.01 }],
  }).returning()
  return chip!.id
}

await test("两人抢同一张卡，只成交一次，卖家的绑定芯片不随卡过户", async () => {
  const seller = await newUser({ coins: 100 })
  const buyers = [await newUser({ coins: 300 }), await newUser({ coins: 300 })]
  const card = await give(seller, "lt-UC")
  const chip = await giveChip(seller)
  await db.update(userModChips).set({ level: 1, bound: true }).where(eq(userModChips.id, chip))
  await db.insert(userCardModSlots).values({ userCardId: card, slot: 0, chipId: chip })
  const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: card, price: 300 })
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.body.data.card.chips, [])
  assert.equal((await db.select().from(userCardModSlots).where(eq(userCardModSlots.chipId, chip))).length, 1)
  const buys = await Promise.all(buyers.map((id) => call(id, "POST", `/users/${id}/market/buy/${listed.body.data.id}`)))
  assert.deepEqual(buys.map((r) => r.status).sort(), [200, 404])
  const winner = buys.findIndex((r) => r.status === 200)
  assert.deepEqual(buys[winner]!.body.data.card.chips, [])
  const [owned] = await db.select().from(userCards).where(eq(userCards.id, card))
  assert.equal(owned?.userId, buyers[winner])
  assert.equal((await userOf(buyers[winner]!)).coins, 0)
  assert.equal((await userOf(buyers[1 - winner]!)).coins, 300)
  assert.equal(await sumOf(seller, "coins"), 285 - 6)
  assert.equal((await db.select().from(userCardModSlots).where(eq(userCardModSlots.chipId, chip))).length, 0)
  const [kept] = await db.select().from(userModChips).where(eq(userModChips.id, chip))
  assert.equal(kept?.userId, seller)
  assert.equal(kept?.bound, true)
})

await test("同一账户同时买两张卡，余额只够一张，另一笔完整回滚", async () => {
  const seller = await newUser({ coins: 100 })
  const buyer = await newUser({ coins: 300 })
  const offers = []
  for (let i = 0; i < 2; i++) {
    const card = await give(seller, "lt-UC")
    const listed = await call(seller, "POST", `/users/${seller}/market/list`, { userCardId: card, price: 300 })
    offers.push(listed.body.data.id)
  }
  const replies = await Promise.all(offers.map((id) => call(buyer, "POST", `/users/${buyer}/market/buy/${id}`)))
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 400])
  assert.equal(replies.find((r) => r.status === 400)?.body.error.code, "not_enough_coins")
  assert.equal((await userOf(buyer)).coins, 0)
  assert.equal(await sumOf(buyer, "coins"), -300)
  assert.equal(await sumOf(buyer, "card"), 1)
  assert.equal((await call(seller, "GET", `/users/${seller}/market/listings`)).body.data.length, 1)
})

await test("过期芯片从公开市场消失后，卖家仍能凭背包里的挂单号下架，押金只退一次", async () => {
  const seller = await newUser({ coins: 1000 })
  const chip = await giveChip(seller)
  const base = `/users/${seller}/mod-chips`
  const offer = await call(seller, "POST", `${base}/${chip}/list`, { price: 300 })
  const id = offer.body.data.id
  await db.update(modChipListings).set({ createdAt: new Date(0) }).where(eq(modChipListings.id, id))
  assert.equal((await call(null, "GET", "/mod-chips/listings")).status, 401)
  const market = await call(seller, "GET", "/mod-chips/listings")
  assert.equal(market.status, 200)
  assert.ok(!market.body.data.some((listing: { id: number }) => listing.id === id))
  const [own] = (await call(seller, "GET", base)).body.data.chips
  assert.equal(own.listingId, id)
  const cancel = () => call(seller, "DELETE", `${base}/listings/${own.listingId}`)
  const replies = await Promise.all([cancel(), cancel()])
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 404])
  assert.equal((await userOf(seller)).coins, 1000 - 6)
  assert.equal(await sumOf(seller, "coins"), -6)
  assert.equal((await call(seller, "GET", base)).body.data.chips[0].listed, false)
})

for (const mode of ["成交", "过期", "撤销", "归属变化"] as const) {
  await test(`MOD 并发购买：${mode}，过户、扣款、退押金与流水保持一致`, async () => {
    const seller = await newUser({ coins: 1000 })
    const buyers = await Promise.all(Array.from({ length: 4 }, () => newUser({ coins: 1000 })))
    const chip = await giveChip(seller)
    const listed = await call(seller, "POST", `/users/${seller}/mod-chips/${chip}/list`, { price: 300 })
    assert.equal(listed.status, 200)
    const id = listed.body.data.id
    if (mode === "过期") {
      await db.update(modChipListings).set({ createdAt: new Date(0) }).where(eq(modChipListings.id, id))
    }
    if (mode === "归属变化") {
      await db.update(userModChips).set({ userId: "other" }).where(eq(userModChips.id, chip))
    }
    const cancel = mode === "撤销" ? call(seller, "DELETE", `/users/${seller}/mod-chips/listings/${id}`) : null
    const buys = await Promise.all(buyers.map((b) => call(b, "POST", `/users/${b}/mod-chips/listings/${id}/buy`)))
    const cancelled = await cancel
    if (cancelled) assert.ok([200, 404].includes(cancelled.status))
    const sold = mode === "成交" || cancelled?.status === 404
    const refund = mode === "过期" || cancelled?.status === 200
    const statuses = buys.map((r) => r.status).sort()
    if (sold) assert.deepEqual(statuses, [200, 404, 404, 404])
    else if (mode === "过期") {
      assert.deepEqual(statuses, [400, 400, 400, 400])
      assert.ok(buys.every((r) => r.body.error.code === "listing_expired"))
    } else if (mode === "归属变化") assert.deepEqual(statuses, [409, 409, 409, 409])
    else assert.deepEqual(statuses, [404, 404, 404, 404])
    const [row] = await db.select().from(userModChips).where(eq(userModChips.id, chip))
    const [offer] = await db.select().from(modChipListings).where(eq(modChipListings.id, id))
    assert.equal(offer?.status, sold ? "sold" : mode === "过期" ? "expired" : refund ? "cancelled" : "active")
    assert.equal(row?.userId, sold ? buyers[buys.findIndex((r) => r.status === 200)] : refund ? seller : "other")
    const sellerDelta = (sold ? 285 : 0) - 6 - (sold || refund ? 0 : 15)
    assert.equal((await userOf(seller)).coins, 1000 + sellerDelta)
    assert.equal(await sumOf(seller, "coins"), sellerDelta)
    const sources = (await entriesOf(seller)).map((e) => e.source)
    assert.equal(sources.filter((s) => s === "mod-chip-sell").length, sold ? 1 : 0)
    assert.equal(sources.filter((s) => s === "mod-chip-deposit-refund").length, refund ? 1 : 0)
    for (const [i, buyer] of buyers.entries()) {
      const delta = buys[i]!.status === 200 ? -300 : 0
      assert.equal((await userOf(buyer)).coins, 1000 + delta)
      assert.equal(await sumOf(buyer, "coins"), delta)
    }
  })
}

await test("发新手包写流水", async () => {
  const userId = await newUser()
  await grantPacks(userId, { starter: 30, mystery: 1 }, { source: "starter" })
  assert.equal(await sumOf(userId, "pack", "starter"), 30)
  assert.equal(await sumOf(userId, "pack", "mystery"), 1)
})

await test("流水接口：新的在前、翻页、按类别筛选、中文名；别人的流水看不了", async () => {
  const userId = await newUser()
  const other = await newUser()
  await db.insert(ledgerEntries).values(
    Array.from({ length: 7 }, (_, i) => ({
      userId,
      kind: i % 2 === 0 ? "coins" : "card",
      ref: i % 2 === 0 ? "" : "lt-R",
      delta: i + 1,
      source: i % 2 === 0 ? "expedition" : "pack-open",
    })),
  )
  const first = await call(userId, "GET", `/users/${userId}/ledger?limit=3`)
  assert.equal(first.status, 200)
  assert.equal(first.body.data.entries.length, 3)
  assert.equal(first.body.data.hasMore, true)
  assert.deepEqual(first.body.data.entries.map((e: { delta: number }) => e.delta), [7, 6, 5])
  assert.equal(first.body.data.entries[0].label, "金币")
  assert.equal(first.body.data.entries[0].sourceLabel, "远征")
  assert.equal(first.body.data.entries[1].label, "测试卡 R")
  assert.equal(first.body.data.entries[1].rarity, "R")

  const lastId = first.body.data.entries[2].id
  const second = await call(userId, "GET", `/users/${userId}/ledger?limit=10&before=${lastId}`)
  assert.deepEqual(second.body.data.entries.map((e: { delta: number }) => e.delta), [4, 3, 2, 1])
  assert.equal(second.body.data.hasMore, false)

  const onlyCards = await call(userId, "GET", `/users/${userId}/ledger?kind=card`)
  assert.ok(onlyCards.body.data.entries.every((e: { kind: string }) => e.kind === "card"))
  assert.equal(onlyCards.body.data.entries.length, 3)

  assert.equal((await call(other, "GET", `/users/${userId}/ledger`)).status, 403)
  assert.equal((await call(null, "GET", `/users/${userId}/ledger`)).status, 401)
  assert.equal((await call(userId, "GET", `/users/${userId}/ledger?kind=bogus`)).status, 400)
})

console.log(`${passed} ledger tests passed`)
await cleanup()
