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
const { users, cards, userCards } = await import("../src/db/schema")
const { COOKIE_NAME, makeSession } = await import("../src/auth/osu")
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

// 搜索词里的 NUL 字节 PostgreSQL 存不下：校验阶段拦成 400，不变 500
assert.equal((await list("q=a%00b")).statusCode, 400)
console.log("  ok  搜索词含 NUL 返回 400")

// 战力排序 / 只看重复 / 折叠重复 / 最低战力：都走先排好 id 再取整行的路径，翻页要和一次取全一致
const { battlePowerOf } = await import("@choke/shared/battle/types")
const { chipPowerBonus } = await import("@choke/shared/mod-chips/rules")
await db.insert(userCards).values([
  { userId, cardId: "af-1", serial: 2, level: 7 },
  { userId, cardId: "af-3", serial: 2, level: 3, foil: true },
])
type Row = {
  userCardId: number
  id: string
  rarity: string
  level: number
  constellation: number
  rollBp: number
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
const bpOf = (row: Row) =>
  battlePowerOf({
    isHero: false,
    rarity: row.rarity,
    level: row.level,
    constellation: row.constellation,
    rollBp: row.rollBp,
    chipPower: chipPowerBonus((row.chips as never) ?? []),
    trait: row.trait,
  } as never)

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
await app.close()
await dropTestDb()
