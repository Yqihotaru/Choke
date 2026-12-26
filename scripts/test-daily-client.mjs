// 客户端的在途请求共用与失效。只替换当前测试进程的 fetch，不访问真实账号。
import assert from "node:assert/strict"
import { fetchCodexPage, fetchOsuDaily, fetchOsuDailyLeaderboard, checkOsuDaily, saveDeck } from "../src/desk/session/api"
import { createDeckSaver, cardsOf } from "../src/flat/cards/deckSave"
import { getOsuDaily, loadOsuDaily, watchOsuDaily } from "../src/flat/quests/osuDailyStore"

const original = globalThis.fetch
const originalNow = Date.now
const originalWindow = globalThis.window
const originalDocument = globalThis.document
const delayed = Promise.withResolvers()
const ok = (data = {}) => Response.json({ ok: true, data })
try {
  let reads = 0
  globalThis.fetch = async (_, init) => {
    if (init.method === "POST") return ok()
    if (++reads === 1) return delayed.promise
    init.signal.throwIfAborted()
    return ok()
  }
  const first = fetchOsuDaily("a")
  assert.equal(fetchOsuDaily("a"), first)
  const other = fetchOsuDaily("b")
  const cancelled = fetchOsuDaily("a", AbortSignal.abort())
  assert.equal(reads, 3)
  await assert.rejects(cancelled, { name: "AbortError" })
  await other

  await checkOsuDaily("a")
  const fresh = fetchOsuDaily("a")
  assert.notEqual(fresh, first)
  delayed.resolve(ok())
  await Promise.all([first, fresh])

  globalThis.fetch = async () => Response.json({ ok: false, error: { message: "失败" } })
  await assert.rejects(fetchOsuDaily("a"), /失败/)
  globalThis.fetch = async () => ok()
  await fetchOsuDaily("a")

  const boundary = Date.parse("2026-11-24T20:00:00Z")
  const previousDay = "2026-11-24"
  const currentDay = "2026-11-25"
  const oldView = { day: previousDay, resetsAt: new Date(boundary).toISOString(), passed: true, cooldownSeconds: 0 }
  const newView = { day: currentDay, resetsAt: "2026-11-25T20:00:00Z", passed: false, cooldownSeconds: 0 }
  let now = boundary - 1000
  Date.now = () => now

  const oldRead = Promise.withResolvers()
  const newRead = Promise.withResolvers()
  const requested = []
  globalThis.fetch = (url) => {
    requested.push(url)
    if (url.endsWith("leaderboard")) return Promise.resolve(ok({ day: currentDay }))
    if (url.endsWith(`leaderboard?day=${previousDay}`)) return Promise.resolve(ok({ day: previousDay }))
    return now < boundary ? oldRead.promise : newRead.promise
  }
  const beforeReset = fetchOsuDaily("a")
  now = boundary
  const afterReset = fetchOsuDaily("a")
  const [today, yesterday] = await Promise.all([
    fetchOsuDailyLeaderboard("a", null),
    fetchOsuDailyLeaderboard("a", previousDay),
  ])
  assert.deepEqual(requested, [
    "/api/users/a/osu-daily", "/api/users/a/osu-daily",
    "/api/users/a/osu-daily/leaderboard", `/api/users/a/osu-daily/leaderboard?day=${previousDay}`,
  ])
  assert.equal(today.day, currentDay)
  assert.equal(yesterday.day, previousDay)
  oldRead.resolve(ok(oldView))
  assert.equal((await beforeReset).day, previousDay)
  assert.equal(fetchOsuDaily("a"), afterReset)
  newRead.resolve(ok(newView))
  assert.equal((await afterReset).day, currentDay)

  now = boundary - 1000
  globalThis.fetch = async () => ok(oldView)
  await loadOsuDaily("store-a")
  assert.equal(getOsuDaily("store-a").view.passed, true)
  assert.equal(getOsuDaily("store-b").view, null)
  const delayedStoreRead = Promise.withResolvers()
  globalThis.fetch = () => delayedStoreRead.promise
  const beforeStoreReset = loadOsuDaily("store-a")
  now = boundary
  delayedStoreRead.resolve(ok(oldView))
  await beforeStoreReset
  assert.equal(getOsuDaily("store-a").view, null)
  assert.equal(getOsuDaily("store-a").expiredDay, previousDay)

  const newStoreRead = Promise.withResolvers()
  globalThis.fetch = () => newStoreRead.promise
  const storeReload = loadOsuDaily("store-a")
  assert.equal(getOsuDaily("store-a").view, null)
  newStoreRead.resolve(ok(newView))
  await storeReload
  assert.equal(getOsuDaily("store-a").view.day, currentDay)
  assert.equal(getOsuDaily("store-a").view.passed, false)
  assert.equal(getOsuDaily("store-a").expiredDay, null)

  now = boundary - 1000
  globalThis.fetch = async () => { throw new Error("断网") }
  await loadOsuDaily("store-b")
  assert.equal(getOsuDaily("store-b").expiredDay, null)
  now = boundary
  const failedLoad = loadOsuDaily("store-b")
  assert.equal(getOsuDaily("store-b").expiredDay, previousDay)
  await failedLoad
  assert.equal(getOsuDaily("store-b").failed, true)
  console.log("  ok  并发读取、账号隔离、独立取消、检查与失败后重取、跨 4 点与两日榜请求")

  now = boundary - 1000
  globalThis.fetch = async () => ok({ ...oldView, beatmap: { coverUrl: "yesterday.jpg" } })
  await loadOsuDaily("backdrop")
  assert.equal(getOsuDaily("backdrop").view.beatmap.coverUrl, "yesterday.jpg")
  const backgroundRead = Promise.withResolvers()
  let backgroundReads = 0
  globalThis.fetch = () => {
    backgroundReads++
    return backgroundRead.promise
  }
  globalThis.document = new EventTarget()
  globalThis.window = { setInterval: () => 1, clearInterval: () => {} }
  const stopPage = watchOsuDaily("backdrop")
  const stopBackdrop = watchOsuDaily("backdrop")
  try {
    now = boundary
    document.dispatchEvent(new Event("visibilitychange"))
    assert.equal(getOsuDaily("backdrop").view, null)
    assert.equal(backgroundReads, 1)
    backgroundRead.resolve(ok({ ...newView, beatmap: { coverUrl: "today.jpg" } }))
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(getOsuDaily("backdrop").view.beatmap.coverUrl, "today.jpg")
  } finally {
    stopBackdrop()
    stopPage()
  }
  console.log("  ok  页面与背景共用一次换日读取，旧封面先撤下")

  now = boundary - 600_000
  const firstAttemptAt = now
  const slowFailure = Promise.withResolvers()
  let recoveryReads = 0
  let tick
  globalThis.window = { setInterval: (fn) => { tick = fn; return 1 }, clearInterval: () => {} }
  globalThis.fetch = async () => {
    if (++recoveryReads < 3) throw new Error("断网")
    if (recoveryReads === 3) return slowFailure.promise
    return ok(oldView)
  }
  const stopRecovery = watchOsuDaily("recovery")
  try {
    await loadOsuDaily("recovery")
    assert.equal(getOsuDaily("recovery").failed, true)
    assert.equal(getOsuDaily("recovery").view, null)
    now = firstAttemptAt + 29_000
    tick()
    assert.equal(recoveryReads, 1)
    now += 1000
    tick()
    assert.equal(recoveryReads, 2)
    await new Promise((resolve) => setImmediate(resolve))
    now += 59_000
    tick()
    assert.equal(recoveryReads, 2)
    now += 1000
    tick()
    assert.equal(recoveryReads, 3)
    now += 121_000
    tick()
    assert.equal(recoveryReads, 3)
    slowFailure.reject(new Error("断网"))
    await new Promise((resolve) => setImmediate(resolve))
    tick()
    assert.equal(recoveryReads, 4)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(getOsuDaily("recovery").view.day, previousDay)
    assert.equal(getOsuDaily("recovery").failed, false)

    now = boundary
    globalThis.fetch = async () => {
      if (++recoveryReads === 5) throw new Error("断网")
      return ok(newView)
    }
    tick()
    await new Promise((resolve) => setImmediate(resolve))
    now += 29_000
    tick()
    assert.equal(recoveryReads, 5)
    now += 1000
    tick()
    assert.equal(recoveryReads, 6)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(getOsuDaily("recovery").view.day, currentDay)
  } finally {
    stopRecovery()
  }
  console.log("  ok  换日前首次读取失败按 30 秒、60 秒重取，在途不重发，恢复后显示今日谱面")

  const codexQueries = []
  const ownedPreview = { serial: 42, skillRefs: [] }
  globalThis.fetch = async (url, init) => {
    const parsed = new URL(url, "https://test.invalid")
    codexQueries.push([parsed.pathname, Object.fromEntries(parsed.searchParams), init.credentials])
    return ok({ rows: parsed.pathname.endsWith("/codex") ? [{ ownedPreview }] : [{}] })
  }
  const filters = { q: "谱面 & 卡", country: "CN", rarity: "Prismatic", owned: "owned", sort: "name", limit: 12, offset: 24 }
  const guest = await fetchCodexPage(filters)
  const personal = await fetchCodexPage({ ...filters, userId: "a" })
  const shared = { ...filters, limit: "12", offset: "24" }
  const { owned, ...publicFilters } = shared
  assert.deepEqual(codexQueries, [["/api/cards", publicFilters, "include"], ["/api/users/a/codex", { ...publicFilters, owned }, "include"]])
  assert.equal(guest.rows[0].ownedPreview, undefined)
  assert.deepEqual(personal.rows[0].ownedPreview, ownedPreview)

  const deckRequests = []
  const initialDeck = { name: "测试卡组", slots: [], updatedAt: null }
  const card = { userCardId: 42 }
  const savedDeck = { ...initialDeck, slots: [{ slot: 1, card }] }
  globalThis.window = { setTimeout, clearTimeout }
  globalThis.fetch = async (url, init) => {
    deckRequests.push([url, init.method, init.keepalive, JSON.parse(init.body)])
    return ok(savedDeck)
  }
  await saveDeck("a", [42, null], [null, null])
  const saver = createDeckSaver("a", initialDeck)
  const cards = cardsOf(savedDeck)
  saver.change(cards)
  assert.equal(await saver.whenSaved(), true)
  assert.deepEqual(deckRequests, [
    ["/api/users/a/deck", "PUT", undefined, { slots: [42, null], expectedSlots: [null, null] }],
    ["/api/users/a/deck", "PUT", true, { slots: cards.map((item) => item?.userCardId ?? null), expectedSlots: cards.map(() => null) }],
  ])
  console.log("  ok  公共与个人图鉴参数、技能预览、桌面配队 expectedSlots 和扁平配队 keepalive")
} finally {
  globalThis.fetch = original
  Date.now = originalNow
  globalThis.window = originalWindow
  globalThis.document = originalDocument
}
