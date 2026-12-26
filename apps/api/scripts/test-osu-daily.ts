/**
 * 每日推荐谱面：轮换规则、内容校验、成绩判定（纯规则），以及检查接口的服务端行为
 * （假 osu! 接口：通过 / 没成绩 / 昨天的成绩 / 条件不够 / 同一成绩只能用一次 / 冷却 / 限频 / 接口出错 / 并发）。
 * 用临时 PGlite 数据库和假的 osu! 接口，不联网。
 *
 *   pnpm test:osu-daily
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("osu-daily")

const { and, eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")

const { db } = await import("../src/db/client")
const { users, cards, userPacks, osuDailyScores, osuScoreClaims, questProgress } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { TxAbort } = await import("../src/tx")
const { OSU_DAILY_CONTENT, QUEST_CONTENT } = await import("../src/content")
// 临时加一条只在测试里存在的成就；必须赶在 quest-events 被加载之前
QUEST_CONTENT.quests["t-osu-daily"] = {
  name: "测试",
  desc: "测试",
  event: "osu-daily-pass",
  target: 1,
  rewards: { packs: [{ pool: "normal", count: 2 }] },
}
const { OsuApiError, setOsuApi } = await import("../src/osu-api")
const { checkOsuDaily, getOsuDaily, resetOsuDailyState } = await import("../src/osu-daily")
const { getOsuDailyLeaderboard } = await import("../src/osu-daily-boards")
const { hidePlayer, unhidePlayer } = await import("../src/hidden-players")
const quests = await import("../src/quests")
const { questRoutes } = await import("../src/routes/quests")
const osu = await import("@choke/shared/osu-daily")
const { resetDayKey } = await import("@choke/shared/reset")
const { ONCE_KEY } = await import("@choke/shared/quests")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(questRoutes)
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
    setOsuApi(null)
    await cleanup()
    process.exit(1)
  }
}

async function cleanup() {
  await app.close().catch(() => {})
  await dropTestDb()
}

const rejectsWith = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error) => error instanceof TxAbort && error.code === code)

/** 北京时间 → 时间戳 */
const bj = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h - 8, min)

console.log("osu-daily tests")

// ---------- 轮换（纯规则） ----------

const makePool = (n: number): import("@choke/shared/osu-daily").OsuDailyContent => ({
  pool: Array.from({ length: n }, (_, i) => ({ beatmapId: 1000 + i, title: `map ${i}` })),
  schedule: {},
})
const dayKeyAt = (offset: number) => new Date(Date.UTC(2026, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10)
const dayNumberOf = (key: string) => Math.floor(new Date(`${key}T00:00:00Z`).getTime() / 86_400_000)

await test("轮换：一圈之内不重复，相邻两天不会是同一张，同一天算出来永远一样", async () => {
  for (const n of [3, 4, 5, 7, 20]) {
    const content = makePool(n)
    const cycles = new Map<number, number[]>()
    let previous: number | null = null
    for (let i = 0; i < n * 12; i += 1) {
      const key = dayKeyAt(i)
      const entry = osu.osuDailyFor(content, key)!
      assert.equal(osu.osuDailyFor(content, key)!.beatmapId, entry.beatmapId, "同一天结果一致")
      assert.notEqual(entry.beatmapId, previous, `池子 ${n} 张：${key} 和前一天重复`)
      previous = entry.beatmapId
      const cycle = Math.floor(dayNumberOf(key) / n)
      cycles.set(cycle, [...(cycles.get(cycle) ?? []), entry.beatmapId])
    }
    for (const [cycle, ids] of cycles) {
      // 首尾两圈可能只走了一部分，只检查已经走到的部分没有重复
      assert.equal(new Set(ids).size, ids.length, `池子 ${n} 张：第 ${cycle} 圈内重复`)
    }
  }
})

await test("轮换：池子只有 1–2 张也能转；池子是空的返回 null", async () => {
  assert.equal(osu.osuDailyFor(makePool(0), "2026-11-24"), null)
  assert.equal(osu.osuDailyFor(makePool(1), "2026-11-24")!.beatmapId, 1000)
  const two = makePool(2)
  const a = osu.osuDailyFor(two, "2026-11-24")!.beatmapId
  const b = osu.osuDailyFor(two, "2026-11-25")!.beatmapId
  assert.notEqual(a, b)
})

await test("轮换：schedule 手动指定某天；没指定的天照常轮换，不受影响", async () => {
  const content = makePool(10)
  const natural = osu.osuDailyFor(content, "2026-11-25")!.beatmapId
  const forced = content.pool.find((entry) => entry.beatmapId !== natural)!.beatmapId
  const withSchedule = { ...content, schedule: { "2026-11-25": forced } }
  assert.equal(osu.osuDailyFor(withSchedule, "2026-11-25")!.beatmapId, forced)
  assert.equal(osu.osuDailyFor(withSchedule, "2026-11-24")!.beatmapId, osu.osuDailyFor(content, "2026-11-24")!.beatmapId)
  assert.equal(osu.osuDailyFor(withSchedule, "2026-11-26")!.beatmapId, osu.osuDailyFor(content, "2026-11-26")!.beatmapId)
})

await test("真实内容能通过校验，池子不是空的，每天都有谱面", async () => {
  assert.ok(OSU_DAILY_CONTENT.pool.length > 0)
  for (let i = 0; i < 30; i += 1) assert.ok(osu.osuDailyFor(OSU_DAILY_CONTENT, dayKeyAt(i)))
})

// ---------- 内容校验 ----------

await test("内容校验：重复谱面、假日期、指向池外的谱面、越界条件、多余字段都会被拦下", async () => {
  const base = { pool: [{ beatmapId: 1, title: "a" }], schedule: {} }
  assert.doesNotThrow(() => osu.parseOsuDailyContent(base))
  assert.doesNotThrow(() => osu.parseOsuDailyContent({ pool: [] }), "schedule 可以不写")
  assert.throws(() => osu.parseOsuDailyContent({ pool: [base.pool[0], base.pool[0]] }), /重复/)
  assert.throws(() => osu.parseOsuDailyContent({ ...base, schedule: { "2026-02-30": 1 } }), /真实日期/)
  assert.throws(() => osu.parseOsuDailyContent({ ...base, schedule: { "11-24": 1 } }), /真实日期/)
  assert.throws(() => osu.parseOsuDailyContent({ ...base, schedule: { "2026-11-24": 2 } }), /不在 pool 里/)
  assert.throws(() => osu.parseOsuDailyContent({ pool: [{ beatmapId: 1, title: "a", minAccuracy: 101 }] }))
  assert.throws(() => osu.parseOsuDailyContent({ pool: [{ beatmapId: 1, title: "a", minRank: "SSS" }] }))
  assert.throws(() => osu.parseOsuDailyContent({ pool: [{ beatmapId: 1, title: "a", mode: 3 }] }))
})

// ---------- 判定（纯规则） ----------

const window = osu.dayWindow(bj(2026, 11, 24, 12))
const score = (patch: Partial<import("@choke/shared/osu-daily").OsuScore> = {}): import("@choke/shared/osu-daily").OsuScore => ({
  id: 1,
  passed: true,
  ended_at: new Date(bj(2026, 11, 24, 10)).toISOString(),
  accuracy: 0.9,
  rank: "A",
  ruleset_id: 0,
  ...patch,
})
const plain = { beatmapId: 1, title: "x" }

await test("判定：当天 4:00 到次日 4:00 的 Pass 才算；只认 standard；挂什么 mod 都行", async () => {
  assert.deepEqual([window.from, window.to], [bj(2026, 11, 24, 4), bj(2026, 11, 25, 4)])
  assert.equal(osu.judgeScore(score(), plain, window), "ok")
  assert.equal(osu.judgeScore(score({ passed: false }), plain, window), "failed")
  assert.equal(osu.judgeScore(score({ ruleset_id: 3 }), plain, window), "wrong-mode")
  assert.equal(osu.judgeScore(score({ ended_at: new Date(bj(2026, 11, 24, 3, 59)).toISOString() }), plain, window), "not-today")
  assert.equal(osu.judgeScore(score({ ended_at: new Date(bj(2026, 11, 24, 4)).toISOString() }), plain, window), "ok")
  assert.equal(osu.judgeScore(score({ ended_at: new Date(bj(2026, 11, 25, 4)).toISOString() }), plain, window), "not-today")
  assert.equal(osu.judgeScore(score({ ended_at: "垃圾" }), plain, window), "not-today")
  // 接口返回的评级里没有 mods 之类的字段也不影响：我们根本不看 mod
  assert.equal(osu.judgeScore({ ...score(), mods: [{ acronym: "NF" }] } as never, plain, window), "ok")
})

await test("判定：最低准度和最低评级写了才判断；X / XH 算 SS，SH 算 S", async () => {
  const strict = { ...plain, minAccuracy: 95, minRank: "S" as const }
  assert.equal(osu.judgeScore(score({ accuracy: 0.9, rank: "A" }), strict, window), "low-accuracy")
  assert.equal(osu.judgeScore(score({ accuracy: 0.96, rank: "A" }), strict, window), "low-rank")
  assert.equal(osu.judgeScore(score({ accuracy: 0.96, rank: "S" }), strict, window), "ok")
  assert.equal(osu.judgeScore(score({ accuracy: 0.96, rank: "SH" }), strict, window), "ok")
  assert.equal(osu.judgeScore(score({ accuracy: 1, rank: "XH" }), strict, window), "ok")
  assert.equal(osu.judgeScore(score({ accuracy: 0.95, rank: "S" }), strict, window), "ok", "正好等于下限算达标")
  assert.equal(osu.judgeScore(score({ accuracy: 0.96, rank: "???" }), strict, window), "low-rank")
  assert.equal(osu.judgeScore(score({ accuracy: 0.5, rank: "D" }), plain, window), "ok", "没写条件就不限")
})

// ---------- 服务端：假 osu! 接口 ----------

const NOW = bj(2026, 11, 24, 12)
const TODAY = resetDayKey(NOW)
const entry = osu.osuDailyFor(OSU_DAILY_CONTENT, TODAY)!

let seq = 0
async function newUser(patch: Partial<typeof users.$inferInsert> = {}) {
  seq += 1
  const id = `osu-daily-test-${seq}`
  await db.insert(users).values({
    id,
    username: id,
    email: `${id}@test.local`,
    osuId: 900_000 + seq,
    tutorialDone: true,
    playerLevel: 60,
    coins: 0,
    ...patch,
  })
  return id
}
const osuIdOf = async (userId: string) => (await db.select({ v: users.osuId }).from(users).where(eq(users.id, userId)))[0]!.v!

let nextScoreId = 5_000_000
const scoreAt = (patch: Partial<import("@choke/shared/osu-daily").OsuScore> = {}) => {
  nextScoreId += 1
  return score({ id: nextScoreId, ...patch })
}

/** 假接口：按 osu id 返回事先放好的成绩，并记下被调用的次数 */
const fake = {
  scores: new Map<number, import("@choke/shared/osu-daily").OsuScore[]>(),
  calls: [] as { beatmapId: number; osuUserId: number }[],
  fail: false,
}
setOsuApi({
  async getBeatmap() { return { beatmapset_id: 7654 } },
  async userScoresOnBeatmap(beatmapId, osuUserId) {
    fake.calls.push({ beatmapId, osuUserId })
    if (fake.fail) throw new OsuApiError("假的故障")
    return fake.scores.get(osuUserId) ?? []
  },
})
const give = async (userId: string, ...scores: import("@choke/shared/osu-daily").OsuScore[]) =>
  fake.scores.set(await osuIdOf(userId), scores)
const claimsOf = (userId: string) => db.select().from(osuScoreClaims).where(eq(osuScoreClaims.userId, userId))
const progressOf = async (userId: string) =>
  (await db.select().from(questProgress).where(eq(questProgress.userId, userId))).find((r) => r.questId === "t-osu-daily")?.progress ?? 0

await test("没有用 osu! 账号登录的玩家：提示需要绑定，不调用接口", async () => {
  resetOsuDailyState()
  const userId = await newUser({ osuId: null })
  fake.calls = []
  await rejectsWith(checkOsuDaily(userId, NOW), "osu_not_linked")
  assert.equal(fake.calls.length, 0)
})

await test("还没有成绩：返回 no-score，用的是今天这张谱面和玩家自己的 osu id", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  fake.calls = []
  assert.deepEqual(await checkOsuDaily(userId, NOW), { passed: false, reason: "no-score", found: 0 })
  assert.deepEqual(fake.calls, [{ beatmapId: entry.beatmapId, osuUserId: await osuIdOf(userId) }])
  assert.equal(await progressOf(userId), 0)
})

await test("没通过的、昨天的、别的模式的成绩都不算", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  await give(
    userId,
    scoreAt({ passed: false }),
    scoreAt({ ended_at: new Date(bj(2026, 11, 24, 3, 30)).toISOString() }),
    scoreAt({ ruleset_id: 1 }),
  )
  assert.deepEqual(await checkOsuDaily(userId, NOW), { passed: false, reason: "no-score", found: 0 })
  assert.equal((await claimsOf(userId)).length, 0)
})

await test("通过（挂 NF 也算）：记一次进度，成绩被登记；再领成就得到卡包", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  await give(userId, { ...scoreAt({ accuracy: 0.8, rank: "B" }), mods: [{ acronym: "NF" }] } as never)
  assert.deepEqual(await checkOsuDaily(userId, NOW), {
    passed: true,
    alreadyPassed: false,
    accuracy: 80,
    rank: "B",
  })
  const claims = await claimsOf(userId)
  assert.equal(claims.length, 1)
  assert.equal(claims[0]!.dayKey, TODAY)
  assert.equal(claims[0]!.beatmapId, entry.beatmapId)
  const rows = await db.select().from(questProgress).where(eq(questProgress.userId, userId))
  const row = rows.find((r) => r.questId === "t-osu-daily")!
  assert.equal(row.periodKey, ONCE_KEY)
  assert.equal(row.progress, 1)

  await quests.claimQuest(userId, "t-osu-daily", NOW)
  const packs = QUEST_CONTENT.quests["t-osu-daily"]!.rewards.packs!
  for (const pack of packs) {
    const [owned] = await db.select().from(userPacks).where(and(eq(userPacks.userId, userId), eq(userPacks.pool, pack.pool as "normal")))
    assert.equal(owned?.count, pack.count)
  }
})

await test("通过后刷新：保留自定义倍速和空 pp，冷却后只更新更好的成绩，重启、查空和故障不会抹掉记录", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const mods = [{ acronym: "DT", settings: { speed_change: 1.25 } }]
  const first = scoreAt({ accuracy: 1, rank: "X", pp: null, mods, max_combo: 800, total_score: 900000 })
  await give(userId, first)
  await checkOsuDaily(userId, NOW)
  await rejectsWith(checkOsuDaily(userId, NOW + 5_000), "cooldown")
  resetOsuDailyState()
  const initial = (await getOsuDaily(userId, NOW)).bestScoreToday!
  assert.deepEqual(initial.mods, mods)
  assert.equal(initial.pp, null)
  assert.equal(initial.maxCombo, 800)
  assert.equal(initial.totalScore, 900000)
  const better = scoreAt({ pp: 0, accuracy: 0.89123 })
  await give(userId, first, better, scoreAt({ pp: 0, accuracy: 0.89121 }))
  const refreshed = await checkOsuDaily(userId, NOW + 60_000)
  assert.deepEqual(refreshed, { passed: true, alreadyPassed: true, accuracy: 89.12, rank: "A" })
  await give(userId, first)
  assert.deepEqual(await checkOsuDaily(userId, NOW + 120_000), { passed: true, alreadyPassed: true })
  await give(userId)
  assert.deepEqual(await checkOsuDaily(userId, NOW + 180_000), { passed: true, alreadyPassed: true })
  fake.fail = true
  try {
    await rejectsWith(checkOsuDaily(userId, NOW + 240_000), "osu_unavailable")
  } finally {
    fake.fail = false
  }
  const view = await getOsuDaily(userId, NOW + 240_000)
  assert.equal(view.passed, true)
  assert.equal(view.bestScoreToday?.scoreId, better.id)
  assert.equal(view.bestAccuracy, 89.12)
  assert.equal(view.bestRank, "A")
  const progress = await db.select().from(questProgress).where(eq(questProgress.userId, userId))
  assert.equal(progress.find((r) => r.questId === "ach-osu-daily-7")?.progress, 1)
  assert.equal((await db.select().from(osuDailyScores).where(eq(osuDailyScores.userId, userId))).length, 1)
})

await test("旧最佳从 100 pp 重算为 50 pp 时改选 80 pp，跳过其他玩家已占用的成绩", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const other = await newUser()
  const first = scoreAt({ pp: 100 })
  const second = scoreAt({ pp: 80, accuracy: 0.97, rank: "S" })
  const taken = scoreAt({ pp: 120 })
  await give(other, taken)
  await checkOsuDaily(other, NOW)
  await give(userId, first)
  await checkOsuDaily(userId, NOW)

  await give(userId, { ...first, pp: 50 }, second, taken)
  const result = await checkOsuDaily(userId, NOW + 60_000)
  const best = (await getOsuDaily(userId, NOW + 60_000)).bestScoreToday!
  assert.equal(best.scoreId, second.id)
  assert.equal(best.pp, 80)
  assert.deepEqual(result, { passed: true, alreadyPassed: true, accuracy: 97, rank: "S" })
  const progress = await db.select().from(questProgress).where(eq(questProgress.userId, userId))
  assert.equal(progress.find((r) => r.questId === "ach-osu-daily-7")?.progress, 1)
})

await test("同一成绩缺少详情时沿用已存数据，补回的 pp 也参与排序", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const first = scoreAt({
    pp: 100, max_combo: 812, total_score: 950000, is_perfect_combo: false,
    beatmap: { id: 12345, version: "Hard", difficulty_rating: 4.2 },
    statistics: { great: 600, ok: 23, miss: 1 }, mods: [{ acronym: "HD" }],
  })
  await give(userId, first)
  await checkOsuDaily(userId, NOW)
  const saved = (await getOsuDaily(userId, NOW)).bestScoreToday
  await give(userId, score({ id: first.id, pp: null }), scoreAt({ pp: 80 }))
  assert.deepEqual(await checkOsuDaily(userId, NOW + 60_000), { passed: true, alreadyPassed: true })
  assert.deepEqual((await getOsuDaily(userId, NOW + 60_000)).bestScoreToday, saved)
  assert.equal((await claimsOf(userId)).length, 1)
})

await test("同一成绩补齐判定和全连，零值补齐且只留四项，不重复占用、推进成就或提示破纪录", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const first = scoreAt({ pp: 234, accuracy: 1, rank: "XH", max_combo: 812, total_score: 1020304 })
  await give(userId, first)
  await checkOsuDaily(userId, NOW)
  const old = (await getOsuDaily(userId, NOW)).bestScoreToday!
  assert.equal(old.statistics, null)
  assert.equal(old.perfectCombo, null)
  await give(userId, { ...first, statistics: { great: 429, large_tick_hit: 45 }, is_perfect_combo: true })
  assert.deepEqual(await checkOsuDaily(userId, NOW + 60_000), { passed: true, alreadyPassed: true })
  const expected = { ...old, statistics: { great: 429, ok: 0, meh: 0, miss: 0 }, perfectCombo: true }
  resetOsuDailyState()
  assert.deepEqual((await getOsuDaily(userId, NOW)).bestScoreToday, expected)
  const [stored] = await db.select().from(osuDailyScores).where(eq(osuDailyScores.userId, userId))
  assert.deepEqual(stored.statistics, expected.statistics)
  assert.equal(stored.perfectCombo, true)
  assert.equal((await claimsOf(userId)).length, 1)
  const progress = await db.select().from(questProgress).where(eq(questProgress.userId, userId))
  assert.equal(progress.find((r) => r.questId === "ach-osu-daily-7")?.progress, 1)
  const board = await getOsuDailyLeaderboard(userId, TODAY, NOW)
  assert.deepEqual(board.me?.score, expected)
  assert.deepEqual(board.top.find((row) => row.score.scoreId === first.id), board.me)
  assert.equal(board.me?.country, null)
  assert.equal(board.me?.score.rank, "XH")
  assert.equal(board.me?.score.maxCombo, first.max_combo)
  assert.equal(board.me?.score.totalScore, first.total_score)
  assert.equal(board.me?.score.endedAt, first.ended_at)
})

await test("条件：写了最低准度 / 评级就要达到；找到成绩但不够返回 not-good-enough，达标后能通过", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const original = { minAccuracy: entry.minAccuracy, minRank: entry.minRank }
  entry.minAccuracy = 95
  entry.minRank = "S"
  try {
    await give(userId, scoreAt({ accuracy: 0.9, rank: "A" }))
    assert.deepEqual(await checkOsuDaily(userId, NOW), { passed: false, reason: "not-good-enough", found: 1 })
    assert.equal(await progressOf(userId), 0)
    await give(userId, scoreAt({ accuracy: 0.9, rank: "A" }), scoreAt({ accuracy: 0.97, rank: "SH" }))
    assert.deepEqual(await checkOsuDaily(userId, NOW + 61_000), {
      passed: true,
      alreadyPassed: false,
      accuracy: 97,
      rank: "SH",
    })
    const view = await getOsuDaily(userId, NOW + 61_000)
    assert.equal(view.beatmap?.minAccuracy, 95)
    assert.equal(view.beatmap?.minRank, "S")
  } finally {
    if (original.minAccuracy === undefined) delete entry.minAccuracy
    else entry.minAccuracy = original.minAccuracy
    if (original.minRank === undefined) delete entry.minRank
    else entry.minRank = original.minRank
  }
})

await test("同一条成绩只能用一次：别人拿同一个 score id 来换不了", async () => {
  resetOsuDailyState()
  const first = await newUser()
  const second = await newUser()
  const shared = scoreAt()
  await give(first, shared)
  await give(second, shared)
  assert.deepEqual(await checkOsuDaily(first, NOW), {
    passed: true,
    alreadyPassed: false,
    accuracy: 90,
    rank: "A",
  })
  assert.deepEqual(await checkOsuDaily(second, NOW), { passed: false, reason: "not-good-enough", found: 1 })
  assert.equal(await progressOf(second), 0)
  assert.equal((await claimsOf(second)).length, 0)
})

await test("同一首歌跨 4 点：旧成绩只留在昨天榜，新一天须用新成绩且只推进一次", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const reset = osu.dayWindow(NOW).to
  const tomorrow = resetDayKey(reset)
  const schedule = OSU_DAILY_CONTENT.schedule
  OSU_DAILY_CONTENT.schedule = { ...schedule, [TODAY]: entry.beatmapId, [tomorrow]: entry.beatmapId }
  try {
    const old = scoreAt({ ended_at: new Date(reset - 60_000).toISOString() })
    await give(userId, old)
    assert.equal((await checkOsuDaily(userId, reset - 60_000)).passed, true)
    assert.equal((await getOsuDaily(userId, reset)).bestScoreToday, undefined)
    assert.equal((await checkOsuDaily(userId, reset)).passed, false)
    assert.equal((await getOsuDailyLeaderboard(userId, TODAY, reset)).me?.score.scoreId, old.id)
    assert.equal((await getOsuDailyLeaderboard(userId, undefined, reset)).me, null)

    const fresh = scoreAt({ ended_at: new Date(reset).toISOString() })
    await give(userId, old, fresh)
    assert.equal((await checkOsuDaily(userId, reset + 60_000)).passed, true)
    assert.deepEqual(await checkOsuDaily(userId, reset + 120_000), { passed: true, alreadyPassed: true })
    assert.equal((await getOsuDailyLeaderboard(userId, undefined, reset)).me?.score.scoreId, fresh.id)
    const progress = await db.select().from(questProgress).where(eq(questProgress.userId, userId))
    assert.equal(progress.find((row) => row.questId === "ach-osu-daily-7")?.progress, 2)
  } finally {
    OSU_DAILY_CONTENT.schedule = schedule
  }
})

await test("冷却：60 秒内不能再检查（返回剩余秒数），到点就可以；换成别的玩家不受影响", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const other = await newUser()
  await checkOsuDaily(userId, NOW)
  await assert.rejects(checkOsuDaily(userId, NOW + 20_000), (error) => {
    return error instanceof TxAbort && error.code === "cooldown" && error.status === 429 && error.extra.cooldownSeconds === 40
  })
  assert.equal((await getOsuDaily(userId, NOW + 20_000)).cooldownSeconds, 40)
  assert.equal((await getOsuDaily(userId, NOW + 60_000)).cooldownSeconds, 0)
  await checkOsuDaily(other, NOW + 20_000)
  await give(userId, scoreAt())
  assert.deepEqual(await checkOsuDaily(userId, NOW + 60_000), {
    passed: true,
    alreadyPassed: false,
    accuracy: 90,
    rank: "A",
  })
})

await test("osu! 接口出错：提示稍后再试，不占冷却，也不记进度", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  await give(userId, scoreAt())
  fake.fail = true
  try {
    await rejectsWith(checkOsuDaily(userId, NOW), "osu_unavailable")
  } finally {
    fake.fail = false
  }
  assert.equal((await getOsuDaily(userId, NOW)).cooldownSeconds, 0)
  assert.equal(await progressOf(userId), 0)
  assert.deepEqual(await checkOsuDaily(userId, NOW + 1_000), {
    passed: true,
    alreadyPassed: false,
    accuracy: 90,
    rank: "A",
  })
})

await test("并发：同一个玩家同时点两次，只放一个去查，奖励只记一次", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  await give(userId, scoreAt())
  const results = await Promise.allSettled([checkOsuDaily(userId, NOW), checkOsuDaily(userId, NOW)])
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
  assert.equal(results.filter((r) => r.status === "rejected").length, 1)
  assert.equal(await progressOf(userId), 1)
  assert.equal((await claimsOf(userId)).length, 1)
})

await test("全服限频：一分钟内最多 40 次查询，超过的提示稍后再试；过一分钟恢复", async () => {
  resetOsuDailyState()
  const people: string[] = []
  for (let i = 0; i < 41; i += 1) people.push(await newUser())
  for (const userId of people.slice(0, 40)) await checkOsuDaily(userId, NOW)
  await rejectsWith(checkOsuDaily(people[40]!, NOW + 1_000), "osu_busy")
  assert.equal((await getOsuDaily(people[40]!, NOW + 1_000)).cooldownSeconds, 0, "被限频的不占冷却")
  await checkOsuDaily(people[40]!, NOW + 61_000)
})

await test("第二天换谱面：昨天的通过不影响今天，昨天的成绩今天也不算", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const old = scoreAt()
  await give(userId, old)
  await checkOsuDaily(userId, NOW)
  const tomorrow = bj(2026, 11, 25, 12)
  assert.equal((await getOsuDaily(userId, tomorrow)).passed, false)
  assert.equal((await getOsuDaily(userId, NOW)).passed, true)
  assert.deepEqual(await checkOsuDaily(userId, tomorrow), { passed: false, reason: "no-score", found: 0 })
  await give(userId, old, scoreAt({ ended_at: new Date(bj(2026, 11, 25, 9)).toISOString() }))
  assert.deepEqual(await checkOsuDaily(userId, tomorrow + 61_000), {
    passed: true,
    alreadyPassed: false,
    accuracy: 90,
    rank: "A",
  })
  assert.equal((await claimsOf(userId)).length, 2)
})

await test("今天的视图：谱面信息、链接、换图时间", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const view = await getOsuDaily(userId, NOW)
  assert.equal(view.day, TODAY)
  assert.equal(view.beatmap?.beatmapId, entry.beatmapId)
  assert.equal(view.beatmap?.url, `https://osu.ppy.sh/beatmapsets/7654`)
  assert.equal(view.passed, false)
  assert.equal(view.resetsAt, new Date(bj(2026, 11, 25, 4)).toISOString())
})

await test("日榜：今天和昨天各自带歌，换池后按通过记录还原，封存账号的成绩不公开", async () => {
  resetOsuDailyState()
  const viewer = await newUser()
  const player = await newUser()
  const now = NOW - 4 * 86_400_000
  const previous = now - 86_400_000
  const yesterday = resetDayKey(previous)
  const today = osu.osuDailyFor(OSU_DAILY_CONTENT, resetDayKey(now))!
  const original = osu.osuDailyFor(OSU_DAILY_CONTENT, yesterday)!
  const pool = OSU_DAILY_CONTENT.pool
  await give(player, scoreAt({ ended_at: new Date(previous).toISOString(), beatmap: { id: 12 } }))
  assert.equal((await checkOsuDaily(player, previous)).passed, true)
  const current = await getOsuDailyLeaderboard(viewer, undefined, now)
  assert.equal(current.beatmap?.beatmapId, today.beatmapId)
  assert.equal(current.total, 0)
  assert.deepEqual(current.top, [])
  assert.equal(current.me, null)

  try {
    OSU_DAILY_CONTENT.pool = [today]
    const board = await getOsuDailyLeaderboard(viewer, yesterday, now)
    assert.equal(board.top[0]?.score.beatmapId, 12)
    assert.deepEqual(board.beatmap, {
      beatmapId: original.beatmapId, title: `谱面 #${original.beatmapId}`,
      url: `https://osu.ppy.sh/beatmaps/${original.beatmapId}`,
    })
    await db.update(users).set({ sealedAt: new Date(now) }).where(eq(users.id, player))
    assert.deepEqual(await getOsuDailyLeaderboard(viewer, yesterday, now), {
      day: yesterday, beatmap: board.beatmap, top: [], total: 0, me: null,
    })
    OSU_DAILY_CONTENT.pool = []
    assert.equal((await getOsuDailyLeaderboard(viewer, undefined, now)).beatmap, null)
  } finally {
    OSU_DAILY_CONTENT.pool = pool
  }
})

await test("日榜：只有本人的旧通过记录时还原推荐歌曲，不虚构成绩", async () => {
  const userId = await newUser()
  const day = resetDayKey(NOW - 6 * 86_400_000)
  await db.insert(osuScoreClaims).values({ dayKey: day, beatmapId: entry.beatmapId, scoreId: scoreAt().id, userId })
  const board = await getOsuDailyLeaderboard(userId, day, NOW)
  assert.equal(board.beatmap?.beatmapId, entry.beatmapId)
  assert.equal(board.beatmap?.title, osu.songTitleOf(entry.title))
  assert.equal(board.total, 0)
  assert.equal(board.me, null)
})

await test("往日榜：同分比准度、时间、成绩号，封存不上榜，前 50 外保留本人，公开资料无登录字段", async () => {
  const day = resetDayKey(NOW - 2 * 86_400_000)
  const endedAt = new Date(NOW - 2 * 86_400_000)
  const players = await Promise.all(Array.from({ length: 53 }, (_, i) => newUser(i === 52 ? { sealedAt: new Date() } : {})))
  const statistics = { great: 123, ok: 13, meh: 2, miss: 1 }
  for (const [index, country] of [[1, "CN"], [51, "JP"]] as const) {
    await db.insert(cards).values({
      id: `hero-${await osuIdOf(players[index]!)}`, name: "本体", cardType: "hero",
      country, rarity: "Prismatic", job: "mage", no: 1, total: 1,
    })
  }
  const records = players.map((userId, i) => ({
    dayKey: day, userId, beatmapId: 12, scoreId: 90000 + i, accuracy: i === 1 ? 91 : 90, rank: "A",
    statistics, perfectCombo: false,
    pp: i === 51 ? null : i === 52 ? 999 : 100,
    endedAt: i === 3 ? new Date(+endedAt - 1000) : endedAt, mods: [],
  }))
  await db.insert(osuDailyScores).values(records)
  await db.insert(osuScoreClaims).values(records.map(({ userId, scoreId, dayKey }) => ({ userId, scoreId, dayKey, beatmapId: 11 })))
  const userId = players[51]!
  const board = await getOsuDailyLeaderboard(userId, day, NOW)
  assert.equal(board.total, 52)
  assert.equal(board.top.length, 50)
  assert.equal(board.me?.position, 52)
  assert.equal(board.me?.score.pp, null)
  assert.equal(board.me?.country, "JP")
  assert.deepEqual(board.me?.score.statistics, statistics)
  assert.equal(board.me?.score.perfectCombo, false)
  assert.equal(board.top[0]?.country, "CN")
  assert.deepEqual(board.top[0]?.score.statistics, statistics)
  assert.equal(board.top[0]?.score.perfectCombo, false)
  assert.equal(board.top[1]?.country, null)
  assert.deepEqual(board.top.slice(0, 4).map((item) => item.score.scoreId), [90001, 90003, 90000, 90002])
  assert.deepEqual(board.top.map((item) => item.score), board.top.map((item) => item.score).sort(osu.compareOsuDailyScores))
  assert.deepEqual(Object.keys(board.top[0]!).sort(), ["country", "osuId", "position", "publicId", "score", "username"])
  assert.ok(!/userId|email|password|sealed/i.test(JSON.stringify(board)))
  assert.deepEqual(await getOsuDailyLeaderboard(userId, day, NOW), board)
  assert.equal(board.beatmap?.beatmapId, 11)

  const hidden = players[1]!
  const hiddenOsuId = await osuIdOf(hidden)
  await hidePlayer(hiddenOsuId, "日榜测试", userId)
  const filtered = await getOsuDailyLeaderboard(userId, day, NOW)
  assert.equal(filtered.total, 51)
  assert.equal(filtered.top.length, 50)
  assert.equal(filtered.top[0]?.score.scoreId, 90003)
  assert.equal(filtered.top[0]?.position, 1)
  assert.ok(filtered.top.every((row) => row.osuId !== hiddenOsuId))
  assert.equal(filtered.me?.position, 51)
  assert.equal((await getOsuDailyLeaderboard(hidden, day, NOW)).me, null)
  await unhidePlayer(hiddenOsuId)
  assert.deepEqual(await getOsuDailyLeaderboard(userId, day, NOW), board)
})

// ---------- 接口 ----------

const sessionHeaders = (userId: string) => ({ cookie: `${COOKIE_NAME}=${makeSession(userId)}` })
const call = async (userId: string, method: "GET" | "POST", url: string) => {
  const res = await app.inject({ method, url, headers: sessionHeaders(userId) })
  return { status: res.statusCode, body: res.json() }
}

await test("接口：GET 看今天的谱面，POST 检查；错误码和状态码正确；只能查自己", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  const other = await newUser()
  const todayNow = Date.now()
  const view = await call(userId, "GET", `/users/${userId}/osu-daily`)
  assert.equal(view.status, 200, JSON.stringify(view.body))
  assert.ok(view.body.data.beatmap.url.startsWith("https://osu.ppy.sh/beatmapsets/"))
  assert.equal(view.body.data.passed, false)

  // 真实时间下今天的成绩
  await give(userId, scoreAt({
    ended_at: new Date(todayNow).toISOString(), rank: "SH",
    statistics: { great: 321, ok: 23, meh: 1 }, is_perfect_combo: false,
  }))
  const ok = await call(userId, "POST", `/users/${userId}/osu-daily/check`)
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.deepEqual(ok.body.data, { passed: true, alreadyPassed: false, accuracy: 90, rank: "SH" })
  assert.equal((await call(userId, "GET", `/users/${userId}/osu-daily`)).body.data.passed, true)
  const board = await call(userId, "GET", `/users/${userId}/osu-daily/leaderboard`)
  assert.equal(board.status, 200)
  assert.equal(board.body.data.me.country, null)
  assert.equal(board.body.data.me.score.rank, "SH")
  assert.equal(board.body.data.me.score.perfectCombo, false)
  assert.deepEqual(board.body.data.me.score.statistics, { great: 321, ok: 23, meh: 1, miss: 0 })

  const again = await call(other, "POST", `/users/${other}/osu-daily/check`)
  assert.equal(again.status, 200)
  const cooling = await call(other, "POST", `/users/${other}/osu-daily/check`)
  assert.equal(cooling.status, 429)
  assert.equal(cooling.body.error.code, "cooldown")
  assert.ok(cooling.body.error.cooldownSeconds > 0)

  const stranger = await call(other, "POST", `/users/${userId}/osu-daily/check`)
  assert.notEqual(stranger.status, 200)
  const unlinked = await newUser({ osuId: null })
  const noLink = await call(unlinked, "POST", `/users/${unlinked}/osu-daily/check`)
  assert.equal(noLink.status, 400)
  assert.equal(noLink.body.error.code, "osu_not_linked")
})

await test("接口：榜单默认今天，可切换昨天，拒绝假日期、未来和越权，旧历史接口已移除", async () => {
  const userId = await newUser()
  const other = await newUser()
  const base = `/users/${userId}/osu-daily`
  assert.notEqual((await call(other, "GET", `${base}/leaderboard`)).status, 200)
  assert.equal((await call(userId, "GET", `${base}/history`)).status, 404)
  const now = Date.now()
  const yesterday = resetDayKey(now - 86_400_000)
  for (const [day, query] of [[resetDayKey(now), ""], [yesterday, `?day=${yesterday}`]] as const) {
    const board = await call(userId, "GET", `${base}/leaderboard${query}`)
    const song = osu.osuDailyFor(OSU_DAILY_CONTENT, day)!
    assert.equal(board.status, 200)
    assert.equal(board.body.data.day, day)
    assert.equal(board.body.data.beatmap.beatmapId, song.beatmapId)
    assert.equal(board.body.data.beatmap.title, osu.songTitleOf(song.title))
  }
  for (const day of ["", "2026-02-29", "2026-13-32", "2026-1-1", resetDayKey(now + 86_400_000)]) {
    const result = await call(userId, "GET", `${base}/leaderboard?day=${day}`)
    assert.equal(result.status, 400)
    assert.equal(result.body.error.code, "invalid_day")
  }
})

for (const seal of [true, false]) {
  await test(`等待成绩时账号${seal ? "被封存" : "换绑"}：不占成绩、不记成就、不扣冷却`, async () => {
    resetOsuDailyState()
    const userId = await newUser()
    const osuId = await osuIdOf(userId)
    const nextUser = await newUser({ osuId: null })
    const result = scoreAt()
    let changed = false
    setOsuApi({
      async userScoresOnBeatmap(_, requestedId) {
        if (!changed) {
          // 让绑定事务在发起请求之后、成绩返回之前提交。
          await db.transaction(async (tx) => {
            await tx.update(users).set(seal
              ? { sealedAt: new Date(NOW), sealedInto: nextUser, osuId: null }
              : { osuId: osuId + 1_000_000 }
            ).where(eq(users.id, userId))
            await tx.update(users).set({ osuId }).where(eq(users.id, nextUser))
          })
          changed = true
        }
        return requestedId === osuId ? [result] : []
      },
    })
    try {
      await rejectsWith(checkOsuDaily(userId, NOW), "bind_stale")
      assert.equal((await claimsOf(userId)).length, 0)
      assert.equal(await progressOf(userId), 0)
      assert.equal((await db.select().from(osuDailyScores).where(eq(osuDailyScores.userId, userId))).length, 0)
      assert.equal((await getOsuDaily(userId, NOW)).cooldownSeconds, 0)
      assert.equal((await checkOsuDaily(nextUser, NOW)).passed, true)
      assert.equal((await claimsOf(nextUser))[0]?.scoreId, result.id)
    } finally {
      setOsuApi(null)
    }
  })
}

await test("详情服务无响应时首页照常返回，后台恢复后可使用整首歌", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  let finish!: (value: { beatmapset_id: number }) => void
  const pending = new Promise<{ beatmapset_id: number }>((resolve) => { finish = resolve })
  setOsuApi({
    getBeatmap: () => pending,
    async userScoresOnBeatmap() { return [] },
  })
  const timeout = setTimeout(() => finish({ beatmapset_id: 9988 }), 3000)
  try {
    const basic = await getOsuDaily(userId, NOW)
    assert.equal(basic.beatmap?.beatmapId, entry.beatmapId)
    assert.equal(basic.beatmap?.beatmapsetId, undefined)
    finish({ beatmapset_id: 9988 })
    assert.equal((await getOsuDaily(userId, NOW)).beatmap?.beatmapsetId, 9988)
  } finally {
    clearTimeout(timeout)
    setOsuApi(null)
  }
})

await test("检查等待慢谱面集号，复用页面请求且不等难度列表，其他难度也能通过", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  let calls = 0
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  setOsuApi({
    async getBeatmap() {
      calls++
      await pending
      return { beatmapset_id: 876 }
    },
    async getBeatmapset() { return new Promise(() => {}) },
    async userRecentScores() { return [scoreAt({ beatmap: { id: 342, beatmapset_id: 876 } })] },
    async userScoresOnBeatmap() { return [] },
  })
  try {
    const page = getOsuDaily(userId, NOW)
    const check = checkOsuDaily(userId, NOW)
    assert.equal((await page).beatmap?.beatmapsetId, undefined)
    await new Promise((resolve) => setTimeout(resolve, 100))
    finish()
    assert.equal((await check).passed, true)
    assert.equal(calls, 1)
  } finally {
    setOsuApi(null)
  }
})

await test("详情失败后检查立即重试，持续失败且单难度查空时 503 不占冷却，单难度通过仍有效", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  let recovered = false
  let single = false
  setOsuApi({
    async getBeatmap() { return recovered ? { beatmapset_id: 876 } : null },
    async userRecentScores() { return [scoreAt({ beatmap: { id: 342, beatmapset_id: 876 } })] },
    async userScoresOnBeatmap() { return single ? [scoreAt()] : [] },
  })
  try {
    assert.equal((await getOsuDaily(userId, NOW)).beatmap?.beatmapsetId, undefined)
    await assert.rejects(checkOsuDaily(userId, NOW + 1000),
      (err) => err instanceof TxAbort && err.status === 503 && err.code === "osu_unavailable")
    assert.equal((await getOsuDaily(userId, NOW + 1000)).cooldownSeconds, 0)
    single = true
    assert.equal((await checkOsuDaily(await newUser(), NOW + 1500)).passed, true)
    single = false
    recovered = true
    assert.equal((await checkOsuDaily(userId, NOW + 2000)).passed, true)
    assert.equal((await getOsuDaily(userId, NOW + 2000)).bestScoreToday?.beatmapId, 342)
  } finally {
    setOsuApi(null)
  }
})

await test("歌曲详情：并发合并，失败短缓存后恢复，难度只含 standard，成绩保留实际难度", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  let maps = 0
  let sets = 0
  setOsuApi({
    async getBeatmap() {
      maps += 1
      if (maps === 1) throw new OsuApiError("暂时不可用")
      return {
        beatmapset_id: 876, version: "Hard", difficulty_rating: 3.3, bpm: 123, total_length: 222,
        ar: 9, cs: 4, accuracy: 8, drain: 6, max_combo: 2222,
        beatmapset: {
          artist: "artist", artist_unicode: "艺术家", title: "song", title_unicode: "标题", creator: "谱师",
          preview_url: "//example.test/song", covers: { "cover@2x": "https://example.test/cover" },
        },
      }
    },
    async getBeatmapset(id) {
      assert.equal(id, 876)
      sets += 1
      return { beatmaps: [
        { id: entry.beatmapId, mode: "osu", version: "Hard", difficulty_rating: 3.3 },
        { id: 341, mode: "mania", version: "4K", difficulty_rating: 1.1 },
        { id: 342, mode: "osu", version: "Normal", difficulty_rating: 2.2 },
      ] }
    },
    async userRecentScores() {
      return [scoreAt({ beatmap: { id: 342, beatmapset_id: 876, version: "Normal", difficulty_rating: 2.2 } })]
    },
    async userScoresOnBeatmap() { return [] },
  })
  try {
    const read = (at: number) => getOsuDaily(userId, at).then((view) => view.beatmap!)
    assert.equal((await read(NOW)).beatmapsetId, undefined)
    assert.equal((await read(NOW + 1_000)).beatmapsetId, undefined)
    assert.equal(maps, 1)
    const [map, other] = await Promise.all([read(NOW + 31_000), read(NOW + 31_000)])
    assert.deepEqual(map, other)
    assert.equal(maps, 2)
    assert.equal(sets, 1)
    assert.equal(map.title, osu.songTitleOf(entry.title))
    assert.equal(map.titleRomanized, "song")
    assert.equal(map.titleUnicode, "标题")
    assert.equal(map.artistUnicode, "艺术家")
    assert.equal(map.previewUrl, "https://example.test/song")
    assert.equal(map.largeCoverUrl, "https://example.test/cover")
    assert.deepEqual([map.ar, map.cs, map.od, map.hp, map.maxCombo], [9, 4, 8, 6, 2222])
    assert.deepEqual(map.difficulties?.map((d) => d.beatmapId), [342, entry.beatmapId])
    await checkOsuDaily(userId, NOW + 32_000)
    const best = (await getOsuDaily(userId, NOW + 32_000)).bestScoreToday!
    assert.deepEqual([best.beatmapId, best.version, best.stars], [342, "Normal", 2.2])
    assert.equal((await claimsOf(userId))[0]?.beatmapId, entry.beatmapId)
  } finally {
    setOsuApi(null)
  }
})

await test("难度列表使用各自的谱面数据，缺项省略，读取多次不额外请求 osu!", async () => {
  resetOsuDailyState()
  const userId = await newUser()
  let maps = 0
  let sets = 0
  setOsuApi({
    async getBeatmap() {
      maps++
      return { beatmapset_id: 876, bpm: 180, total_length: 200, max_combo: 900 }
    },
    async getBeatmapset() {
      sets++
      return { beatmaps: [
        { id: entry.beatmapId, mode: "osu", version: "Hard", difficulty_rating: 3.3,
          bpm: 180, total_length: 200, ar: 9, cs: 4, accuracy: 8, drain: 6, max_combo: 900 },
        { id: 342, mode: "osu", version: "Normal", difficulty_rating: 2.2,
          bpm: 160, total_length: 180, ar: 7, cs: 3, accuracy: 5, drain: 4, max_combo: 620 },
        { id: 343, mode: "osu", version: "Easy", difficulty_rating: 1.1, ar: 0, max_combo: null },
      ] }
    },
    async userScoresOnBeatmap() { return [] },
  })
  try {
    const { beatmap } = await getOsuDaily(userId, NOW)
    assert.deepEqual(beatmap?.difficulties, [
      { beatmapId: 343, version: "Easy", stars: 1.1, ar: 0 },
      { beatmapId: 342, version: "Normal", stars: 2.2,
        bpm: 160, lengthSeconds: 180, ar: 7, cs: 3, od: 5, hp: 4, maxCombo: 620 },
      { beatmapId: entry.beatmapId, version: "Hard", stars: 3.3,
        bpm: 180, lengthSeconds: 200, ar: 9, cs: 4, od: 8, hp: 6, maxCombo: 900 },
    ])
    assert.deepEqual((await getOsuDaily(userId, NOW + 60_000)).beatmap, beatmap)
    assert.equal(maps, 1)
    assert.equal(sets, 1)
  } finally {
    setOsuApi(null)
  }
})

await test("按歌曲（beatmapset）匹配任意难度，并去掉标题末尾难度括号", async () => {
  assert.equal(osu.songTitleOf("yuikonnu - caramel heaven [pk's Hard]"), "yuikonnu - caramel heaven")
  assert.equal(osu.songTitleOf("HoneyWorks - Heroine [C..."), "HoneyWorks - Heroine")

  resetOsuDailyState()
  const userId = await newUser()
  const osuId = await osuIdOf(userId)
  const originalSetId = entry.beatmapsetId
  entry.beatmapsetId = 998877
  setOsuApi({
    async userScoresOnBeatmap() {
      return []
    },
    async userRecentScores(uid) {
      if (uid !== osuId) return []
      return [
        scoreAt({ id: 7001, accuracy: 0.96, rank: "S", beatmapset: { id: 111111 } }),
        scoreAt({ id: 7002, accuracy: 0.94, rank: "A", beatmapset: { id: 998877 } }),
      ]
    },
  })
  try {
    const view = await getOsuDaily(userId, NOW)
    assert.equal(view.beatmap?.url, "https://osu.ppy.sh/beatmapsets/998877")
    assert.ok(!view.beatmap?.title.includes("["))
    const res = await checkOsuDaily(userId, NOW)
    assert.deepEqual(res, { passed: true, alreadyPassed: false, accuracy: 94, rank: "A" })
  } finally {
    entry.beatmapsetId = originalSetId
    setOsuApi(null)
  }
})

setOsuApi(null)
console.log(`\n${passed} 项通过`)
await cleanup()
process.exit(0)
