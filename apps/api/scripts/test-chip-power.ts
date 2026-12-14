/**
 * 战力（BP）的纯逻辑测试：芯片小词条只算攻/防/血的平均，暴击等不进战力；有上限；
 * 卡面 MOD 标签按槽位顺序从芯片推出；BP 只由这一张卡自己的数值决定。不碰数据库。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-chip-power.ts
 */
import assert from "node:assert/strict"

import { faceFromDef, type CardDef } from "@choke/shared/card-def"
import { basePower, battlePowerBreakdown, battlePowerOf } from "@choke/shared/battle/types"
import { SUB_STAT_CARD_CAP, chipPowerBonus, type ChipSnapshot } from "@choke/shared/mod-chips/rules"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`  ok  ${name}`)
}

function chip(id: number, kind: ChipSnapshot["kind"], subs: ChipSnapshot["subs"]): ChipSnapshot {
  return { id, kind, stars: 1, level: 0, subs }
}

const def = { id: "pool-power", name: "测试", rarity: "R", job: "mage", no: 1, total: 100, version: 1 } as CardDef
const plain = faceFromDef(def, {})

test("没有芯片：战力加成为 0，BP 等于基础强度", () => {
  assert.equal(chipPowerBonus([]), 0)
  assert.equal(plain.chipPower, 0)
  assert.equal(battlePowerOf(plain), Math.round(basePower(plain)))
})

test("只有暴击的小词条不进战力", () => {
  assert.equal(chipPowerBonus([chip(1, "HR", [{ stat: "crit", init: 0.05 }])]), 0)
})

test("攻击小词条计入战力，且 BP 比基础强度高", () => {
  const bonus = chipPowerBonus([chip(2, "HD", [{ stat: "atk", init: 0.06 }])])
  assert.ok(bonus > 0)
  const face = faceFromDef(def, { chips: [chip(2, "HD", [{ stat: "atk", init: 0.06 }])] })
  assert.equal(face.chipPower, bonus)
  assert.ok(battlePowerOf(face) > battlePowerOf(plain))
})

test("小词条总量有上限：攻防血平均不超过 SUB_STAT_CARD_CAP / 3", () => {
  const big = [
    chip(3, "DT", [{ stat: "atk", init: 0.2 }, { stat: "def", init: 0.2 }]),
    chip(4, "SD", [{ stat: "hp", init: 0.2 }, { stat: "atk", init: 0.2 }]),
    chip(5, "EZ", [{ stat: "def", init: 0.2 }, { stat: "hp", init: 0.2 }]),
  ]
  assert.ok(chipPowerBonus(big) <= SUB_STAT_CARD_CAP / 3 + 1e-4)
})

test("卡面 MOD 标签按槽位顺序从芯片推出", () => {
  const face = faceFromDef(def, {
    chips: [chip(6, "HR", []), chip(7, "DT", []), chip(8, "NF", [])],
  })
  assert.deepEqual(face.mods, ["HR", "DT", "NF"])
})

test("同一张卡的 BP 只由它自己的数值决定，重复计算结果一致", () => {
  const face = faceFromDef(def, { chips: [chip(9, "FL", [{ stat: "hp", init: 0.05 }])] })
  assert.equal(battlePowerOf(face), battlePowerOf(face))
})

test("法师装智力小词条比装等量攻击小词条 BP 涨得多", () => {
  const mageInt = faceFromDef(def, { level: 80, chips: [chip(10, "HD", [{ stat: "int", init: 0.06 }])] })
  const mageAtk = faceFromDef(def, { level: 80, chips: [chip(11, "HD", [{ stat: "atk", init: 0.06 }])] })
  assert.ok(battlePowerOf(mageInt) > battlePowerOf(mageAtk))
})

test("暴击与爆伤词条、穿透/维护词条会真实提升 BP", () => {
  const plain80 = faceFromDef(def, { level: 80 })
  const critBuild = faceFromDef(def, {
    level: 80,
    chips: [chip(12, "HR", [{ stat: "crit", init: 0.045 }, { stat: "critDmg", init: 0.12 }])],
  })
  const penBuild = faceFromDef(def, {
    level: 80,
    chips: [chip(13, "DT", [{ stat: "pen", init: 0.06 }, { stat: "upkeep", init: 0.03 }])],
  })
  assert.ok(battlePowerOf(critBuild) > battlePowerOf(plain80))
  assert.ok(battlePowerOf(penBuild) > battlePowerOf(plain80))
})

test("白板四职业同稀有度同等级同BP基准一致", () => {
  const jobs = ["tank", "warrior", "mage", "support"] as const
  const bps = jobs.map((job) =>
    battlePowerOf(faceFromDef({ ...def, id: `pool-${job}`, job }, { level: 1 })),
  )
  assert.ok(Math.max(...bps) - Math.min(...bps) <= 1)
})

test("技能评估：法师带同职业元素技比带错物理技 BP 更高", () => {
  const fireMage = faceFromDef(def, {
    level: 80,
    skillRefs: [{ skillId: "mage_ice_zero" }],
  })
  const mismatchedMage = faceFromDef(def, {
    level: 80,
    skillRefs: [{ skillId: "berserker_zero" }],
  })
  const bdGood = battlePowerBreakdown(fireMage)
  const bdBad = battlePowerBreakdown(mismatchedMage)
  assert.equal(bdBad.skillKit.summary.hasMismatch, true)
  assert.ok(bdGood.total > bdBad.total)
})

console.log(`\n${passed} chip-power tests passed`)
