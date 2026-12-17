/**
 * 卡册筛选服务端测试：GET /users/:userId/cards 的 element（带某属性技能的卡）与 skill（带某技能的卡），
 * 以及和 job 等原有条件叠加、非法属性返回 400。属性挂在技能上，按卡实例的 skill_refs 判断。
 * 稀有度 / 国家 / 职业 / 属性的多选：逗号分隔，同一条件里取「或」，单值旧写法照样能用。
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("album-filter")

const { default: Fastify } = await import("fastify")
const { default: cookie } = await import("@fastify/cookie")
const { db } = await import("../src/db/client")
const { users, cards, userCards, marketListings, privateTrades } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession, sign, readSession, isLegacySession } = await import("../src/auth/osu")
const { handleError } = await import("../src/error-handler")
const { cardRoutes } = await import("../src/routes/cards")
const { SKILLS } = await import("@choke/shared/skills")

const app = Fastify()
app.setErrorHandler(handleError)
await app.register(cookie)
await app.register(cardRoutes)
await app.ready()

const userId = "album-filter-user"
const headers = { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }

/** 按职业 + 属性挑一个真实存在的技能，内容改了也不用改测试 */
function skillOf(job: string, element: string) {
  const skill = Object.values(SKILLS).find(
    (s) => s.job === job && s.element === element
  )
  assert.ok(skill, `找不到 ${job}/${element} 的技能`)
  return skill.id
}

const fire = skillOf("mage", "fire")
const ice = skillOf("mage", "ice")
const physical = skillOf("warrior", "physical")

await db
  .insert(users)
  .values({ id: userId, username: userId, tutorialDone: true })
const specs = [
  { id: "af-1", job: "mage", rarity: "C", country: "JP", refs: [fire, ice] },
  { id: "af-2", job: "mage", rarity: "E", country: "US", refs: [ice] },
  { id: "af-3", job: "warrior", rarity: "L", country: "JP", refs: [physical] },
] as const
for (const [index, spec] of specs.entries()) {
  await db.insert(cards).values({
    id: spec.id,
    name: spec.id,
    rarity: spec.rarity,
    country: spec.country,
    job: spec.job,
    no: index + 1,
    total: specs.length,
    cardType: "pool",
  })
  await db.insert(userCards).values({
    userId,
    cardId: spec.id,
    serial: 1,
    skillRefs: spec.refs.map((skillId) => ({ skillId })),
  })
}

async function list(query: string) {
  const res = await app.inject({
    method: "GET",
    url: `/users/${userId}/cards?limit=60&sort=name&${query}`,
    headers,
  })
  return res
}
async function ids(query: string) {
  const res = await list(query)
  assert.equal(res.statusCode, 200, res.body)
  const data = res.json().data as { total: number; rows: { id: string }[] }
  assert.equal(data.total, data.rows.length)
  return data.rows.map((row) => row.id).sort()
}

assert.deepEqual(await ids(""), ["af-1", "af-2", "af-3"])
assert.deepEqual(await ids("element=fire"), ["af-1"])
assert.deepEqual(await ids("element=ice"), ["af-1", "af-2"])
assert.deepEqual(await ids("element=physical"), ["af-3"])
assert.deepEqual(await ids("element=dark"), [])
assert.deepEqual(await ids(`skill=${ice}`), ["af-1", "af-2"])
assert.deepEqual(await ids(`skill=${fire}&element=ice`), ["af-1"])
assert.deepEqual(await ids("job=warrior&element=ice"), [])
assert.deepEqual(await ids("skill=no_such_skill"), [])
assert.equal((await list("element=water")).statusCode, 400)

console.log("  ok  卡册按属性 / 技能筛选")

// 多选：同一条件里是「或」，不同条件之间是「且」
assert.deepEqual(await ids("rarity=E"), ["af-2"])
assert.deepEqual(await ids("rarity=E,L"), ["af-2", "af-3"])
assert.deepEqual(await ids("job=mage,warrior"), ["af-1", "af-2", "af-3"])
assert.deepEqual(await ids("element=fire,physical"), ["af-1", "af-3"])
assert.deepEqual(await ids("country=jp"), ["af-1", "af-3"])
assert.deepEqual(await ids("country=JP,US&rarity=C,E"), ["af-1", "af-2"])
assert.deepEqual(await ids("job=mage&element=fire,physical"), ["af-1"])
assert.deepEqual(await ids("rarity="), ["af-1", "af-2", "af-3"])
assert.equal((await list("job=mage,pirate")).statusCode, 400)
assert.equal((await list("country=JP,JPN")).statusCode, 400)
console.log("  ok  卡册多选筛选")

// 收藏筛选：首页「我的收藏」只取星标卡，可和稀有度等条件叠加
{
  const { eq } = await import("drizzle-orm")
  const [favRow] = await db.select({ id: userCards.id }).from(userCards).where(eq(userCards.cardId, "af-3"))
  await db.update(userCards).set({ isFavorite: true }).where(eq(userCards.id, favRow!.id))
  assert.deepEqual(await ids("isFavorite=1"), ["af-3"])
  assert.deepEqual(await ids("isFavorite=true&rarity=L"), ["af-3"])
  assert.deepEqual(await ids("isFavorite=true&rarity=C"), [])
  assert.deepEqual(await ids("isFavorite=false"), ["af-1", "af-2"])
  assert.equal((await list("isFavorite=yes")).statusCode, 400)
  await db.update(userCards).set({ isFavorite: false }).where(eq(userCards.id, favRow!.id))
}
console.log("  ok  卡册按收藏筛选")

// 搜索词里的 NUL 字节 PostgreSQL 存不下：校验阶段拦成 400，不变 500
assert.equal((await list("q=a%00b")).statusCode, 400)
console.log("  ok  搜索词含 NUL 返回 400")
// 同一张卡的历史挂单不影响页数和顺序，仅 active 标为在售。
const [first, second] = await db.select({ id: userCards.id }).from(userCards).orderBy(userCards.id)
await db.insert(marketListings).values(
  [first.id, second.id, second.id].map((userCardId, i) => ({
    sellerId: userId, userCardId, price: 100, status: ["sold", "cancelled", "active"][i]!,
  }))
)
for (const [offset, expected] of [[0, [false, true]], [2, [false]], [3, []], [8, []]] as const) {
  const page = await app.inject({
    method: "GET", headers, url: `/users/${userId}/cards?sort=name&limit=2&offset=${offset}`,
  })
  assert.equal(page.statusCode, 200)
  const data = page.json().data
  assert.equal(data.total, 3)
  assert.deepEqual(data.rows.map((r: { listed: boolean }) => r.listed), expected)
}
console.log("  ok  卡册满页、末页、越界空页和历史挂单")

// 只有发起方待处理且未过期的卡会被占用。公开挂单状态不随私下交易变化。
const { eq } = await import("drizzle-orm")
const future = new Date(Date.now() + 60000)
const [trade] = await db.insert(privateTrades).values({
  initiatorId: userId, recipientId: "other", initiatorCardIds: [first.id], expiresAt: future,
}).returning()
for (const [status, expiresAt, occupied] of [
  ["pending", future, true],
  ["pending", new Date(0), false],
  ["cancelled", future, false],
  ["completed", future, false],
] as const) {
  await db.update(privateTrades).set({ status, expiresAt }).where(eq(privateTrades.id, trade.id))
  for (const query of ["", "pages=4", "groupDuplicates=1"]) {
    const data = (await list(query)).json().data
    assert.deepEqual(data.rows.map((r: { listed: boolean }) => r.listed), [occupied, true, false])
  }
}
console.log("  ok  私下交易占用、到期、取消与成交后的卡册状态")

// 整本加载合并相邻页，保留普通分页的顺序、归属、占用标志和总数。
await db.insert(userCards).values(
  Array.from({ length: 238 }, (_, i) => ({ userId, cardId: specs[i % 3]!.id, serial: i + 2 }))
)
const url = `/users/${userId}/cards?sort=rarity&limit=60`
const original: { id: string; userCardId: number }[] = []
for (const offset of [0, 60, 120, 180, 240]) {
  const res = await app.inject({ method: "GET", headers, url: `${url}&offset=${offset}` })
  assert.equal(res.statusCode, 200)
  const data = res.json().data
  assert.equal(data.limit, 60)
  original.push(...data.rows)
}
assert.equal(original.length, 241)
for (const offset of [0, 240, 480]) {
  const res = await app.inject({ method: "GET", headers, url: `${url}&pages=4&offset=${offset}` })
  assert.equal(res.statusCode, 200)
  const data = res.json().data
  assert.equal(data.limit, 240)
  assert.equal(data.total, 241)
  assert.equal(data.offset, offset)
  assert.deepEqual(data.rows, original.slice(offset, offset + 240))
}
// 深分页只展开本页。实例排序同分时用 id 决胜，不能混入另一账号的同名卡。
await db.insert(users).values({ id: "other", username: "other" })
const [foreign] = await db.insert(userCards)
  .values({ userId: "other", cardId: specs[0].id, serial: 500 })
  .returning({ id: userCards.id })
for (const order of ["asc", "desc"]) {
  const res = await app.inject({
    method: "GET", headers,
    url: `/users/${userId}/cards?sort=name&order=${order}&q=af-1&limit=10&offset=60`,
  })
  assert.equal(res.statusCode, 200)
  const data = res.json().data
  const own: number[] = original.filter((row) => row.id === "af-1").map((row) => row.userCardId)
  own.sort((a, b) => order === "asc" ? a - b : b - a)
  assert.equal(data.total, own.length)
  assert.deepEqual(data.rows.map((row: { userCardId: number }) => row.userCardId), own.slice(60, 70))
}
assert.deepEqual(await ids(`ids=${foreign.id}`), [])

for (const pages of [0, 1.5, 5]) assert.equal((await list(`pages=${pages}`)).statusCode, 400)
const batch = `${url}&pages=4`
assert.equal((await app.inject({ method: "GET", url: batch })).statusCode, 401)
assert.equal((await app.inject({ method: "GET", headers, url: batch.replace(userId, "other") })).statusCode, 403)
assert.equal((await app.inject({ method: "GET", headers, url: batch.replace("limit=60", "limit=61") })).statusCode, 400)
console.log("  ok  合并页与单页结果一致，页数、单页容量、身份和归属校验生效")

// 同一玩家的 241 张实例只算 3 个图鉴条目。第四个定义仅别人拥有。
await db.insert(cards).values({
  id: "af-4", name: "af-4", rarity: "C", job: "mage", country: "JP", no: 4, total: 4, cardType: "pool",
})
await db.insert(userCards).values({ userId: "other", cardId: "af-4", serial: 1 })
const codex = `/users/${userId}/codex?sort=name`
for (const [query, total, owned, expected] of [
  ["owned=all&limit=2", 4, 3, ["af-1", "af-2"]],
  ["owned=owned&country=JP", 2, 2, ["af-1", "af-3"]],
  ["owned=unseen&rarity=C", 1, 1, ["af-4"]],
  ["owned=unseen&offset=5", 1, 3, []],
  ["q=af-4", 1, 0, ["af-4"]],
  ["q=af-9", 0, 0, []],
] as const) {
  const res = await app.inject({ headers, url: `${codex}&${query}` })
  assert.equal(res.statusCode, 200)
  const data = res.json().data
  assert.equal(data.total, total)
  assert.equal(data.ownedTotal, owned)
  assert.deepEqual(data.rows.map((row: { id: string }) => row.id), expected)
  for (const row of data.rows) {
    assert.equal(row.owned, row.id !== "af-4")
    assert.equal(row.ownedPreview !== null, row.owned)
  }
}
assert.equal((await app.inject({ url: codex })).statusCode, 401)
assert.equal((await app.inject({ headers, url: codex.replace(userId, "other") })).statusCode, 403)
console.log("  ok  图鉴统计去重、筛选、翻页、预览和玩家隔离")

const { ACCEPT_LEGACY_SESSION, SESSION_TTL_MS } = await import("../src/auth/env")
const legacy = `${userId}.${sign(userId)}`
assert.ok(isLegacySession(legacy))
assert.equal(readSession(legacy), ACCEPT_LEGACY_SESSION ? userId : null)
const expired = makeSession(userId, Date.now() - SESSION_TTL_MS - 1)
for (const cookie of [expired, `${legacy}x`]) {
  const res = await app.inject({
    method: "GET", headers: { cookie: `${COOKIE_NAME}=${cookie}` }, url: `/users/${userId}/cards`,
  })
  assert.equal(res.statusCode, 401)
}
console.log("  ok  旧会话兼容开关、过期和签名错误")

// 战力、分组用独立账号，不与上面的 241 张实例混用。
{
  const userId = "bp-filter-user"
  const headers = { cookie: `${COOKIE_NAME}=${makeSession(userId)}` }
  await db.insert(users).values({ id: userId, username: userId })
  await db.insert(userCards).values(specs.map(({ id }) => ({ userId, cardId: id, serial: 600 })))

  // 战力排序 / 只看重复 / 折叠重复 / 最低战力：都走先排好 id 再取整行的路径，翻页要和一次取全一致
  const { battlePowerOf } = await import("@choke/shared/battle/types")
  const { chipPowerBonus, subStatTotals } = await import("@choke/shared/mod-chips/rules")
  const { cardSkillsFromRefs } = await import("@choke/shared/skills")
  await db.insert(userCards).values([
    { userId, cardId: "af-1", serial: 601, level: 7 },
    { userId, cardId: "af-3", serial: 601, level: 3, foil: true },
  ])
  type Row = {
    userCardId: number
    id: string
    job: string
    rarity: string
    level: number
    constellation: number
    rollBp: number
    skillRefs: { skillId: string }[]
    chips: unknown
    trait: string | null
    stackCount?: number
  }
  async function page(query: string) {
    const res = await app.inject({
      method: "GET",
      url: `/users/${userId}/cards?${query}`,
      headers,
    })
    assert.equal(res.statusCode, 200, res.body)
    return res.json().data as { total: number; rows: Row[] }
  }
  const bpOf = (row: Row) => {
    const chips = (row.chips as never[]) ?? []
    return battlePowerOf({
      isHero: false,
      job: row.job,
      rarity: row.rarity,
      level: row.level,
      constellation: row.constellation,
      rollBp: row.rollBp,
      mods: (chips as { kind: string }[]).map((c) => c.kind),
      chipPower: chipPowerBonus(chips as never),
      ...(chips.length > 0 ? { chipSubs: subStatTotals(chips as never) } : {}),
      skills: cardSkillsFromRefs(row.skillRefs ?? []),
      trait: row.trait,
    } as never)
  }

  const byBp = await page("sort=bp")
  assert.equal(byBp.total, 5)
  const powers = byBp.rows.map(bpOf)
  assert.deepEqual(powers, [...powers].sort((a, b) => b - a), "sort=bp 默认战力从高到低")
  const byBpAsc = await page("sort=bp&order=asc")
  const powersAsc = byBpAsc.rows.map(bpOf)
  assert.deepEqual(powersAsc, [...powersAsc].sort((a, b) => a - b), "order=asc 战力从低到高")

  const firstTwo = await page("sort=bp&limit=2&offset=0")
  const nextTwo = await page("sort=bp&limit=2&offset=2")
  const lastOne = await page("sort=bp&limit=2&offset=4")
  assert.equal(firstTwo.total, 5)
  assert.deepEqual(
    [...firstTwo.rows, ...nextTwo.rows, ...lastOne.rows].map((row) => row.userCardId),
    byBp.rows.map((row) => row.userCardId),
    "分页拼起来和一次取全的顺序一致"
  )

  const duplicates = await page("duplicatesOnly=1")
  assert.equal(duplicates.total, 4)
  assert.deepEqual([...new Set(duplicates.rows.map((row) => row.id))].sort(), ["af-1", "af-3"])
  const duplicatesOfL = await page("duplicatesOnly=1&rarity=L")
  assert.equal(duplicatesOfL.total, 2, "重复按全部卡统计，不被稀有度筛选影响")
  assert.equal((await page("duplicatesOnly=0")).total, 5)

  const grouped = await page("groupDuplicates=1&sort=bp")
  assert.equal(grouped.total, 4, "af-1 两张折成一组；af-3 普通和闪卡各一组")
  assert.equal(grouped.rows.find((row) => row.id === "af-1")?.stackCount, 2)
  const groupedSecondPage = await page("groupDuplicates=1&sort=bp&limit=3&offset=3")
  assert.equal(groupedSecondPage.rows.length, 1)

  assert.equal((await page("minPower=1")).total, 5)
  assert.equal((await page("minPower=1000000")).total, 0)
  console.log("  ok  战力排序 / 只看重复 / 折叠重复分页一致")

  // 战力列的失效：升级、装芯片、芯片强化、卡池侧改稀有度，都要让 bp 作废并在下次读取时补算
  const { userModChips, userCardModSlots } = await import("../src/db/schema")
  const bpOfCard = async (id: number) =>
    (await db.select({ bp: userCards.bp }).from(userCards).where(eq(userCards.id, id)))[0]!.bp
  const target = byBp.rows[byBp.rows.length - 1]!
  assert.notEqual(await bpOfCard(target.userCardId), null, "读过一次后 bp 已落库")
  await db.update(userCards).set({ level: 40 }).where(eq(userCards.id, target.userCardId))
  assert.equal(await bpOfCard(target.userCardId), null, "升级后 bp 作废")
  const afterLevel = await page("sort=bp&limit=1")
  assert.equal(afterLevel.rows[0]!.userCardId, target.userCardId, "升到 40 级后战力排到第一")
  assert.notEqual(await bpOfCard(target.userCardId), null, "读取后补算")

  const [chip] = await db
    .insert(userModChips)
    .values({ userId, kind: "HD", stars: 5, level: 0, subs: [{ stat: "atk", init: 0.01 }] })
    .returning({ id: userModChips.id })
  await db.insert(userCardModSlots).values({ userCardId: target.userCardId, slot: 1, chipId: chip!.id })
  assert.equal(await bpOfCard(target.userCardId), null, "装上芯片后 bp 作废")
  await page("sort=bp&limit=1")
  const withChip = await bpOfCard(target.userCardId)
  await db.update(userModChips).set({ level: 5 }).where(eq(userModChips.id, chip!.id))
  assert.equal(await bpOfCard(target.userCardId), null, "芯片强化后 bp 作废")
  await page("sort=bp&limit=1")
  assert.ok((await bpOfCard(target.userCardId))! >= withChip!, `强化后的战力不低于强化前：${withChip} -> ${await bpOfCard(target.userCardId)}`)

  await db.update(cards).set({ rarity: "L" }).where(eq(cards.id, target.id))
  assert.equal(await bpOfCard(target.userCardId), null, "卡池侧改稀有度后 bp 作废")
  console.log("  ok  战力列随升级 / 芯片 / 稀有度失效并补算")
}
await app.close()
await dropTestDb()
