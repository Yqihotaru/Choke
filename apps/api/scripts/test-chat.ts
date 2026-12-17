/**
 * 聊天与好友的服务端测试：频道发言（绑定 osu! 才能发、500 字上限、限流、@ 提及、分享卡片校验归属、
 * 禁言、管理员删消息）、组合 emoji 的零宽连接符和 QQ 表情令牌解析（含文本变体选择符）、只有不可见字符的正文按空消息拒绝、#pulls 只收 Mythic 及以上且只读、已读与未读数、私聊、
 * 关注 / 好友 / 在线玩家列表、WebSocket 推送与鉴权。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only chat
 */
import assert from "node:assert/strict"
import { framedEvents, type ChatEvent } from "@choke/shared/chat"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("chat")

const { eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { default: websocket } = await import("@fastify/websocket")
const { db } = await import("../src/db/client")
const { users, cards, chatMessages, userCards, userFollows } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { CHAT_MAX_LENGTH, FOLLOW_LIMIT, chatLength, hasVisibleText, normalizeChatBody } = await import("@choke/shared/chat")
const {
  chatPlainText,
  facesOfKind,
  isReactionKey,
  parseFaceTokens,
  quickReactionKeys,
  reactionKeyOf,
  stickerOf,
} = await import("@choke/shared/chat-faces")
const { chatRoutes } = await import("../src/routes/chat")
const { chatAdminRoutes } = await import("../src/routes/chat-admin")
const { socialRoutes } = await import("../src/routes/social")
const { resetSendLimits } = await import("../src/chat/service")
const { recordPullMessages } = await import("../src/chat/pull-feed")
const { areFriends, friendIdsOf } = await import("../src/friends")
const { chatHub } = await import("../src/chat/hub")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(websocket)
await app.register(socialRoutes)
await app.register(chatRoutes)
await app.register(chatAdminRoutes)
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
const call = async (
  userId: string | null,
  method: "GET" | "POST" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<Reply> => {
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
  const id = `chat-test-${seq}`
  const name = patch.username ?? `ChatTester${seq}`
  await db
    .insert(users)
    .values({ id, username: name, email: `${id}@test.local`, osuId: 800_000 + seq, tutorialDone: true, playerLevel: 10 + seq, ...patch })
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return { id, publicId: row!.publicId, name }
}

let cardSeq = 0
async function newCard(rarity = "R") {
  cardSeq += 1
  const id = `chat-card-${cardSeq}`
  await db.insert(cards).values({ id, name: `聊天测试卡 ${cardSeq}`, rarity, job: "warrior", no: 1, total: 1, cardType: "pool" })
  return id
}
const give = async (userId: string, rarity = "R") => {
  const cardId = await newCard(rarity)
  return db.transaction((tx) => grantCard(tx, { userId, cardId, foil: false }))
}

const say = (who: Who, body: string, extra: Record<string, unknown> = {}, channel = "general") => {
  resetSendLimits()
  return call(who.id, "POST", `/chat/channels/${channel}/messages`, { body, ...extra })
}
const follow = (who: Who, target: Who) => call(who.id, "POST", `/friends/${target.publicId}/follow`)

const alice = await newUser({ username: "Alice" })
const bob = await newUser({ username: "Bob" })
const carol = await newUser({ username: "Carol Ann" })
const guest = await newUser({ osuId: null, username: "Guest" })
const admin = await newUser({ isAdmin: true, username: "Admin" })

await test("未登录不能看也不能发", async () => {
  assert.equal((await call(null, "GET", "/chat/channels")).status, 401)
  assert.equal((await call(null, "GET", "/chat/channels/general/messages")).status, 401)
  assert.equal((await call(null, "POST", "/chat/channels/general/messages", { body: "hi" })).status, 401)
  assert.equal((await call(null, "GET", "/players")).status, 401)
})

await test("没绑定 osu! 的账号能看不能发", async () => {
  const read = await call(guest.id, "GET", "/chat/channels/general/messages")
  assert.equal(read.status, 200)
  const res = await say(guest, "hello")
  assert.equal(res.status, 403)
  assert.equal(res.body.error.code, "feature_locked")
  assert.equal(res.body.error.feature, "chat")
  const dm = await call(guest.id, "POST", `/chat/dms/${alice.publicId}/messages`, { body: "hi" })
  assert.equal(dm.status, 403)
})

await test("绑定了 osu! 的账号发言，历史里能看到，不暴露内部用户 id", async () => {
  const res = await say(alice, "  大家好\n今天开包  ")
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.message.body, "大家好 今天开包")
  assert.equal(res.body.data.message.sender.publicId, alice.publicId)
  assert.equal(res.body.data.message.kind, "text")
  const history = await call(bob.id, "GET", "/chat/channels/general/messages")
  assert.equal(history.body.data.messages.length, 1)
  assert.ok(!JSON.stringify(history.body).includes(alice.id), "响应里不能出现内部用户 id")
})

await test("空消息、超长消息被拒；刚好 500 字可以", async () => {
  assert.equal((await say(alice, "   ")).body.error.code, "empty_message")
  const tooLong = await say(alice, "字".repeat(CHAT_MAX_LENGTH + 1))
  assert.equal(tooLong.status, 400)
  assert.equal(tooLong.body.error.code, "message_too_long")
  assert.equal((await say(alice, "字".repeat(CHAT_MAX_LENGTH))).status, 200)
  // emoji 按一个字算
  assert.equal((await say(alice, "😀".repeat(CHAT_MAX_LENGTH))).status, 200)
})

await test("只有不可见字符的正文按空消息拒绝；组合 emoji、变体选择符原样保留", async () => {
  // 韩文填充符、变体选择符、单词连接符、软连字符、蒙古文元音分隔符都是默认可忽略字符，清理规则不删它们
  for (const body of ["\u3164", "\ufe0f\ufe0f", "\u2060 \u2060", "\u00ad", "\u180e\u3164 \u115f"]) {
    const res = await say(alice, body)
    assert.equal(res.status, 400, JSON.stringify(body))
    assert.equal(res.body.error.code, "empty_message", JSON.stringify(body))
  }
  assert.equal(hasVisibleText("\u3164\u200d\ufe0f "), false)
  assert.equal(hasVisibleText("\u2600\ufe0e"), true, "带文本变体选择符的字符看得见")
  assert.equal(hasVisibleText("\u3164a"), true)

  const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}"
  const kept = `${family} \u2764\ufe0f \u2600\ufe0e \u{1f44d}\u{1f3fd}`
  const res = await say(alice, kept)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.message.body, kept, "组合 emoji、肤色、两种变体选择符都不动")
})

await test("组合 emoji 的零宽连接符保留，落单的去掉；表情令牌解析", () => {
  const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}"
  const rainbow = "\u{1f3f3}\ufe0f\u200d\u{1f308}"
  assert.equal(normalizeChatBody(`一家 ${family} 和 ${rainbow}`), `一家 ${family} 和 ${rainbow}`)
  assert.equal(normalizeChatBody("a\u200db\u200d \u200d"), "ab", "不在 emoji 之间的零宽连接符去掉")
  assert.equal(normalizeChatBody("\u200d\u200d\u200d"), "", "只有零宽连接符的消息清理后为空")
  assert.equal(normalizeChatBody("\u{1f468}\u200d\u200d\u{1f469}"), "\u{1f468}\u{1f469}", "连着两个都不算组合")
  assert.equal(chatLength(family), 5, "组合 emoji 按码点算长度")

  // [qq:编号] 是小黄脸；表里的 Emoji 换成 QQ 样式，但组合 emoji 里的那一个不拆
  const parts = parseFaceTokens("hi[qq:14]\u{1f44c}\ufe0f [qq:319][qq:99999]")
  assert.deepEqual(
    parts.map((part) => (typeof part === "string" ? part : part.face.id)),
    ["hi", "14", "\u{1f44c}", " [qq:319][qq:99999]"],
  )
  assert.deepEqual(parseFaceTokens(`我家 ${family}`), [`我家 ${family}`])
  assert.deepEqual(parseFaceTokens("\u{1f44d}\u{1f3fb}"), ["\u{1f44d}\u{1f3fb}"], "带肤色的不换")
  // 文本变体 ☀︎ 整个按文字留着，不换图也不把 U+FE0E 拆成单独一段；emoji 变体 ☀️ 照常换图
  assert.deepEqual(parseFaceTokens("\u2600\ufe0e"), ["\u2600\ufe0e"], "文本变体不换")
  assert.deepEqual(parseFaceTokens("晴\u2600\ufe0e天"), ["晴\u2600\ufe0e天"])
  assert.deepEqual(
    parseFaceTokens("\u2600\ufe0f\u2600\ufe0e\u2600").map((part) => (typeof part === "string" ? part : part.raw)),
    ["\u2600\ufe0f", "\u2600\ufe0e", "\u2600"],
  )
  assert.equal(stickerOf("[sticker:319]")?.name, "比心")
  assert.equal(stickerOf("[sticker:14]"), null, "小黄脸不能当超级表情")
  assert.equal(stickerOf(" [sticker:319]"), null)
  assert.equal(chatPlainText("早[qq:14] [sticker:319] [qq:99999]\u{1f44c}"), "早[微笑] [比心] [qq:99999]\u{1f44c}")

  // osu! 表情：令牌 [osu:编号]；不认识的、大小写不对的原样当文字
  assert.deepEqual(
    parseFaceTokens("GG[osu:HD][osu:rank-S] [osu:hit300][osu:XX][osu:hd]").map((part) =>
      typeof part === "string" ? part : part.face.id,
    ),
    ["GG", "osu:HD", "osu:rank-S", " ", "osu:hit300", "[osu:XX][osu:hd]"],
  )
  assert.equal(
    chatPlainText("[osu:HD][osu:rank-S][osu:rank-XH] [osu:hit300][osu:miss][osu:XX]"),
    "[HD][S 评级][银 SS 评级] [300][Miss][osu:XX]",
  )
  // 激 / 喝变体；没有的变体（hit50k）原样当文字
  assert.deepEqual(
    parseFaceTokens("[osu:hit300g][osu:hit300k] [osu:hit100k][osu:hit50k]").map((part) =>
      typeof part === "string" ? part : part.face.id,
    ),
    ["osu:hit300g", "osu:hit300k", " ", "osu:hit100k", "[osu:hit50k]"],
  )
  assert.equal(chatPlainText("[osu:hit300g][osu:hit300k][osu:hit100k]"), "[300 激][300 喝][100 喝]")
  assert.deepEqual(
    facesOfKind("osu")
      .filter((face) => face.group === "hit")
      .map((face) => face.name),
    ["300", "300 激", "300 喝", "100", "100 喝", "50", "Miss"],
    "判定组的顺序",
  )

  // 补充的 Emoji：🐖 和 ㊗，㊗ 带不带 U+FE0F 都认成同一个，FE0F 一起吃进 raw
  const extra = parseFaceTokens("\u3297\ufe0f\u3297\u{1f416}")
  assert.deepEqual(
    extra.map((part) => (typeof part === "string" ? part : [part.face.id, part.raw])),
    [
      ["\u3297", "\u3297\ufe0f"],
      ["\u3297", "\u3297"],
      ["\u{1f416}", "\u{1f416}"],
    ],
  )
  assert.equal(reactionKeyOf("\u3297\ufe0f"), "\u3297")
  assert.equal(reactionKeyOf("osu:XX"), null)
  assert.equal(reactionKeyOf("osu:HD\ufe0f"), null, "只有 Emoji 才去掉 FE0F")

  // 不收录的超级表情（第三方角色、来源不明的系列）不在表里
  const stickerIds = facesOfKind("sticker").map((face) => face.id)
  for (const id of ["368", "404", "423", "433", "504", "509"]) {
    assert.ok(!stickerIds.includes(id), `${id} 不收录`)
    assert.equal(stickerOf(`[sticker:${id}]`), null, id)
    assert.equal(isReactionKey(id), false, id)
  }
  assert.equal(chatPlainText("[sticker:509]"), "[sticker:509]", "不认识的编号原样输出")
  assert.equal(chatPlainText("看 [sticker:319]"), "看 [比心]")
  assert.equal(chatPlainText("[qq:509]"), "[qq:509]", "[qq:] 里写超级表情编号照旧原样")
  assert.ok(stickerIds.includes("319") && stickerIds.includes("376"))
  assert.equal(stickerOf("[sticker:376]")?.name, "跺脚")
  assert.equal(isReactionKey("319"), true)

  // 快捷贴表情条：最近的在前，不够 6 个用默认补齐，去重（㊗️ 和 ㊗ 算一个），跳过不能贴的
  const fallback = ["76", "319", "182", "179", "\u{1f44c}", "264"]
  assert.deepEqual(quickReactionKeys([], fallback), fallback, "没有最近就是默认的 6 个")
  assert.deepEqual(
    quickReactionKeys(["osu:HD", "319", "\u3297\ufe0f", "\u3297", "99999", "[qq:14]", "osu:XX"], fallback),
    ["osu:HD", "319", "\u3297", "76", "182", "179"],
    "最近不足 6 个：去重、过滤不能贴的，再用默认的按顺序补齐并跳过已有的",
  )
  assert.deepEqual(
    quickReactionKeys(["1", "2", "3", "4", "5", "6", "7"], fallback),
    ["1", "2", "3", "4", "5", "6"],
    "最近够 6 个就只取前 6 个",
  )
})

await test("限流：连发会被拦，隔开就能发", async () => {
  resetSendLimits()
  const first = await call(alice.id, "POST", "/chat/channels/general/messages", { body: "一" })
  assert.equal(first.status, 200)
  const second = await call(alice.id, "POST", "/chat/channels/general/messages", { body: "二" })
  assert.equal(second.status, 429)
  assert.equal(second.body.error.code, "rate_limited")
  resetSendLimits()
  assert.equal((await call(alice.id, "POST", "/chat/channels/general/messages", { body: "三" })).status, 200)
})

await test("@ 提及：认得出名字（含带空格的），不提及自己，响应里只有公开编号", async () => {
  // Bob 先看一眼频道，游标才会落到现在；之后被 @ 到才算未读
  await call(bob.id, "GET", "/chat/channels")
  const res = await say(alice, "@Bob 来看 @[Carol Ann] 的卡，@Alice 自己，@不存在的人")
  assert.equal(res.status, 200)
  const mentioned = res.body.data.message.mentions.map((m: { publicId: number }) => m.publicId).sort()
  assert.deepEqual(mentioned, [bob.publicId, carol.publicId].sort())
  const summary = await call(bob.id, "GET", "/chat/channels")
  const general = summary.body.data.channels.find((c: { id: string }) => c.id === "general")
  assert.ok(general.mentions >= 1, "Bob 的未读里要有 @ 到他的")
})

await test("分享卡片：任何存在的卡都能分享（链接本来就公开），快照带职业，不存在的卡 404", async () => {
  const mine = await give(alice.id, "E")
  const [mineRow] = await db.select().from(userCards).where(eq(userCards.id, mine.userCardId))
  const ok = await say(alice, "看我的卡", { cardUuid: mineRow!.uuid })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.equal(ok.body.data.message.card.rarity, "E")
  assert.equal(ok.body.data.message.card.uuid, mineRow!.uuid)
  assert.ok(["tank", "warrior", "mage", "support"].includes(ok.body.data.message.card.job), "快照要带职业")

  // 别人粘贴转发这张卡的链接：卡面详情页对所有人开放，所以允许
  const forwarded = await say(bob, "转发一下", { cardUuid: mineRow!.uuid })
  assert.equal(forwarded.status, 200, JSON.stringify(forwarded.body))
  assert.equal(forwarded.body.data.message.card.uuid, mineRow!.uuid)

  const onlyCard = await say(alice, "", { cardUuid: mineRow!.uuid })
  assert.equal(onlyCard.status, 200, "只发卡不带字也行")
  const fake = await say(alice, "假的", { cardUuid: "00000000-0000-4000-8000-000000000000" })
  assert.equal(fake.status, 404)
  assert.equal(fake.body.error.code, "card_not_found")
})

await test("#pulls 只读，玩家不能往里发", async () => {
  const res = await say(alice, "hi", {}, "pulls")
  assert.equal(res.status, 403)
  assert.equal(res.body.error.code, "channel_readonly")
  assert.equal((await say(alice, "hi", {}, "trade")).status, 404)
})

await test("#pulls 只收 Mythic 及以上；Legendary 以下不播报", async () => {
  const low = await give(bob.id, "L")
  const mythic = await give(bob.id, "Mythic")
  const prismatic = await give(bob.id, "Prismatic")
  const views = await db.transaction((tx) =>
    recordPullMessages(tx, bob.id, [
      { userCardId: low.userCardId, rarity: "L" },
      { userCardId: mythic.userCardId, rarity: "Mythic" },
      { userCardId: prismatic.userCardId, rarity: "Prismatic" },
    ]),
  )
  assert.equal(views.length, 2)
  assert.deepEqual(views.map((v) => v.card?.rarity).sort(), ["Mythic", "Prismatic"])
  const history = await call(alice.id, "GET", "/chat/channels/pulls/messages")
  assert.equal(history.body.data.messages.length, 2)
  assert.ok(history.body.data.messages.every((m: { kind: string }) => m.kind === "pull"))
})

await test("包回滚时播报跟着回滚", async () => {
  const mythic = await give(bob.id, "Mythic")
  const before = (await db.select().from(chatMessages).where(eq(chatMessages.channel, "pulls"))).length
  await assert.rejects(
    db.transaction(async (tx) => {
      await recordPullMessages(tx, bob.id, [{ userCardId: mythic.userCardId, rarity: "Mythic" }])
      throw new Error("boom")
    }),
  )
  const after = (await db.select().from(chatMessages).where(eq(chatMessages.channel, "pulls"))).length
  assert.equal(after, before)
})

await test("未读数：自己发的不算，读了清零，第一次看不把历史算成未读", async () => {
  const fresh = await newUser({ username: "Fresh" })
  const first = await call(fresh.id, "GET", "/chat/channels")
  assert.ok(first.body.data.channels.every((c: { unread: number }) => c.unread === 0))
  await say(alice, "新消息 1")
  await say(alice, "新消息 2")
  await say(fresh, "我自己的")
  const second = await call(fresh.id, "GET", "/chat/channels")
  assert.equal(second.body.data.channels.find((c: { id: string }) => c.id === "general").unread, 2)
  const latest = second.body.data.channels.find((c: { id: string }) => c.id === "general").lastMessageId
  await call(fresh.id, "POST", "/chat/channels/general/read", { lastId: latest })
  const third = await call(fresh.id, "GET", "/chat/channels")
  assert.equal(third.body.data.channels.find((c: { id: string }) => c.id === "general").unread, 0)
  // 往未来的编号标已读，不能把还没发生的消息提前读掉
  await call(fresh.id, "POST", "/chat/channels/general/read", { lastId: 999_999_999 })
  await say(alice, "新消息 3")
  const fourth = await call(fresh.id, "GET", "/chat/channels")
  assert.equal(fourth.body.data.channels.find((c: { id: string }) => c.id === "general").unread, 1)
})

await test("未读数封顶：积压很多时最多数到 100，@ 只看最新的 100 条，私聊总数同样封顶", async () => {
  const away = await newUser({ username: "Backlog" })
  await call(away.id, "GET", "/chat/channels")
  const rows = (n: number, mentions: string[] = []) =>
    Array.from({ length: n }, () => ({ channel: "general", senderId: alice.id, kind: "text", body: "积压", mentions }))
  await db.insert(chatMessages).values([...rows(1, [away.id]), ...rows(129)])
  const summary = async () => (await call(away.id, "GET", "/chat/channels")).body.data
  const capped = await summary()
  assert.equal(capped.channels.find((c: { id: string }) => c.id === "general").unread, 100, "130 条未读只数到 100")
  assert.equal(capped.channels.find((c: { id: string }) => c.id === "general").mentions, 0, "最早那条 @ 在最新 100 条之外，不再提示")
  await db.insert(chatMessages).values(rows(1, [away.id]))
  const recent = await summary()
  assert.equal(recent.channels.find((c: { id: string }) => c.id === "general").mentions, 1, "最新 100 条里的 @ 照常提示")

  const dm = (body: string) => {
    resetSendLimits()
    return call(alice.id, "POST", `/chat/dms/${away.publicId}/messages`, { body })
  }
  for (let i = 0; i < 130; i += 1) assert.equal((await dm(`私聊积压 ${i}`)).status, 200)
  assert.equal((await summary()).dmUnread, 100, "私聊未读总数也封顶")
  const dms = await call(away.id, "GET", "/chat/dms")
  assert.equal(dms.body.data.conversations.find((c: { peer: { publicId: number } }) => c.peer.publicId === alice.publicId).unread, 100, "单个对话同样封顶")
  const latestDm = dms.body.data.conversations[0].last.id
  await call(away.id, "POST", `/chat/dms/${alice.publicId}/read`, { lastId: latestDm })
  assert.equal((await summary()).dmUnread, 0, "读完清零")
  await dm("又来一条")
  assert.equal((await summary()).dmUnread, 1, "读过之后新来的照常数")
})

await test("历史分页：before 往前翻，hasMore 正确", async () => {
  const page1 = await call(alice.id, "GET", "/chat/channels/general/messages?limit=3")
  assert.equal(page1.body.data.messages.length, 3)
  assert.equal(page1.body.data.hasMore, true)
  const ids = page1.body.data.messages.map((m: { id: number }) => m.id)
  assert.deepEqual(ids, [...ids].sort((a: number, b: number) => a - b), "按时间从早到晚")
  const page2 = await call(alice.id, "GET", `/chat/channels/general/messages?limit=3&before=${ids[0]}`)
  assert.ok(page2.body.data.messages.every((m: { id: number }) => m.id < ids[0]))
})

await test("管理员删消息：别人看不到了；普通玩家没权限", async () => {
  const sent = await say(bob, "这条要删")
  const id = sent.body.data.message.id
  assert.equal((await call(alice.id, "DELETE", `/admin/chat/messages/${id}`)).status, 403)
  assert.equal((await call(admin.id, "DELETE", `/admin/chat/messages/${id}`)).status, 200)
  assert.equal((await call(admin.id, "DELETE", `/admin/chat/messages/${id}`)).status, 404, "重复删返回找不到")
  const history = await call(alice.id, "GET", "/chat/channels/general/messages?limit=100")
  assert.ok(!history.body.data.messages.some((m: { id: number }) => m.id === id))
})

await test("禁言：到期前发不了（频道和私聊都不行），解除后恢复；不能禁言管理员和自己", async () => {
  assert.equal((await call(alice.id, "POST", `/admin/chat/mutes/${bob.publicId}`, { minutes: 10 })).status, 403)
  const muted = await call(admin.id, "POST", `/admin/chat/mutes/${bob.publicId}`, { minutes: 10, reason: "刷屏" })
  assert.equal(muted.status, 200, JSON.stringify(muted.body))
  const blocked = await say(bob, "还能说吗")
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.error.code, "muted")
  const dm = await call(bob.id, "POST", `/chat/dms/${alice.publicId}/messages`, { body: "私聊也不行" })
  assert.equal(dm.body.error.code, "muted")
  const list = await call(admin.id, "GET", "/admin/chat/mutes")
  assert.ok(list.body.data.mutes.some((m: { user: { publicId: number } }) => m.user.publicId === bob.publicId))
  assert.equal((await call(admin.id, "POST", `/admin/chat/mutes/${admin.publicId}`, { minutes: 5 })).status, 400)
  assert.equal((await call(admin.id, "DELETE", `/admin/chat/mutes/${bob.publicId}`)).status, 200)
  assert.equal((await say(bob, "我回来了")).status, 200)
  assert.equal((await call(admin.id, "POST", `/admin/chat/mutes/${bob.publicId}`, { minutes: 0 })).status, 400)
})

await test("私聊：收发、未读数、已读、会话列表；不能给自己发", async () => {
  const sent = await call(alice.id, "POST", `/chat/dms/${carol.publicId}/messages`, { body: "悄悄话" })
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  assert.equal(sent.body.data.message.to.publicId, carol.publicId)
  resetSendLimits()
  assert.equal((await call(alice.id, "POST", `/chat/dms/${alice.publicId}/messages`, { body: "自言自语" })).body.error.code, "self_message")
  assert.equal((await call(alice.id, "POST", `/chat/dms/999999999/messages`, { body: "没这个人" })).status, 404)

  const summary = await call(carol.id, "GET", "/chat/channels")
  assert.equal(summary.body.data.dmUnread, 1)
  const convs = await call(carol.id, "GET", "/chat/dms")
  assert.equal(convs.body.data.conversations.length, 1)
  assert.equal(convs.body.data.conversations[0].peer.publicId, alice.publicId)
  assert.equal(convs.body.data.conversations[0].unread, 1)

  // 别人看不到这段对话
  const thread = await call(carol.id, "GET", `/chat/dms/${alice.publicId}/messages`)
  assert.equal(thread.body.data.messages.length, 1)
  assert.equal((await call(bob.id, "GET", `/chat/dms/${alice.publicId}/messages`)).body.data.messages.length, 0)

  const lastId = thread.body.data.messages[0].id
  await call(carol.id, "POST", `/chat/dms/${alice.publicId}/read`, { lastId })
  assert.equal((await call(carol.id, "GET", "/chat/channels")).body.data.dmUnread, 0)
})

await test("关注：单向 = 已关注 / 关注了你，互关 = 好友；幂等；不能关注自己或不存在的人", async () => {
  const a = await newUser({ username: "FollowA" })
  const b = await newUser({ username: "FollowB" })
  const c = await newUser({ username: "FollowC" })

  const first = await follow(a, b)
  assert.deepEqual(first.body.data.relation, { following: true, followedBy: false, friend: false })
  assert.equal((await follow(a, b)).status, 200, "重复关注也成功")
  assert.equal((await call(a.id, "POST", `/friends/${a.publicId}/follow`)).body.error.code, "self_follow")
  assert.equal((await call(a.id, "POST", "/friends/999999999/follow")).status, 404)

  assert.equal((await areFriends(a.id, b.id)), false)
  const back = await follow(b, a)
  assert.deepEqual(back.body.data.relation, { following: true, followedBy: true, friend: true })
  assert.equal(await areFriends(a.id, b.id), true)
  assert.equal(await areFriends(b.id, a.id), true)
  assert.deepEqual(await friendIdsOf(a.id), [b.id])

  await follow(c, a) // c 单向关注 a

  const all = await call(a.id, "GET", "/friends?scope=all")
  assert.equal(all.body.data.total, 2)
  assert.deepEqual(all.body.data.counts, { all: 2, friends: 1, following: 0, followers: 1, onlineFriends: 1 })
  const names = (scope: string) => call(a.id, "GET", `/friends?scope=${scope}`).then((r) => r.body.data.players.map((p: { username: string }) => p.username))
  assert.deepEqual(await names("friends"), ["FollowB"])
  assert.deepEqual(await names("followers"), ["FollowC"])
  assert.deepEqual(await names("following"), [])

  // 取关后 b 变成“关注了你”，不再是好友；重复取关也成功
  const unfollow = await call(a.id, "DELETE", `/friends/${b.publicId}/follow`)
  assert.deepEqual(unfollow.body.data.relation, { following: false, followedBy: true, friend: false })
  assert.equal((await call(a.id, "DELETE", `/friends/${b.publicId}/follow`)).status, 200)
  assert.equal(await areFriends(a.id, b.id), false)
  assert.deepEqual((await names("followers")).sort(), ["FollowB", "FollowC"])
})

await test("关注有上限", async () => {
  const hoarder = await newUser({ username: "Hoarder" })
  const targetIds = Array.from({ length: FOLLOW_LIMIT }, (_, i) => `chat-target-${i}`)
  await db.insert(users).values(targetIds.map((id) => ({ id, username: id, email: `${id}@test.local` })))
  await db.insert(userFollows).values(targetIds.map((id) => ({ followerId: hoarder.id, followeeId: id })))
  const extra = await newUser({ username: "OneTooMany" })
  const res = await follow(hoarder, extra)
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, "follow_limit")
})

await test("玩家列表：在线过滤、按等级排序、搜索、关系和分页；不外传内部 id", async () => {
  const hi = await newUser({ username: "TopLevel", playerLevel: 99 })
  const sleeper = await newUser({ username: "Sleeper", playerLevel: 98, lastSeenAt: new Date(Date.now() - 3 * 3600_000) })
  await follow(alice, hi)

  const online = await call(alice.id, "GET", "/players?scope=online&pageSize=50")
  const onlineNames = online.body.data.players.map((p: { username: string }) => p.username)
  assert.ok(onlineNames.includes("TopLevel"))
  assert.ok(!onlineNames.includes("Sleeper"), "三小时没心跳的不算在线")

  const sorted = await call(alice.id, "GET", "/players?pageSize=2")
  assert.deepEqual(sorted.body.data.players.map((p: { username: string }) => p.username), ["TopLevel", "Sleeper"])
  assert.equal(sorted.body.data.players[0].relation.following, true)
  assert.equal(sorted.body.data.players[0].online, true)
  assert.equal(sorted.body.data.players[1].online, false)
  assert.ok(sorted.body.data.total > 2 && sorted.body.data.counts.all >= sorted.body.data.counts.online)
  assert.ok(!JSON.stringify(sorted.body).includes(sleeper.id))

  const search = await call(alice.id, "GET", `/players?q=${encodeURIComponent("carol")}`)
  assert.deepEqual(search.body.data.players.map((p: { username: string }) => p.username), ["Carol Ann"])
  assert.equal((await call(null, "GET", `/players/${hi.publicId}`)).status, 401)
  assert.equal((await call(alice.id, "GET", "/players/0")).status, 400)
  assert.equal((await call(alice.id, "GET", "/players/999999999")).status, 404)
  const profile = await call(alice.id, "GET", `/players/${hi.publicId}`)
  assert.deepEqual(profile.body.data, sorted.body.data.players[0])
  const byId = await call(alice.id, "GET", `/players?q=${hi.publicId}`)
  assert.ok(byId.body.data.players.some((p: { publicId: number }) => p.publicId === hi.publicId))
  // 搜索里的通配符按字面处理
  assert.equal((await call(alice.id, "GET", `/players?q=${encodeURIComponent("%")}`)).body.data.players.length, 0)

  const page2 = await call(alice.id, "GET", "/players?pageSize=2&page=2")
  assert.equal(page2.body.data.players.length, 2)
  assert.equal(page2.body.data.page, 2)
})

await test("封存的账号不出现在列表里，也不能被关注、私聊", async () => {
  const sealed = await newUser({ username: "SealedOne", sealedAt: new Date() })
  const list = await call(alice.id, "GET", `/players?q=SealedOne`)
  assert.equal(list.body.data.players.length, 0)
  assert.equal((await follow(alice, sealed)).status, 404)
  assert.equal((await call(alice.id, "POST", `/chat/dms/${sealed.publicId}/messages`, { body: "在吗" })).status, 404)
})

await test("WebSocket：没登录连不上；登录后收到 ready、频道新消息、私聊、撤回，ping 回 pong", async () => {
  await assert.rejects(app.injectWS("/chat/ws"))

  const listener = await newUser({ username: "Listener" })
  const speaker = await newUser({ username: "Speaker" })
  const events: ChatEvent[] = []
  const ws = await app.injectWS(
    "/chat/ws",
    { headers: { cookie: cookieOf(listener.id) } },
    {
      onInit: (socket: { on(event: "message", fn: (raw: { toString(): string }) => void): void }) =>
        socket.on("message", (raw) => events.push(...framedEvents(JSON.parse(raw.toString())))),
    },
  )
  const until = async (type: string) => {
    for (let i = 0; i < 100; i += 1) {
      const found = events.find((e) => e.type === type)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`没等到 ${type}，收到：${JSON.stringify(events)}`)
  }

  assert.equal(((await until("ready")) as unknown as { publicId: number }).publicId, listener.publicId)

  const sent = await say(speaker, "实时消息")
  const pushed = (await until("message")) as unknown as { message: { id: number; body: string } }
  assert.equal(pushed.message.body, "实时消息")

  resetSendLimits()
  const dmSent = await call(speaker.id, "POST", `/chat/dms/${listener.publicId}/messages`, { body: "实时私聊" })
  assert.equal(dmSent.status, 200, JSON.stringify(dmSent.body))
  assert.equal(((await until("dm")) as unknown as { message: { body: string } }).message.body, "实时私聊")

  await call(admin.id, "DELETE", `/admin/chat/messages/${sent.body.data.message.id}`)
  assert.equal(((await until("message_deleted")) as unknown as { id: number }).id, sent.body.data.message.id)

  ws.send(JSON.stringify({ type: "ping" }))
  await until("pong")
  ws.terminate()
})

await test("WebSocket：同一账号开太多连接，最老的会被踢掉", async () => {
  const multi = await newUser({ username: "Multi" })
  const sockets = []
  for (let i = 0; i < 6; i += 1) {
    sockets.push(await app.injectWS("/chat/ws", { headers: { cookie: cookieOf(multi.id) } }))
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(sockets[0]!.readyState === 1, false, "第一条应该被关了")
  assert.equal(sockets[5]!.readyState, 1)
  for (const socket of sockets) socket.terminate()
})

await test("WebSocket：来源不在白名单会被拒", async () => {
  await assert.rejects(
    app.injectWS("/chat/ws", { headers: { cookie: cookieOf(alice.id), origin: "https://evil.example" } }),
  )
})

console.log(`\n${passed} 项通过`)
await cleanup()
