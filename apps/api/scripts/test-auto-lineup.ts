// pnpm test:auto-lineup —— 一键配队：职业保底、属性和侧面支援筛选、补位优先新属性、结果固定。
import assert from "node:assert/strict"

import { autoLineup, traitsOf, type AutoCard } from "@choke/shared/auto-lineup"
import { SKILLS } from "@choke/shared/skills"
import type { Element, Job, Rarity } from "@choke/shared/types"

const attackOf = (element: Element) => {
  const def = Object.values(SKILLS).find((s) => s.element === element && (s.power ?? 0) > 0 && !s.supportDef)
  assert.ok(def, `缺少 ${element} 属性攻击技能`)
  return def.id
}
const sideId = Object.values(SKILLS).find((s) => s.supportDef)?.id
assert.ok(sideId, "缺少带侧面支援的技能")

const fire = attackOf("fire")
const other = Object.values(SKILLS).find((s) => s.element !== "fire" && (s.power ?? 0) > 0 && !s.supportDef)!

const card = (key: number, job: Job, power: number, skillIds: string[] = [], rarity: Rarity = "R"): AutoCard => ({
  key,
  job,
  rarity,
  power,
  skillIds,
})
const keys = (picks: ReturnType<typeof autoLineup>) => picks.map((p) => p.key)

let count = 0
const failures: string[] = []
async function test(name: string, fn: () => void) {
  count += 1
  try {
    fn()
    console.log(`  ok  ${name}`)
  } catch (error) {
    failures.push(name)
    console.log(`FAIL  ${name}`)
    console.log(error)
  }
}

console.log("auto lineup tests")

await test("特征：属性去重、侧面支援识别、技能强度按 power 求和", () => {
  const t = traitsOf([fire, fire, sideId!])
  assert.deepEqual(t.elements.sort(), [...new Set(["fire", SKILLS[sideId!]!.element])].sort())
  assert.equal(t.sideSupport, true)
  assert.equal(t.skillStrength, (SKILLS[fire]!.power ?? 0) + (SKILLS[sideId!]!.power ?? 0))
  assert.equal(traitsOf([]).sideSupport, false)
})

await test("一键配队：数量对，每个职业先保底一张（按站位排好）", () => {
  const pool = [
    card(1, "tank", 100),
    card(2, "warrior", 300),
    card(3, "mage", 200),
    card(4, "support", 150),
    card(5, "warrior", 250),
  ]
  const picks = autoLineup(pool, 4)
  assert.deepEqual(keys(picks), [1, 2, 3, 4])
  assert.deepEqual(
    picks.map((p) => p.role),
    ["job", "job", "job", "job"],
  )
})

await test("名额不够时，职业保底之外按战力补；卡池不够就少选", () => {
  const pool = [card(1, "warrior", 300), card(2, "warrior", 200), card(3, "mage", 100)]
  assert.deepEqual(keys(autoLineup(pool, 4)), [1, 2, 3])
  assert.equal(autoLineup(pool, 4).length, 3)
})

await test("筛选：品质、职业只保留符合条件的卡", () => {
  const pool = [card(1, "warrior", 300, [], "Mythic"), card(2, "warrior", 200), card(3, "mage", 100)]
  assert.deepEqual(keys(autoLineup(pool, 4, { rarities: ["Mythic"] })), [1])
  assert.deepEqual(keys(autoLineup(pool, 4, { jobs: ["mage"] })), [3])
})

await test("筛选：属性——卡上任一技能是该属性即可（属性强势）", () => {
  const pool = [
    card(1, "warrior", 400, [other.id]),
    card(2, "warrior", 300, [fire]),
    card(3, "mage", 200, [fire, other.id]),
  ]
  assert.deepEqual(keys(autoLineup(pool, 4, { elements: ["fire"] })), [2, 3])
})

await test("筛选：侧面支援（侧面支援强势）只留带支援技能的卡", () => {
  const pool = [card(1, "warrior", 400, [fire]), card(2, "support", 100, [sideId!]), card(3, "tank", 300, [sideId!])]
  assert.deepEqual(keys(autoLineup(pool, 4, { sideSupportOnly: true })), [3, 2])
})

await test("补位：前三名里有新属性就优先选它，哪怕它没有排第一", () => {
  const pool = [
    card(1, "warrior", 500, [fire]),
    card(2, "mage", 490, [fire]),
    card(3, "tank", 480, [fire]),
    card(4, "support", 470, [fire]),
    card(5, "warrior", 300, [fire]),
    card(6, "mage", 200, [other.id]),
  ]
  // 四个职业各保底一张后还剩 1 个名额：剩下的 5（战力 300，全是火）和 6（战力 200，带新属性）里，6 胜出
  assert.deepEqual(keys(autoLineup(pool, 5)), [3, 1, 2, 6, 4])
})

await test("补位：新属性排在第四名以后不算数，只看前三名的排名", () => {
  const pool = [
    card(1, "warrior", 500, [fire]),
    card(2, "mage", 490, [fire]),
    card(3, "tank", 480, [fire]),
    card(4, "support", 470, [fire]),
    card(5, "warrior", 300, [fire]),
    card(7, "mage", 290, [fire]),
    card(8, "mage", 280, [fire]),
    card(6, "mage", 10, [other.id]),
  ]
  // 剩下的前三名 5、7、8 都没有新属性，于是取排名第一的 5；6 排在第四，不参与
  assert.deepEqual(keys(autoLineup(pool, 5)), [3, 1, 5, 2, 4])
})

await test("结果固定：同样的输入永远得到同样的结果", () => {
  const pool = [card(9, "warrior", 300), card(3, "warrior", 300), card(5, "mage", 300), card(7, "mage", 300)]
  const a = keys(autoLineup(pool, 3))
  const b = keys(autoLineup([...pool].reverse(), 3))
  assert.deepEqual(a, b)
  assert.deepEqual(a, [3, 5, 7])
})

console.log(`\n${count} 项检查，未通过 ${failures.length}`)
if (failures.length > 0) {
  console.log(failures.join("\n"))
  process.exit(1)
}
