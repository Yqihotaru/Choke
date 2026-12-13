/**
 * 回归测试：覆盖本次 Code Review 修复的关键安全与数据一致性场景
 * 1. 胚子市场并发购买只允许一人成交，无双花
 * 2. 卡牌市场成交过户自动卸下卖家胚子（userCardModSlots）
 * 3. 非本体卡同名融合卸下被吞卡胚子，且不改写历史 sold 挂单
 * 4. 种植园肿手冷却期内禁止偷菜
 * 5. 公开档案 /cards/by-uuid/:uuid 对非本人裁剪 ownerTorn 与非卡面流水
 * 6. 上架中的卡牌禁止镀闪/重抽特效
 * 7. 胚子市场鉴权、过期退款、全生命周期操作与删单解锁校验
 * 8. 新手补包、退回卡包与登出接口回归
 */
import assert from "node:assert/strict"

import { MARKET_LISTING_TTL_MS, marketListingFees } from "@choke/shared/economy"
import { chipDismantleMaterial, chipUpgradeCost } from "@choke/shared/mod-chips/rules"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("fixes")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const {
  cards,
  ledgerEntries,
  marketListings,
  modChipListings,
  plantationFriends,
  plantationPlots,
  plantationStates,
  userCardModSlots,
  userCards,
  userModChips,
  users,
} = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")

const { modChipRoutes } = await import("../src/routes/mod-chips")
const { marketRoutes } = await import("../src/routes/market")
const { progressionRoutes } = await import("../src/routes/progression")
const { cardRoutes } = await import("../src/routes/cards")
const { plantationSocialRoutes } = await import("../src/routes/plantation-social")
const { authRoutes } = await import("../src/routes/auth")
const { packRoutes } = await import("../src/routes/packs")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(modChipRoutes)
await app.register(marketRoutes)
await app.register(progressionRoutes)
await app.register(cardRoutes)
await app.register(plantationSocialRoutes)
await app.register(authRoutes)
await app.register(packRoutes)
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

function authHeaders(userId: string) {
  return { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }
}

await db.insert(cards).values([
  { id: "fix-card-1", name: "FixCardOne", rarity: "R", job: "warrior", no: 1, total: 1, cardType: "pool" },
  { id: "fix-card-2", name: "FixCardTwo", rarity: "SR", job: "mage", no: 2, total: 1, cardType: "pool" },
])

await test("胚子市场并发购买只允许一人成交，无双花", async () => {
  const seller = "fix-chip-seller"
  const buyerA = "fix-chip-buyer-a"
  const buyerB = "fix-chip-buyer-b"
  await db.insert(users).values([
    { id: seller, username: seller, osuId: 71001, tutorialDone: true, playerLevel: 60, coins: 1000 },
    { id: buyerA, username: buyerA, osuId: 71002, tutorialDone: true, playerLevel: 60, coins: 5000 },
    { id: buyerB, username: buyerB, osuId: 71003, tutorialDone: true, playerLevel: 60, coins: 5000 },
  ])

  const [chip] = await db
    .insert(userModChips)
    .values({ userId: seller, kind: "HD", stars: 3, level: 0, subs: [{ stat: "atkPct", init: 2 }] })
    .returning()
  const [listing] = await db
    .insert(modChipListings)
    .values({ sellerId: seller, chipId: chip!.id, price: 400, deposit: 20, status: "active" })
    .returning()

  const [resA, resB] = await Promise.all([
    app.inject({ method: "POST", url: `/users/${buyerA}/mod-chips/listings/${listing!.id}/buy`, headers: authHeaders(buyerA) }),
    app.inject({ method: "POST", url: `/users/${buyerB}/mod-chips/listings/${listing!.id}/buy`, headers: authHeaders(buyerB) }),
  ])

  const codes = [resA.statusCode, resB.statusCode].sort()
  assert.deepEqual(codes, [200, 404])

  const [sellerRow] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, seller))
  const [buyerARow] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, buyerA))
  const [buyerBRow] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, buyerB))
  // 一方 4600 一方 5000；卖家只收一笔货款 + 押金
  assert.equal((buyerARow!.coins === 4600 && buyerBRow!.coins === 5000) || (buyerARow!.coins === 5000 && buyerBRow!.coins === 4600), true)
  assert.equal(sellerRow!.coins < 1500, true)
})

await test("卡牌市场成交过户卸下卖家胚子，上架中卡牌禁止镀闪", async () => {
  const seller = "fix-mkt-seller"
  const buyer = "fix-mkt-buyer"
  await db.insert(users).values([
    { id: seller, username: seller, osuId: 72001, tutorialDone: true, playerLevel: 60, coins: 1000, essence: 999 },
    { id: buyer, username: buyer, osuId: 72002, tutorialDone: true, playerLevel: 60, coins: 5000 },
  ])

  const [uc] = await db
    .insert(userCards)
    .values({ userId: seller, cardId: "fix-card-1", serial: 1 })
    .returning()
  const [chip] = await db
    .insert(userModChips)
    .values({ userId: seller, kind: "HR", stars: 3, level: 0, subs: [{ stat: "atkPct", init: 2 }] })
    .returning()
  await db.insert(userCardModSlots).values({ userCardId: uc!.id, slot: 0, chipId: chip!.id })
  const [listing] = await db
    .insert(marketListings)
    .values({ sellerId: seller, userCardId: uc!.id, price: 300, deposit: 15, status: "active" })
    .returning()

  // 上架中不允许镀闪
  const enhRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/cards/${uc!.id}/enhance`,
    headers: authHeaders(seller),
    payload: { action: "foil" },
  })
  assert.equal(enhRes.statusCode, 400)
  assert.equal(enhRes.json().error.code, "card_listed")

  const buyRes = await app.inject({
    method: "POST",
    url: `/users/${buyer}/market/buy/${listing!.id}`,
    headers: authHeaders(buyer),
  })
  assert.equal(buyRes.statusCode, 200)

  const slotsAfter = await db.select().from(userCardModSlots).where(eq(userCardModSlots.userCardId, uc!.id))
  assert.equal(slotsAfter.length, 0)
  const [chipOwner] = await db.select({ userId: userModChips.userId }).from(userModChips).where(eq(userModChips.id, chip!.id))
  assert.equal(chipOwner!.userId, seller)
})

await test("非本体卡同名融合卸下被吞卡胚子，且不改写历史 sold 订单", async () => {
  const userId = "fix-fuse-user"
  const prevSeller = "fix-fuse-prev"
  await db.insert(users).values([
    { id: userId, username: userId, osuId: 73001, tutorialDone: true, playerLevel: 60 },
    { id: prevSeller, username: prevSeller, osuId: 73002, tutorialDone: true, playerLevel: 60 },
  ])

  const [target] = await db.insert(userCards).values({ userId, cardId: "fix-card-2", serial: 1 }).returning()
  const [dup] = await db.insert(userCards).values({ userId, cardId: "fix-card-2", serial: 2 }).returning()
  const [chip] = await db
    .insert(userModChips)
    .values({ userId, kind: "DT", stars: 2, level: 0, subs: [{ stat: "atkPct", init: 1 }] })
    .returning()
  await db.insert(userCardModSlots).values({ userCardId: dup!.id, slot: 0, chipId: chip!.id })
  const [oldSold] = await db
    .insert(marketListings)
    .values({ sellerId: prevSeller, userCardId: dup!.id, price: 200, deposit: 10, status: "sold" })
    .returning()

  const res = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${target!.id}/constellation`,
    headers: authHeaders(userId),
    payload: { materialUserCardId: dup!.id },
  })
  assert.equal(res.statusCode, 200)

  const slots = await db.select().from(userCardModSlots).where(eq(userCardModSlots.chipId, chip!.id))
  assert.equal(slots.length, 0)
  const [listingAfter] = await db.select({ status: marketListings.status }).from(marketListings).where(eq(marketListings.id, oldSold!.id))
  assert.equal(listingAfter!.status, "sold")
})

await test("种植园肿手冷却期内禁止偷菜", async () => {
  const thief = "fix-thief"
  const friend = "fix-friend"
  const now = Date.now()
  await db.insert(users).values([
    { id: thief, username: thief, osuId: 74001, tutorialDone: true, playerLevel: 60, isAdmin: true },
    { id: friend, username: friend, osuId: 74002, tutorialDone: true, playerLevel: 60 },
  ])
  await db.insert(plantationFriends).values({ userId: thief, friendUserId: friend })
  await db.insert(plantationStates).values([
    { userId: thief, unlockedPlots: 2, swollenUntil: now + 60_000 },
    { userId: friend, unlockedPlots: 2 },
  ])
  await db.insert(plantationPlots).values({
    userId: friend,
    slot: 0,
    cropId: "jump-wheat",
    plantedAt: now - 10 * 3600_000,
    boostMs: 0,
    stolenPercent: 0,
  })

  const res = await app.inject({
    method: "POST",
    url: `/users/${thief}/plantation/friends/${friend}/steal`,
    headers: authHeaders(thief),
    payload: { slot: 0 },
  })
  assert.equal(res.statusCode, 400)
  assert.equal(res.json().error.code, "hand_swollen")
})

await test("公开档案接口对非本人裁剪 ownerTorn 与非卡面流水", async () => {
  const owner = "fix-pub-owner"
  await db.insert(users).values({ id: owner, username: owner, osuId: 75001, tutorialDone: true, playerLevel: 60 })
  const [uc] = await db.insert(userCards).values({ userId: owner, cardId: "fix-card-1", serial: 9 }).returning()

  await db.insert(ledgerEntries).values([
    { userId: owner, kind: "card", ref: "fix-card-1", delta: 1, source: "pack-open", userCardId: uc!.id },
    { userId: owner, kind: "coins", ref: "coins", delta: -500, source: "breakthrough", userCardId: uc!.id },
    { userId: owner, kind: "card", ref: "fix-card-1", delta: -1, source: "dismantle" },
  ])

  const anonRes = await app.inject({ method: "GET", url: `/cards/by-uuid/${uc!.uuid}` })
  assert.equal(anonRes.statusCode, 200)
  const anonData = anonRes.json().data
  assert.equal(anonData.isOwner, false)
  assert.equal(anonData.circulation.ownerTorn, null)
  assert.equal(anonData.history.length, 1)
  assert.equal(anonData.history[0].kind, "card")

  const ownerRes = await app.inject({
    method: "GET",
    url: `/cards/by-uuid/${uc!.uuid}`,
    headers: authHeaders(owner),
  })
  assert.equal(ownerRes.statusCode, 200)
  const ownerData = ownerRes.json().data
  assert.equal(ownerData.isOwner, true)
  assert.equal(ownerData.circulation.ownerTorn.total, 1)
  assert.equal(ownerData.history.length, 2)
})

await test("胚子接口全流程、过期退款、市场浏览鉴权与下架解锁校验", async () => {
  const lockedUser = "fix-chip-locked"
  const seller = "fix-chip-lifecycle-seller"
  const buyer = "fix-chip-lifecycle-buyer"
  await db.insert(users).values([
    { id: lockedUser, username: lockedUser, osuId: null, tutorialDone: false, playerLevel: 1, coins: 1000 },
    { id: seller, username: seller, osuId: 76001, tutorialDone: true, playerLevel: 60, coins: 5000, modMaterial: 500 },
    { id: buyer, username: buyer, osuId: 76002, tutorialDone: true, playerLevel: 60, coins: 5000 },
  ])

  // 1. 匿名访问胚子市场列表被 401 拦截
  const anonListRes = await app.inject({ method: "GET", url: "/mod-chips/listings" })
  assert.equal(anonListRes.statusCode, 401)

  // 2. 市场未解锁账号调用 DELETE 卡牌/胚子下架均返回 403 feature_locked
  const delMktLocked = await app.inject({
    method: "DELETE",
    url: `/users/${lockedUser}/market/listings/1`,
    headers: authHeaders(lockedUser),
  })
  assert.equal(delMktLocked.statusCode, 403)
  assert.equal(delMktLocked.json().error.code, "feature_locked")

  const delChipLocked = await app.inject({
    method: "DELETE",
    url: `/users/${lockedUser}/mod-chips/listings/1`,
    headers: authHeaders(lockedUser),
  })
  assert.equal(delChipLocked.statusCode, 403)
  assert.equal(delChipLocked.json().error.code, "feature_locked")

  // 3. 胚子背包查询、装配/防重复/卸下
  const [uc] = await db.insert(userCards).values({ userId: seller, cardId: "fix-card-1", serial: 2 }).returning()
  const [chipA, chipB] = await db
    .insert(userModChips)
    .values([
      { userId: seller, kind: "HR", stars: 3, level: 0, subs: [{ stat: "atk", init: 0.5 }] },
      { userId: seller, kind: "DT", stars: 3, level: 0, subs: [{ stat: "crit", init: 0.5 }] },
    ])
    .returning()

  const bagRes = await app.inject({ method: "GET", url: `/users/${seller}/mod-chips`, headers: authHeaders(seller) })
  assert.equal(bagRes.statusCode, 200)
  assert.equal(bagRes.json().data.material, 500)
  assert.equal(bagRes.json().data.chips.length, 2)

  const dupRes = await app.inject({
    method: "PUT",
    url: `/users/${seller}/user-cards/${uc!.id}/mod-slots`,
    headers: authHeaders(seller),
    payload: { slots: [chipA!.id, chipA!.id, null] },
  })
  assert.equal(dupRes.statusCode, 400)
  assert.equal(dupRes.json().error.code, "duplicate_chip")

  const equipRes = await app.inject({
    method: "PUT",
    url: `/users/${seller}/user-cards/${uc!.id}/mod-slots`,
    headers: authHeaders(seller),
    payload: { slots: [chipA!.id, null, null] },
  })
  assert.equal(equipRes.statusCode, 200)
  assert.deepEqual(equipRes.json().data.mods, ["HR"])

  // 装配中的胚子禁止直接分解
  const eqDismantleRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/mod-chips/${chipA!.id}/dismantle`,
    headers: authHeaders(seller),
  })
  assert.equal(eqDismantleRes.statusCode, 400)
  assert.equal(eqDismantleRes.json().error.code, "chip_equipped")

  const unequipRes = await app.inject({
    method: "PUT",
    url: `/users/${seller}/user-cards/${uc!.id}/mod-slots`,
    headers: authHeaders(seller),
    payload: { slots: [null, null, null] },
  })
  assert.equal(unequipRes.statusCode, 200)

  // 4. 上架 -> 登录后可见 -> 下架退押金
  const listPrice = 600
  const fees = marketListingFees(listPrice)
  const listRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/mod-chips/${chipA!.id}/list`,
    headers: authHeaders(seller),
    payload: { price: listPrice },
  })
  assert.equal(listRes.statusCode, 200)
  const listingId = listRes.json().data.id as number

  const pubRes = await app.inject({
    method: "GET",
    url: "/mod-chips/listings",
    headers: authHeaders(buyer),
  })
  assert.equal(pubRes.statusCode, 200)
  assert.equal(pubRes.json().data.some((row: { id: number }) => row.id === listingId), true)

  const unlistRes = await app.inject({
    method: "DELETE",
    url: `/users/${seller}/mod-chips/listings/${listingId}`,
    headers: authHeaders(seller),
  })
  assert.equal(unlistRes.statusCode, 200)
  assert.equal(unlistRes.json().data.depositRefunded, fees.deposit)

  // 5. 过期挂单购买自动标记 expired 并退押金
  const [expiredListing] = await db
    .insert(modChipListings)
    .values({
      sellerId: seller,
      chipId: chipA!.id,
      price: 500,
      deposit: 25,
      status: "active",
      createdAt: new Date(Date.now() - MARKET_LISTING_TTL_MS - 60_000),
    })
    .returning()
  const [sellerBeforeExpire] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, seller))

  const buyExpiredRes = await app.inject({
    method: "POST",
    url: `/users/${buyer}/mod-chips/listings/${expiredListing!.id}/buy`,
    headers: authHeaders(buyer),
  })
  assert.equal(buyExpiredRes.statusCode, 400)
  assert.equal(buyExpiredRes.json().error.code, "listing_expired")
  const [expiredAfter] = await db
    .select({ status: modChipListings.status })
    .from(modChipListings)
    .where(eq(modChipListings.id, expiredListing!.id))
  assert.equal(expiredAfter!.status, "expired")
  const [sellerAfterExpire] = await db.select({ coins: users.coins }).from(users).where(eq(users.id, seller))
  assert.equal(sellerAfterExpire!.coins, sellerBeforeExpire!.coins + 25)

  // 6. 升级后绑定不可上架，再分解返还对应素材
  const upgCost = chipUpgradeCost(1)
  const upgRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/mod-chips/${chipB!.id}/upgrade`,
    headers: authHeaders(seller),
  })
  assert.equal(upgRes.statusCode, 200)
  assert.equal(upgRes.json().data.level, 1)
  assert.equal(upgRes.json().data.bound, true)

  const listBoundRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/mod-chips/${chipB!.id}/list`,
    headers: authHeaders(seller),
    payload: { price: 300 },
  })
  assert.equal(listBoundRes.statusCode, 400)
  assert.equal(listBoundRes.json().error.code, "chip_bound")

  const disRes = await app.inject({
    method: "POST",
    url: `/users/${seller}/mod-chips/${chipB!.id}/dismantle`,
    headers: authHeaders(seller),
  })
  assert.equal(disRes.statusCode, 200)
  assert.equal(disRes.json().data.material, chipDismantleMaterial(1))

  const [sellerWallet] = await db
    .select({ modMaterial: users.modMaterial })
    .from(users)
    .where(eq(users.id, seller))
  assert.equal(sellerWallet!.modMaterial, 500 - upgCost.material + chipDismantleMaterial(1))
})

await test("新手补包、退回卡包与登出接口回归", async () => {
  const newUser = "fix-auth-pack-raw"
  const onboardedUser = "fix-auth-pack-ok"
  await db.insert(users).values([
    { id: newUser, username: newUser, onboarded: false, tutorialPackClaimed: false, coins: 0, expPool: 0 },
    { id: onboardedUser, username: onboardedUser, onboarded: true, tutorialPackClaimed: false, coins: 100, expPool: 50 },
  ])

  // 未登录 / 未完成引导的补包请求均应拒绝
  const anonPackRes = await app.inject({ method: "POST", url: "/auth/tutorial-pack" })
  assert.equal(anonPackRes.statusCode, 401)

  const rawRes = await app.inject({
    method: "POST",
    url: "/auth/tutorial-pack",
    headers: authHeaders(newUser),
  })
  assert.equal(rawRes.statusCode, 400)
  assert.equal(rawRes.json().error.code, "onboarding_required")

  // 首次补包发放 1 普通包 + 300 经验池 + 200 金币；二次调用幂等不重复发
  const claimRes = await app.inject({
    method: "POST",
    url: "/auth/tutorial-pack",
    headers: authHeaders(onboardedUser),
  })
  assert.equal(claimRes.statusCode, 200)
  assert.equal(claimRes.json().data.granted, true)
  assert.equal(claimRes.json().data.packs.normal, 1)

  const secondClaim = await app.inject({
    method: "POST",
    url: "/auth/tutorial-pack",
    headers: authHeaders(onboardedUser),
  })
  assert.equal(secondClaim.statusCode, 200)
  assert.equal(secondClaim.json().data.granted, false)

  const [wallet] = await db
    .select({ coins: users.coins, expPool: users.expPool })
    .from(users)
    .where(eq(users.id, onboardedUser))
  assert.equal(wallet!.coins, 300)
  assert.equal(wallet!.expPool, 350)

  // 取包生成 token -> 退回卡包恢复计数 -> 无效 token 被拒
  const takeRes = await app.inject({
    method: "POST",
    url: `/users/${onboardedUser}/packs/normal/take`,
    headers: authHeaders(onboardedUser),
  })
  assert.equal(takeRes.statusCode, 200)
  const token = takeRes.json().data.token as string
  assert.equal(takeRes.json().data.packs.normal, 0)

  const returnRes = await app.inject({
    method: "POST",
    url: `/users/${onboardedUser}/packs/return`,
    headers: authHeaders(onboardedUser),
    payload: { token },
  })
  assert.equal(returnRes.statusCode, 200)
  assert.equal(returnRes.json().data.pool, "normal")
  assert.equal(returnRes.json().data.packs.normal, 1)

  const badReturn = await app.inject({
    method: "POST",
    url: `/users/${onboardedUser}/packs/return`,
    headers: authHeaders(onboardedUser),
    payload: { token },
  })
  assert.equal(badReturn.statusCode, 400)
  assert.equal(badReturn.json().error.code, "invalid_token")

  // 登出清理会话 cookie
  const logoutRes = await app.inject({ method: "POST", url: "/auth/logout" })
  assert.equal(logoutRes.statusCode, 200)
  assert.equal(String(logoutRes.headers["set-cookie"]).includes(`${COOKIE_NAME}=`), true)
})

console.log(`\n${passed} fix regression tests passed`)
await app.close()
await dropTestDb()
