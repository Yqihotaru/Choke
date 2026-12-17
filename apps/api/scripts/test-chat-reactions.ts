/**
 * 贴表情的服务端测试。覆盖：
 * - 频道消息贴 / 撤 / 重复贴和重复撤都幂等；#pulls 只读频道也能贴
 * - 两种上限：每人每条最多 CHAT_REACTION_MAX_PER_USER 种、每条最多 CHAT_REACTION_MAX_KINDS 种（reaction_limit）
 * - 并发：同时贴多个不同表情，最终不超过两种上限。贴 / 撤在事务里先锁住消息行再数上限；
 *   PGlite 是单连接、事务天然一个接一个，这里能测出“不在事务里先数后写”的交错，
 *   真 PostgreSQL 上多连接同时进来时靠的是消息行锁（SELECT … FOR UPDATE），要用 pnpm test:pg 才测得到
 * - 版本：真的改了数据才 +1，回包、推送、历史带同一个版本；全撤光之后版本仍保留
 * - osu! 表情、补充的 Emoji 能贴；㊗️ 和 ㊗ 按同一个规范编号算
 * - 参数校验：非法 emoji（invalid_emoji）、缺字段 / 编号不对（bad_request）、频道不存在
 * - 消息不存在、已被管理员删除、频道对不上
 * - 私聊：双方能贴，第三人越权当不存在；拉黑后双方都不能贴
 * - 禁言的人不能贴；没绑定 osu! 的账号不能贴；节流
 * - 历史聚合：频道和私聊历史带 reactions，按第一次贴的先后排，mine 按看的人算，不暴露内部用户 id
 * - WebSocket 推送：事件带完整汇总和版本、不带 mine；频道广播但跳过拉黑了操作者或发言人的人，
 *   私聊只推给双方；重复贴不重复推
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only chat-reactions
 */
import assert from "node:assert/strict"
import { framedEvents, type ChatEvent } from "@choke/shared/chat"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("chat-reactions")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { default: websocket } = await import("@fastify/websocket")
const { db } = await import("../src/db/client")
const { users, chatMessages, chatMutes, userBlocks } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { CHAT_REACTION_MAX_KINDS, CHAT_REACTION_MAX_PER_USER, CHAT_REACTION_RATE } = await import(
  "@choke/shared/chat"
)
const { facesOfKind } = await import("@choke/shared/chat-faces")
const { chatRoutes } = await import("../src/routes/chat")
const { resetSendLimits } = await import("../src/chat/service")
const { resetReactLimits } = await import("../src/chat/reactions")
const { chatHub } = await import("../src/chat/hub")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(websocket)
await app.register(chatRoutes)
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
  chatHub.closeAll()
  await app.close().catch(() => {})
  await dropTestDb()
}

interface Reply {
  status: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
}
const cookieOf = (userId: string) => `${COOKIE_NAME}=${makeSession(userId)}`
const call = async (userId: string | null, method: "GET" | "POST", url: string, payload?: unknown): Promise<Reply> => {
  const res = await app.inject({
    method,
    url,
    payload: payload as never,
    headers: userId ? { cookie: cookieOf(userId) } : {},
  })
  return { status: res.statusCode, body: res.json() }
}

let seq = 0
type Who = { id: string; publicId: number; name: string }
async function newUser(patch: Partial<typeof users.$inferInsert> = {}): Promise<Who> {
  seq += 1
  const id = `react-test-${seq}`
  const name = patch.username ?? `ReactTester${seq}`
  await db
    .insert(users)
    .values({ id, username: name, email: `${id}@test.local`, osuId: 900_000 + seq, tutorialDone: true, playerLevel: 10, ...patch })
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return { id, publicId: row!.publicId, name }
}

const say = async (who: Who, body: string): Promise<number> => {
  resetSendLimits()
  const res = await call(who.id, "POST", "/chat/channels/general/messages", { body })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.data.message.reactions, [], "新发的消息没有表情")
  return res.body.data.message.id
}
const dm = async (from: Who, to: Who, body: string): Promise<number> => {
  resetSendLimits()
  const res = await call(from.id, "POST", `/chat/dms/${to.publicId}/messages`, { body })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.data.message.reactions, [])
  return res.body.data.message.id
}
const react = (who: Who, id: number, emoji: string, on = true, channel = "general") => {
  resetReactLimits()
  return call(who.id, "POST", `/chat/channels/${channel}/messages/${id}/reactions`, { emoji, on })
}
const reactDm = (who: Who, peer: Who, id: number, emoji: string, on = true) => {
  resetReactLimits()
  return call(who.id, "POST", `/chat/dms/${peer.publicId}/messages/${id}/reactions`, { emoji, on })
}
const historyOf = async (who: Who, channel = "general") => {
  const res = await call(who.id, "GET", `/chat/channels/${channel}/messages`)
  assert.equal(res.status, 200)
  return res.body.data.messages as {
    id: number
    reactionVersion: number
    reactions: { emoji: string; count: number; mine: boolean }[]
  }[]
}
const reactionsIn = async (who: Who, id: number, channel = "general") =>
  (await historyOf(who, channel)).find((m) => m.id === id)?.reactions

const alice = await newUser({ username: "Alice" })
const bob = await newUser({ username: "Bob" })
const carol = await newUser({ username: "Carol" })
const guest = await newUser({ username: "Guest", osuId: null })

await test("贴上、撤掉；重复贴和重复撤都算成功，不重复计数", async () => {
  const id = await say(alice, "来贴表情")
  const first = await react(bob, id, "76")
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.deepEqual(first.body.data, { id, version: 1, reactions: [{ emoji: "76", count: 1, mine: true }] })

  const again = await react(bob, id, "76")
  assert.equal(again.status, 200, "重复贴不报错")
  assert.deepEqual(again.body.data, { id, version: 1, reactions: [{ emoji: "76", count: 1, mine: true }] }, "版本也不变")

  const both = await react(alice, id, "76")
  assert.equal(both.body.data.reactions[0].count, 2, "发言人自己也能贴")
  assert.equal(both.body.data.version, 2)

  const off = await react(bob, id, "76", false)
  assert.equal(off.status, 200)
  assert.deepEqual(off.body.data, { id, version: 3, reactions: [{ emoji: "76", count: 1, mine: false }] })
  const offAgain = await react(bob, id, "76", false)
  assert.equal(offAgain.status, 200, "重复撤不报错")
  assert.deepEqual(offAgain.body.data, { id, version: 3, reactions: [{ emoji: "76", count: 1, mine: false }] })

  assert.equal((await react(alice, id, "76", false)).body.data.version, 4)
  const row = (await historyOf(bob)).find((m) => m.id === id)!
  assert.deepEqual(row.reactions, [], "都撤掉之后历史里没有这一项")
  assert.equal(row.reactionVersion, 4, "全撤光了版本也留着，不会被更早的快照盖回去")
})

await test("版本：没人贴过的消息版本是 0；失败的请求不改版本", async () => {
  const id = await say(alice, "版本")
  assert.equal((await historyOf(bob)).find((m) => m.id === id)!.reactionVersion, 0)
  assert.equal((await react(bob, id, "99999")).status, 400)
  assert.equal((await historyOf(bob)).find((m) => m.id === id)!.reactionVersion, 0)
  assert.equal((await react(bob, id, "14")).body.data.version, 1)
})

await test("三类表情都能贴：小黄脸编号、超级表情编号、Emoji 字符", async () => {
  const id = await say(alice, "三类")
  assert.equal((await react(bob, id, "14")).status, 200)
  assert.equal((await react(bob, id, "319")).status, 200)
  assert.equal((await react(bob, id, "👌")).status, 200)
})

await test("osu! 表情和补充的 Emoji 也能贴：osu:hit300、osu:hit300g、osu:rank-XH、🐖、㊗️", async () => {
  const id = await say(alice, "osu!")
  for (const emoji of ["osu:hit300", "osu:hit300g", "osu:rank-XH", "osu:HD", "\u{1f416}"]) {
    const res = await react(bob, id, emoji)
    assert.equal(res.status, 200, `${emoji} ${JSON.stringify(res.body)}`)
    assert.ok(res.body.data.reactions.some((r: { emoji: string }) => r.emoji === emoji), emoji)
  }
})

await test("㊗️ 和 ㊗ 算同一个表情：按不带 U+FE0F 的编号入库、计数，撤销用哪种写法都行", async () => {
  const id = await say(alice, "恭喜")
  const withFe0f = await react(bob, id, "\u3297\ufe0f")
  assert.equal(withFe0f.status, 200, JSON.stringify(withFe0f.body))
  assert.deepEqual(withFe0f.body.data.reactions, [{ emoji: "\u3297", count: 1, mine: true }], "存成规范编号")
  const plain = await react(bob, id, "\u3297")
  assert.equal(plain.status, 200)
  assert.deepEqual(plain.body.data.reactions, [{ emoji: "\u3297", count: 1, mine: true }], "只算一种、计数还是 1")
  assert.equal(plain.body.data.version, withFe0f.body.data.version, "没有真的改数据，版本不变")

  // 撤销：带 FE0F 贴的，用不带的撤；反过来也行
  const off = await react(bob, id, "\u3297", false)
  assert.deepEqual(off.body.data.reactions, [])
  await react(carol, id, "\u3297")
  const offFe0f = await react(carol, id, "\u3297\ufe0f", false)
  assert.equal(offFe0f.status, 200)
  assert.deepEqual(offFe0f.body.data.reactions, [])
  assert.deepEqual(await reactionsIn(bob, id), [])
})

await test("非法参数：不认识的表情、缺字段、消息编号不对、频道不存在", async () => {
  const id = await say(alice, "参数")
  for (const emoji of ["99999", "😀", "[qq:14]", "微笑", "osu:XX", "osu:hd", "[osu:HD]", "osu:HD\ufe0f", "76\ufe0f", "509"]) {
    const res = await react(bob, id, emoji)
    assert.equal(res.status, 400, emoji)
    assert.equal(res.body.error.code, "invalid_emoji")
    assert.equal(typeof res.body.error.message, "string")
  }
  const missing = await call(bob.id, "POST", `/chat/channels/general/messages/${id}/reactions`, { emoji: "76" })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, "bad_request")
  const badId = await call(bob.id, "POST", "/chat/channels/general/messages/abc/reactions", { emoji: "76", on: true })
  assert.equal(badId.status, 400)
  assert.equal(badId.body.error.code, "bad_request")
  assert.equal((await react(bob, id, "76", true, "nope")).status, 404)
  assert.equal((await call(null, "POST", `/chat/channels/general/messages/${id}/reactions`, { emoji: "76", on: true })).status, 401)
})

await test("消息不存在、频道对不上、已被删除的消息都不能贴", async () => {
  const missing = await react(bob, 99_999_999, "76")
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, "message_not_found")

  const id = await say(alice, "要被删的")
  assert.equal((await react(bob, id, "76", true, "pulls")).status, 404, "消息不在这个频道")
  await db.update(chatMessages).set({ deletedAt: new Date(), deletedBy: "admin" }).where(eq(chatMessages.id, id))
  const deleted = await react(bob, id, "76")
  assert.equal(deleted.status, 404)
  assert.equal(deleted.body.error.code, "message_not_found")
})

await test(`上限：每人每条最多 ${CHAT_REACTION_MAX_PER_USER} 种`, async () => {
  const id = await say(alice, "每人上限")
  const faces = facesOfKind("face").slice(0, CHAT_REACTION_MAX_PER_USER + 1)
  for (const face of faces.slice(0, -1)) assert.equal((await react(bob, id, face.id)).status, 200)
  const over = await react(bob, id, faces.at(-1)!.id)
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "reaction_limit")
  assert.equal((await react(bob, id, faces[0]!.id)).status, 200, "已经贴过的再贴一次不算超")
  assert.equal((await react(bob, id, faces[0]!.id, false)).status, 200)
  assert.equal((await react(bob, id, faces.at(-1)!.id)).status, 200, "撤掉一种之后又能贴")
})

await test(`上限：每条消息最多 ${CHAT_REACTION_MAX_KINDS} 种`, async () => {
  const id = await say(alice, "种类上限")
  const faces = facesOfKind("face").slice(0, CHAT_REACTION_MAX_KINDS + 1)
  const crowd: Who[] = []
  for (let i = 0; i < Math.ceil(CHAT_REACTION_MAX_KINDS / CHAT_REACTION_MAX_PER_USER); i += 1) {
    crowd.push(await newUser())
  }
  for (const [index, face] of faces.slice(0, -1).entries()) {
    const who = crowd[Math.floor(index / CHAT_REACTION_MAX_PER_USER)]!
    assert.equal((await react(who, id, face.id)).status, 200)
  }
  const over = await react(carol, id, faces.at(-1)!.id)
  assert.equal(over.status, 400)
  assert.equal(over.body.error.code, "reaction_limit")
  assert.equal((await react(carol, id, faces[0]!.id)).status, 200, "已有的种类还能跟着贴")
  assert.equal((await reactionsIn(carol, id))!.length, CHAT_REACTION_MAX_KINDS)
})

await test("并发：同一个人同时贴很多种，最终不超过每人上限，版本一一递增", async () => {
  const id = await say(alice, "并发每人上限")
  const faces = facesOfKind("face").slice(0, CHAT_REACTION_MAX_PER_USER + 3)
  const results = await Promise.all(faces.map((face) => react(bob, id, face.id)))
  const ok = results.filter((res) => res.status === 200)
  assert.equal(ok.length, CHAT_REACTION_MAX_PER_USER, JSON.stringify(results.map((res) => res.status)))
  for (const res of results.filter((res) => res.status !== 200)) {
    assert.equal(res.status, 400)
    assert.equal(res.body.error.code, "reaction_limit")
  }
  // 每次成功都在锁里改了版本，所以各回包的版本互不相同，正好是 1..N
  assert.deepEqual(
    ok.map((res) => res.body.data.version).sort((a: number, b: number) => a - b),
    Array.from({ length: CHAT_REACTION_MAX_PER_USER }, (_, i) => i + 1),
  )
  const row = (await historyOf(bob)).find((m) => m.id === id)!
  assert.equal(row.reactions.filter((r) => r.mine).length, CHAT_REACTION_MAX_PER_USER)
  assert.equal(row.reactionVersion, CHAT_REACTION_MAX_PER_USER)
})

await test("并发：只剩一种名额时几个人同时贴不同的表情，只有一个成功", async () => {
  const id = await say(alice, "并发种类上限")
  const faces = facesOfKind("face").slice(0, CHAT_REACTION_MAX_KINDS + 3)
  const crowd: Who[] = []
  for (let i = 0; i < Math.ceil((CHAT_REACTION_MAX_KINDS - 1) / CHAT_REACTION_MAX_PER_USER); i += 1) {
    crowd.push(await newUser())
  }
  for (const [index, face] of faces.slice(0, CHAT_REACTION_MAX_KINDS - 1).entries()) {
    const who = crowd[Math.floor(index / CHAT_REACTION_MAX_PER_USER)]!
    assert.equal((await react(who, id, face.id)).status, 200)
  }
  const racers = [await newUser(), await newUser(), await newUser(), await newUser()]
  const results = await Promise.all(
    racers.map((who, i) => react(who, id, faces[CHAT_REACTION_MAX_KINDS - 1 + i]!.id)),
  )
  assert.equal(results.filter((res) => res.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)))
  assert.ok(results.every((res) => res.status === 200 || res.body.error.code === "reaction_limit"))
  assert.equal((await reactionsIn(carol, id))!.length, CHAT_REACTION_MAX_KINDS)
})

await test("#pulls 只读频道也能贴", async () => {
  const [row] = await db
    .insert(chatMessages)
    .values({ channel: "pulls", senderId: alice.id, kind: "pull", body: "", mentions: [] })
    .returning({ id: chatMessages.id })
  const res = await react(bob, row!.id, "319", true, "pulls")
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(await reactionsIn(bob, row!.id, "pulls"), [{ emoji: "319", count: 1, mine: true }])
})

await test("历史聚合：按第一次贴的先后排，mine 按看的人算，不暴露内部用户 id", async () => {
  const id = await say(alice, "聚合")
  await react(bob, id, "319")
  await react(carol, id, "76")
  await react(alice, id, "319")
  const forBob = await reactionsIn(bob, id)
  assert.deepEqual(forBob, [
    { emoji: "319", count: 2, mine: true },
    { emoji: "76", count: 1, mine: false },
  ])
  assert.deepEqual(await reactionsIn(carol, id), [
    { emoji: "319", count: 2, mine: false },
    { emoji: "76", count: 1, mine: true },
  ])
  const raw = JSON.stringify((await call(carol.id, "GET", "/chat/channels/general/messages")).body)
  assert.ok(!raw.includes(bob.id) && !raw.includes(alice.id), "响应里不能出现内部用户 id")
})

await test("禁言的人不能贴；没绑定 osu! 的账号不能贴", async () => {
  const id = await say(alice, "禁言")
  await db.insert(chatMutes).values({ userId: carol.id, mutedUntil: new Date(Date.now() + 60_000), mutedBy: "admin" })
  const muted = await react(carol, id, "76")
  assert.equal(muted.status, 403)
  assert.equal(muted.body.error.code, "muted")
  await db.delete(chatMutes).where(eq(chatMutes.userId, carol.id))
  assert.equal((await react(carol, id, "76")).status, 200, "解除禁言后能贴")

  const locked = await react(guest, id, "76")
  assert.equal(locked.status, 403)
  assert.equal(locked.body.error.code, "feature_locked")
})

await test("节流：短时间连续贴 / 撤太多次会被拦", async () => {
  const id = await say(alice, "节流")
  resetReactLimits()
  let last: Reply | null = null
  for (let i = 0; i <= CHAT_REACTION_RATE.burst; i += 1) {
    last = await call(bob.id, "POST", `/chat/channels/general/messages/${id}/reactions`, {
      emoji: "76",
      on: i % 2 === 0,
    })
  }
  assert.equal(last!.status, 429)
  assert.equal(last!.body.error.code, "rate_limited")
  resetReactLimits()
})

await test("拉黑：和发言人有拉黑关系，双方都不能贴", async () => {
  const id = await say(alice, "拉黑")
  await db.insert(userBlocks).values({ blockerId: alice.id, blockedId: carol.id })
  const byThem = await react(carol, id, "76")
  assert.equal(byThem.status, 403)
  assert.equal(byThem.body.error.code, "blocked")
  const carolMsg = await say(carol, "被拉黑的人发的")
  assert.equal((await react(alice, carolMsg, "76")).body.error.code, "blocked", "拉黑的一方也不能给对方贴")
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, alice.id))
  assert.equal((await react(carol, id, "76")).status, 200)
})

await test("私聊：双方能贴，第三人越权当不存在，拉黑后不能贴，历史带 mine", async () => {
  const id = await dm(alice, bob, "私聊贴表情")
  const res = await reactDm(bob, alice, id, "182")
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.data.reactions, [{ emoji: "182", count: 1, mine: true }])
  assert.equal((await reactDm(alice, bob, id, "182")).body.data.reactions[0].count, 2)
  assert.equal((await reactDm(alice, bob, id, "182")).status, 200, "重复贴幂等")

  const intruder = await reactDm(carol, alice, id, "76")
  assert.equal(intruder.status, 404, "不是自己的对话")
  assert.equal(intruder.body.error.code, "message_not_found")
  assert.equal((await reactDm(carol, bob, id, "76")).status, 404)
  assert.equal((await reactDm(bob, alice, 99_999_999, "76")).status, 404)
  assert.equal((await reactDm(bob, { ...alice, publicId: 99_999_999 }, id, "76")).status, 404)
  assert.equal((await reactDm(bob, alice, id, "nope")).body.error.code, "invalid_emoji")

  const thread = await call(alice.id, "GET", `/chat/dms/${bob.publicId}/messages`)
  const row = thread.body.data.messages.find((m: { id: number }) => m.id === id)
  assert.deepEqual(row.reactions, [{ emoji: "182", count: 2, mine: true }])

  await db.insert(userBlocks).values({ blockerId: bob.id, blockedId: alice.id })
  const blocked = await reactDm(alice, bob, id, "76")
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.error.code, "blocked")
  assert.equal((await reactDm(bob, alice, id, "182", false)).body.error.code, "blocked", "拉黑后撤也不行")
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, bob.id))
})

await test("WebSocket：频道贴表情广播给所有人，私聊只推给双方，重复贴不重复推", async () => {
  type Listener = { events: ChatEvent[]; close: () => void }
  const listen = async (who: Who): Promise<Listener> => {
    const events: ChatEvent[] = []
    const ws = await app.injectWS(
      "/chat/ws",
      { headers: { cookie: cookieOf(who.id) } },
      {
        onInit: (socket: { on(event: "message", fn: (raw: { toString(): string }) => void): void }) =>
          socket.on("message", (raw) => events.push(...framedEvents(JSON.parse(raw.toString())))),
      },
    )
    return { events, close: () => ws.terminate() }
  }
  const reactionsOf = (listener: Listener) =>
    listener.events.filter((e): e is Extract<ChatEvent, { type: "reaction" }> => e.type === "reaction")
  const settle = async () => {
    chatHub.flush()
    await new Promise((resolve) => setTimeout(resolve, 80))
  }

  // 前面的测试贴表情时广播可能还攒在合并队列里（100 毫秒内没发出），先清掉再连
  chatHub.flush()
  const aliceWs = await listen(alice)
  const bobWs = await listen(bob)
  const carolWs = await listen(carol)
  await settle()

  const id = await say(alice, "推送")
  await react(bob, id, "179")
  await react(bob, id, "179")
  await settle()
  for (const listener of [aliceWs, bobWs, carolWs]) {
    const got = reactionsOf(listener)
    assert.equal(got.length, 1, `频道事件每人收到一次：${JSON.stringify(got)}`)
    assert.deepEqual(got[0], {
      type: "reaction",
      scope: "channel",
      channel: "general",
      id,
      version: 1,
      reactions: [{ emoji: "179", count: 1 }],
      emoji: "179",
      by: bob.publicId,
      on: true,
    })
  }
  await react(carol, id, "76")
  const off = await react(bob, id, "179", false)
  await settle()
  assert.deepEqual(
    reactionsOf(carolWs).map((e) => [e.version, e.reactions, e.emoji, e.on]),
    [
      [1, [{ emoji: "179", count: 1 }], "179", true],
      [2, [{ emoji: "179", count: 1 }, { emoji: "76", count: 1 }], "76", true],
      [3, [{ emoji: "76", count: 1 }], "179", false],
    ],
    "每次推的都是完整汇总，不是增量",
  )
  assert.equal(off.body.data.version, 3, "回包和推送是同一个版本")
  assert.deepEqual(off.body.data.reactions, [{ emoji: "76", count: 1, mine: false }])
  const history = (await call(alice.id, "GET", "/chat/channels/general/messages")).body.data.messages
  assert.equal(history.find((m: { id: number }) => m.id === id).reactionVersion, 3, "历史也是同一个版本")
  for (const event of reactionsOf(carolWs)) {
    const raw = JSON.stringify(event)
    assert.ok(!raw.includes(bob.id) && !raw.includes(carol.id) && !raw.includes('"mine"'), "推送里不带内部 id 和 mine")
  }

  // 拉黑过滤：Carol 拉黑了操作者 Bob，就收不到 Bob 的贴表情；拉黑了发言人 Alice，就收不到 Alice 那条发言上的贴表情
  const before = reactionsOf(carolWs).length
  await db.insert(userBlocks).values({ blockerId: carol.id, blockedId: bob.id })
  await react(bob, id, "182")
  await settle()
  assert.equal(reactionsOf(carolWs).length, before, "拉黑了操作者的人收不到")
  assert.equal(reactionsOf(aliceWs).at(-1)!.emoji, "182", "其他人照常收到")
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, carol.id))

  const dave = await newUser({ username: "Dave" })
  const daveMsg = await say(dave, "Dave 的发言")
  await db.insert(userBlocks).values({ blockerId: carol.id, blockedId: dave.id })
  await react(bob, daveMsg, "182")
  await settle()
  assert.ok(!reactionsOf(carolWs).some((e) => e.id === daveMsg), "看不到的发言，上面的贴表情也不推")
  assert.ok(reactionsOf(bobWs).some((e) => e.id === daveMsg))
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, carol.id))

  const dmId = await dm(alice, bob, "私聊推送")
  await reactDm(alice, bob, dmId, "👌")
  await settle()
  const fromBob = reactionsOf(bobWs).at(-1)!
  assert.equal(fromBob.scope, "dm")
  assert.equal(fromBob.id, dmId)
  assert.equal(fromBob.by, alice.publicId)
  assert.ok(fromBob.scope === "dm" && [...fromBob.pair].sort().join() === [alice.publicId, bob.publicId].sort().join())
  assert.equal(reactionsOf(aliceWs).at(-1)!.id, dmId, "自己的其他标签页也收到")
  assert.ok(!reactionsOf(carolWs).some((e) => e.id === dmId && e.scope === "dm"), "第三人收不到私聊的表情")

  for (const listener of [aliceWs, bobWs, carolWs]) listener.close()
})

console.log(`\n${passed} 项通过`)
await cleanup()
