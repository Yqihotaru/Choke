/**
 * 聊天安全的服务端测试：用户名唯一（迁移改名、大小写、封存号不占名、邮箱注册撞名、osu! 登录同步让名）、
 * 拉黑（不能拉自己和管理员、互相取消关注、私聊和关注被拦、频道历史和实时推送对拉黑者隐藏、
 * @ 不提醒、未读不计、取消拉黑、上限）、举报（频道 / 私聊 / 玩家、证据快照、去重、每日上限、
 * 管理员驳回与处理、不能翻别人的私聊）。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm test --only chat-safety
 */
import assert from "node:assert/strict"
import { framedEvents, type ChatEvent } from "@choke/shared/chat"
import fs from "node:fs"
import path from "node:path"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("chat-safety")

const { and, eq } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { default: websocket } = await import("@fastify/websocket")
const dbModule = await import("../src/db/client")
const { db } = dbModule
const { users, cards, chatMessages, chatReports, mails, userBlocks, userFollows } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { BLOCK_LIMIT, REPORT_DAILY_LIMIT } = await import("@choke/shared/chat")
const { authRoutes } = await import("../src/routes/auth")
const { chatRoutes } = await import("../src/routes/chat")
const { chatAdminRoutes } = await import("../src/routes/chat-admin")
const { socialRoutes } = await import("../src/routes/social")
const { resetSendLimits } = await import("../src/chat/service")
const { recordPullMessages } = await import("../src/chat/pull-feed")
const { chatHub } = await import("../src/chat/hub")
const { freeUsername, isUsernameTaken, pickFreeUsername, syncOsuUsername } = await import("../src/username")
const { isUniqueViolation } = await import("../src/db/errors")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(websocket)
await app.register(authRoutes)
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

/** 直接在库里跑一段原始 SQL（可以带多条语句） */
async function execRaw(text: string) {
  const pglite = dbModule.client as unknown as { exec(text: string): Promise<unknown> } | undefined
  if (pglite) await pglite.exec(text)
  else await dbModule.sql!.unsafe(text)
}

let seq = 0
type Who = { id: string; publicId: number; name: string }
async function newUser(patch: Partial<typeof users.$inferInsert> = {}): Promise<Who> {
  seq += 1
  const id = `safety-test-${seq}`
  const name = patch.username ?? `SafetyTester${seq}`
  await db
    .insert(users)
    .values({ id, username: name, email: `${id}@test.local`, osuId: 700_000 + seq, tutorialDone: true, playerLevel: 10 + seq, ...patch })
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return { id, publicId: row!.publicId, name }
}
const nameOf = async (id: string) => (await db.select({ n: users.username }).from(users).where(eq(users.id, id)))[0]!.n

let cardSeq = 0
const give = async (userId: string, rarity: string) => {
  cardSeq += 1
  const cardId = `safety-card-${cardSeq}`
  await db.insert(cards).values({ id: cardId, name: `安全测试卡 ${cardSeq}`, rarity, job: "warrior", no: 1, total: 1, cardType: "pool" })
  return db.transaction((tx) => grantCard(tx, { userId, cardId, foil: false }))
}

const say = (who: Who, body: string) => {
  resetSendLimits()
  return call(who.id, "POST", "/chat/channels/general/messages", { body })
}
const dm = (from: Who, to: Who, body: string) => {
  resetSendLimits()
  return call(from.id, "POST", `/chat/dms/${to.publicId}/messages`, { body })
}
const sayId = async (who: Who, body: string): Promise<number> => {
  const res = await say(who, body)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.data.message.id as number
}
const historyOf = async (who: Who, channel = "general") => {
  const res = await call(who.id, "GET", `/chat/channels/${channel}/messages?limit=100`)
  assert.equal(res.status, 200)
  return res.body.data.messages as { id: number; body: string; kind: string; sender: { publicId: number } }[]
}
const summaryOf = async (who: Who, channel = "general") => {
  const res = await call(who.id, "GET", "/chat/channels")
  return res.body.data.channels.find((c: { id: string }) => c.id === channel) as {
    unread: number
    mentions: number
    lastMessageId: number
  }
}
const markAllRead = async (who: Who) => {
  const { lastMessageId } = await summaryOf(who)
  await call(who.id, "POST", "/chat/channels/general/read", { lastId: lastMessageId })
}
const report = (who: Who | null, body: Record<string, unknown>) => call(who?.id ?? null, "POST", "/chat/reports", body)

// ───────────── 用户名唯一 ─────────────

await test("迁移 0038：现有重名按规则改名（绑定 osu! 的保留，其余按注册先后加 #编号），然后建唯一索引", async () => {
  await execRaw("DROP INDEX users_username_lower_uniq")
  const now = Date.now()
  const mail = await newUser({ username: "Twin", osuId: null, createdAt: new Date(now - 3000) })
  const guestTwin = await newUser({ username: "TWIN", osuId: null, createdAt: new Date(now - 2000) })
  const osuTwin = await newUser({ username: "twin", createdAt: new Date(now - 1000) })
  const solo = await newUser({ username: "Solo" })

  const sql = fs.readFileSync(path.resolve(import.meta.dirname, "../migrations/0038_unique_username.sql"), "utf8")
  await execRaw(sql)

  assert.equal(await nameOf(osuTwin.id), "twin", "绑定了 osu! 的账号保留原名")
  assert.equal(await nameOf(mail.id), `Twin#${mail.publicId}`)
  assert.equal(await nameOf(guestTwin.id), `TWIN#${guestTwin.publicId}`)
  assert.equal(await nameOf(solo.id), "Solo", "没有重名的不动")
  await assert.rejects(newUser({ username: "TWIN" }), (error) => isUniqueViolation(error))
})

await test("唯一索引不分大小写，封存的账号不占名字", async () => {
  const ghost = await newUser({ username: "Ghost" })
  await assert.rejects(newUser({ username: "gHOST" }), (error) => isUniqueViolation(error))
  assert.equal(await isUsernameTaken("GHOST"), true)
  await db.update(users).set({ sealedAt: new Date(), osuId: null, email: null }).where(eq(users.id, ghost.id))
  assert.equal(await isUsernameTaken("Ghost"), false)
  await newUser({ username: "ghost" })
})

await test("邮箱注册：自己填的名字被占返回 409；没填名字时自动避开", async () => {
  const first = await call(null, "POST", "/auth/email/register", {
    email: "name-one@test.dev",
    password: "password1",
    username: "NameClash",
  })
  assert.equal(first.status, 200, JSON.stringify(first.body))
  const second = await call(null, "POST", "/auth/email/register", {
    email: "name-two@test.dev",
    password: "password1",
    username: "NAMECLASH",
  })
  assert.equal(second.status, 409)
  assert.equal(second.body.error.code, "username_taken")
  const [leaked] = await db.select().from(users).where(eq(users.email, "name-two@test.dev"))
  assert.equal(leaked, undefined, "撞名时不能建出账号")

  await newUser({ username: "autopick" })
  const third = await call(null, "POST", "/auth/email/register", { email: "autopick@test.dev", password: "password1" })
  assert.equal(third.status, 200, JSON.stringify(third.body))
  assert.match(third.body.data.username, /^autopick#\d{4}$/)
})

await test("游客账号拿到的名字不会和别人重名", async () => {
  const taken = "游客 AAAA"
  await newUser({ username: taken })
  const free = await pickFreeUsername(taken)
  assert.notEqual(free.toLowerCase(), taken.toLowerCase())
  assert.ok(free.startsWith(`${taken}#`))
  assert.equal(await isUsernameTaken(free), false)
  const res = await call(null, "POST", "/auth/guest")
  assert.equal(res.status, 200)
  const [guest] = await db.select().from(users).where(eq(users.id, res.body.data.id))
  assert.ok(guest!.username.startsWith("游客 "))
})

await test("osu! 登录同步名字：占着这个名字的别的账号被让成「名字#编号」，登录的人保留 osu! 上的名字", async () => {
  const squatter = await newUser({ username: "Renamer", osuId: null })
  const owner = await newUser({ username: "OldOsuName" })
  await syncOsuUsername(owner.id, "renamer")
  assert.equal(await nameOf(owner.id), "renamer")
  assert.equal(await nameOf(squatter.id), `Renamer#${squatter.publicId}`)
  // 只是改了大小写：不能把自己当成占名的人
  await syncOsuUsername(owner.id, "RENAMER")
  assert.equal(await nameOf(owner.id), "RENAMER")

  const holder = await newUser({ username: "NewcomerName", osuId: null })
  await db.transaction((tx) => freeUsername("newcomername", null, tx))
  assert.equal(await nameOf(holder.id), `NewcomerName#${holder.publicId}`)
})

// ───────────── 拉黑 ─────────────

const ann = await newUser({ username: "SafeAnn" })
const ben = await newUser({ username: "SafeBen" })
const cat = await newUser({ username: "SafeCat" })
const adm = await newUser({ isAdmin: true, username: "SafeAdmin" })
const adm2 = await newUser({ isAdmin: true, username: "SafeAdmin2" })

// 拉黑之前的状态：互相关注，ben 发过言，也给 ann 发过私信；ann 先看一眼频道把已读游标放到最新
await call(ann.id, "POST", `/friends/${ben.publicId}/follow`)
await call(ben.id, "POST", `/friends/${ann.publicId}/follow`)
const beforeBlockMessage = await sayId(ben, "拉黑之前的发言")
assert.equal((await dm(ben, ann, "拉黑之前的私信")).status, 200)
assert.equal((await dm(ann, ben, "好的")).status, 200)
assert.equal((await dm(ben, ann, "还没读的私信")).status, 200)
await summaryOf(ann)

await test("拉黑：不能拉黑自己、管理员、不存在的人；幂等；互相取消关注", async () => {
  assert.equal((await call(null, "POST", `/blocks/${ben.publicId}`)).status, 401)
  assert.equal((await call(ann.id, "POST", `/blocks/${ann.publicId}`)).body.error.code, "self_block")
  const adminRes = await call(ann.id, "POST", `/blocks/${adm.publicId}`)
  assert.equal(adminRes.status, 403)
  assert.equal(adminRes.body.error.code, "cannot_block_admin")
  assert.equal((await call(ann.id, "POST", "/blocks/99999999")).status, 404)

  const res = await call(ann.id, "POST", `/blocks/${ben.publicId}`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.blocked, true)
  assert.equal((await call(ann.id, "POST", `/blocks/${ben.publicId}`)).status, 200, "再拉黑一次也成功")
  const rows = await db.select().from(userBlocks).where(eq(userBlocks.blockerId, ann.id))
  assert.equal(rows.length, 1)
  const follows = await db.select().from(userFollows)
  assert.ok(!follows.some((f) => [ann.id, ben.id].includes(f.followerId) && [ann.id, ben.id].includes(f.followeeId)))

  const list = await call(ann.id, "GET", "/blocks")
  assert.deepEqual(
    list.body.data.players.map((p: { publicId: number }) => p.publicId),
    [ben.publicId],
  )
  assert.ok(!JSON.stringify(list.body).includes(ben.id), "不暴露内部用户 id")
  assert.equal((await call(ben.id, "GET", "/blocks")).body.data.players.length, 0, "被拉黑的人看不到自己被拉黑")
})

await test("拉黑后：对方不能私聊和关注我，我也不能私聊和关注他；别人不受影响", async () => {
  const toMe = await dm(ben, ann, "还能发吗")
  assert.equal(toMe.status, 403)
  assert.equal(toMe.body.error.code, "blocked")
  const toHim = await dm(ann, ben, "我想回他")
  assert.equal(toHim.status, 403)
  assert.equal(toHim.body.error.code, "you_blocked")
  const followMe = await call(ben.id, "POST", `/friends/${ann.publicId}/follow`)
  assert.equal(followMe.status, 403)
  assert.equal(followMe.body.error.code, "blocked")
  const followHim = await call(ann.id, "POST", `/friends/${ben.publicId}/follow`)
  assert.equal(followHim.status, 403)
  assert.equal(followHim.body.error.code, "you_blocked")
  assert.equal((await dm(cat, ann, "我没被拉黑")).status, 200)
})

await test("拉黑后：频道历史对我隐藏他的发言（包括拉黑之前发的），别人照常看到；开包播报不藏", async () => {
  await sayId(cat, "猫的发言")
  const benNew = await sayId(ben, "拉黑之后的发言")
  const mine = await historyOf(ann)
  assert.ok(!mine.some((m) => m.sender.publicId === ben.publicId), "ann 看不到 ben 的发言")
  assert.ok(mine.some((m) => m.sender.publicId === cat.publicId))
  const others = await historyOf(cat)
  assert.ok(others.some((m) => m.id === beforeBlockMessage))
  assert.ok(others.some((m) => m.id === benNew))

  const mythic = await give(ben.id, "Mythic")
  await db.transaction((tx) => recordPullMessages(tx, ben.id, [{ userCardId: mythic.userCardId, rarity: "Mythic" }]))
  const pulls = await historyOf(ann, "pulls")
  assert.ok(pulls.some((m) => m.kind === "pull" && m.sender.publicId === ben.publicId), "播报是系统写的，不算他的发言")
})

await test("拉黑后：他 @ 我不提醒我，未读数也不计他的发言", async () => {
  await markAllRead(ann)
  await sayId(ben, "@SafeAnn 看这里")
  await sayId(ben, "ben 的普通发言")
  await sayId(cat, "猫的普通发言")
  await sayId(cat, "@SafeAnn 你好")
  const summary = await summaryOf(ann)
  assert.equal(summary.unread, 2, "只算猫的两条")
  assert.equal(summary.mentions, 1, "只有猫的 @ 提醒了我")
  const [fromBen] = await db.select().from(chatMessages).where(eq(chatMessages.body, "@SafeAnn 看这里"))
  assert.deepEqual(fromBen!.mentions, [])
  const [fromCat] = await db.select().from(chatMessages).where(eq(chatMessages.body, "@SafeAnn 你好"))
  assert.deepEqual(fromCat!.mentions, [ann.id])
})

await test("拉黑后：私聊未读不计他，会话和对话带「已拉黑」标记", async () => {
  const channels = await call(ann.id, "GET", "/chat/channels")
  assert.equal(channels.body.data.dmUnread, 1, "只剩猫发来的 1 条，拉黑前 ben 没读的不再算")
  const dms = await call(ann.id, "GET", "/chat/dms")
  const withBen = dms.body.data.conversations.find((c: { peer: { publicId: number } }) => c.peer.publicId === ben.publicId)
  assert.equal(withBen.blocked, true)
  assert.equal(withBen.unread, 0)
  const withCat = dms.body.data.conversations.find((c: { peer: { publicId: number } }) => c.peer.publicId === cat.publicId)
  assert.equal(withCat.blocked, false)
  const thread = await call(ann.id, "GET", `/chat/dms/${ben.publicId}/messages`)
  assert.equal(thread.body.data.blockedByMe, true)
  assert.ok(thread.body.data.messages.length >= 3, "拉黑之前的往来记录还在，自己的记录不删")
})

await test("玩家列表里能看到我拉黑了谁", async () => {
  const mine = await call(ann.id, "GET", `/players?q=SafeBen`)
  assert.equal(mine.body.data.players[0].blocked, true)
  const others = await call(cat.id, "GET", `/players?q=SafeBen`)
  assert.equal(others.body.data.players[0].blocked, false)
})

await test("WebSocket：拉黑了发言者的人收不到他的实时消息，别人收得到", async () => {
  const listen = async (who: Who) => {
    const events: ChatEvent[] = []
    const ws = await app.injectWS(
      "/chat/ws",
      { headers: { cookie: cookieOf(who.id) } },
      {
        onInit: (socket: { on(event: "message", fn: (raw: { toString(): string }) => void): void }) =>
          socket.on("message", (raw) => events.push(...framedEvents(JSON.parse(raw.toString())))),
      },
    )
    return { ws, events }
  }
  const until = async (events: ChatEvent[], type: string, id?: number) => {
    for (let i = 0; i < 100; i += 1) {
      if (events.some((e) => e.type === type && (id === undefined || (e.type === "message" && e.message.id === id)))) return
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`没等到 ${type}，收到：${JSON.stringify(events)}`)
  }
  const annSocket = await listen(ann)
  const catSocket = await listen(cat)
  await until(annSocket.events, "ready")
  await until(catSocket.events, "ready")

  const id = await sayId(ben, "实时：ben 发言")
  await until(catSocket.events, "message", id)
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.ok(!annSocket.events.some((e) => e.type === "message" && e.message.id === id), "ann 拉黑了 ben，不该收到")
  annSocket.ws.terminate()
  catSocket.ws.terminate()
})

await test("取消拉黑：发言重新可见，私聊和关注恢复，但不会自动恢复关注；取消是幂等的", async () => {
  assert.equal((await call(ann.id, "DELETE", `/blocks/${ben.publicId}`)).status, 200)
  assert.equal((await call(ann.id, "DELETE", `/blocks/${ben.publicId}`)).status, 200)
  assert.equal((await call(ann.id, "DELETE", "/blocks/99999999")).status, 404)
  const mine = await historyOf(ann)
  assert.ok(mine.some((m) => m.id === beforeBlockMessage))
  assert.equal((await dm(ben, ann, "重新说上话了")).status, 200)
  const relation = (await call(ann.id, "GET", `/players?q=SafeBen`)).body.data.players[0].relation
  assert.equal(relation.following, false)
  assert.equal(relation.followedBy, false)
  assert.equal((await call(ann.id, "POST", `/friends/${ben.publicId}/follow`)).status, 200)
})

await test(`拉黑名单上限 ${BLOCK_LIMIT}`, async () => {
  const heavy = await newUser({ username: "HeavyBlocker" })
  const ids = Array.from({ length: BLOCK_LIMIT }, (_, i) => `safety-block-target-${i}`)
  await db.insert(users).values(ids.map((id) => ({ id, username: id, email: `${id}@test.local` })))
  await db.insert(userBlocks).values(ids.map((id) => ({ blockerId: heavy.id, blockedId: id })))
  const res = await call(heavy.id, "POST", `/blocks/${cat.publicId}`)
  assert.equal(res.status, 400)
  assert.equal(res.body.error.code, "block_limit")
  const again = await call(heavy.id, "POST", `/blocks/${(await db.select().from(users).where(eq(users.id, ids[0]!)))[0]!.publicId}`)
  assert.equal(again.status, 200, "已经在名单里的再拉黑一次不算超限")
})

// ───────────── 举报 ─────────────

const rep = await newUser({ username: "SafeRep" })
const bad = await newUser({ username: "SafeBad" })
const bad2 = await newUser({ username: "SafeBad2" })
const eye = await newUser({ username: "SafeEye" })
const guest = await newUser({ username: "SafeGuest", osuId: null })

const reportsOf = (status: string) => call(adm.id, "GET", `/admin/chat/reports?status=${status}&pageSize=50`)
type ReportItem = {
  id: number
  kind: string
  status: string
  action: string | null
  reason: string
  targetNameAtReport: string
  targetReportCount: number
  messageDeleted: boolean
  messageId: number | null
  handledNote: string
  evidence: { id: number; body: string; reported: boolean; sender: { publicId: number } }[]
  reporter: { publicId: number }
  target: { publicId: number }
}

let targetMessage = 0
await test("举报频道消息：存下被举报的和前 3 后 2 条当证据；游客也能举报", async () => {
  await sayId(eye, "上文一")
  await sayId(eye, "上文二")
  await sayId(eye, "上文三")
  targetMessage = await sayId(bad, "被举报的发言")
  await sayId(eye, "下文一")
  await sayId(eye, "下文二")
  await sayId(eye, "下文三")

  assert.equal((await report(null, { kind: "channel", messageId: targetMessage, reason: "abuse" })).status, 401)
  const res = await report(rep, { kind: "channel", messageId: targetMessage, reason: "abuse", note: "  他骂人  " })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const [row] = await db.select().from(chatReports).where(eq(chatReports.id, res.body.data.id))
  assert.equal(row!.status, "open")
  assert.equal(row!.targetName, "SafeBad")
  assert.equal(row!.note, "他骂人")
  assert.deepEqual(
    row!.evidence.map((line) => line.body),
    ["上文一", "上文二", "上文三", "被举报的发言", "下文一", "下文二"],
  )
  assert.deepEqual(
    row!.evidence.map((line) => line.reported),
    [false, false, false, true, false, false],
  )
  assert.equal((await report(guest, { kind: "channel", messageId: targetMessage, reason: "spam" })).status, 200)
})

await test("举报被拒的情况：重复、自己的、不存在的、开包播报、说明缺失、理由不合法", async () => {
  const dup = await report(rep, { kind: "channel", messageId: targetMessage, reason: "abuse" })
  assert.equal(dup.status, 409)
  assert.equal(dup.body.error.code, "already_reported")
  assert.equal((await report(bad, { kind: "channel", messageId: targetMessage, reason: "abuse" })).body.error.code, "self_report")
  assert.equal((await report(rep, { kind: "channel", messageId: 99_999_999, reason: "abuse" })).status, 404)
  const [pull] = await db.select().from(chatMessages).where(eq(chatMessages.kind, "pull"))
  assert.equal((await report(rep, { kind: "channel", messageId: pull!.id, reason: "abuse" })).status, 404, "播报不是玩家发言")
  const other = await report(rep, { kind: "channel", messageId: targetMessage, reason: "other" })
  assert.equal(other.status, 400)
  assert.equal(other.body.error.code, "note_required")
  assert.equal((await report(rep, { kind: "channel", messageId: targetMessage, reason: "nonsense" })).status, 400)
  assert.equal((await report(rep, { kind: "channel", reason: "abuse" })).status, 400)
})

await test("举报私聊：只有对话双方能举报对方发的消息，别人当不存在；证据只含这段对话", async () => {
  const ids: number[] = []
  const send = async (from: Who, to: Who, body: string) => {
    const res = await dm(from, to, body)
    assert.equal(res.status, 200, JSON.stringify(res.body))
    ids.push(res.body.data.message.id)
  }
  await send(rep, bad2, "私聊一")
  await send(bad2, rep, "私聊二")
  await send(bad2, rep, "私聊三（被举报）")
  await send(rep, bad2, "私聊四")
  await send(bad2, rep, "私聊五")
  await dm(eye, rep, "别的对话，不该进证据")

  assert.equal((await report(eye, { kind: "dm", messageId: ids[2]!, reason: "abuse" })).status, 404, "第三人不能探别人的私聊")
  assert.equal((await report(rep, { kind: "dm", messageId: ids[0]!, reason: "abuse" })).body.error.code, "self_report")
  const res = await report(rep, { kind: "dm", messageId: ids[2]!, reason: "abuse", note: "私聊里骂我" })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const [row] = await db.select().from(chatReports).where(eq(chatReports.id, res.body.data.id))
  assert.equal(row!.kind, "dm")
  assert.equal(row!.targetName, "SafeBad2")
  assert.deepEqual(
    row!.evidence.map((line) => line.body),
    ["私聊一", "私聊二", "私聊三（被举报）", "私聊四", "私聊五"],
  )
  assert.equal(row!.evidence.filter((line) => line.reported).length, 1)
})

await test("举报玩家：上一条没处理前不能重复举报；自己、不存在的人不行", async () => {
  const res = await report(rep, { kind: "player", publicId: eye.publicId, reason: "impersonation", note: "冒充主播" })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal((await report(rep, { kind: "player", publicId: eye.publicId, reason: "spam" })).body.error.code, "already_reported")
  assert.equal((await report(rep, { kind: "player", publicId: rep.publicId, reason: "spam" })).body.error.code, "self_report")
  assert.equal((await report(rep, { kind: "player", publicId: 99_999_999, reason: "spam" })).status, 404)
})

await test("举报每人每天最多 20 次", async () => {
  const spammer = await newUser({ username: "SafeSpammer" })
  await db.insert(chatReports).values(
    Array.from({ length: REPORT_DAILY_LIMIT }, (_, i) => ({
      reporterId: spammer.id,
      kind: "channel",
      targetUserId: eye.id,
      messageId: 5_000_000 + i,
      reason: "spam",
      status: "dismissed",
    })),
  )
  const res = await report(spammer, { kind: "player", publicId: bad.publicId, reason: "spam" })
  assert.equal(res.status, 429)
  assert.equal(res.body.error.code, "report_limit")
})

await test("管理员接口：普通玩家不能看举报，也不能处理", async () => {
  assert.equal((await call(rep.id, "GET", "/admin/chat/reports")).status, 403)
  assert.equal((await call(rep.id, "POST", "/admin/chat/reports/1/dismiss")).status, 403)
  assert.equal((await call(rep.id, "POST", "/admin/chat/reports/1/resolve", { muteMinutes: 5 })).status, 403)
  assert.equal((await call(null, "GET", "/admin/chat/reports")).status, 401)
})

let channelReportId = 0
let dmReportId = 0
await test("管理员看举报列表：待处理先来的在前，带证据和被举报次数，不暴露内部用户 id", async () => {
  const res = await reportsOf("open")
  assert.equal(res.status, 200)
  const items = res.body.data.reports as ReportItem[]
  assert.equal(res.body.data.open, items.length)
  assert.ok(items.every((item, i) => i === 0 || items[i - 1]!.id < item.id), "待处理按先来后到排")
  const channelItem = items.find((item) => item.kind === "channel" && item.messageId === targetMessage && item.reporter.publicId === rep.publicId)!
  channelReportId = channelItem.id
  assert.equal(channelItem.reason, "abuse")
  assert.equal(channelItem.target.publicId, bad.publicId)
  assert.equal(channelItem.targetReportCount, 2)
  assert.equal(channelItem.evidence.length, 6)
  dmReportId = items.find((item) => item.kind === "dm")!.id
  assert.ok(!JSON.stringify(res.body).includes("safety-test-"), "列表里不能出现内部用户 id")
})

await test("管理员展开举报上下文：超出证据范围、私聊只含这两人、只有管理员能看、玩家举报没有消息可展开", async () => {
  for (const text of ["私聊六", "私聊七", "私聊八"]) assert.equal((await dm(bad2, rep, text)).status, 200)
  assert.equal((await dm(rep, bad2, "私聊九")).status, 200)

  assert.equal((await call(rep.id, "GET", `/admin/chat/reports/${dmReportId}/context`)).status, 403)
  assert.equal((await call(null, "GET", `/admin/chat/reports/${dmReportId}/context`)).status, 401)
  assert.equal((await call(adm.id, "GET", "/admin/chat/reports/99999999/context")).status, 404)

  const res = await call(adm.id, "GET", `/admin/chat/reports/${dmReportId}/context?before=10&after=10`)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const lines = res.body.data.lines as { body: string; reported: boolean; deleted: boolean }[]
  assert.equal(res.body.data.kind, "dm")
  assert.deepEqual(
    lines.map((line) => line.body),
    ["私聊一", "私聊二", "私聊三（被举报）", "私聊四", "私聊五", "私聊六", "私聊七", "私聊八", "私聊九"],
    "比举报时存的证据多，但仍只是这两人之间的对话",
  )
  assert.equal(lines.filter((line) => line.reported).length, 1)
  const narrow = await call(adm.id, "GET", `/admin/chat/reports/${dmReportId}/context?before=0&after=1`)
  assert.deepEqual(
    (narrow.body.data.lines as { body: string }[]).map((line) => line.body),
    ["私聊三（被举报）", "私聊四"],
  )
  assert.equal((await call(adm.id, "GET", `/admin/chat/reports/${dmReportId}/context?before=500`)).status, 400)

  const playerReport = ((await reportsOf("open")).body.data.reports as ReportItem[]).find((r) => r.kind === "player")!
  const none = await call(adm.id, "GET", `/admin/chat/reports/${playerReport.id}/context`)
  assert.equal(none.status, 400)
  assert.equal(none.body.error.code, "no_context")
})

const mailsOf = async (userId: string) =>
  (await db.select().from(mails).where(eq(mails.userId, userId))).map((m) => ({ title: m.title, body: m.body }))

await test("处理举报：必须选一项动作；私聊举报不能删消息；对管理员的举报禁言会被拒，且什么都不改", async () => {
  const none = await call(adm.id, "POST", `/admin/chat/reports/${channelReportId}/resolve`, {})
  assert.equal(none.status, 400)
  assert.equal(none.body.error.code, "no_action")
  const dmDelete = await call(adm.id, "POST", `/admin/chat/reports/${dmReportId}/resolve`, { deleteMessage: true })
  assert.equal(dmDelete.status, 400)
  assert.equal(dmDelete.body.error.code, "cannot_delete")

  const adminMessage = await sayId(adm2, "管理员的发言")
  const adminReport = await report(rep, { kind: "channel", messageId: adminMessage, reason: "spam" })
  assert.equal(adminReport.status, 200)
  const refused = await call(adm.id, "POST", `/admin/chat/reports/${adminReport.body.data.id}/resolve`, {
    deleteMessage: true,
    muteMinutes: 10,
  })
  assert.equal(refused.status, 403)
  assert.ok((await historyOf(cat)).some((m) => m.id === adminMessage), "禁言失败时消息不能被删")
  const [still] = await db.select().from(chatReports).where(eq(chatReports.id, adminReport.body.data.id))
  assert.equal(still!.status, "open")
  const deleteOnly = await call(adm.id, "POST", `/admin/chat/reports/${adminReport.body.data.id}/resolve`, { deleteMessage: true })
  assert.equal(deleteOnly.status, 200)
  assert.ok(!(await historyOf(cat)).some((m) => m.id === adminMessage))
})

await test("处理举报：删消息并禁言；同一条消息上其他人的举报一并处理；证据在消息删掉后仍在", async () => {
  const res = await call(adm.id, "POST", `/admin/chat/reports/${channelReportId}/resolve`, {
    deleteMessage: true,
    muteMinutes: 30,
    note: "辱骂",
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.data.handled, 2, "rep 和游客对同一条消息的两份举报")
  assert.equal(res.body.data.action, "mute:30,delete")
  assert.ok(!(await historyOf(cat)).some((m) => m.id === targetMessage))
  const muted = await say(bad, "我还能说话吗")
  assert.equal(muted.status, 403)
  assert.equal(muted.body.error.code, "muted")

  const done = (await reportsOf("actioned")).body.data.reports as ReportItem[]
  const mine = done.find((item) => item.id === channelReportId)!
  assert.equal(mine.status, "actioned")
  assert.equal(mine.handledNote, "辱骂")
  assert.equal(mine.messageDeleted, true)
  assert.ok(mine.evidence.some((line) => line.reported && line.body === "被举报的发言"), "证据是举报当时存下的")

  const ctx = await call(adm.id, "GET", `/admin/chat/reports/${channelReportId}/context?before=2&after=2`)
  const reportedLine = (ctx.body.data.lines as { reported: boolean; deleted: boolean; body: string }[]).find((l) => l.reported)!
  assert.equal(reportedLine.body, "被举报的发言", "消息被删后管理员仍能看到原文")
  assert.equal(reportedLine.deleted, true)

  // 通知：举报人（rep 和游客）收到结果，被举报人收到原因，不知道是谁举报的
  for (const who of [rep, guest]) {
    assert.ok((await mailsOf(who.id)).some((m) => m.title === "举报结果：已处理" && m.body.includes("SafeBad")))
  }
  const toBad = (await mailsOf(bad.id)).find((m) => m.title === "聊天处理通知")!
  assert.ok(toBad.body.includes("已被删除") && toBad.body.includes("禁言 30 分钟") && toBad.body.includes("辱骂或骚扰"))
  assert.ok(!toBad.body.includes("SafeRep") && !toBad.body.includes("SafeGuest"), "不透露举报人")

  const again = await call(adm.id, "POST", `/admin/chat/reports/${channelReportId}/resolve`, { muteMinutes: 5 })
  assert.equal(again.status, 409)
  assert.equal(again.body.error.code, "already_handled")
  assert.equal((await call(adm.id, "POST", "/admin/chat/reports/99999999/dismiss")).status, 404)
})

await test("处理私聊举报：只能禁言；管理员看到的只有证据，看不到对话之外的私聊", async () => {
  const res = await call(adm.id, "POST", `/admin/chat/reports/${dmReportId}/resolve`, { muteMinutes: 5, muteReason: "私聊骚扰" })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const blocked = await dm(bad2, rep, "再发一条")
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.error.code, "muted")
  const item = ((await reportsOf("actioned")).body.data.reports as ReportItem[]).find((r) => r.id === dmReportId)!
  assert.ok(item.evidence.every((line) => !line.body.includes("别的对话")))
  // 管理员没有读私聊的接口
  assert.equal((await call(adm.id, "GET", `/chat/dms/${rep.publicId}/messages`)).body.data.messages.length, 0)
})

await test("驳回举报：消息不动；同一条消息上其他人的举报一并驳回；玩家举报驳回后可以再举报", async () => {
  const message = await sayId(eye, "有人觉得这条不好")
  const first = await report(rep, { kind: "channel", messageId: message, reason: "inappropriate" })
  const second = await report(cat, { kind: "channel", messageId: message, reason: "inappropriate" })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  const dismissed = await call(adm.id, "POST", `/admin/chat/reports/${first.body.data.id}/dismiss`, { note: "没问题" })
  assert.equal(dismissed.status, 200)
  assert.equal(dismissed.body.data.handled, 2)
  assert.ok((await historyOf(cat)).some((m) => m.id === message), "驳回不删消息")
  const rows = await db.select().from(chatReports).where(and(eq(chatReports.kind, "channel"), eq(chatReports.messageId, message)))
  assert.ok(rows.every((row) => row.status === "dismissed" && row.action === "dismiss"))
  for (const who of [cat, rep]) {
    assert.ok((await mailsOf(who.id)).some((m) => m.title === "举报结果：暂未发现违规"), "举报人收到驳回通知")
  }
  assert.ok(!(await mailsOf(eye.id)).some((m) => m.title.startsWith("举报结果") || m.title === "聊天处理通知"), "被驳回时不打扰被举报的人")
  assert.equal((await call(adm.id, "POST", `/admin/chat/reports/${first.body.data.id}/dismiss`)).body.error.code, "already_handled")

  const playerReport = ((await reportsOf("open")).body.data.reports as ReportItem[]).find((r) => r.kind === "player")!
  assert.equal(playerReport.targetNameAtReport, "SafeEye")
  assert.equal((await call(adm.id, "POST", `/admin/chat/reports/${playerReport.id}/dismiss`)).status, 200)
  assert.equal((await report(rep, { kind: "player", publicId: eye.publicId, reason: "impersonation", note: "又发现了" })).status, 200)
})

console.log(`\n${passed} 项通过`)
await cleanup()
