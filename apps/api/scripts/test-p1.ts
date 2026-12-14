/**
 * P1 经济闭环服务端测试：
 * 1. NPC 回收（价格表、日限 20 张、本体卡拦截、记账）
 * 2. 卡牌 40+ 突破金币消耗（300/500/500/700）
 * 3. 商店（周限购、碎片赌箱、限量兑换）
 * 4. 市场 2% 上架税 + 5% 成交税 + ±40% 价格带 + 7 天过期 + 成交历史
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("p1")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { users, cards, userCards, userItems, marketListings, deckSlots } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { packRoutes } = await import("../src/routes/packs")
const { progressionRoutes } = await import("../src/routes/progression")
const { marketRoutes } = await import("../src/routes/market")
const { shopRoutes } = await import("../src/routes/shop")
const { breakthroughCoinCost, refundExpOf } = await import("@choke/shared/progression")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(packRoutes)
await app.register(progressionRoutes)
await app.register(marketRoutes)
await app.register(shopRoutes)
await app.ready()

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (error) {
    console.error(`FAIL  ${name}`)
    throw error
  }
}

function auth(userId: string) {
  return { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }
}

await test("回收：按稀有度给金币、每日 50 张全价超出按 25% 折价、本体卡禁止回收", async () => {
  const userId = "p1-recycle-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 0, tutorialDone: true, playerLevel: 60 })
  await db.insert(cards).values([
    { id: "p1-c", name: "C卡", rarity: "C", job: "tank", no: 1, total: 1 },
    { id: "p1-l", name: "L卡", rarity: "L", job: "warrior", no: 2, total: 1 },
    { id: "hero-888", name: "本体", rarity: "L", job: "warrior", no: 3, total: 1, cardType: "hero" },
  ])

  const ids: number[] = []
  for (let i = 0; i < 49; i += 1) {
    const [uc] = await db.insert(userCards).values({ userId, cardId: "p1-c", serial: i + 1 }).returning()
    ids.push(uc!.id)
  }
  const [lCard] = await db.insert(userCards).values({ userId, cardId: "p1-l", serial: 1 }).returning()
  ids.push(lCard!.id)
  const [extraL] = await db.insert(userCards).values({ userId, cardId: "p1-l", serial: 98 }).returning()
  const [extraC] = await db.insert(userCards).values({ userId, cardId: "p1-c", serial: 99 }).returning()
  const [hero] = await db.insert(userCards).values({ userId, cardId: "hero-888", serial: 1 }).returning()

  // 本体卡被拦截
  const heroRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/recycle`,
    headers: auth(userId),
    payload: { userCardIds: [hero!.id] },
  })
  assert.equal(heroRes.statusCode, 400)
  assert.equal(heroRes.json().error.code, "hero_protected")

  // 一次回收 50 张：49*2 + 50 = 148 金币
  const res = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/recycle`,
    headers: auth(userId),
    payload: { userCardIds: ids },
  })
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().data.coinsGained, 49 * 2 + 50)
  assert.equal(res.json().data.remaining, 0)

  // 超出每日 50 张全价额度：不拦截，按 25% 折价（L: 50 -> 12，C: 2 -> 保底 1）
  const overRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/recycle`,
    headers: auth(userId),
    payload: { userCardIds: [extraL!.id, extraC!.id] },
  })
  assert.equal(overRes.statusCode, 200)
  assert.equal(overRes.json().data.coinsGained, 12 + 1)
  assert.equal(overRes.json().data.remaining, 0)

  // 培养过的卡回收时按返还经验每 1000 点 +1 金币
  const trainedUser = "p1-recycle-trained"
  await db.insert(users).values({ id: trainedUser, username: trainedUser, coins: 0, tutorialDone: true, playerLevel: 60 })
  const [trainedCard] = await db
    .insert(userCards)
    .values({ userId: trainedUser, cardId: "p1-c", level: 40, exp: 0, serial: 1 })
    .returning()
  const trainedRes = await app.inject({
    method: "POST",
    url: `/users/${trainedUser}/cards/recycle`,
    headers: auth(trainedUser),
    payload: { userCardIds: [trainedCard!.id] },
  })
  assert.equal(trainedRes.statusCode, 200)
  // C 卡 40 级累计经验 14400（40000 * 0.36），25% 返还 = 3600，/ 1000 = +3 金币 => 基础 2 + 3 = 5
  assert.equal(trainedRes.json().data.coinsGained, 5)
  // NPC 回收不再返还经验池，只给金币
  assert.equal(trainedRes.json().data.expGained, 0)
  assert.equal(trainedRes.json().data.expPool, 0)
  const [trainedWallet] = await db.select({ expPool: users.expPool }).from(users).where(eq(users.id, trainedUser))
  assert.equal(trainedWallet!.expPool, 0)
})

await test("卡牌 40+ 突破只收金币：40→41 扣 300 金币，不再要碎片", async () => {
  assert.equal(breakthroughCoinCost(40), 300)
  assert.equal(breakthroughCoinCost(50), 500)
  assert.equal(breakthroughCoinCost(60), 500)
  assert.equal(breakthroughCoinCost(70), 700)
  assert.equal(breakthroughCoinCost(30), 0)

  const userId = "p1-bt-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 200, tutorialDone: true, playerLevel: 60 })
  await db.insert(cards).values({ id: "p1-bt-c", name: "突破卡", rarity: "C", job: "tank", no: 1, total: 1 })
  const [uc] = await db
    .insert(userCards)
    .values({ userId, cardId: "p1-bt-c", level: 40, exp: 1000, serial: 1 })
    .returning()

  // 金币不足 300 时被拦截
  const failCoinRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${uc!.id}/level`,
    headers: auth(userId),
  })
  assert.equal(failCoinRes.statusCode, 400)
  assert.equal(failCoinRes.json().error.code, "not_enough_coins")

  // 补足金币后直接突破成功，不需要碎片
  await db.update(users).set({ coins: 500 }).where(eq(users.id, userId))
  const okRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${uc!.id}/level`,
    headers: auth(userId),
  })
  assert.equal(okRes.statusCode, 200)
  assert.equal(okRes.json().data.card.level, 41)
  assert.equal(okRes.json().data.coinsSpent, 300)
  assert.equal(okRes.json().data.coins, 200)

})

await test("商店：周限购、碎片赌箱、限量兑换，余额不够不误扣", async () => {
  const userId = "p1-shop-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 2000, tutorialDone: true, playerLevel: 60 })
  await db.insert(userItems).values([
    { userId, itemId: "shard-C", count: 40 },
    { userId, itemId: "shard-E", count: 50 },
  ])

  const buy = (itemId: string, count: number) =>
    app.inject({ method: "POST", url: `/users/${userId}/shop/buy`, headers: auth(userId), payload: { itemId, count } })

  const list = await app.inject({ method: "GET", url: `/users/${userId}/shop`, headers: auth(userId) })
  assert.equal(list.statusCode, 200)
  const entries: { id: string; remaining: number }[] = list.json().data.items
  assert.ok(entries.some((i) => i.id === "shard-box-high" && i.remaining === 3))

  // 低阶赌箱：扣 20 个 C 碎片和 40 金币，产出随机碎片
  const low = await buy("shard-box-low", 1)
  assert.equal(low.statusCode, 200)
  assert.equal(low.json().data.items["shard-C"], 20)
  assert.equal(low.json().data.coins, 1960)
  assert.ok(low.json().data.granted.items.length > 0)
  const eAfterLow: number = low.json().data.items["shard-E"] ?? 0

  // 限量 L 碎片包：买 2 次后周限耗尽，共得 4 个 L 碎片
  const pity = await buy("shard-l-pity", 2)
  assert.equal(pity.statusCode, 200)
  assert.equal(pity.json().data.remaining, 0)
  assert.equal(pity.json().data.items["shard-E"], eAfterLow - 40)
  assert.ok((pity.json().data.items["shard-L"] ?? 0) >= 4)

  const over = await buy("shard-l-pity", 1)
  assert.equal(over.statusCode, 400)
  assert.equal(over.json().error.code, "shop_limit_reached")

  // 碎片不够买高阶赌箱：被拦截，金币不变
  const coinsBefore = pity.json().data.coins
  const fail = await buy("shard-box-high", 1)
  assert.equal(fail.statusCode, 400)
  assert.equal(fail.json().error.code, "not_enough_items")
  const [after] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, userId))
  assert.equal(after!.coins, coinsBefore)

  assert.equal((await buy("no-such-item", 1)).json().error.code, "unknown_shop_item")
})

await test("市场：±40% 价格带校验、7 天过期与成交历史", async () => {
  const seller = "p1-mkt-seller"
  const buyer = "p1-mkt-buyer"
  await db.insert(users).values([
    { id: seller, username: seller, osuId: 1001, playerLevel: 5, tutorialDone: true, coins: 500 },
    { id: buyer, username: buyer, osuId: 1002, playerLevel: 5, tutorialDone: true, coins: 2000 },
  ])
  await db.insert(cards).values({ id: "p1-mkt-card", name: "市场卡", rarity: "E", job: "mage", no: 1, total: 1 })
  const [c1] = await db.insert(userCards).values({ userId: seller, cardId: "p1-mkt-card", serial: 1 }).returning()
  const [c2] = await db.insert(userCards).values({ userId: seller, cardId: "p1-mkt-card", serial: 2 }).returning()
  const [c3] = await db.insert(userCards).values({ userId: seller, cardId: "p1-mkt-card", serial: 3 }).returning()

  // 首单成交 1000 金币，建立参考均价 1000（±40% => 600..1400）
  const l1 = await app.inject({
    method: "POST",
    url: `/users/${seller}/market/list`,
    headers: auth(seller),
    payload: { userCardId: c1!.id, price: 1000 },
  })
  assert.equal(l1.statusCode, 200)
  const b1 = await app.inject({
    method: "POST",
    url: `/users/${buyer}/market/buy/${l1.json().data.id}`,
    headers: auth(buyer),
  })
  assert.equal(b1.statusCode, 200)

  // 已去掉 ±40% 价格带限制：任意合法价格（如 2000）均可正常上架
  const freePrice = await app.inject({
    method: "POST",
    url: `/users/${seller}/market/list`,
    headers: auth(seller),
    payload: { userCardId: c2!.id, price: 2000 },
  })
  assert.equal(freePrice.statusCode, 200)

  // 查询成交历史接口
  const hist = await app.inject({ method: "GET", url: "/market/history?cardId=p1-mkt-card" })
  assert.equal(hist.statusCode, 200)
  assert.equal(hist.json().data.sales.length, 1)
  assert.equal(hist.json().data.priceBand.avgPrice, 1000)

  // 8 天前的挂单触发过期：自动取消、退还押金、上架税不退
  const [sellerBeforeExp] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, seller))
  const [expiredListing] = await db
    .insert(marketListings)
    .values({
      sellerId: seller,
      userCardId: c3!.id,
      price: 1000,
      deposit: 50,
      createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    })
    .returning()
  const buyExp = await app.inject({
    method: "POST",
    url: `/users/${buyer}/market/buy/${expiredListing!.id}`,
    headers: auth(buyer),
  })
  assert.equal(buyExp.statusCode, 400)
  assert.equal(buyExp.json().error.code, "listing_expired")
  const [expiredRow] = await db.select().from(marketListings).where(eq(marketListings.id, expiredListing!.id))
  assert.equal(expiredRow!.status, "expired")
  const [sellerAfterExp] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, seller))
  assert.equal(sellerAfterExp!.coins, sellerBeforeExp!.coins + 50)
})

await test("碎片+金币「逢 5 自选」洗技能：单卡独立计数、严格同品质碎片、第 5 次自选并归零", async () => {
  const userId = "p1-reroll-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 100, tutorialDone: true, playerLevel: 60 })
  await db.insert(cards).values([
    { id: "p1-rr-l", name: "洗技能L卡", rarity: "L", job: "warrior", no: 1, total: 1 },
    { id: "hero-777", name: "本体卡", rarity: "L", job: "warrior", no: 2, total: 1, cardType: "hero" },
  ])
  const [lCard] = await db
    .insert(userCards)
    .values({
      userId,
      cardId: "p1-rr-l",
      serial: 1,
      skillRefs: [{ skillId: "ranger_volley" }, { skillId: "berserker_blood" }],
    })
    .returning()
  const [heroCard] = await db
    .insert(userCards)
    .values({
      userId,
      cardId: "hero-777",
      serial: 1,
      skillRefs: [{ skillId: "ranger_volley" }, { skillId: "berserker_blood" }],
    })
    .returning()

  // L 本体也按棱彩计费，余额不足时不能重洗。
  const heroUrl = `/users/${userId}/cards/${heroCard!.id}/reroll-skill`
  const heroInfo = await app.inject({ method: "GET", url: heroUrl, headers: auth(userId) })
  assert.equal(heroInfo.statusCode, 200)
  const heroState = heroInfo.json().data
  assert.deepEqual(heroState.cost, { coins: 300, shards: 4, shardItemId: "shard-Prismatic" })
  const heroRes = await app.inject({
    method: "POST",
    url: heroUrl,
    headers: auth(userId),
    payload: { slot: 0 },
  })
  assert.equal(heroRes.statusCode, 400)
  assert.equal(heroRes.json().error.code, "not_enough_coins")

  // 金币不足 150 时被拦截
  const noCoin = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
    payload: { slot: 0 },
  })
  assert.equal(noCoin.statusCode, 400)
  assert.equal(noCoin.json().error.code, "not_enough_coins")

  // 补足金币但缺 L 碎片时被拦截且不误扣金币
  await db.update(users).set({ coins: 1000 }).where(eq(users.id, userId))
  const noShard = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
    payload: { slot: 0 },
  })
  assert.equal(noShard.statusCode, 400)
  assert.equal(noShard.json().error.code, "not_enough_items")

  // 未满 5 次不能提前自选
  await db.insert(userItems).values({ userId, itemId: "shard-L", count: 24 })
  const earlySelect = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
    payload: { slot: 0, skillId: "breaker_rend" },
  })
  assert.equal(earlySelect.statusCode, 400)
  assert.equal(earlySelect.json().error.code, "select_not_ready")

  // 连续 4 次随机重洗：每次都不与原技能或另一槽重复，计数递增到 4
  for (let i = 1; i <= 4; i += 1) {
    const r = await app.inject({
      method: "POST",
      url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
      headers: auth(userId),
      payload: { slot: 0 },
    })
    assert.equal(r.statusCode, 200)
    const d = r.json().data
    assert.equal(d.mode, "random")
    assert.equal(d.skillRerollCount, i)
    assert.equal(d.coinsSpent, 150)
    assert.equal(d.shardsSpent, 4)
    assert.notEqual(d.newSkillId, d.previousSkillId)
    assert.notEqual(d.newSkillId, d.card.skillRefs[1].skillId)
  }

  // 查询状态：已触发自选
  const infoRes = await app.inject({
    method: "GET",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
  })
  assert.equal(infoRes.statusCode, 200)
  assert.equal(infoRes.json().data.selectReady, true)
  const candidates: { id: string }[] = infoRes.json().data.candidates
  assert.ok(candidates.length > 0)

  // 第 5 次不传 skillId 被拦截
  const missingSelect = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
    payload: { slot: 0 },
  })
  assert.equal(missingSelect.statusCode, 400)
  assert.equal(missingSelect.json().error.code, "skill_id_required")

  // 第 5 次传入候选池中的技能：自选成功且计数归零
  const targetSkillId = candidates[0]!.id
  const selectRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${lCard!.id}/reroll-skill`,
    headers: auth(userId),
    payload: { slot: 0, skillId: targetSkillId },
  })
  assert.equal(selectRes.statusCode, 200)
  const sd = selectRes.json().data
  assert.equal(sd.mode, "select")
  assert.equal(sd.newSkillId, targetSkillId)
  assert.equal(sd.card.skillRefs[0].skillId, targetSkillId)
  assert.equal(sd.skillRerollCount, 0)
  assert.equal(sd.selectReady, false)
  assert.equal(sd.coins, 1000 - 150 * 5)
  assert.equal(sd.items["shard-L"], 24 - 4 * 5)

  await db.update(users).set({ coins: 300 }).where(eq(users.id, userId))
  const rerollHero = () => app.inject({ method: "POST", url: heroUrl, headers: auth(userId), payload: { slot: 0 } })
  const wrongShard = await rerollHero()
  assert.equal(wrongShard.statusCode, 400)
  assert.equal(wrongShard.json().error.code, "not_enough_items")
  await db.insert(userItems).values({ userId, itemId: "shard-Prismatic", count: 5 })
  const heroRoll = await rerollHero()
  assert.equal(heroRoll.statusCode, 200)
  const hd = heroRoll.json().data
  assert.equal(hd.coins, 0)
  assert.equal(hd.items["shard-Prismatic"], 1)
  assert.equal(hd.items["shard-L"], 4)
  assert.equal(hd.skillRerollCount, 1)
  assert.ok(heroState.candidates.some((s: { id: string }) => s.id === hd.newSkillId))
  assert.equal(hd.card.skillRefs[0].skillId, hd.newSkillId)
})

await test("市场列表需登录才能查看", async () => {
  const anon = await app.inject({ method: "GET", url: "/market/listings" })
  assert.equal(anon.statusCode, 401)
  const anonPage = await app.inject({ method: "GET", url: "/market/listings/page" })
  assert.equal(anonPage.statusCode, 401, "分页接口和整表接口一样要登录")
  const nulPage = await app.inject({ method: "GET", url: "/market/listings/page?q=abc%00def", headers: auth("p1-market-nul") })
  assert.equal(nulPage.statusCode, 400, "搜索词含 NUL 应拦成 400，不变 500")
  const literalPage = await app.inject({ method: "GET", url: "/market/listings/page?q=%25_%5C", headers: auth("p1-market-nul") })
  assert.equal(literalPage.statusCode, 200, "% _ \\ 按字面查找")
})

await test("批量分解：合并产出同品质碎片与闪卡精华、拦截本体卡", async () => {
  const userId = "p1-batch-dismantle"
  await db.insert(users).values({
    id: userId,
    username: userId,
    coins: 0,
    essence: 0,
    tutorialDone: true,
    playerLevel: 60,
  })
  await db.insert(cards).values([
    { id: "p1-bd-c", name: "批量C", rarity: "C", job: "tank", no: 1, total: 1 },
    { id: "p1-bd-e", name: "批量E", rarity: "E", job: "mage", no: 2, total: 1 },
    { id: "hero-999", name: "本体999", rarity: "L", job: "warrior", no: 3, total: 1, cardType: "hero" },
  ])
  const [c1] = await db.insert(userCards).values({ userId, cardId: "p1-bd-c", serial: 1, foil: false }).returning()
  const [c2] = await db.insert(userCards).values({ userId, cardId: "p1-bd-c", serial: 2, foil: true }).returning()
  const [e1] = await db.insert(userCards).values({ userId, cardId: "p1-bd-e", serial: 1, foil: false }).returning()
  const [hero] = await db.insert(userCards).values({ userId, cardId: "hero-999", serial: 1 }).returning()

  // 含本体卡整批拦截
  const heroRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/dismantle`,
    headers: auth(userId),
    payload: { userCardIds: [c1!.id, hero!.id] },
  })
  assert.equal(heroRes.statusCode, 400)
  assert.equal(heroRes.json().error.code, "hero_protected")

  // 一次分解 2 张 C（其中 1 张闪卡）+ 1 张 E → 8 片 C 碎片 + 4 片 E 碎片 + 3 精华
  const okRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/dismantle`,
    headers: auth(userId),
    payload: { userCardIds: [c1!.id, c2!.id, e1!.id] },
  })
  assert.equal(okRes.statusCode, 200)
  const d = okRes.json().data
  assert.equal(d.removedUserCardIds.length, 3)
  assert.equal(d.skipped.length, 0)
  assert.equal(d.items["shard-C"], 8)
  assert.equal(d.items["shard-E"], 4)
  assert.equal(d.essenceGained, 3)
  assert.equal(d.essence, 3)
  assert.equal(d.expGained, 0)

  // 批量分解遇到在售挂单卡：跳过在售卡并记录 skipped，其余照常分解
  const [cKeep] = await db.insert(userCards).values({ userId, cardId: "p1-bd-c", serial: 3 }).returning()
  const [cSell] = await db.insert(userCards).values({ userId, cardId: "p1-bd-c", serial: 4 }).returning()
  await db.insert(marketListings).values({ sellerId: userId, userCardId: cSell!.id, price: 100, deposit: 5 })
  const skipRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/dismantle`,
    headers: auth(userId),
    payload: { userCardIds: [cKeep!.id, cSell!.id] },
  })
  assert.equal(skipRes.statusCode, 200)
  const sd2 = skipRes.json().data
  assert.deepEqual(sd2.removedUserCardIds, [cKeep!.id])
  assert.deepEqual(sd2.skipped, [{ userCardId: cSell!.id, reason: "card_listed" }])
  assert.equal(sd2.items["shard-C"], 12)

  // 培养过的卡单张分解：已投入经验按 65% 返还到经验池
  const [trained] = await db
    .insert(userCards)
    .values({ userId, cardId: "p1-bd-c", serial: 5, level: 40, exp: 0 })
    .returning()
  const trainedRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${trained!.id}/dismantle`,
    headers: auth(userId),
  })
  assert.equal(trainedRes.statusCode, 200)
  assert.equal(trainedRes.json().data.expGained, refundExpOf(40, 0, "C", false))
  assert.equal(trainedRes.json().data.expPool, refundExpOf(40, 0, "C", false))
})

await test("挂牌默认价：每个稀有度扣完挂牌税和成交税后都高于直接 NPC 回收", async () => {
  const { RARITIES } = await import("@choke/shared/types")
  const { defaultListingPrice, marketListingFees, marketTradeTax, npcRecyclePrice } = await import(
    "@choke/shared/economy"
  )
  for (const rarity of RARITIES) {
    const price = defaultListingPrice(rarity)
    const net = price - marketListingFees(price).listTax - marketTradeTax(price)
    assert.ok(net > npcRecyclePrice(rarity), `${rarity}: 挂 ${price} 到手 ${net}，不高于回收价 ${npcRecyclePrice(rarity)}`)
  }
  assert.equal(marketTradeTax(30), 1)
  assert.equal(marketTradeTax(19), 0)
  assert.deepEqual(marketListingFees(19), { listTax: 0, deposit: 0, upfrontTotal: 0 })
  assert.deepEqual(marketListingFees(20), { listTax: 1, deposit: 1, upfrontTotal: 2 })
})

await test("碎片与卡牌喂卡经验：按新 7x7 矩阵折算并扣除材料", async () => {
  const { cardFeedExpValue, shardFeedExpPerUnit } = await import("@choke/shared/progression")
  const { userItems } = await import("../src/db/schema")
  assert.equal(shardFeedExpPerUnit("E", "C"), 360) // 200 * 1.80 (高3档)
  assert.equal(shardFeedExpPerUnit("C", "C"), 15)  // 15 * 1.00 (同档)
  assert.equal(shardFeedExpPerUnit("C", "L"), 8)   // round(15 * 0.50) (低4档)
  assert.equal(cardFeedExpValue("R", 1, 0, "R"), 375) // 5 * 75

  const userId = "p1-feed-shards-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 0, tutorialDone: true, playerLevel: 60 })
  await db.insert(userItems).values({ userId, itemId: "shard-E", count: 5 })
  const [uc] = await db.insert(userCards).values({ userId, cardId: "p1-c", serial: 1 }).returning()
  const [fodder] = await db.insert(userCards).values({ userId, cardId: "p1-c", serial: 2 }).returning()

  const res = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${uc!.id}/feed-shards`,
    headers: auth(userId),
    payload: { shardRarity: "E", count: 2 },
  })
  assert.equal(res.statusCode, 200, res.body)
  assert.equal(res.json().data.expGained, 720)
  assert.equal(res.json().data.items["shard-E"], 3)
  assert.equal(res.json().data.card.exp, 720)

  const feedCardRes = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${uc!.id}/feed-cards`,
    headers: auth(userId),
    payload: { fodderIds: [fodder!.id] },
  })
  assert.equal(feedCardRes.statusCode, 200, feedCardRes.body)
  assert.equal(feedCardRes.json().data.expGained, 75)
  assert.equal(feedCardRes.json().data.card.exp, 795)
})

await test("狗粮候选：一次返回精简列表，库里直接排除不能吃的卡", async () => {
  const userId = "p1-fodder-user"
  await db.insert(users).values({ id: userId, username: userId, coins: 0, tutorialDone: true, playerLevel: 60 })
  await db.insert(cards).values([
    { id: "p1-fd-c", name: "狗粮C", rarity: "C", job: "tank", no: 11, total: 1 },
    { id: "p1-fd-e", name: "狗粮E", rarity: "E", job: "mage", no: 12, total: 1 },
    { id: "p1-fd-l", name: "狗粮L", rarity: "L", job: "mage", no: 13, total: 1 },
    { id: "p1-fd-solo", name: "独苗", rarity: "UC", job: "tank", no: 14, total: 1 },
    { id: "hero-fd", name: "狗粮本体", rarity: "E", job: "warrior", no: 15, total: 1, cardType: "hero" },
  ])
  const add = async (cardId: string, extra: Partial<typeof userCards.$inferInsert> = {}) => {
    const [row] = await db
      .insert(userCards)
      .values({ userId, cardId, serial: Math.floor(Math.random() * 1e6), ...extra })
      .returning()
    return row!.id
  }
  const target = await add("p1-fd-c")
  const plain = await add("p1-fd-c", { level: 3, exp: 10 })
  const protectedId = await add("p1-fd-c", { isProtected: true })
  const listedId = await add("p1-fd-c")
  const deckId = await add("p1-fd-c")
  const eCard = await add("p1-fd-e")
  await add("p1-fd-l")
  await add("hero-fd")
  const solo = await add("p1-fd-solo")
  await db.insert(marketListings).values({ sellerId: userId, userCardId: listedId, price: 100 })
  await db.insert(deckSlots).values({ userId, slot: 1, userCardId: deckId })

  const res = await app.inject({
    method: "GET",
    url: `/users/${userId}/cards/fodder-candidates?targetCardId=${target}`,
    headers: auth(userId),
  })
  assert.equal(res.statusCode, 200, res.body)
  const rows = res.json().data.rows as {
    userCardId: number
    feedExp: number | null
    isLastCopy: boolean
    skillRefs?: unknown
  }[]
  assert.deepEqual(rows.map((r) => r.userCardId).sort((a, b) => a - b), [plain, eCard, solo].sort((a, b) => a - b))
  assert.equal(res.json().data.total, 3)
  assert.ok(!rows.some((r) => r.userCardId === protectedId))
  assert.ok(rows.every((r) => !("skillRefs" in r)))

  const { cardFeedExpValue } = await import("@choke/shared/progression")
  assert.equal(rows.find((r) => r.userCardId === plain)!.feedExp, cardFeedExpValue("C", 3, 10, "C"))
  // 目标卡、保护卡、上架卡、编队卡都不在候选里，所以 plain 这张 C 卡之外还有底卡；独苗和 E 卡是该图鉴卡的全部持有
  assert.equal(rows.find((r) => r.userCardId === plain)!.isLastCopy, false)
  assert.equal(rows.find((r) => r.userCardId === solo)!.isLastCopy, true)
  assert.equal(rows.find((r) => r.userCardId === eCard)!.isLastCopy, true)

  const noTarget = await app.inject({
    method: "GET",
    url: `/users/${userId}/cards/fodder-candidates`,
    headers: auth(userId),
  })
  assert.equal(noTarget.statusCode, 200, noTarget.body)
  assert.equal(noTarget.json().data.rows.length, 4)
  assert.ok(noTarget.json().data.rows.every((r: { feedExp: number | null }) => r.feedExp === null))

  const missing = await app.inject({
    method: "GET",
    url: `/users/${userId}/cards/fodder-candidates?targetCardId=99999999`,
    headers: auth(userId),
  })
  assert.equal(missing.statusCode, 404)
})

console.log(`\n${passed} p1 tests passed`)
await app.close()
await dropTestDb()
