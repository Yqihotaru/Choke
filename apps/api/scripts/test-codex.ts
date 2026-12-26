/**
 * 图鉴对照测试：临时库随机样本逐行对比旧查询。手动压测只用临时 PGlite：
 * pnpm --filter @choke/api exec tsx scripts/test-codex.ts --bench
 * --matrix 为多接口多账号闭环压测，CODEX_CASE 按正则筛接口，CODEX_CONCURRENCY 按逗号分隔筛并发档。
 * --matrix --time-index 计时建索引，--matrix --probes 测深页、补算、同账号持续请求。
 */
import assert from "node:assert/strict"
import { mock } from "node:test"
import { and, asc, count, desc, eq, getTableColumns, ilike, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { z } from "zod"

import { setupTestDb, usingRealPostgres } from "./test-db"

const matrix = process.argv.includes("--matrix")
const bench = matrix || process.argv.includes("--bench")
if (bench && usingRealPostgres) throw new Error("压测仅限临时 PGlite")
const dropTestDb = await setupTestDb("codex")
const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db, client } = await import("../src/db/client")
const { users, cards, userCards } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
const { requireSelf } = await import("../src/auth/guard")
const { CARD_TYPES } = await import("../src/card-types")
const { cardRoutes, invalidatePublicCardsCache } = await import("../src/routes/cards")
const { grantCard } = await import("../src/gacha/open")

const app = Fastify()
await app.register(cookie)
await app.register(cardRoutes)
if (!bench) await app.register((await import("../src/routes/admin")).adminRoutes)
if (matrix) {
  await app.register((await import("../src/routes/decks")).deckRoutes)
  await app.register((await import("../src/routes/packs")).packRoutes)
}

// 独立保留旧算法和排序表达式，避免新旧查询共享有误的筛选或排序。
const RARITY_RANK = sql`CASE ${cards.rarity}
  WHEN 'C' THEN 0
  WHEN 'UC' THEN 1
  WHEN 'R' THEN 2
  WHEN 'E' THEN 3
  WHEN 'L' THEN 4
  WHEN 'Mythic' THEN 5
  WHEN 'Prismatic' THEN 6
  ELSE -1
END`

const SORTS = ["recent", "rarity", "pp", "name"] as const

function namePattern(query: string) {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`
}

app.get("/users/:userId/old-codex", async (request, reply) => {
  const params = z.object({ userId: z.string() }).parse(request.params)
  const userId = requireSelf(request, reply, params.userId)
  if (!userId) return

  const parsed = z
    .object({
      rarity: z.string().optional(),
      q: z.string().optional(),
      country: z.string().max(8).optional(),
      owned: z.enum(["all", "owned", "unseen"]).default("all"),
      sort: z.enum(SORTS).default("rarity"),
      limit: z.coerce.number().int().min(1).max(200).default(24),
      offset: z.coerce.number().int().min(0).default(0),
    })
    .safeParse(request.query)
  if (!parsed.success)
    throw parsed.error
  const query = parsed.data

  const ownedCards = db
    .selectDistinct({ cardId: userCards.cardId })
    .from(userCards)
    .where(eq(userCards.userId, userId))
    .as("owned_cards")

  const baseFilters = [eq(cards.cardType, CARD_TYPES.pool), eq(cards.hidden, false)]
  if (query.rarity) baseFilters.push(eq(cards.rarity, query.rarity))
  if (query.country) baseFilters.push(eq(cards.country, query.country))
  if (query.q) baseFilters.push(ilike(cards.name, namePattern(query.q)))

  const filters = [...baseFilters]
  if (query.owned === "owned") filters.push(isNotNull(ownedCards.cardId))
  if (query.owned === "unseen") filters.push(isNull(ownedCards.cardId))
  const where = and(...filters)

  const orderBy =
    query.sort === "rarity"
      ? [desc(RARITY_RANK), sql`${cards.pp} desc nulls last`]
      : query.sort === "name"
        ? [asc(cards.name)]
        : [sql`${cards.pp} desc nulls last`]
  orderBy.push(asc(cards.id))

  // ownedCards 已按卡定义去重，一次左连接就能统计筛选范围内的总数和已拥有数。
  const [rows, [{ all, ownedTotal }]] = await Promise.all([
    db
      .select({
        ...getTableColumns(cards),
        owned: sql<boolean>`(${ownedCards.cardId} is not null)`,
      })
      .from(cards)
      .leftJoin(ownedCards, eq(ownedCards.cardId, cards.id))
      .where(where)
      .orderBy(...orderBy)
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ all: count(), ownedTotal: count(ownedCards.cardId) })
      .from(cards)
      .leftJoin(ownedCards, eq(ownedCards.cardId, cards.id))
      .where(and(...baseFilters)),
  ])
  const total = query.owned === "all" ? all
    : query.owned === "owned" ? ownedTotal : all - ownedTotal

  // 技能属于实例：只给本页已收集的卡取一份实际技能，不把多张同名卡算进图鉴。
  const ownedIds = rows.filter((row) => row.owned).map((row) => row.id)
  const previews = ownedIds.length
    ? await db
        .selectDistinctOn([userCards.cardId], {
          cardId: userCards.cardId,
          skillRefs: userCards.skillRefs,
          serial: userCards.serial,
        })
        .from(userCards)
        .where(
          and(
            eq(userCards.userId, userId),
            inArray(userCards.cardId, ownedIds)
          )
        )
        .orderBy(
          asc(userCards.cardId),
          desc(userCards.obtainedAt),
          desc(userCards.id)
        )
    : []
  const previewById = new Map(
    previews.map(({ cardId, skillRefs, serial }) => [
      cardId,
      { skillRefs, serial },
    ])
  )

  return {
    ok: true,
    data: {
      rows: rows.map((row) => ({
        ...row,
        ownedPreview: previewById.get(row.id) ?? null,
      })),
      total,
      ownedTotal,
      limit: query.limit,
      offset: query.offset,
    },
  }
})

await app.ready()

function read(id: string, params: string, old = false) {
  return app.inject({
    url: `/users/${id}/${old ? "old-codex" : "codex"}?${params}`,
    headers: { cookie: `${COOKIE_NAME}=${makeSession(id)}` },
  }).then((res) => {
    assert.equal(res.statusCode, 200, res.body)
    return res.json().data
  })
}

let comparisons = 0
async function compare(id: string, query: string) {
  const expected = await read(id, query, true)
  const actual = await read(id, query)
  assert.deepEqual(actual, expected, `${id} ${query}`)
  comparisons++
  return actual
}

async function seedBenchCards() {
  await db.execute(sql`
    insert into cards (id, name, rarity, job, "no", total, country, pp, card_type)
    select 'card-' || n, 'player-' || n,
      (array['C','UC','R','E','L','Mythic','Prismatic'])[1 + n % 7],
      'mage', n, 194823, 'JP', n * 7919 % 19000, 'pool'
    from generate_series(1, 194823) n
  `)
}

async function benchmark() {
  await seedBenchCards()
  const players = Array.from({ length: 50 }, (_, i) => i === 0 ? "alpha" : `guest-${i}`)
  await db.insert(users).values(players.slice(1).map((id) => ({ id, username: id })))
  await db.insert(userCards).values(players.flatMap((userId) =>
    Array.from({ length: 30 }, (_, i) => ({ userId, cardId: `card-${i + 1}` })),
  ))
  await db.execute(sql`analyze cards`)
  await db.execute(sql`analyze user_cards`)
  const params = "limit=24"
  const expected = await read("alpha", params, true)
  assert.equal(expected.total, 194823)
  assert.equal(expected.ownedTotal, 30)
  for (const old of [true, false]) {
    for (const [kind, size, cold, mixed] of [
      ["冷单次", 1, true, false], ["热单次", 1, false, false],
      ["冷并发", 50, true, false], ["热并发", 50, false, false],
      ["多账号冷并发", 50, true, true],
    ] as const) {
      if (cold) invalidatePublicCardsCache()
      const start = performance.now()
      const batch = await Promise.all(Array.from({ length: size }, async (_, i) => {
        const data = await read(mixed ? players[i]! : "alpha", params, old)
        return { data, ms: performance.now() - start }
      }))
      const elapsed = performance.now() - start
      for (const { data } of batch) assert.deepEqual(data, expected)
      const times = batch.map((r) => r.ms).sort((a, b) => a - b)
      console.log(old ? "旧" : "新", kind, size, "总耗时(ms)", elapsed.toFixed(1),
        "p50", times[Math.ceil(size / 2) - 1]!.toFixed(1), "最大", times.at(-1)!.toFixed(1),
        "超过10秒", times.filter((t) => t > 10000).length)
    }
  }
}

/** 多玩家闭环请求，客户端等到响应再发下一次，每档结束都排空积压。 */
async function benchmarkMatrix() {
  const pg = client as import("@electric-sql/pglite").PGlite
  const timeIndex = process.argv.includes("--time-index")
  if (timeIndex) await pg.exec("drop index if exists cards_codex_order_idx")
  await seedBenchCards()
  if (timeIndex) {
    const { readFileSync } = await import("node:fs")
    const migration = readFileSync(new URL("../migrations/0058_codex_order.sql", import.meta.url), "utf8")
    const start = performance.now()
    await pg.exec(migration)
    console.log("建索引毫秒", (performance.now() - start).toFixed(1))
  }
  const players = Array.from({ length: 50 }, (_, i) => i === 0 ? "alpha" : `guest-${i}`)
  await db.insert(users).values(players.slice(1).map((id) => ({ id, username: id })))
  await db.execute(sql`insert into user_cards (user_id, card_id, bp, foil)
    select u.id, 'card-' || (1 + n % (case when u.id = 'alpha' then 1800 else 24 end)),
      100 + n % 500, n % 5 = 0
    from users u cross join lateral generate_series(1, case when u.id = 'alpha' then 5000 else 30 end) n
    where u.id = 'alpha' or u.id like 'guest-%'`)
  await db.execute(sql`insert into user_packs (user_id, pool, count) values ('beta','normal',100000)`)
  await db.execute(sql`analyze cards`)
  await db.execute(sql`analyze user_cards`)
  const { DECK_SIZE } = await import("../src/config")
  const decks = new Map<string, number[]>()
  for (const id of players) {
    const rows = await db.select({ id: userCards.id }).from(userCards)
      .where(eq(userCards.userId, id)).orderBy(asc(userCards.id)).limit(DECK_SIZE)
    decks.set(id, rows.map((r) => r.id))
  }
  async function request(path: string, id: string, initial = false) {
    const save = path === "存队"
    const pack = path === "开包"
    const slots = decks.get(id)
    const response = await app.inject({
      url: pack ? "/packs/normal/open" : `/users/${id}/${save ? "deck" : path}`,
      method: pack ? "POST" : save ? "PUT" : "GET",
      headers: { cookie: `${COOKIE_NAME}=${makeSession(pack ? "beta" : id)}` },
      payload: save ? { slots, expectedSlots: initial ? undefined : slots } : undefined,
    })
    if (response.statusCode !== 200) assert.fail(`${path} HTTP ${response.statusCode} ${response.body}`)
  }
  for (const id of players) await request("存队", id, true)
  const probes = process.argv.includes("--probes")
  const cases = probes ? ["单账号全部"] : ["codex", "codex?owned=owned", "codex?owned=unseen", "codex/stats",
    "cards", "cards?sort=bp", "cards?groupDuplicates=1", "cards?rarity=C&country=JP",
    "deck", "存队", "开包混读"]
  if (probes && !process.env.CODEX_CONCURRENCY) {
    for (const path of ["codex?owned=unseen&offset=150000", "codex?offset=150000", "cards?groupDuplicates=1&offset=1750"]) {
      const start = performance.now()
      await request(path, "alpha")
      console.log("探针", path, (performance.now() - start).toFixed(1))
    }
    await db.update(userCards).set({ bp: null }).where(eq(userCards.userId, "alpha"))
    for (const label of ["5000 张待补算", "全部已补算"]) {
      const start = performance.now()
      await request("cards?sort=bp", "alpha")
      console.log("探针", label, (performance.now() - start).toFixed(1))
    }
  }
  const duration = probes ? 15000 : 2000
  for (const path of cases) {
    if (process.env.CODEX_CASE && !new RegExp(process.env.CODEX_CASE).test(path)) continue
    // 热身只解释实际发出的只读查询，另列单大户成本。
    const query = pg.query.bind(pg)
    const statements: Parameters<typeof query>[] = []
    const spy = mock.method(pg, "query", (...args: Parameters<typeof query>) => {
      if (args[0].startsWith("select") && !args[0].includes("for update")) statements.push(args)
      return query(...args)
    })
    try {
      const warmup = probes ? "codex" : path === "开包混读" ? "开包" : path
      await request(warmup, "alpha")
    } finally {
      spy.mock.restore()
    }
    for (const [statement, params] of statements) {
      const plan = await pg.query<{ "QUERY PLAN": string }>("explain (analyze, buffers) " + statement, params)
      console.log("PLAN", path, plan.rows.map(r => r["QUERY PLAN"]).join("\n"))
    }
    for (const size of [10, 50, 100]) {
      if (process.env.CODEX_CONCURRENCY && !process.env.CODEX_CONCURRENCY.split(",").includes(String(size))) continue
      let count = 0
      const times: number[] = []
      const start = performance.now()
      await Promise.all(Array.from({ length: size }, async () => {
        do {
          const i = count++
          const begin = performance.now()
          const id = path === "单账号全部" ? "guest-1" : players[i % players.length]!
          let endpoint = path
          if (path === "单账号全部") endpoint = "codex"
          if (path === "开包混读") endpoint = i % 10 === 5 ? "开包" : "codex"
          await request(endpoint, id)
          times.push(performance.now() - begin)
        } while (performance.now() - start < duration)
      }))
      const elapsed = performance.now() - start
      times.sort((a, b) => a - b)
      const percentile = (p: number) => Math.round(times[Math.ceil(times.length * p) - 1]!)
      console.log("RESULT", JSON.stringify({
        path, size, count,
        rps: Number((count * 1000 / elapsed).toFixed(1)),
        p50: percentile(0.5),
        p99: percentile(0.99),
        timeout: Number((100 * times.filter(t => t > 10000).length / count).toFixed(2)),
      }))
    }
  }
}

async function verifyPendingCodex() {
  if (!client) return
  function gate() {
    let release!: () => void
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, resolve: release }
  }
  const pg = client as import("@electric-sql/pglite").PGlite
  const query = pg.query.bind(pg)
  const isOwnedPage = (statement: string) => statement.includes('"owned_cards"') && statement.includes("join lateral")
  const params = "owned=owned&limit=4"
  const started = gate()
  const release = gate()
  let pages = 0
  const spy = mock.method(pg, "query", async (...args: Parameters<typeof query>) => {
    if (isOwnedPage(args[0])) {
      pages += 1
      started.resolve()
      await release.promise
    }
    return query(...args)
  })
  const first = read("alpha", params)
  try {
    await Promise.race([started.promise, first.then(() => assert.fail("应捕获图鉴分页 SQL"))])
    const equal = read("alpha", "offset=0&sort=rarity&limit=4&owned=owned")
    const otherUser = read("beta", params)
    const otherQuery = read("alpha", "owned=owned&limit=5")
    await new Promise((resolve) => setImmediate(resolve))
    release.resolve()
    const [one, two] = await Promise.all([first, equal, otherUser, otherQuery])
    assert.deepEqual(one, two)
    assert.equal(pages, 3, "仅账号与解析后的参数相同才合并分页查询")
  } finally {
    release.resolve()
    spy.mock.restore()
  }

  const captured = gate()
  const resume = gate()
  const before = await read("empty", params)
  const freshSkills = [{ skillId: "test-new-preview" }]
  let held = false
  const capture = mock.method(pg, "query", async (...args: Parameters<typeof query>) => {
    const result = await query(...args)
    if (!held && isOwnedPage(args[0])) {
      held = true
      captured.resolve()
      await resume.promise
    }
    return result
  })
  const stale = read("empty", params)
  try {
    await Promise.race([captured.promise, stale.then(() => assert.fail("应捕获写入前的图鉴分页"))])
    await db.transaction(async (tx) => {
      await tx.update(userCards).set({ skillRefs: freshSkills }).where(eq(userCards.userId, "empty"))
    })
    const fresh = await read("empty", params)
    assert.deepEqual(fresh.rows[0].ownedPreview.skillRefs, freshSkills)
    resume.resolve()
    assert.deepEqual(await stale, before)
  } finally {
    resume.resolve()
    capture.mock.restore()
  }

  let rejectNext = true
  const failOnce = mock.method(pg, "query", async (...args: Parameters<typeof query>) => {
    if (rejectNext && isOwnedPage(args[0])) {
      rejectNext = false
      throw new Error("测试中的一次性查询失败")
    }
    return query(...args)
  })
  try {
    const failed = await app.inject({
      url: `/users/empty/codex?${params}`,
      headers: { cookie: `${COOKIE_NAME}=${makeSession("empty")}` },
    })
    assert.equal(failed.statusCode, 500)
    assert.deepEqual((await read("empty", params)).rows[0].ownedPreview.skillRefs, freshSkills)
  } finally {
    failOnce.mock.restore()
  }
}

/** 只在临时 PGlite 上拦截数据库回包，在分页 SQL 已执行、业务代码还没拿到结果时转手。 */
async function verifyLastCopyTransfer(cardId: string) {
  const transfer = () => db.update(userCards).set({ userId: "beta" }).where(eq(userCards.userId, "empty"))
  if (!client) {
    await transfer()
    return
  }
  const pg = client as import("@electric-sql/pglite").PGlite
  const query = pg.query.bind(pg)
  const params = "owned=owned&limit=4"
  const before = await read("empty", params, true)
  assert.equal(before.rows.length, 1)
  let transferred = false
  const spy = mock.method(pg, "query", async (...args: Parameters<typeof query>) => {
    const result = await query(...args)
    if (!transferred && args[0].includes('"owned_cards"') && args[0].includes(" limit ")) {
      transferred = true
      await transfer()
    }
    return result
  })
  try {
    const page = await read("empty", params)
    assert.ok(transferred, "必须在分页后完成转手")
    assert.equal(page.rows[0].id, cardId)
    assert.deepEqual(page, before)
  } finally {
    spy.mock.restore()
  }
  assert.equal((await compare("empty", params)).rows.length, 0)
}

/** 两个 O 迁移改名后，旧库第一次启动会对已有对象再执行相同 DDL。 */
async function verifyMigrationReplay() {
  if (usingRealPostgres || !client) return
  const pg = client as import("@electric-sql/pglite").PGlite
  const { readFileSync } = await import("node:fs")
  const definitions = async () => (await pg.query<{ indexname: string; indexdef: string }>(`
    select indexname, indexdef from pg_indexes where schemaname = 'public' and
      (tablename = 'osu_daily_scores' or indexname in ('cards_type_rarity_pp_idx', 'cards_codex_order_idx'))
    order by indexname`)).rows
  const before = await definitions()
  const indices = new Map(before.map(row => [row.indexname, row.indexdef]))
  assert.match(indices.get("cards_type_rarity_pp_idx") ?? "", /card_type, rarity, pp DESC NULLS LAST, id/)
  assert.match(indices.get("cards_codex_order_idx") ?? "", /CASE[\s\S]*Prismatic[\s\S]*pp DESC NULLS LAST, id/)
  assert.match(indices.get("osu_daily_scores_rank_idx") ?? "", /day_key, pp DESC NULLS LAST, accuracy DESC, ended_at, score_id/)
  assert.match(indices.get("osu_daily_scores_pkey") ?? "", /UNIQUE.*day_key, user_id/)
  assert.match(indices.get("osu_daily_scores_score_id_key") ?? "", /UNIQUE.*score_id\)/)
  for (const file of ["0057_osu_daily_scores.sql", "0058_codex_order.sql"]) {
    await pg.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"))
  }
  assert.deepEqual(await definitions(), before)
}

async function verifyVisibility() {
  // 这个国家只有三张定义，前两张同 PP，最后一张没有 PP。
  const ids = ["edge-a", "edge-b", "edge-c"]
  await db.insert(cards).values(ids.map((id, i) => ({
    id, name: id, no: 161 + i, total: 163, country: "ZZ", job: "mage", rarity: "C", pp: i === 2 ? null : "88",
    osuId: 100001 + i,
  })))
  await db.insert(userCards).values([1, 2, 3].map(serial => ({
    userId: "alpha", cardId: ids[0]!, serial, skillRefs: [{ skillId: `edge-${serial}` }],
    obtainedAt: new Date(serial === 3 ? 1000 : 2000),
  })))
  invalidatePublicCardsCache()
  const headers = { cookie: `${COOKIE_NAME}=${makeSession("alpha")}` }
  async function get(url: string) {
    const res = await app.inject({ url, headers })
    assert.equal(res.statusCode, 200, res.body)
    if (url === "/cards/stats" || url === "/cards/countries") assert.match(String(res.headers["cache-control"]), /^public,/)
    return res.json().data
  }
  const params = "country=ZZ&rarity=C&sort=rarity&limit=3"
  const list = () => get("/cards?" + params)
  const snapshot = async () => ({
    stats: await get("/cards/stats"), countries: await get("/cards/countries"), personal: await get("/users/alpha/codex/stats"),
  })
  const checkPage = async (visible: string[], owned: number) => {
    const page = await list()
    assert.deepEqual(page.rows.map((r: { id: string }) => r.id), visible)
    assert.equal(page.total, visible.length)
    for (const kind of ["all", "owned", "unseen"]) {
      const query = `${params}&owned=${kind}`
      const result = await compare("alpha", query)
      assert.equal(result.ownedTotal, owned)
      assert.equal(result.total, kind === "all" ? visible.length : kind === "owned" ? owned : visible.length - owned)
      if (owned && kind !== "unseen") assert.equal(result.rows[0].ownedPreview.serial, 2)
      await compare("beta", query)
      await compare("alpha", query + "&offset=1")
    }
  }
  await checkPage(ids, 1)
  const original = await snapshot()
  const byId = "/cards/edge-a"
  const search = "/cards?sort=name&q=edge-a"
  assert.equal((await get(search)).total, 1)
  await db.update(cards).set({ name: "renamed" }).where(eq(cards.id, "edge-a"))
  invalidatePublicCardsCache()
  assert.equal((await get(search)).total, 0)
  assert.equal((await get("/cards?sort=name&q=renamed")).rows[0].id, "edge-a")
  await compare("alpha", "sort=name&q=renamed")
  await checkPage(ids, 1)
  await snapshot()
  await db.update(cards).set({ hidden: true }).where(eq(cards.id, "edge-a"))
  // 刻意保留先前的页 ID，确认回读这一步本身也过滤隐藏定义。
  assert.deepEqual((await list()).rows.map((r: { id: string }) => r.id), ids.slice(1))
  invalidatePublicCardsCache()
  await checkPage(ids.slice(1), 0)
  assert.equal((await app.inject({ url: byId })).statusCode, 404)
  const hidden = await snapshot()
  assert.equal(hidden.stats.total, original.stats.total - 1)
  assert.equal(hidden.stats.byRarity.C, original.stats.byRarity.C - 1)
  assert.equal(hidden.personal.total, original.personal.total - 1)
  assert.equal(hidden.personal.owned, original.personal.owned - 1)
  assert.equal(hidden.personal.byRarity.C.owned, original.personal.byRarity.C.owned - 1)
  assert.equal(hidden.personal.byRarity.C.total, original.personal.byRarity.C.total - 1)
  assert.deepEqual(hidden.countries.find((r: { code: string }) => r.code === "ZZ"), { code: "ZZ", total: 2 })
  assert.deepEqual(hidden.personal.countries.find((r: { code: string }) => r.code === "ZZ"), { code: "ZZ", total: 2, owned: 0 })
  assert.equal((await compare("alpha", "country=ZZ")).total, 2)
  assert.equal((await compare("alpha", "rarity=C")).total, hidden.stats.byRarity.C)
  await db.update(cards).set({ hidden: false }).where(eq(cards.id, "edge-a"))
  invalidatePublicCardsCache()
  await checkPage(ids, 1)
  assert.equal((await get(byId)).name, "renamed")
  assert.deepEqual(await snapshot(), original)

  // 走真实管理路由，验证预热后的分页、分母和国家统计不依赖调用方手动清理。
  await db.update(users).set({ isAdmin: true }).where(eq(users.id, "alpha"))
  const hide = await app.inject({ method: "POST", url: "/admin/hidden-players", headers, payload: { osuId: 100001 } })
  assert.equal(hide.statusCode, 200, hide.body)
  await checkPage(ids.slice(1), 0)
  assert.deepEqual(await snapshot(), hidden)
  const restore = await app.inject({ method: "DELETE", url: "/admin/hidden-players/100001", headers })
  assert.equal(restore.statusCode, 200, restore.body)
  await checkPage(ids, 1)
  assert.deepEqual(await snapshot(), original)
  assert.equal((await get(byId)).name, "renamed")

  // 未通知路由的批量导入也应在过期后可见。分页成员 30 秒、统计 5 分钟。
  const first = "/cards?country=ZZ&sort=pp&limit=1"
  assert.equal((await get(first)).rows[0].id, "edge-a")
  await db.update(cards).set({ pp: "99" }).where(eq(cards.id, "edge-c"))
  mock.timers.tick(30_001)
  assert.equal((await get(first)).rows[0].id, "edge-c")
  await db.update(cards).set({ country: "XY" }).where(eq(cards.id, "edge-c"))
  mock.timers.tick(300_001)
  assert.equal((await list()).total, 2)
  assert.equal((await compare("alpha", "country=ZZ")).total, 2)
  assert.deepEqual((await snapshot()).countries.find((r: { code: string }) => r.code === "XY"), { code: "XY", total: 1 })
}

async function verify() {
  await verifyMigrationReplay()
  // 每组对照独占一个真实限流窗口的配额，不关掉路由限流。
  mock.timers.enable({ apis: ["Date"], now: Date.now() })
  let seed = 7788
  function rand(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * n)
  }
  const definitions = Array.from({ length: 160 }, (_, i) => ({
    id: `cd-${i}`, job: "mage", no: i + 1, total: 160,
    name: ["Alpha", "Beta", "b_%\\", "图鉴"][rand(4)]! + rand(8),
    rarity: ["C", "UC", "R", "E", "L", "Mythic", "Prismatic"][rand(7)]!,
    pp: rand(5) ? String(rand(10)) : null,
    country: ["JP", "CN", "US", null][rand(4)]!,
    cardType: i === 0 ? "hero" : i === 1 ? "mirror" : "pool",
    pulled: 1000 + i,
  }))
  await db.insert(cards).values(definitions)
  await db.insert(userCards).values(Array.from({ length: 280 }, (_, i) => ({
    userId: i % 3 ? "alpha" : "beta",
    cardId: `cd-${i < 4 ? i % 2 : rand(160)}`,
    obtainedAt: new Date(1000 * rand(3)), serial: i + 1, skillRefs: [{ skillId: "s" + i }],
  })))
  // 先走统计缓存，再验证公共页和图鉴交替访问。
  for (const url of ["/cards/stats", "/users/alpha/codex/stats", "/cards?sort=rarity&limit=4"]) {
    const res = await app.inject({ url, headers: { cookie: `${COOKIE_NAME}=${makeSession("alpha")}` } })
    assert.equal(res.statusCode, 200)
  }
  for (const owned of ["all", "owned", "unseen"]) {
    for (const sort of ["rarity", "pp", "name", "recent"]) {
      mock.timers.tick(60_001)
      for (const filter of ["", "rarity=C", "country=JP", "q=aLphA", "q=_", "q=%25", "q=%5C", "country=US&rarity=R&q=Beta", "q=missing"]) {
        const params = `owned=${owned}&sort=${sort}&limit=4&${filter}`
        const { total } = await compare("alpha", params)
        const last = Math.max(0, Math.floor((total - 1) / 4))
        for (const page of new Set([Math.floor(last / 2), last, last + 1])) {
          if (page) await compare("alpha", params + "&offset=" + page * 4)
        }
        await compare("beta", params)
        await compare("empty", params)
        await compare("alpha", params)
      }
    }
  }
  const params = "sort=rarity&limit=4"
  const before = await compare("empty", params)
  const cardId = before.rows[0].id
  await db.transaction((tx) => grantCard(tx, { userId: "empty", cardId }))
  // 发卡不会清公共缓存，图鉴必须直接读到最新发行量。
  const after = await compare("empty", params)
  assert.equal(after.rows[0].pulled, before.rows[0].pulled + 1)
  assert.equal(after.rows[0].ownedPreview.serial, after.rows[0].pulled)
  for (const owned of ["all", "unseen", "owned"]) {
    await compare("alpha", params + "&owned=" + owned)
    await compare("empty", params + "&owned=" + owned)
  }
  // 公共卡池与图鉴可能复用同一页。认领特质不会通知路由清缓存。
  const publicPage = async () => {
    const response = await app.inject({ url: "/cards?" + params })
    assert.equal(response.statusCode, 200)
    return response.json().data
  }
  const expectedPage = await publicPage()
  assert.equal(expectedPage.rows[0].id, cardId)
  assert.equal(expectedPage.rows[0].pulled, after.rows[0].pulled)
  await db.update(cards).set({ verifiedTraitId: "new" }).where(eq(cards.id, cardId))
  await compare("empty", params)
  expectedPage.rows[0].verifiedTraitId = "new"
  assert.deepEqual(await publicPage(), expectedPage)
  await verifyPendingCodex()
  // 收藏转手不会清公共缓存。个人响应必须在请求完成后释放。
  await verifyLastCopyTransfer(cardId)
  await compare("empty", params)
  await compare("beta", params)
  // 定义变动会让分页成员和总数一起变化，完整失效后必须重新选页。
  await db.update(cards).set({ cardType: "mirror" }).where(eq(cards.id, cardId))
  invalidatePublicCardsCache()
  const ids = ["empty", "alpha", "beta"]
  const batch = await Promise.all(Array.from({ length: 50 }, (_, i) => read(ids[i % 3]!, params)))
  for (const [i, id] of ids.entries()) {
    const expected = await read(id, params, true)
    for (let j = i; j < batch.length; j += 3) assert.deepEqual(batch[j], expected)
  }
  mock.timers.tick(60_001)
  await verifyVisibility()
  console.log(`图鉴旧查询对照 ${comparisons} 组通过，50 并发玩家隔离通过`)
}

try {
  await db.insert(users).values(["alpha", "beta", "empty"].map((id) => ({ id, username: id })))
  if (matrix) await benchmarkMatrix()
  else if (bench) await benchmark()
  else await verify()
} finally {
  mock.timers.reset()
  await app.close()
  await dropTestDb()
}
