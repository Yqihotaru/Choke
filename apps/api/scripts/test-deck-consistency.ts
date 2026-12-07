// 两个页面以同一组槽位提交时，不能静默覆盖；分解也会使已知槽位过时。
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("deck-consistency")
// 数据库模块在导入时读取连接配置，必须等临时库初始化后再加载。
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { cards, userCards, users } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { deckRoutes } = await import("../src/routes/decks")
const { registerDismantleRecycleRoutes } = await import("../src/routes/progression-parts/dismantle-recycle")
const { DECK_SIZE } = await import("../src/config")

const app = Fastify()
const userId = "deck-consistency"
const headers = { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }
const url = `/users/${userId}/deck`
const slots = (...ids: (number | null)[]) =>
  Array.from({ length: DECK_SIZE }, (_, index) => ids[index] ?? null)
const put = (expectedSlots: (number | null)[], nextSlots: (number | null)[]) =>
  app.inject({ method: "PUT", url, headers, payload: { slots: nextSlots, expectedSlots } })
const read = async () => {
  const response = await app.inject({ method: "GET", url, headers })
  assert.equal(response.statusCode, 200, response.body)
  return response.json<{
    data: { slots: { card: { userCardId: number } | null }[] }
  }>().data.slots.map(({ card }) => card?.userCardId ?? null)
}

try {
  app.setErrorHandler(handleError)
  await app.register(cookie)
  await app.register(deckRoutes)
  registerDismantleRecycleRoutes(app)
  await app.ready()
  await db.insert(users).values({ id: userId, username: userId, playerLevel: 60, tutorialDone: true })
  const cardId = "deck-consistency-card"
  await db.insert(cards).values({ id: cardId, name: cardId, rarity: "R", job: "warrior", no: 1, total: 1 })
  const owned = await db.insert(userCards).values(Array.from({ length: 3 }, () => ({ userId, cardId })))
    .returning({ id: userCards.id })
  const [first, second, third] = owned.map(({ id }) => id)
  const base = slots(first, null, second)
  const seeded = await put(slots(), base)
  assert.equal(seeded.statusCode, 200, seeded.body)

  // 补卡与清空共享同一个基准；空阵容写入也必须拿用户锁。
  const proposals = [slots(first, third, second), slots()]
  const replies = await Promise.all(proposals.map((proposal) => put(base, proposal)))
  assert.deepEqual(replies.map(({ statusCode }) => statusCode).sort(), [200, 409], replies.map(({ body }) => body).join("\n"))
  const winner = replies.findIndex(({ statusCode }) => statusCode === 200)
  assert.equal(replies[1 - winner].json().error.code, "deck_conflict")
  assert.deepEqual(await read(), proposals[winner])
  console.log("  ok  补卡与配队并发写入，只提交一份基于旧槽位的阵容")

  const reset = await put(proposals[winner], base)
  assert.equal(reset.statusCode, 200, reset.body)
  const removed = await app.inject({ method: "POST", url: `/users/${userId}/cards/${first}/dismantle`, headers })
  assert.equal(removed.statusCode, 200, removed.body)
  const draft = slots(null, third, second)
  const stale = await put(base, draft)
  assert.equal(stale.statusCode, 409, stale.body)
  assert.equal(stale.json().error.code, "deck_conflict")
  assert.deepEqual(await read(), slots(null, null, second))
  const invalid = await put(slots(null, null, second), slots(first, third, second))
  assert.equal(invalid.statusCode, 400, invalid.body)
  assert.equal(invalid.json().error.code, "card_not_owned")
  const saved = await put(slots(null, null, second), draft)
  assert.equal(saved.statusCode, 200, saved.body)
  assert.deepEqual(await read(), draft)
  console.log("  ok  分解会使旧槽位失效；只剔除已分解的卡后，仍可保存其余草稿")
} finally {
  await app.close()
  await dropTestDb()
}
