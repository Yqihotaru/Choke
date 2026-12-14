/**
 * 聊天系统压测：在真 PostgreSQL 上现建一个临时库（跑完整库删掉，不碰开发库），灌入大量用户、
 * 历史消息、私聊、已读游标和拉黑，再测：
 *   1. 角标轮询 GET /chat/channels（每个开着扁平界面的玩家每分钟一次，最热的接口）
 *   2. 玩家列表、频道历史、发言
 *   3. WebSocket：连接内存、心跳、一条消息推给全部连接要多久、连着很多人时发言的吞吐
 *   4. 开包写 #pulls 播报多花多少时间
 *
 *   pnpm --filter @choke/api exec tsx scripts/bench-chat.ts [--users 2000] [--messages 200000] [--seconds 8] [--sockets 1000]
 *
 * 不叫 test-*.ts，不会被 pnpm test 自动跑到。连接串取 .env 的 DATABASE_URL 或 TEST_DATABASE_URL。
 * 请求走 app.inject（进程内，不含网络开销），客户端和服务端同在一个进程里，数字偏保守。
 * 数据库连接池大小跟随 DB_POOL_MAX（默认 10）。
 */
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { performance } from "node:perf_hooks"

const args = process.argv.slice(2)
const numArg = (name: string, fallback: number) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? Math.floor(Number(args[at + 1])) : fallback
}
const USERS = numArg("users", 2000)
const MESSAGES = numArg("messages", 200_000)
const PULLS = Math.floor(MESSAGES / 20)
const DMS = Math.floor(MESSAGES / 4)
const HEAVY_DMS = numArg("heavy-dms", 50_000)
const SECONDS = numArg("seconds", 8)
const SOCKETS = Math.min(numArg("sockets", 1000), USERS)

const envFile = path.resolve(import.meta.dirname, "../../../.env")
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)
const adminUrl = process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim()
if (!adminUrl) {
  console.error("缺少 DATABASE_URL（.env）或 TEST_DATABASE_URL，没法连真 PostgreSQL。")
  process.exit(1)
}
process.env.TEST_DATABASE_URL = adminUrl

const { setupTestDb } = await import("./test-db")
const dropTestDb = await setupTestDb("bench")

const { sql: dsql } = await import("drizzle-orm")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { default: websocket } = await import("@fastify/websocket")
const { db, sql: pg } = await import("../src/db/client")
const { cards } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { grantCard } = await import("../src/gacha/open")
const { chatRoutes } = await import("../src/routes/chat")
const { socialRoutes } = await import("../src/routes/social")
const { resetSendLimits } = await import("../src/chat/service")
const { recordPullMessages } = await import("../src/chat/pull-feed")
const { chatHub, PUSH_BATCH_MS } = await import("../src/chat/hub")

if (!pg) throw new Error("压测必须跑在真 PostgreSQL 上")
const sql = pg

interface WsClient {
  on(event: string, cb: (...a: unknown[]) => void): void
  send(data: string): void
  close(): void
}
type WsCtor = new (url: string, opts?: { headers?: Record<string, string> }) => WsClient
const requireFromWs = createRequire(createRequire(import.meta.url).resolve("@fastify/websocket"))
const WS = requireFromWs("ws") as WsCtor

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(websocket)
await app.register(socialRoutes)
await app.register(chatRoutes)
await app.listen({ port: 0, host: "127.0.0.1" })
const address = app.server.address()
const port = typeof address === "object" && address ? address.port : 0

const cleanup = async () => {
  chatHub.closeAll()
  await app.close().catch(() => {})
  await dropTestDb()
}

// ───────────── 工具 ─────────────

const uid = (g: number) => `bench-${g}`
const cookies = Array.from({ length: USERS + 1 }, (_, g) => (g === 0 ? "" : `${COOKIE_NAME}=${makeSession(uid(g))}`))
const pick = (from = 1, to = USERS) => from + Math.floor(Math.random() * (to - from + 1))
const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)}ms`

interface LoadResult {
  count: number
  errors: number
  rps: number
  p50: number
  p95: number
  p99: number
  max: number
  sampleError?: string
}

async function closedLoop(concurrency: number, seconds: number, fn: (n: number) => Promise<{ status: number; body?: string }>): Promise<LoadResult> {
  const latencies: number[] = []
  let errors = 0
  let counter = 0
  let sampleError: string | undefined
  const started = performance.now()
  const end = started + seconds * 1000
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (performance.now() < end) {
        const t = performance.now()
        const res = await fn(counter++)
        latencies.push(performance.now() - t)
        if (res.status >= 400) {
          errors += 1
          sampleError ??= `${res.status} ${res.body?.slice(0, 120) ?? ""}`
        }
      }
    }),
  )
  const elapsed = (performance.now() - started) / 1000
  latencies.sort((a, b) => a - b)
  const at = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))] ?? 0
  return {
    count: latencies.length,
    errors,
    rps: latencies.length / elapsed,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: latencies[latencies.length - 1] ?? 0,
    sampleError,
  }
}

const show = (label: string, r: LoadResult) =>
  console.log(
    `  ${label.padEnd(34)} ${r.rps.toFixed(0).padStart(6)} 次/秒   p50 ${ms(r.p50).padStart(7)}  p95 ${ms(r.p95).padStart(7)}  p99 ${ms(r.p99).padStart(7)}  max ${ms(r.max).padStart(7)}` +
    (r.errors ? `   错误 ${r.errors}（${r.sampleError}）` : ""),
  )

const get = async (g: number, url: string) => {
  const res = await app.inject({ method: "GET", url, headers: { cookie: cookies[g]! } })
  return { status: res.statusCode, body: res.body }
}
const post = async (g: number, url: string, payload: unknown) => {
  const res = await app.inject({ method: "POST", url, payload: payload as never, headers: { cookie: cookies[g]! } })
  return { status: res.statusCode, body: res.body }
}

// ───────────── 灌数据 ─────────────

console.log(`造数据：${USERS} 个用户、频道消息 ${MESSAGES} + 抽卡播报 ${PULLS}、私聊 ${DMS}……`)
const seedStart = performance.now()
await sql.unsafe(`
  insert into users (id, username, email, osu_id, tutorial_done, player_level, last_seen_at)
  select 'bench-' || g, 'BenchUser' || g, 'bench-' || g || '@test.local', 9000000 + g, true, 1 + (g % 100),
         now() - (random() * interval '10 minutes')
  from generate_series(1, ${USERS}) g`)
await sql.unsafe(`
  insert into chat_messages (channel, sender_id, kind, body, mentions, created_at)
  select 'general', 'bench-' || (1 + (g::bigint * 7919) % ${USERS}), 'text', '压测消息 ' || g,
         case when g % 50 = 0 then jsonb_build_array('bench-' || (1 + (g::bigint * 13) % ${USERS})) else '[]'::jsonb end,
         now() - ((${MESSAGES} - g) * interval '1 second')
  from generate_series(1, ${MESSAGES}) g`)
await sql.unsafe(`
  insert into chat_messages (channel, sender_id, kind, body, card, created_at)
  select 'pulls', 'bench-' || (1 + (g::bigint * 104729) % ${USERS}), 'pull', '',
         '{"uuid":"00000000-0000-4000-8000-000000000000","cardId":"x","name":"压测卡","rarity":"Mythic","job":"warrior","serial":1,"level":1,"constellation":0,"foil":false,"foilEffect":null,"bp":null,"skillRefs":[],"art":null}'::jsonb,
         now() - ((${PULLS} - g) * interval '30 seconds')
  from generate_series(1, ${PULLS}) g`)
await sql.unsafe(`
  insert into direct_messages (sender_id, recipient_id, body, created_at)
  select 'bench-' || (1 + (g::bigint * 7919) % ${USERS}), 'bench-' || (1 + (g::bigint * 104729 + 13) % ${USERS}), '私聊 ' || g,
         now() - ((${DMS} - g) * interval '5 seconds')
  from generate_series(1, ${DMS}) g`)
// 已读游标：七成玩家几乎读到最新，两成落后 1%，一成（隔了很久才回来的）落后 25%
await sql.unsafe(`
  insert into chat_read_cursors (user_id, scope, last_read_id)
  select 'bench-' || g, 'channel:' || c.channel,
         greatest(0, c.last - case when g % 10 < 7 then (g % 20) when g % 10 < 9 then (c.cnt * 0.01)::int else (c.cnt * 0.25)::int end)
  from generate_series(1, ${USERS}) g
  cross join (select channel, max(id) as last, count(*) as cnt from chat_messages group by channel) c`)
// 重度私聊玩家（bench-1）：收到 HEAVY_DMS 条私聊，来自 300 个人，几乎全读过，只有十几个对话还各有 1 条没读
await sql.unsafe(`
  insert into direct_messages (sender_id, recipient_id, body, created_at)
  select 'bench-' || (2 + g % 300), 'bench-1', '积压私聊 ' || g, now() - ((${HEAVY_DMS} - g) * interval '2 seconds')
  from generate_series(1, ${HEAVY_DMS}) g`)
await sql.unsafe(`
  insert into chat_read_cursors (user_id, scope, last_read_id)
  select 'bench-1', 'dm:' || sender_id, max(id) - case when (substr(sender_id, 7)::int) % 20 = 0 then 1 else 0 end
  from direct_messages where recipient_id = 'bench-1' and sender_id like 'bench-%'
  group by sender_id
  on conflict (user_id, scope) do update set last_read_id = excluded.last_read_id`)
// 和迁移 0041 的回填、发私聊时建游标一样：每个收件人对每个发件人都有一行游标（没读过的是 0）
await sql.unsafe(`
  insert into chat_read_cursors (user_id, scope, last_read_id)
  select recipient_id, 'dm:' || sender_id, 0 from direct_messages group by recipient_id, sender_id
  on conflict do nothing`)
// 每二十个人里有一个拉黑了五个人
await sql.unsafe(`
  insert into user_blocks (blocker_id, blocked_id)
  select 'bench-' || g, 'bench-' || (1 + (g * 31 + k * 17) % ${USERS})
  from generate_series(1, ${USERS}, 20) g, generate_series(1, 5) k
  where 'bench-' || g <> 'bench-' || (1 + (g * 31 + k * 17) % ${USERS})
  on conflict do nothing`)
await sql.unsafe("analyze")
console.log(`  用时 ${((performance.now() - seedStart) / 1000).toFixed(1)} 秒；连接池 ${process.env.DB_POOL_MAX || 10} 条\n`)

const farUser = () => {
  // g % 10 == 9 的是落后最多的那档
  const slot = pick(0, Math.floor((USERS - 9) / 10))
  return Math.min(USERS, slot * 10 + 9)
}

// ───────────── 1. 角标轮询 ─────────────

console.log("【1】GET /chat/channels（导航角标，每个在线玩家每分钟一次）")
show("单个请求（并发 1）", await closedLoop(1, SECONDS / 2, () => get(pick(), "/chat/channels")))
const polling: Record<number, LoadResult> = {}
for (const c of [10, 50, 200]) {
  polling[c] = await closedLoop(c, SECONDS, () => get(pick(), "/chat/channels"))
  show(`并发 ${c}（全体玩家）`, polling[c])
}
show("并发 50（只有落后最多的一档）", await closedLoop(50, SECONDS, () => get(farUser(), "/chat/channels")))
show(`并发 50（私聊重度玩家，${HEAVY_DMS} 条）`, await closedLoop(50, SECONDS, () => get(1, "/chat/channels")))
const best = Math.max(...Object.values(polling).map((r) => r.rps))
console.log(`  → 吞吐上限约 ${best.toFixed(0)} 次/秒，按每人每分钟一次折算，大约能撑 ${Math.floor(best * 60)} 个同时在线玩家（只算这一个接口，且占满数据库）\n`)

// ───────────── 2. 其他读写接口 ─────────────

console.log("【2】其他接口（并发 20）")
show("频道历史 GET .../general/messages", await closedLoop(20, SECONDS / 2, () => get(pick(), "/chat/channels/general/messages")))
show("在线玩家 GET /players?scope=online", await closedLoop(20, SECONDS / 2, () => get(pick(), "/players?scope=online&sort=level&pageSize=50")))
show("所有玩家 GET /players?scope=all", await closedLoop(20, SECONDS / 2, () => get(pick(), "/players?scope=all&sort=level&pageSize=50")))
show(
  "发言 POST .../general/messages",
  await closedLoop(20, SECONDS / 2, (n) => {
    resetSendLimits()
    return post(1 + (n % USERS), "/chat/channels/general/messages", { body: `压测发言 ${n}` })
  }),
)
console.log()

// ───────────── 3. WebSocket ─────────────

console.log(`【3】WebSocket（${SOCKETS} 个连接，每人一个）`)
const counts: Record<string, number> = {}
let frames = 0
let waiter: { type: string; target: number; done: () => void } | null = null
function track(type: string) {
  counts[type] = (counts[type] ?? 0) + 1
  if (waiter && waiter.type === type && counts[type]! >= waiter.target) {
    const w = waiter
    waiter = null
    w.done()
  }
}
const waitFor = (type: string, target: number, timeoutMs = 30_000) =>
  new Promise<void>((resolve, reject) => {
    if ((counts[type] ?? 0) >= target) return resolve()
    const timer = setTimeout(() => {
      waiter = null
      reject(new Error(`等 ${type} 超时：${counts[type] ?? 0}/${target}`))
    }, timeoutMs)
    waiter = {
      type,
      target,
      done: () => {
        clearTimeout(timer)
        resolve()
      },
    }
  })

const rssBefore = process.memoryUsage().rss
const sockets: WsClient[] = []
const connectStart = performance.now()
for (let g = 1; g <= SOCKETS; g += 100) {
  for (let i = 0; i < Math.min(100, SOCKETS - g + 1); i += 1) {
    const ws = new WS(`ws://127.0.0.1:${port}/chat/ws`, { headers: { cookie: cookies[g + i]! } })
    ws.on("message", (raw) => {
      try {
        const frame = JSON.parse(String(raw)) as { type: string; events?: { type: string }[] }
        // 合并推送的一帧里有多个事件，按事件数计
        for (const event of frame.type === "batch" ? (frame.events ?? []) : [frame]) track(event.type)
        frames += 1
      } catch {
        track("bad")
      }
    })
    ws.on("error", () => track("error"))
    sockets.push(ws)
  }
  await waitFor("ready", Math.min(g + 99, SOCKETS))
}
console.log(
  `  连接 ${SOCKETS} 个用时 ${((performance.now() - connectStart) / 1000).toFixed(1)} 秒，服务端登记 ${chatHub.connectedUsers()} 人；` +
    `进程内存增加 ${((process.memoryUsage().rss - rssBefore) / 1024 / 1024).toFixed(0)}MB（含客户端一侧，上限估计）`,
)

counts.pong = 0
const pingStart = performance.now()
for (const ws of sockets) ws.send(JSON.stringify({ type: "ping" }))
await waitFor("pong", SOCKETS)
console.log(`  ${SOCKETS} 个连接同时心跳（首轮都要写库）：${ms(performance.now() - pingStart)} 全部收到回复`)

const fanout: number[] = []
{
  // 广播的同步部分会占住主线程，期间其他玩家的请求都在排队。量两个数：安静时发 1 条，和一口气来 20 条
  const sample = { type: "message", message: { id: 0, channel: "general", kind: "text", sender: { publicId: 1, username: "BenchUser1", osuId: null }, body: "x".repeat(80), card: null, mentions: [], createdAt: new Date().toISOString() } }
  const timeBurst = async (count: number) => {
    const times: number[] = []
    for (let i = 0; i < 5; i += 1) {
      await new Promise((r) => setTimeout(r, PUSH_BATCH_MS + 60))
      const t = performance.now()
      for (let k = 0; k < count; k += 1) chatHub.broadcast(sample as never)
      chatHub.flush()
      times.push(performance.now() - t)
    }
    times.sort((x, y) => x - y)
    return times[2]!
  }
  const one = await timeBurst(1)
  const twenty = await timeBurst(20)
  console.log(`  推给 ${SOCKETS} 个连接占用主线程：1 条 ${ms(one)}；一口气 20 条（合成一帧）${ms(twenty)}，逐条推要 ${ms(one * 20)}`)
  await new Promise((r) => setTimeout(r, 300))
}
// 拉黑了发言者的人不会收到推送，期望数里要减掉
const [{ n: blockers }] = (await sql`
  select count(*)::int as n from user_blocks
  where blocked_id = ${uid(USERS)} and blocker_id in (select 'bench-' || g from generate_series(1, ${SOCKETS}) g)`) as unknown as [{ n: number }]
const expected = SOCKETS - blockers
for (let round = 0; round < 5; round += 1) {
  counts.message = 0
  resetSendLimits()
  const t = performance.now()
  const res = await post(USERS, "/chat/channels/general/messages", { body: `推送测试 ${round}` })
  if (res.status !== 200) throw new Error(`发言失败 ${res.status} ${res.body}`)
  await waitFor("message", expected)
  fanout.push(performance.now() - t)
}
fanout.sort((a, b) => a - b)
console.log(`  一条发言推给 ${SOCKETS} 个连接（含写库）：中位 ${ms(fanout[2]!)}，最慢 ${ms(fanout[4]!)}`)

counts.message = 0
frames = 0
const sendLoad = await closedLoop(20, SECONDS / 2, (n) => {
  resetSendLimits()
  return post(1 + (n % USERS), "/chat/channels/general/messages", { body: `连着人发言 ${n}` })
})
show(`连着 ${SOCKETS} 人时发言（并发 20）`, sendLoad)
console.log(`  → 这段时间每秒推出约 ${((counts.message ?? 0) / (SECONDS / 2)).toFixed(0)} 条推送，实际发出 ${(frames / (SECONDS / 2)).toFixed(0)} 帧`)

for (const ws of sockets) ws.close()
await new Promise((r) => setTimeout(r, 500))
console.log()

// ───────────── 4. 开包写播报 ─────────────

console.log("【4】开包写 #pulls 播报（只有抽到 Mythic 及以上才会触发）")
await db.insert(cards).values({ id: "bench-mythic", name: "压测神话卡", rarity: "Mythic", job: "warrior", no: 1, total: 1, cardType: "pool" })
const granted: number[] = []
for (let i = 0; i < 60; i += 1) {
  const g = await db.transaction((tx) => grantCard(tx, { userId: uid(1), cardId: "bench-mythic", foil: false }))
  granted.push(g.userCardId)
}
const meanTx = async (work: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0], i: number) => Promise<unknown>) => {
  const times: number[] = []
  for (let i = 0; i < granted.length; i += 1) {
    const t = performance.now()
    await db.transaction(async (tx) => {
      await tx.execute(dsql`select 1`)
      await work(tx, i)
    })
    times.push(performance.now() - t)
  }
  return times.reduce((a, b) => a + b, 0) / times.length
}
const base = await meanTx(async () => {})
const withFeed = await meanTx((tx, i) => recordPullMessages(tx, uid(1), [{ userCardId: granted[i]!, rarity: "Mythic" }]))
console.log(`  一个空事务 ${ms(base)}，带一条播报的事务 ${ms(withFeed)}，播报多花约 ${ms(withFeed - base)}`)

await cleanup()
console.log("\n压测完成，临时库已删除。")
process.exit(0)
