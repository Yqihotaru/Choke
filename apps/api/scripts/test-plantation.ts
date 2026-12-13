/**
 * 种植园的服务端测试：懒初始化与鉴权、播种与金币、抽鞭子加速与每日上限、
 * 成熟与收获结算（含流水）、打工席加成与失效自动清理、开垦第 5 块地。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-plantation.ts
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("plantation")

const { and, eq, inArray } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const {
  users,
  cards,
  plantationPlots,
  plantationStates,
  plantationFriends,
  plantationLogs,
  ledgerEntries,
  userModChips,
  userCardModSlots,
  userCards,
} = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { plantationRoutes } = await import("../src/routes/plantation")
const { plantationSocialRoutes } = await import("../src/routes/plantation-social")
const {
  CROPS,
  WHIP_QUOTES,
  DAILY_WHIP_LIMIT,
  DAILY_STEAL_LIMIT,
  WHIP_BOOST_RATIO,
  SINGLE_STEAL_PERCENT,
  MAX_STEAL_PERCENT,
  DOG_BITE_PENALTY_GOLD,
  computeHarvestReward,
  computeStealLoot,
  calcWorkerBonus,
  calcGuardRate,
} = await import("@choke/shared/plantation")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(plantationRoutes)
await app.register(plantationSocialRoutes)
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
    await app.close().catch(() => {})
    await dropTestDb()
    process.exit(1)
  }
}

interface Reply {
  status: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
}
const call = async (userId: string | null, method: "GET" | "POST" | "PUT", url: string, payload?: unknown): Promise<Reply> => {
  const res = await app.inject({
    method,
    url,
    payload: payload as never,
    headers: userId ? { cookie: `${COOKIE_NAME}=${makeSession(userId)}` } : {},
  })
  return { status: res.statusCode, body: res.json() }
}

let seq = 0
// 内测只对管理员开放种植园：测试用户默认是管理员，非管理员的用例单独传 isAdmin: false
async function newUser(patch: Partial<typeof users.$inferInsert> = {}) {
  seq += 1
  const id = `plant-test-${seq}`
  await db
    .insert(users)
    .values({ id, username: id, email: `${id}@test.local`, osuId: 900_000 + seq, tutorialDone: true, playerLevel: 60, isAdmin: true, ...patch })
  return id
}

const userOf = async (userId: string) => (await db.select().from(users).where(eq(users.id, userId)))[0]!
const backdate = (userId: string, slot: number, hoursAgo: number) =>
  db
    .update(plantationPlots)
    .set({ plantedAt: Date.now() - hoursAgo * 3600_000 })
    .where(and(eq(plantationPlots.userId, userId), eq(plantationPlots.slot, slot)))

await db.insert(cards).values({ id: "pt-Mythic", name: "测试卡 Mythic", rarity: "Mythic", job: "warrior", no: 1, total: 1 })
const give = async (userId: string, cardId: string) =>
  (await db.transaction((tx) => grantCard(tx, { userId, cardId, foil: false }))).userCardId

console.log("plantation tests")

await test("懒初始化与鉴权：未登录 401，越权 403，本人首次读取 4 块已开垦", async () => {
  const userId = await newUser()
  const other = await newUser()
  const anon = await call(null, "GET", `/users/${userId}/plantation`)
  assert.equal(anon.status, 401, JSON.stringify(anon.body))
  const cross = await call(other, "GET", `/users/${userId}/plantation`)
  assert.equal(cross.status, 403, JSON.stringify(cross.body))
  const res = await call(userId, "GET", `/users/${userId}/plantation`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const data = res.body.data
  assert.equal(data.unlockedPlots, 4)
  assert.equal(data.plots.length, 6)
  assert.deepEqual(
    data.plots.map((p: { unlocked: boolean }) => p.unlocked),
    [true, true, true, true, false, false],
  )
  assert.equal(data.whipRemaining, 5)
  assert.equal(data.coins, 100)
})

await test("内测限制：非管理员读取种植园返回 403", async () => {
  const userId = await newUser({ isAdmin: false })
  const res = await call(userId, "GET", `/users/${userId}/plantation`)
  assert.equal(res.status, 403, JSON.stringify(res.body))
})

await test("播种与金币校验：金币不足返回 not_enough_coins，同格再种返回 plot_occupied", async () => {
  const userId = await newUser()
  const high = await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "pp-tree" })
  assert.equal(high.status, 400)
  assert.equal(high.body.error.code, "not_enough_coins")
  const free = await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "jump-wheat" })
  assert.equal(free.status, 200, JSON.stringify(free.body))
  assert.equal(free.body.data.plantation.plots[0].cropId, "jump-wheat")
  const again = await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "jump-wheat" })
  assert.equal(again.status, 400)
  assert.equal(again.body.error.code, "plot_occupied")
})

await test("抽鞭子加速与每日上限：每次 +15%，第 6 次 whip_limit_reached，跨天后重置", async () => {
  const userId = await newUser()
  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "jump-wheat" })
  const expectedBoost = Math.floor(CROPS["jump-wheat"].durationMs * WHIP_BOOST_RATIO)
  for (let i = 1; i <= DAILY_WHIP_LIMIT; i += 1) {
    const res = await call(userId, "POST", `/users/${userId}/plantation/whip`, { slot: 0 })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.boostedMs, expectedBoost)
    assert.ok(WHIP_QUOTES.includes(res.body.data.quote))
    assert.equal(res.body.data.plantation.whipRemaining, DAILY_WHIP_LIMIT - i)
    if (i === DAILY_WHIP_LIMIT) {
      const progress = res.body.data.plantation.plots[0].progress
      assert.ok(Math.abs(progress - WHIP_BOOST_RATIO * DAILY_WHIP_LIMIT) < 0.01, `progress ${progress}`)
    }
  }
  const over = await call(userId, "POST", `/users/${userId}/plantation/whip`, { slot: 0 })
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "whip_limit_reached")

  await db.update(plantationStates).set({ whipDay: "1999-01-01" }).where(eq(plantationStates.userId, userId))
  const next = await call(userId, "POST", `/users/${userId}/plantation/whip`, { slot: 0 })
  assert.equal(next.status, 200, JSON.stringify(next.body))
  assert.equal(next.body.data.plantation.whipRemaining, DAILY_WHIP_LIMIT - 1)
})

await test("成熟与收获结算：未成熟 not_ready，成熟后收获到账、清空地块、写 plantation-harvest 流水", async () => {
  const userId = await newUser()
  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "jump-wheat" })
  const early = await call(userId, "POST", `/users/${userId}/plantation/harvest`, { slot: 0 })
  assert.equal(early.status, 400)
  assert.equal(early.body.error.code, "not_ready")

  await backdate(userId, 0, 5)
  const res = await call(userId, "POST", `/users/${userId}/plantation/harvest`, { slot: 0 })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const gained = computeHarvestReward("jump-wheat", 0)
  assert.equal(res.body.data.coins, 100 + gained.coins)
  assert.equal(res.body.data.expPool, gained.expPool)
  assert.equal(res.body.data.plantation.plots[0].cropId, null)
  assert.equal((await userOf(userId)).coins, 100 + gained.coins)
  assert.equal((await userOf(userId)).expPool, gained.expPool)

  const rows = await db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, userId))
  assert.ok(rows.some((r) => r.source === "plantation-harvest" && r.kind === "expPool" && r.delta === gained.expPool))
  assert.ok(rows.some((r) => r.source === "plantation-harvest" && r.kind === "coins" && r.delta === gained.coins))
})

await test("一键收菜：只收成熟的地，合并到账", async () => {
  const userId = await newUser()
  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "jump-wheat" })
  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 1, cropId: "stream-corn" })
  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 2, cropId: "jump-wheat" })
  await backdate(userId, 0, 5)
  await backdate(userId, 2, 5)
  const res = await call(userId, "POST", `/users/${userId}/plantation/harvest-all`, {})
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.harvestedCount, 2)
  const one = computeHarvestReward("jump-wheat", 0)
  assert.equal(res.body.data.gained.expPool, one.expPool * 2)
  const remaining = await db
    .select()
    .from(plantationPlots)
    .where(and(eq(plantationPlots.userId, userId), inArray(plantationPlots.slot, [0, 1, 2])))
  assert.deepEqual(remaining.map((r) => r.slot), [1])

  const empty = await call(userId, "POST", `/users/${userId}/plantation/harvest-all`, {})
  assert.equal(empty.status, 400)
  assert.equal(empty.body.error.code, "nothing_to_harvest")
})

await test("打工席加成与失效自动清理：DT+HR 加速增产，卡删除后接口仍 200 并清掉打工席", async () => {
  const userId = await newUser({ coins: 1000 })
  const cardId = await give(userId, "pt-Mythic")
  const chipDt = await db
    .insert(userModChips)
    .values({ userId, kind: "DT", stars: 1, subs: [] })
    .returning({ id: userModChips.id })
  const chipHr = await db
    .insert(userModChips)
    .values({ userId, kind: "HR", stars: 1, subs: [] })
    .returning({ id: userModChips.id })
  await db.insert(userCardModSlots).values([
    { userCardId: cardId, slot: 0, chipId: chipDt[0]!.id },
    { userCardId: cardId, slot: 1, chipId: chipHr[0]!.id },
  ])

  const set = await call(userId, "PUT", `/users/${userId}/plantation/workers`, { cardIds: [cardId] })
  assert.equal(set.status, 200, JSON.stringify(set.body))

  const bonus = calcWorkerBonus("Mythic", ["DT", "HR"])
  const view = await call(userId, "GET", `/users/${userId}/plantation`)
  assert.equal(view.body.data.workers.length, 1)
  assert.ok(Math.abs(view.body.data.speedBonus - bonus.speedBonus) < 1e-9)
  assert.ok(Math.abs(view.body.data.yieldBonus - bonus.yieldBonus) < 1e-9)

  await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot: 0, cropId: "pp-tree" })
  const planted = await call(userId, "GET", `/users/${userId}/plantation`)
  const plot = planted.body.data.plots[0]
  assert.ok(plot.effectiveDurationMs < CROPS["pp-tree"].durationMs)
  assert.equal(plot.effectiveDurationMs, Math.round(CROPS["pp-tree"].durationMs * (1 - bonus.speedBonus)))

  await backdate(userId, 0, 10)
  const harvest = await call(userId, "POST", `/users/${userId}/plantation/harvest`, { slot: 0 })
  assert.equal(harvest.status, 200, JSON.stringify(harvest.body))
  const boosted = computeHarvestReward("pp-tree", bonus.yieldBonus)
  assert.equal(harvest.body.data.gained.expPool, boosted.expPool)
  assert.ok(boosted.expPool > CROPS["pp-tree"].reward.expPool)

  await db.delete(userCards).where(eq(userCards.id, cardId))
  const after = await call(userId, "GET", `/users/${userId}/plantation`)
  assert.equal(after.status, 200, JSON.stringify(after.body))
  assert.equal(after.body.data.workers.length, 0)
  assert.equal(after.body.data.speedBonus, 0)
  const state = await db.select().from(plantationStates).where(eq(plantationStates.userId, userId))
  assert.deepEqual(state[0]!.workers, [])
})

await test("开垦第 5 块地：金币足够时扣 500 并解锁 slot=4", async () => {
  const userId = await newUser({ coins: 600 })
  const res = await call(userId, "POST", `/users/${userId}/plantation/unlock-plot`, {})
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.coins, 100)
  assert.equal(res.body.data.plantation.unlockedPlots, 5)
  assert.equal((await userOf(userId)).coins, 100)
})

/** 把 Math.random 固定在 value，只包住 fn：0 必定被咬，0.999 必定拦不住 */
async function withRandom<T>(value: number, fn: () => Promise<T>): Promise<T> {
  const original = Math.random
  Math.random = () => value
  try {
    return await fn()
  } finally {
    Math.random = original
  }
}

const befriend = async (from: string, to: string) => {
  const publicId = (await userOf(to)).publicId
  const res = await call(from, "POST", `/users/${from}/plantation/friends`, { publicId })
  assert.equal(res.status, 200, JSON.stringify(res.body))
}

const ripen = async (userId: string, slot: number, cropId = "jump-wheat") => {
  const res = await call(userId, "POST", `/users/${userId}/plantation/plant`, { slot, cropId })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  await backdate(userId, slot, 40)
}

const setGuard = (ownerId: string, guardCardId: number | null, cardIds: number[] = []) =>
  call(ownerId, "PUT", `/users/${ownerId}/plantation/workers`, { cardIds, guardCardId })

await test("加邻居：按 Choke! 编号双向结交，自己、不存在、重复都被拒绝", async () => {
  const a = await newUser()
  const b = await newUser()
  const self = await call(a, "POST", `/users/${a}/plantation/friends`, { publicId: (await userOf(a)).publicId })
  assert.equal(self.status, 400)
  assert.equal(self.body.error.code, "self_friend")
  const ghost = await call(a, "POST", `/users/${a}/plantation/friends`, { publicId: 999_999_999 })
  assert.equal(ghost.status, 404)
  assert.equal(ghost.body.error.code, "user_not_found")

  await befriend(a, b)
  const rows = await db
    .select()
    .from(plantationFriends)
    .where(inArray(plantationFriends.userId, [a, b]))
  assert.equal(rows.length, 2)
  const again = await call(a, "POST", `/users/${a}/plantation/friends`, { publicId: (await userOf(b)).publicId })
  assert.equal(again.status, 400)
  assert.equal(again.body.error.code, "already_friend")

  const list = await call(a, "GET", `/users/${a}/plantation/friends`)
  assert.equal(list.status, 200, JSON.stringify(list.body))
  assert.equal(list.body.data.friends.length, 1)
  assert.equal(list.body.data.friends[0].userId, b)
  assert.equal(list.body.data.friends[0].stealableCount, 0)
})

await test("偷菜只认邻居：非邻居偷返回 403 not_friend", async () => {
  const b = await newUser()
  const stranger = await newUser()
  await ripen(b, 0)
  const res = await call(stranger, "POST", `/users/${stranger}/plantation/friends/${b}/steal`, { slot: 0 })
  assert.equal(res.status, 403)
  assert.equal(res.body.error.code, "not_friend")
})

await test("偷菜成功：偷到约 20%，写流水，被偷田块记下比例与小偷名字，每日次数减一", async () => {
  const a = await newUser()
  const b = await newUser()
  await befriend(a, b)
  await ripen(b, 0)
  const res = await withRandom(0.999, () => call(a, "POST", `/users/${a}/plantation/friends/${b}/steal`, { slot: 0 }))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.bitten, false)
  assert.equal(res.body.data.percent, SINGLE_STEAL_PERCENT)
  const loot = computeStealLoot("jump-wheat", SINGLE_STEAL_PERCENT, 0)
  assert.deepEqual(res.body.data.loot, loot)
  assert.equal(res.body.data.stealRemaining, DAILY_STEAL_LIMIT - 1)

  assert.equal((await userOf(a)).coins, 100 + loot.coins)
  const plot = (await db.select().from(plantationPlots).where(and(eq(plantationPlots.userId, b), eq(plantationPlots.slot, 0))))[0]!
  assert.equal(plot.stolenPercent, SINGLE_STEAL_PERCENT)
  assert.deepEqual(plot.stolenBy, [(await userOf(a)).username])

  const rows = await db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, a))
  assert.ok(rows.some((r) => r.source === "plantation-steal" && r.kind === "coins" && r.delta === loot.coins))
  const logs = await db.select().from(plantationLogs).where(eq(plantationLogs.userId, b))
  assert.ok(logs.some((l) => l.kind === "stolen"))
})

await test("单块地上限 25%：第二次只剩 5%，再偷返回 plot_protected", async () => {
  const a = await newUser()
  const b = await newUser()
  await befriend(a, b)
  await ripen(b, 0)
  const steal = () => call(a, "POST", `/users/${a}/plantation/friends/${b}/steal`, { slot: 0 })
  assert.equal((await steal()).body.data.percent, SINGLE_STEAL_PERCENT)
  const second = await steal()
  assert.equal(second.status, 200, JSON.stringify(second.body))
  assert.equal(second.body.data.percent, MAX_STEAL_PERCENT - SINGLE_STEAL_PERCENT)
  const third = await steal()
  assert.equal(third.status, 400)
  assert.equal(third.body.error.code, "plot_protected")
})

await test("每日偷菜上限 6 次：第 7 次返回 steal_limit_reached，跨天重置", async () => {
  const a = await newUser()
  const b = await newUser()
  await befriend(a, b)
  for (const slot of [0, 1, 2, 3]) await ripen(b, slot)
  const steal = (slot: number) => call(a, "POST", `/users/${a}/plantation/friends/${b}/steal`, { slot })
  for (const slot of [0, 1, 2, 3, 0, 1]) {
    const res = await steal(slot)
    assert.equal(res.status, 200, JSON.stringify(res.body))
  }
  const over = await steal(2)
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "steal_limit_reached")

  await db.update(plantationStates).set({ stealDay: "1999-01-01" }).where(eq(plantationStates.userId, a))
  const next = await steal(2)
  assert.equal(next.status, 200, JSON.stringify(next.body))
  assert.equal(next.body.data.stealRemaining, DAILY_STEAL_LIMIT - 1)
})

await test("看门狗咬住：扣 15 金、肿手 60 秒、田块不被偷，双方各记一条动态", async () => {
  const a = await newUser()
  const b = await newUser()
  await befriend(a, b)
  const dogCard = await give(b, "pt-Mythic")
  const guard = await setGuard(b, dogCard)
  assert.equal(guard.status, 200, JSON.stringify(guard.body))
  await ripen(b, 0)

  const res = await withRandom(0, () => call(a, "POST", `/users/${a}/plantation/friends/${b}/steal`, { slot: 0 }))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.bitten, true)
  assert.equal(res.body.data.penalty, DOG_BITE_PENALTY_GOLD)
  assert.equal(res.body.data.dogName, "测试卡 Mythic")
  assert.ok(res.body.data.swollenUntil > Date.now())
  assert.equal((await userOf(a)).coins, 100 - DOG_BITE_PENALTY_GOLD)

  const plot = (await db.select().from(plantationPlots).where(and(eq(plantationPlots.userId, b), eq(plantationPlots.slot, 0))))[0]!
  assert.equal(plot.stolenPercent, 0)
  const ledger = await db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, a))
  assert.ok(ledger.some((r) => r.source === "plantation-bite" && r.delta === -DOG_BITE_PENALTY_GOLD))
  const bLogs = await db.select().from(plantationLogs).where(eq(plantationLogs.userId, b))
  assert.equal(bLogs.filter((l) => l.kind === "guard-bite").length, 1)
  const aView = await call(a, "GET", `/users/${a}/plantation`)
  assert.equal(aView.body.data.swollenUntil, res.body.data.swollenUntil)
})

await test("看门狗拦不住时照常偷到菜", async () => {
  const a = await newUser()
  const b = await newUser()
  await befriend(a, b)
  await setGuard(b, await give(b, "pt-Mythic"))
  await ripen(b, 0)
  const res = await withRandom(0.999, () => call(a, "POST", `/users/${a}/plantation/friends/${b}/steal`, { slot: 0 }))
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.bitten, false)
  assert.equal(res.body.data.percent, SINGLE_STEAL_PERCENT)
  assert.ok(calcGuardRate("Mythic", []) > 0)
})

await test("看门狗与打工席互斥：同一张卡放进打工席，就从看门狗窝撤下", async () => {
  const b = await newUser()
  const cardId = await give(b, "pt-Mythic")
  const guard = await setGuard(b, cardId)
  assert.equal(guard.status, 200, JSON.stringify(guard.body))
  assert.equal(guard.body.data.plantation.guard?.userCardId, cardId)

  const worker = await call(b, "PUT", `/users/${b}/plantation/workers`, { cardIds: [cardId] })
  assert.equal(worker.status, 200, JSON.stringify(worker.body))
  const view = await call(b, "GET", `/users/${b}/plantation`)
  assert.equal(view.body.data.guard, null)
  assert.equal(view.body.data.workers.length, 1)
})

await test("看门狗卡被分解或删除后，读取时自动清空看门狗窝", async () => {
  const b = await newUser()
  const cardId = await give(b, "pt-Mythic")
  await setGuard(b, cardId)
  await db.delete(userCards).where(eq(userCards.id, cardId))
  const res = await call(b, "GET", `/users/${b}/plantation`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.guard, null)
  const state = await db.select().from(plantationStates).where(eq(plantationStates.userId, b))
  assert.equal(state[0]!.guardUserCardId, null)
})

await app.close()
await dropTestDb()
console.log(`plantation: ${passed} tests passed`)

