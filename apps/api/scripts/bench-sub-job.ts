/**
 * 子职业切换压测：在真 PostgreSQL 上现建临时库（跑完删掉，不碰开发库），每个用户 60 张卡，
 * 其中 1 张战士卡已解锁两个子职业，虚拟用户不停地来回切换，不留思考时间（最坏情况）。分两种：
 *   1. 只发 POST /users/:id/cards/:id/sub-job（切换后前端就地更新，现在的实际行为）
 *   2. 旧前端的一次点击：POST + refreshAll 会重新拉的 GET（卡列表、by-uuid ×2、芯片、芯片市场、洗技能），留着做对照
 *
 *   pnpm --filter @choke/api exec tsx scripts/bench-sub-job.ts [--users 100] [--seconds 6]
 *
 * 不叫 test-*.ts，不会被 pnpm test 自动跑到。连接串取 .env 的 DATABASE_URL 或 TEST_DATABASE_URL。
 * 请求走 app.inject（进程内，不含网络开销），客户端和服务端同在一个进程里，数字偏保守。
 * 数据库连接池大小跟随 DB_POOL_MAX（默认 10）。
 */
import fs from "node:fs"
import path from "node:path"
import { performance } from "node:perf_hooks"

const args = process.argv.slice(2)
const numArg = (name: string, fallback: number) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? Math.floor(Number(args[at + 1])) : fallback
}
const USERS = numArg("users", 100)
const SECONDS = numArg("seconds", 6)
const CARDS_PER_USER = 60

const envFile = path.resolve(import.meta.dirname, "../../../.env")
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)
const adminUrl = process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim()
if (!adminUrl) {
  console.error("缺少 DATABASE_URL（.env）或 TEST_DATABASE_URL，没法连真 PostgreSQL。")
  process.exit(1)
}
process.env.TEST_DATABASE_URL = adminUrl

// 压测要测的是切换本身的吞吐，把限流放到最大
process.env.SUB_JOB_SWITCH_LIMIT = "1000000000"

const { setupTestDb } = await import("./test-db")
const dropTestDb = await setupTestDb("bench-sub-job")

const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { sql: pg } = await import("../src/db/client")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { progressionRoutes } = await import("../src/routes/progression")
const { cardRoutes } = await import("../src/routes/cards")
const { modChipRoutes } = await import("../src/routes/mod-chips")

if (!pg) throw new Error("压测必须跑在真 PostgreSQL 上")
const sql = pg

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(progressionRoutes)
await app.register(cardRoutes)
await app.register(modChipRoutes)
await app.ready()

const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)}ms`
const uid = (g: number) => `bench-${g}`

console.log(`造数据：${USERS} 个用户，每人 ${CARDS_PER_USER} 张卡……`)
await sql.unsafe(`
  insert into users (id, username, email, osu_id, tutorial_done, player_level, coins)
  select 'bench-' || g, 'BenchUser' || g, 'bench-' || g || '@test.local', 9000000 + g, true, 50, 100000
  from generate_series(1, ${USERS}) g`)
await sql.unsafe(`
  insert into cards (id, name, rarity, job, no, total, card_type)
  select 'bench-card-' || g, '压测卡' || g, 'L', 'warrior', g, ${CARDS_PER_USER}, 'pool'
  from generate_series(1, ${CARDS_PER_USER}) g`)
await sql.unsafe(`
  insert into user_cards (user_id, card_id, serial, sub_job, unlocked_sub_jobs)
  select 'bench-' || u, 'bench-card-' || c, u, 'berserker', '["berserker","paladin"]'::jsonb
  from generate_series(1, ${USERS}) u, generate_series(1, ${CARDS_PER_USER}) c`)
await sql.unsafe("analyze")

const rows = await sql.unsafe<{ id: number; user_id: string; uuid: string }[]>(
  `select distinct on (user_id) id, user_id, uuid from user_cards order by user_id, id`,
)
const target = new Map(rows.map((r) => [r.user_id, { id: r.id, uuid: r.uuid }]))

interface Result {
  clicks: number
  requests: number
  errors: number
  cps: number
  p50: number
  p95: number
  p99: number
  max: number
  sample?: string
}

async function run(concurrency: number, full: boolean): Promise<Result> {
  const latencies: number[] = []
  let requests = 0
  let errors = 0
  let sample: string | undefined
  const started = performance.now()
  const end = started + SECONDS * 1000

  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
      const user = uid(1 + (i % USERS))
      const card = target.get(user)!
      const headers = { cookie: `${COOKIE_NAME}=${makeSession(user)}` }
      const call = async (method: "GET" | "POST", url: string, payload?: unknown) => {
        const res = await app.inject({ method, url, headers, payload: payload as never })
        requests += 1
        if (res.statusCode >= 400) {
          errors += 1
          sample ??= `${method} ${url.split("?")[0]} -> ${res.statusCode} ${res.body.slice(0, 100)}`
        }
      }
      let flip = false
      while (performance.now() < end) {
        const t = performance.now()
        flip = !flip
        await call("POST", `/users/${user}/cards/${card.id}/sub-job`, { subJob: flip ? "paladin" : "berserker" })
        if (full) {
          // 前端是并行发出这些请求的，点击的耗时取最慢的那个
          await Promise.all([
            call("GET", `/users/${user}/cards?sort=recent&limit=60&offset=0`),
            call("GET", `/cards/by-uuid/${card.uuid}`),
            call("GET", `/cards/by-uuid/${card.uuid}`),
            call("GET", `/users/${user}/mod-chips`),
            call("GET", `/mod-chips/listings`),
            call("GET", `/users/${user}/cards/${card.id}/reroll-skill`),
          ])
        }
        latencies.push(performance.now() - t)
      }
    }),
  )

  const elapsed = (performance.now() - started) / 1000
  latencies.sort((a, b) => a - b)
  const at = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))] ?? 0
  return {
    clicks: latencies.length,
    requests,
    errors,
    cps: latencies.length / elapsed,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: latencies[latencies.length - 1] ?? 0,
    sample,
  }
}

const show = (label: string, r: Result) =>
  console.log(
    `  ${label.padEnd(24)} ${r.cps.toFixed(0).padStart(6)} 次点击/秒 ${(r.requests / SECONDS).toFixed(0).padStart(6)} 请求/秒   ` +
      `p50 ${ms(r.p50).padStart(7)}  p95 ${ms(r.p95).padStart(7)}  p99 ${ms(r.p99).padStart(7)}  max ${ms(r.max).padStart(7)}` +
      (r.errors ? `   错误 ${r.errors}（${r.sample}）` : ""),
  )

try {
  console.log(`连接池 ${process.env.DB_POOL_MAX || 10} 条，每档 ${SECONDS} 秒，虚拟用户不停点击（无思考时间）\n`)
  for (const users of [1, 10, USERS]) {
    console.log(`${users} 个用户同时狂点：`)
    show("现在：只发切换 POST", await run(users, false))
    show("旧前端：POST+6 个 GET", await run(users, true))
    console.log()
  }
} finally {
  await app.close().catch(() => {})
  await dropTestDb()
}
