/**
 * 子职业系统测试：14 个子职业四维权重、单卡独立解锁（不跨卡共享）、解锁后免费切换与 BP 失效重算。
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("sub-jobs")

const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { cards, userCards, users } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { progressionRoutes } = await import("../src/routes/progression")
const { cardRoutes } = await import("../src/routes/cards")
const { ensureUserCardBp } = await import("../src/card-bp")
const { SUB_JOB_IDS, SUB_JOBS, subJobUnlockCost } = await import("@choke/shared/sub-jobs")
const { statsFor, battlePowerOf } = await import("@choke/shared/battle/types")
const { faceFromDef } = await import("@choke/shared/card-def")

for (const id of SUB_JOB_IDS) {
  const w = SUB_JOBS[id].weights
  const sum = w.hp + w.atk + w.def + w.int
  assert.ok(Math.abs(sum - 4) < 1e-9, `${id} 四维权重和应为 4.00，实际 ${sum}`)
}
console.log("  ok  14 个子职业四维权重之和均为 4.00")

const warriorDef = { id: "sj-w", osuId: null, name: "测试战士", rarity: "L" as const, job: "warrior" as const, no: 1, total: 10, version: 1 }
const fBerserker = faceFromDef(warriorDef, { level: 50, subJob: "berserker" })
const fPaladin = faceFromDef(warriorDef, { level: 50, subJob: "paladin" })
const sBerserker = statsFor(fBerserker, [])
const sPaladin = statsFor(fPaladin, [])
assert.ok(sBerserker.atk > sPaladin.atk, "狂战士 ATK 应高于圣骑士")
assert.ok(sPaladin.def > sBerserker.def && sPaladin.hpContribution > sBerserker.hpContribution, "圣骑士 HP/DEF 应高于狂战士")
assert.ok(Math.abs(battlePowerOf(fBerserker) - battlePowerOf(fPaladin)) <= 1, "同练度白板子职业 BP 应一致")
console.log("  ok  子职业四维分化明显且白板 BP 对齐")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(progressionRoutes)
await app.register(cardRoutes)
await app.ready()

const userId = "sub-job-user"
const headers = { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }
await db.insert(users).values({ id: userId, username: userId, coins: 2000, tutorialDone: true })
await db.insert(cards).values({
  id: "sj-card-1",
  name: "战士原型",
  rarity: "L",
  job: "warrior",
  no: 1,
  total: 1,
  cardType: "pool",
})

// 同一玩家拥有两张相同卡实例：验证解锁只对当前卡有效
const [cardA, cardB] = await db
  .insert(userCards)
  .values([
    { userId, cardId: "sj-card-1", serial: 1, subJob: "berserker", unlockedSubJobs: ["berserker"] },
    { userId, cardId: "sj-card-1", serial: 2, subJob: "berserker", unlockedSubJobs: ["berserker"] },
  ])
  .returning({ id: userCards.id })
assert.ok(cardA && cardB)

await ensureUserCardBp(userId)

// 跨职业解锁应被拒绝
const badRes = await app.inject({
  method: "POST",
  url: `/users/${userId}/cards/${cardA.id}/sub-job/unlock`,
  headers,
  payload: { subJob: "warlock" },
})
assert.equal(badRes.statusCode, 400)

// 为 cardA 解锁 paladin，扣金币并切换
const cost = subJobUnlockCost("L").coins
const unlockRes = await app.inject({
  method: "POST",
  url: `/users/${userId}/cards/${cardA.id}/sub-job/unlock`,
  headers,
  payload: { subJob: "paladin" },
})
assert.equal(unlockRes.statusCode, 200, unlockRes.body)
const unlockData = unlockRes.json().data
assert.equal(unlockData.subJob, "paladin")
assert.deepEqual(unlockData.unlockedSubJobs.sort(), ["berserker", "paladin"])
assert.equal(unlockData.coins, 2000 - cost)
console.log("  ok  单卡解锁子职业扣除金币并立即生效")

// cardB 依然未解锁 paladin，直接切换必须被拒绝
const switchBRes = await app.inject({
  method: "POST",
  url: `/users/${userId}/cards/${cardB.id}/sub-job`,
  headers,
  payload: { subJob: "paladin" },
})
assert.equal(switchBRes.statusCode, 400)
console.log("  ok  子职业解锁仅限当前卡，不会跨卡共享")

// cardA 免费切回 berserker
const switchARes = await app.inject({
  method: "POST",
  url: `/users/${userId}/cards/${cardA.id}/sub-job`,
  headers,
  payload: { subJob: "berserker" },
})
assert.equal(switchARes.statusCode, 200, switchARes.body)
assert.equal(switchARes.json().data.subJob, "berserker")
console.log("  ok  已解锁子职业可免费来回切换")

// 本体卡发 3 个技能，且允许按 Prismatic 池和消耗重洗技能
const { grantCard } = await import("../src/gacha/open")
const { grantItems } = await import("../src/items")
await db.insert(cards).values({
  id: "hero-777",
  name: "测试本体",
  rarity: "R",
  job: "mage",
  no: 2,
  total: 2,
  cardType: "hero",
})
const heroGranted = await db.transaction((tx) =>
  grantCard(tx, {
    userId,
    cardId: "hero-777",
    heroPrefs: { job: "mage", style: "attack", mode: "balanced" },
  }),
)
assert.equal(heroGranted.skillRefs.length, 3, "本体卡应发放 3 个技能")

await db.transaction((tx) => grantItems(tx, userId, [{ itemId: "shard-Prismatic", count: 10 }]))
const heroInfoRes = await app.inject({
  method: "GET",
  url: `/users/${userId}/cards/${heroGranted.userCardId}/reroll-skill`,
  headers,
})
assert.equal(heroInfoRes.statusCode, 200, heroInfoRes.body)
assert.equal(heroInfoRes.json().data.cost.shardItemId, "shard-Prismatic")

const heroRerollRes = await app.inject({
  method: "POST",
  url: `/users/${userId}/cards/${heroGranted.userCardId}/reroll-skill`,
  headers,
  payload: { slot: 0 },
})
assert.equal(heroRerollRes.statusCode, 200, heroRerollRes.body)
assert.equal(heroRerollRes.json().data.shardItemId, "shard-Prismatic")
console.log("  ok  本体卡默认 3 技能且可按 Prismatic 池重洗")

// 隐藏成就：同一张卡一分钟内真正切换 10 次才算；没达成前成就列表里看不到它
const { noteSubJobSwitch } = await import("../src/sub-job-burst")
const { getQuests, claimQuest } = await import("../src/quests")
const HIDDEN_ID = "ach-hidden-1"
const maskedQuest = (await getQuests(userId)).quests.find((quest) => quest.id === HIDDEN_ID)
assert.ok(maskedQuest?.secret, "没达成时隐藏成就显示成占位")
assert.equal(maskedQuest.name, "？？？？")
assert.equal(maskedQuest.desc, "？？？？")
assert.deepEqual(maskedQuest.rewards, [], "没发现前不露奖励")
assert.notEqual(maskedQuest.event, "sub-job-burst", "占位也不露事件")

const t0 = 1_000_000
for (let i = 0; i < 9; i += 1) assert.equal(noteSubJobSwitch("burst-unit", 1, t0 + i * 1000), false)
assert.equal(noteSubJobSwitch("burst-unit", 1, t0 + 61_000), false, "最早的几次已滑出一分钟窗口，攒不够 10 次")
for (let i = 0; i < 8; i += 1) assert.equal(noteSubJobSwitch("burst-unit", 2, t0 + i), false)
assert.equal(noteSubJobSwitch("burst-unit", 3, t0), false, "别的卡单独计数")
assert.equal(noteSubJobSwitch("burst-unit", 2, t0 + 8), false)
assert.equal(noteSubJobSwitch("burst-unit", 2, t0 + 9), true, "一分钟内第 10 次触发")
assert.equal(noteSubJobSwitch("burst-unit", 2, t0 + 10), false, "触发后重新攒")

const [cardC] = await db
  .insert(userCards)
  .values({ userId, cardId: "sj-card-1", serial: 3, subJob: "berserker", unlockedSubJobs: ["berserker", "paladin"] })
  .returning({ id: userCards.id })
assert.ok(cardC)
const burstSwitch = (subJob: string) =>
  app.inject({ method: "POST", url: `/users/${userId}/cards/${cardC.id}/sub-job`, headers, payload: { subJob } })

const sameRes = await burstSwitch("berserker")
assert.equal(sameRes.statusCode, 200)
assert.equal(sameRes.json().data.achievement, undefined)
for (let i = 0; i < 10; i += 1) {
  const res = await burstSwitch(i % 2 === 0 ? "paladin" : "berserker")
  assert.equal(res.statusCode, 200, res.body)
  assert.equal(res.json().data.achievement, i === 9 ? "选择困难症" : undefined, `第 ${i + 1} 次切换`)
}
const unlockedOverview = await getQuests(userId)
const hiddenQuest = unlockedOverview.quests.find((quest) => quest.id === HIDDEN_ID)
assert.ok(hiddenQuest?.claimable, "切到当前已是的子职业不算，之后真切换满 10 次才可领")
await claimQuest(userId, HIDDEN_ID)
const afterOverview = await getQuests(userId)
assert.ok(afterOverview.quests.find((quest) => quest.id === HIDDEN_ID)?.claimed, "领完后仍然显示为已领")
console.log("  ok  隐藏成就：一分钟内同一张卡连切 10 次才解锁，之前不露出")

// 切换免费，但按账号限流：同一账号一分钟内超过 300 次返回 429，别的账号不受影响
const switchStatuses: number[] = []
for (let i = 0; i < 310; i += 1) {
  const res = await app.inject({
    method: "POST",
    url: `/users/${userId}/cards/${cardA.id}/sub-job`,
    headers,
    payload: { subJob: i % 2 === 0 ? "paladin" : "berserker" },
  })
  switchStatuses.push(res.statusCode)
}
const firstLimited = switchStatuses.indexOf(429)
assert.ok(firstLimited > 250 && firstLimited < 310, `应在 300 次附近开始限流，实际第 ${firstLimited} 次`)
assert.ok(switchStatuses.slice(0, firstLimited).every((code) => code === 200), "限流之前的切换都应成功")
const otherHeaders = { cookie: `${COOKIE_NAME}=${makeSession("someone-else")}` }
const otherRes = await app.inject({
  method: "POST",
  url: `/users/someone-else/cards/${cardA.id}/sub-job`,
  headers: otherHeaders,
  payload: { subJob: "paladin" },
})
assert.notEqual(otherRes.statusCode, 429, "别的账号不应被限流")
console.log("  ok  子职业切换按账号限流（每分钟 300 次），不影响其他账号")

await app.close()
await dropTestDb()
