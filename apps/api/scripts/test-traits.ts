// pnpm test:traits —— 原生特质：词条清单、文案校验、抽取、战斗卡上挂载 id。不碰数据库。
import assert from "node:assert/strict"

import { TRAITS } from "@choke/shared/content"
import { makeCard } from "@choke/shared/card-def"
import { createBattleCard, statsFor } from "@choke/shared/battle/types"
import { TRAIT_IDS, isTraitId, parseTraitContent, rollTraitId } from "@choke/shared/traits"
import traitsRaw from "../../../content/traits.json" with { type: "json" }

let count = 0
function test(name: string, fn: () => void) {
  fn()
  count += 1
  console.log(`  ✔ ${name}`)
}

const entry = { name: "x", quip: "x", effect: "x" }
const wrap = (traits: unknown) => ({ traits })
const allIds = Object.fromEntries(TRAIT_IDS.map((id) => [id, entry]))

const sampleFace = (trait: string | null) =>
  makeCard({ id: "trait-sample", name: "样本", rarity: "R", job: "warrior", level: 10, mods: [], constellation: 0, skills: [], trait })

test("content/traits.json 正好是 14 条，id 与代码清单一致", () => {
  assert.equal(TRAIT_IDS.length, 14)
  assert.deepEqual(Object.keys(TRAITS).sort(), [...TRAIT_IDS].sort())
  for (const def of Object.values(TRAITS)) assert.ok(def.name && def.quip && def.effect)
})

test("词条库拒绝缺少、多出或格式错误的条目", () => {
  const missing: Record<string, typeof entry> = { ...(allIds as Record<string, typeof entry>) }
  delete missing.one_miss_hero
  assert.throws(() => parseTraitContent(wrap(missing)), /校验失败/)
  assert.throws(() => parseTraitContent(wrap({ ...allIds, extra: entry })), /校验失败/)
  assert.throws(() => parseTraitContent(wrap({ ...allIds, mash_master: { ...entry, effect: "" } })), /校验失败/)
  assert.deepEqual(parseTraitContent(traitsRaw), TRAITS)
})

test("isTraitId 只认 14 个 id", () => {
  assert.ok(isTraitId("pp_farmer"))
  assert.ok(!isTraitId("trait-atk"))
  assert.ok(!isTraitId(null))
})

test("rollTraitId 按随机数均匀取词条", () => {
  assert.equal(rollTraitId(() => 0), TRAIT_IDS[0])
  assert.equal(rollTraitId(() => 0.999), TRAIT_IDS[TRAIT_IDS.length - 1])
})

test("战斗卡挂载特质 id；特质本身不改变面板（效果由引擎按 id 处理）", () => {
  const plain = createBattleCard(sampleFace(null), 1, "trait-sample")
  assert.equal(plain.trait, undefined)
  const traited = createBattleCard(sampleFace("group_chatter"), 2, "trait-sample")
  assert.equal(traited.trait, "group_chatter")
  assert.deepEqual(traited.stats, plain.stats)
})

test("未知特质 id 视为无特质", () => {
  const card = createBattleCard(sampleFace("trait-missing"), 3, "trait-sample")
  assert.equal(card.trait, undefined)
  assert.deepEqual(card.stats, statsFor(sampleFace(null), []))
})

console.log(`\n${count} traits tests passed`)
