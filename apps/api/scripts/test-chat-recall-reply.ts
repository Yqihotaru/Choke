/**
 * 聊天消息撤回 + 引用回复的服务端测试。覆盖：
 * - 撤回：本人在时限内可以撤回；他人不能撤回（403 not_your_message）；超时被拒（403 recall_expired）；幂等；
 *   参数不对 400；抽卡播报不能撤回；禁言时也能撤回自己的话；私聊第三人当不存在
 * - 撤回后：历史视图不含正文、卡牌、提及、引用和贴表情，只标 recalled；不能再贴表情（409 message_recalled），
 *   不能被回复（409 reply_recalled）；私聊列表预览也是撤回状态；不再算未读；举报证据仍保留原文
 * - 推送：频道广播但跳过拉黑了发言人的人，私聊只推给双方；重复撤回不重复推
 * - 回复：跨频道、不存在、越权的私聊引用都被拒（404 reply_not_found）；视图里的 replyTo（发言人、摘要、状态）正确，
 *   摘要用 chatPlainText 并截到 CHAT_REPLY_PREVIEW_MAX 字，卡牌写「[卡牌]」；
 *   原消息撤回、删除或因拉黑不可见时不下发摘要；回复别人算 @ 原发言人，回复自己不提醒
 * - 批量加载不产生 N+1：toMessageViews / toDirectViews 不管一页多少条引用，查询次数固定
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only chat-recall-reply
 */
import assert from "node:assert/strict"
import { framedEvents, type ChatEvent } from "@choke/shared/chat"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("chat-recall-reply")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { default: websocket } = await import("@fastify/websocket")
const { db } = await import("../src/db/client")
const { users, chatMessages, chatMutes, chatReports, directMessages, userBlocks } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { CHAT_RECALL_WINDOW_MS, CHAT_REPLY_PREVIEW_MAX, chatReplyPreview } = await import("@choke/shared/chat")
const { chatRoutes } = await import("../src/routes/chat")
const { resetSendLimits } = await import("../src/chat/service")
const { resetReactLimits } = await import("../src/chat/reactions")
const { deleteChannelMessage } = await import("../src/chat/moderation")
const { toDirectViews, toMessageViews } = await import("../src/chat/views")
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
  const id = `recall-test-${seq}`
  const name = patch.username ?? `RecallTester${seq}`
  await db
    .insert(users)
    .values({ id, username: name, email: `${id}@test.local`, osuId: 910_000 + seq, tutorialDone: true, playerLevel: 10, ...patch })
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return { id, publicId: row!.publicId, name }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type View = any
const sayRaw = (who: Who, body: string, replyTo?: number, channel = "general") => {
  resetSendLimits()
  return call(who.id, "POST", `/chat/channels/${channel}/messages`, replyTo ? { body, replyTo } : { body })
}
const say = async (who: Who, body: string, replyTo?: number): Promise<View> => {
  const res = await sayRaw(who, body, replyTo)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.message.recalled, false)
  return res.body.data.message
}
const dmRaw = (from: Who, to: Who, body: string, replyTo?: number) => {
  resetSendLimits()
  return call(from.id, "POST", `/chat/dms/${to.publicId}/messages`, replyTo ? { body, replyTo } : { body })
}
const dm = async (from: Who, to: Who, body: string, replyTo?: number): Promise<View> => {
  const res = await dmRaw(from, to, body, replyTo)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.data.message
}
const recall = (who: Who, id: number | string, channel = "general") =>
  call(who.id, "POST", `/chat/channels/${channel}/messages/${id}/recall`)
const recallDm = (who: Who, peer: Who, id: number) =>
  call(who.id, "POST", `/chat/dms/${peer.publicId}/messages/${id}/recall`)
const history = async (who: Who, channel = "general"): Promise<View[]> => {
  const res = await call(who.id, "GET", `/chat/channels/${channel}/messages?limit=100`)
  assert.equal(res.status, 200)
  return res.body.data.messages
}
const inHistory = async (who: Who, id: number) => (await history(who)).find((m) => m.id === id)
const thread = async (who: Who, peer: Who): Promise<View[]> => {
  const res = await call(who.id, "GET", `/chat/dms/${peer.publicId}/messages?limit=100`)
  assert.equal(res.status, 200)
  return res.body.data.messages
}
/** 把消息的发出时间往前挪，模拟过了时限 */
const ageChannel = (id: number, ms: number) =>
  db
    .update(chatMessages)
    .set({ createdAt: new Date(Date.now() - ms) })
    .where(eq(chatMessages.id, id))
const ageDm = (id: number, ms: number) =>
  db
    .update(directMessages)
    .set({ createdAt: new Date(Date.now() - ms) })
    .where(eq(directMessages.id, id))

const alice = await newUser({ username: "Alice" })
const bob = await newUser({ username: "Bob" })
const carol = await newUser({ username: "Carol" })

await test("本人在时限内可以撤回；视图只标撤回，不含正文、卡牌、提及、贴表情", async () => {
  const msg = await say(alice, "@Bob 这句说错了")
  assert.equal(msg.mentions.length, 1)
  resetReactLimits()
  assert.equal((await call(bob.id, "POST", `/chat/channels/general/messages/${msg.id}/reactions`, { emoji: "76", on: true })).status, 200)

  const res = await recall(alice, msg.id)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(res.body.data, { id: msg.id, recalled: true })

  for (const viewer of [alice, bob]) {
    const row = await inHistory(viewer, msg.id)
    assert.ok(row, "撤回的消息仍在历史里，显示成撤回提示")
    assert.equal(row.recalled, true)
    assert.equal(row.body, "")
    assert.equal(row.card, null)
    assert.equal(row.replyTo, null)
    assert.deepEqual(row.mentions, [])
    assert.deepEqual(row.reactions, [], "已有的贴表情不再显示")
    assert.ok(!JSON.stringify(row).includes("说错了"), "视图里不带原文")
  }
  const [stored] = await db.select().from(chatMessages).where(eq(chatMessages.id, msg.id))
  assert.equal(stored!.body, "@Bob 这句说错了", "原文留在库里")
  assert.ok(stored!.recalledAt && !stored!.deletedAt, "撤回和管理删除分开记")
})

await test("他人不能撤回；超时被拒；幂等；参数不对 400；播报不能撤回；不存在 404", async () => {
  const msg = await say(alice, "别人撤不了")
  const other = await recall(bob, msg.id)
  assert.equal(other.status, 403)
  assert.equal(other.body.error.code, "not_your_message")

  const old = await say(alice, "太久了")
  await ageChannel(old.id, CHAT_RECALL_WINDOW_MS + 1_000)
  const late = await recall(alice, old.id)
  assert.equal(late.status, 403)
  assert.equal(late.body.error.code, "recall_expired")
  assert.equal((await inHistory(alice, old.id)).recalled, false)

  assert.equal((await recall(alice, msg.id)).status, 200)
  const again = await recall(alice, msg.id)
  assert.equal(again.status, 200, "重复撤回算成功")
  assert.deepEqual(again.body.data, { id: msg.id, recalled: true })
  await ageChannel(msg.id, CHAT_RECALL_WINDOW_MS * 3)
  assert.equal((await recall(alice, msg.id)).status, 200, "已经撤回的，过了时限再撤也是幂等成功")

  const bad = await recall(alice, "abc")
  assert.equal(bad.status, 400)
  assert.equal(bad.body.error.code, "bad_request")
  assert.equal((await recall(alice, 99_999_999)).body.error.code, "message_not_found")
  assert.equal((await recall(alice, msg.id, "nope")).status, 404, "频道不存在")
  assert.equal((await recall(alice, msg.id, "pulls")).status, 404, "频道对不上当不存在")

  const [pull] = await db
    .insert(chatMessages)
    .values({ channel: "pulls", senderId: alice.id, kind: "pull", body: "", mentions: [] })
    .returning()
  const pullRes = await recall(alice, pull!.id, "pulls")
  assert.equal(pullRes.status, 403, "抽卡播报是系统消息，不能撤回")

  const deleted = await say(alice, "被管理员删了")
  await deleteChannelMessage("admin", deleted.id)
  assert.equal((await recall(alice, deleted.id)).status, 404)
})

await test("禁言时也能撤回自己的话", async () => {
  const msg = await say(carol, "马上要被禁言")
  await db.insert(chatMutes).values({ userId: carol.id, mutedUntil: new Date(Date.now() + 60_000), mutedBy: "admin" })
  assert.equal((await sayRaw(carol, "还想说")).body.error.code, "muted")
  assert.equal((await recall(carol, msg.id)).status, 200)
  await db.delete(chatMutes).where(eq(chatMutes.userId, carol.id))
})

await test("撤回后不能贴表情、不能被回复", async () => {
  const msg = await say(alice, "撤回后的限制")
  await recall(alice, msg.id)
  resetReactLimits()
  const react = await call(bob.id, "POST", `/chat/channels/general/messages/${msg.id}/reactions`, { emoji: "76", on: true })
  assert.equal(react.status, 409)
  assert.equal(react.body.error.code, "message_recalled")
  const reply = await sayRaw(bob, "回复撤回的", msg.id)
  assert.equal(reply.status, 409)
  assert.equal(reply.body.error.code, "reply_recalled")

  const priv = await dm(alice, bob, "私聊撤回后的限制")
  await recallDm(alice, bob, priv.id)
  resetReactLimits()
  const dmReact = await call(bob.id, "POST", `/chat/dms/${alice.publicId}/messages/${priv.id}/reactions`, { emoji: "76", on: true })
  assert.equal(dmReact.body.error.code, "message_recalled")
  assert.equal((await dmRaw(bob, alice, "回复", priv.id)).body.error.code, "reply_recalled")
})

await test("私聊撤回：只有发件人能撤，第三人当不存在；会话列表预览、未读跟着变；举报证据留原文", async () => {
  const dave = await newUser({ username: "Dave" })
  const erin = await newUser({ username: "Erin" })
  const msg = await dm(dave, erin, "私聊里说错的话")
  const unread = async () => (await call(erin.id, "GET", "/chat/channels")).body.data.dmUnread
  assert.equal(await unread(), 1)

  assert.equal((await recallDm(erin, dave, msg.id)).body.error.code, "not_your_message")
  assert.equal((await recallDm(carol, dave, msg.id)).status, 404, "不是自己的对话")
  assert.equal((await recallDm(dave, carol, msg.id)).status, 404, "会话对不上")
  assert.equal((await recallDm(dave, erin, msg.id)).status, 200)
  assert.equal((await recallDm(dave, erin, msg.id)).status, 200, "幂等")

  const row = (await thread(erin, dave)).find((m) => m.id === msg.id)
  assert.equal(row.recalled, true)
  assert.equal(row.body, "")
  assert.equal(await unread(), 0, "撤回的私聊不再算未读")

  const list = (await call(erin.id, "GET", "/chat/dms")).body.data.conversations
  const conv = list.find((c: View) => c.peer.publicId === dave.publicId)
  assert.equal(conv.last.id, msg.id)
  assert.equal(conv.last.recalled, true, "会话列表的最后一条也是撤回状态")
  assert.ok(!JSON.stringify(conv).includes("说错的话"))

  const late = await dm(dave, erin, "过时的")
  await ageDm(late.id, CHAT_RECALL_WINDOW_MS + 1)
  assert.equal((await recallDm(dave, erin, late.id)).body.error.code, "recall_expired")

  // 撤回之后收件人仍能举报，证据里是原文
  const report = await call(erin.id, "POST", "/chat/reports", { kind: "dm", messageId: msg.id, reason: "abuse" })
  assert.equal(report.status, 200, JSON.stringify(report.body))
  const [stored] = await db.select().from(chatReports).where(eq(chatReports.id, report.body.data.id))
  const line = stored!.evidence.find((l) => l.id === msg.id)
  assert.equal(line?.body, "私聊里说错的话", "举报取证保留撤回消息的原文")
})

await test("回复：同频道才能引用；视图带发言人、摘要、状态；撤回或删除后不泄露原文", async () => {
  const origin = await say(alice, "原消息")
  const reply = await say(bob, "我在回复", origin.id)
  assert.deepEqual(reply.replyTo, {
    id: origin.id,
    sender: { publicId: alice.publicId, username: "Alice", osuId: 910_001 },
    preview: "原消息",
    state: "ok",
  })
  assert.deepEqual((await inHistory(carol, reply.id)).replyTo, reply.replyTo, "历史和发言回包一致")

  // 摘要：表情换文字、截到上限、卡牌写 [卡牌]
  const long = "很".repeat(CHAT_REPLY_PREVIEW_MAX + 10)
  const longMsg = await say(alice, long)
  assert.equal((await say(bob, "长", longMsg.id)).replyTo.preview, "很".repeat(CHAT_REPLY_PREVIEW_MAX) + "…")
  const sticker = await say(alice, "[sticker:319]")
  assert.equal((await say(bob, "表情", sticker.id)).replyTo.preview, "[比心]")
  const face = await say(alice, "好的[qq:14]")
  assert.equal((await say(bob, "小黄脸", face.id)).replyTo.preview, "好的[微笑]")
  const [cardRow] = await db
    .insert(chatMessages)
    .values({ channel: "general", senderId: alice.id, kind: "text", body: "", mentions: [], card: { uuid: "x" } as never })
    .returning()
  assert.equal((await say(bob, "卡", cardRow!.id)).replyTo.preview, "[卡牌]")
  assert.equal(chatReplyPreview("看看", true), "看看 [卡牌]")

  // 跨频道、不存在都拒
  const [pull] = await db
    .insert(chatMessages)
    .values({ channel: "pulls", senderId: alice.id, kind: "pull", body: "", mentions: [] })
    .returning()
  const cross = await sayRaw(bob, "跨频道", pull!.id)
  assert.equal(cross.status, 404)
  assert.equal(cross.body.error.code, "reply_not_found")
  assert.equal((await sayRaw(bob, "不存在", 99_999_999)).body.error.code, "reply_not_found")
  assert.equal((await sayRaw(bob, "坏参数", -1)).status, 400)

  // 原消息撤回后：state 变 recalled，摘要清空，不泄露原文
  const secret = await say(alice, "机密原文")
  const quoting = await say(bob, "引用机密", secret.id)
  assert.equal(quoting.replyTo.preview, "机密原文")
  await recall(alice, secret.id)
  const afterRecall = (await inHistory(carol, quoting.id)).replyTo
  assert.equal(afterRecall.state, "recalled")
  assert.equal(afterRecall.preview, "")
  assert.ok(!JSON.stringify(await history(carol)).includes("机密原文"), "整页历史里都没有原文")

  // 原消息被管理员删除后：state 变 deleted
  const doomed = await say(alice, "要被删的原文")
  const quoting2 = await say(bob, "引用要被删的", doomed.id)
  await deleteChannelMessage("admin", doomed.id)
  const afterDelete = (await inHistory(carol, quoting2.id)).replyTo
  assert.equal(afterDelete.state, "deleted")
  assert.equal(afterDelete.preview, "")
  assert.equal((await sayRaw(bob, "回复已删的", doomed.id)).body.error.code, "reply_not_found")

  // 拉黑了原发言人的人看不到原消息，也不能回复它
  await db.insert(userBlocks).values({ blockerId: carol.id, blockedId: alice.id })
  const hidden = await say(alice, "Carol 看不到")
  assert.equal((await sayRaw(carol, "回复看不到的", hidden.id)).body.error.code, "reply_not_found")
  const visibleReply = await say(bob, "回复 Alice", hidden.id)
  const blockedPage = await history(carol)
  assert.ok(!blockedPage.some((m) => m.id === hidden.id))
  assert.deepEqual(blockedPage.find((m) => m.id === visibleReply.id)?.replyTo, {
    ...visibleReply.replyTo,
    state: "hidden",
    preview: "",
  })
  assert.ok(!JSON.stringify(blockedPage).includes("Carol 看不到"))
  assert.deepEqual((await inHistory(bob, visibleReply.id)).replyTo, visibleReply.replyTo)
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, carol.id))
})

await test("回复别人算 @ 原发言人（未读里的提及），回复自己不提醒；原发言人拉黑了我不提醒", async () => {
  const origin = await say(alice, "等人回复")
  const reply = await say(bob, "回你了", origin.id)
  assert.deepEqual(
    reply.mentions.map((m: View) => m.publicId),
    [alice.publicId],
  )
  const self = await say(alice, "自己接一句", origin.id)
  assert.deepEqual(self.mentions, [], "回复自己不提醒")

  await db.insert(userBlocks).values({ blockerId: alice.id, blockedId: carol.id })
  const blocked = await say(carol, "被拉黑的人回复", origin.id)
  assert.deepEqual(blocked.mentions, [], "原发言人拉黑了我就不提醒")
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, alice.id))
})

await test("私聊回复：只能引用同一对话里的消息", async () => {
  const mine = await dm(alice, bob, "私聊原话")
  const reply = await dm(bob, alice, "私聊回复", mine.id)
  assert.equal(reply.replyTo.state, "ok")
  assert.equal(reply.replyTo.preview, "私聊原话")
  assert.equal(reply.replyTo.sender.publicId, alice.publicId)
  const self = await dm(alice, bob, "回复我自己", mine.id)
  assert.equal(self.replyTo.id, mine.id, "能回复自己的消息")
  const row = (await thread(alice, bob)).find((m) => m.id === reply.id)
  assert.deepEqual(row.replyTo, reply.replyTo)

  const elsewhere = await dm(alice, carol, "别的对话")
  const cross = await dmRaw(bob, alice, "越权引用", elsewhere.id)
  assert.equal(cross.status, 404)
  assert.equal(cross.body.error.code, "reply_not_found")

  await recallDm(alice, bob, mine.id)
  const after = (await thread(bob, alice)).find((m) => m.id === reply.id)
  assert.deepEqual([after.replyTo.state, after.replyTo.preview], ["recalled", ""])
})

await test("历史批量加载不产生 N+1：引用多少条，查询次数都固定", async () => {
  const targets = []
  for (let i = 0; i < 12; i++) targets.push(await say(alice, `被引用 ${i}`))
  for (let i = 0; i < 12; i++) await say(bob, `回复 ${i}`, targets[i]!.id)

  let selects = 0
  const counting = {
    select: ((...args: Parameters<typeof db.select>) => {
      selects += 1
      return db.select(...args)
    }) as typeof db.select,
  }
  const rows = await db.select().from(chatMessages).where(eq(chatMessages.channel, "general"))
  assert.ok(rows.filter((row) => row.replyToId !== null).length >= 12)
  const views = await toMessageViews(rows, counting, { viewerId: carol.id })
  assert.equal(selects, 2, `一页里引用了很多条，也只查两次（引用的原消息一次、玩家资料一次），实际 ${selects} 次`)
  assert.ok(views.filter((view) => view.replyTo?.state === "ok").length >= 12)

  selects = 0
  await toMessageViews(rows.filter((row) => row.replyToId === null), counting)
  assert.equal(selects, 1, "没有引用时不查原消息")

  selects = 0
  const dmRows = await db.select().from(directMessages)
  await toDirectViews(dmRows, counting)
  assert.ok(selects <= 2, `私聊同样固定次数，实际 ${selects} 次`)

  const page = await history(carol)
  assert.ok(page.some((m) => m.replyTo?.preview === "被引用 11"), "历史接口里同样带引用")
})

type Listener = { events: ChatEvent[]; close: () => void }
async function listen(who: Who): Promise<Listener> {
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
async function settle() {
  chatHub.flush()
  await new Promise((resolve) => setTimeout(resolve, 80))
}

await test("WebSocket：频道撤回广播但跳过拉黑了发言人的人，私聊只推双方，重复撤回不重复推", async () => {
  const recallsOf = (listener: Listener) =>
    listener.events.filter((e): e is Extract<ChatEvent, { type: "recall" }> => e.type === "recall")

  chatHub.flush()
  const aliceWs = await listen(alice)
  const bobWs = await listen(bob)
  const carolWs = await listen(carol)
  await settle()

  await db.insert(userBlocks).values({ blockerId: carol.id, blockedId: alice.id })
  const msg = await say(alice, "要撤回的")
  await recall(alice, msg.id)
  await recall(alice, msg.id)
  await settle()
  for (const listener of [aliceWs, bobWs]) {
    assert.deepEqual(recallsOf(listener), [{ type: "recall", scope: "channel", channel: "general", id: msg.id }])
  }
  assert.equal(recallsOf(carolWs).length, 0, "拉黑了发言人的人本来就看不到，不推")
  await db.delete(userBlocks).where(eq(userBlocks.blockerId, carol.id))

  const priv = await dm(alice, bob, "私聊要撤回的")
  await recallDm(alice, bob, priv.id)
  await settle()
  const got = recallsOf(bobWs).at(-1)!
  assert.equal(got.id, priv.id)
  assert.ok(got.scope === "dm" && [...got.pair].sort().join() === [alice.publicId, bob.publicId].sort().join())
  assert.equal(recallsOf(aliceWs).at(-1)!.id, priv.id, "自己的其他标签页也收到")
  assert.ok(!recallsOf(carolWs).some((e) => e.id === priv.id), "第三人收不到私聊撤回")
  for (const event of recallsOf(bobWs)) {
    assert.ok(!JSON.stringify(event).includes(alice.id), "推送里不带内部用户 id")
  }

  for (const listener of [aliceWs, bobWs, carolWs]) listener.close()
})

await test("WebSocket：频道引用按读者隐藏摘要，拉黑回复者的读者收不到回复", async () => {
  const blockedReader = await newUser()
  const origin = await say(alice, "频道引用原文")
  await db.insert(userBlocks).values([
    { blockerId: carol.id, blockedId: alice.id },
    { blockerId: blockedReader.id, blockedId: alice.id },
    { blockerId: blockedReader.id, blockedId: bob.id },
  ])
  const aliceWs = await listen(alice)
  const carolWs = await listen(carol)
  const blockedWs = await listen(blockedReader)
  const reply = await say(bob, "引用频道消息", origin.id)
  await settle()

  const repliesOf = (listener: Listener) =>
    listener.events.flatMap((event) =>
      event.type === "message" && event.message.id === reply.id ? [event.message.replyTo] : [],
    )
  assert.equal(reply.replyTo.preview, "频道引用原文")
  assert.deepEqual(repliesOf(aliceWs), [reply.replyTo])
  assert.deepEqual(repliesOf(carolWs), [{ ...reply.replyTo, state: "hidden", preview: "" }])
  assert.deepEqual(repliesOf(blockedWs), [])

  for (const listener of [aliceWs, carolWs, blockedWs]) listener.close()
})

console.log(`\n${passed} 项通过`)
await cleanup()
