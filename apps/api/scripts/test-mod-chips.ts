// pnpm test:mod-chips —— MOD 胚子的纯函数：装备规则、联合机制、小词条上限、掉落掷骰、升级与分解。不碰数据库。
import assert from "node:assert/strict"

import { rollChipDrafts } from "@choke/shared/mod-chips/roll"
import { BASE_SLOTS, FREE_MAX_RARITY, allocationCost, allocationError } from "@choke/shared/expedition-points"
import {
  CHIP_MAX_LEVEL,
  SD_DAMAGE_CAP,
  SUB_STAT_CARD_CAP,
  SUB_STAT_RANGE,
  SUB_STATS,
  activeSynergies,
  buildModEffects,
  chipDismantleMaterial,
  chipSubValue,
  chipUpgradeCost,
  loadoutError,
  sdDamageBonus,
  subStatTotals,
  chaseDamage,
  type ChipSnapshot,
} from "@choke/shared/mod-chips/rules"

let count = 0
function test(name: string, fn: () => void) {
  fn()
  count += 1
  console.log(`  ✓ ${name}`)
}

function chip(id: number, kind: ChipSnapshot["kind"], stars: ChipSnapshot["stars"], level: number, stats: SubStatInit[]): ChipSnapshot {
  return { id, kind, stars, level, subs: stats }
}
type SubStatInit = ChipSnapshot["subs"][number]

test("装备规则：类型不重复、互斥、最多 3 个", () => {
  assert.equal(loadoutError(["HD", "DT", "NF"]), null)
  assert.match(loadoutError(["HD", "HD"]) ?? "", /只能装 1 个/)
  assert.match(loadoutError(["HR", "EZ"]) ?? "", /互斥/)
  assert.match(loadoutError(["SD", "NF"]) ?? "", /互斥/)
  assert.match(loadoutError(["HD", "DT", "NF", "FL"]) ?? "", /最多 3 个/)
})

test("联合机制：成对即亮；三连三角同时点亮 3 组", () => {
  assert.deepEqual(activeSynergies(["HD", "DT"]), ["hd-dt"])
  assert.deepEqual(activeSynergies(["HD", "HR", "DT"]).sort(), ["hd-dt", "hd-hr", "hr-dt"].sort())
  assert.deepEqual(activeSynergies(["DT", "FL"]), [])
})

test("小词条合计压到 20% 以内，不炸穿底盘", () => {
  const max = (id: number) =>
    chip(id, "DT", 5, 5, [
      { stat: "atk", init: SUB_STAT_RANGE.atk[1] },
      { stat: "def", init: SUB_STAT_RANGE.def[1] },
    ])
  const totals = subStatTotals([max(1), max(2), max(3)])
  const sum = SUB_STATS.reduce((acc, stat) => acc + totals[stat], 0)
  assert.ok(sum <= SUB_STAT_CARD_CAP + 1e-9, `合计 ${sum} 超过上限`)
})

test("小词条数值：Lv0 为初始档位，满级为范围上限", () => {
  const sub = { stat: "crit" as const, init: 0.02 }
  assert.equal(chipSubValue(sub, 3, 0), 0.02)
  assert.equal(chipSubValue(sub, 3, CHIP_MAX_LEVEL[3]), SUB_STAT_RANGE.crit[1])
})

test("战斗效果：没有胚子返回 null；DT 给 Combo，HR 提高暴击倍率", () => {
  assert.equal(buildModEffects([]), null)
  const fx = buildModEffects([chip(1, "DT", 1, 0, []), chip(2, "HR", 1, 0, [])])!
  assert.equal(fx.comboBonus, 1)
  assert.ok(Math.abs(fx.critMult - 1.65) < 1e-9)
  assert.equal(fx.nfCharges, 0)
})

test("掷骰：同种子同结果，类型与小词条数量符合星级", () => {
  const specs = [
    { stars: 1 as const, count: 2 },
    { stars: 5 as const, count: 1 },
  ]
  const a = rollChipDrafts("seed-x", "reward-chips", specs)
  const b = rollChipDrafts("seed-x", "reward-chips", specs)
  assert.deepEqual(a, b)
  assert.equal(a.length, 3)
  assert.equal(a[0]!.subs.length, 1)
  assert.equal(a[2]!.subs.length, 2)
  for (const draft of a) {
    for (const sub of draft.subs) {
      const [low, high] = SUB_STAT_RANGE[sub.stat]
      assert.ok(sub.init >= low && sub.init <= high, `${sub.stat} 初始值越界`)
    }
  }
})

test("升级与分解的数值递增，满级判断由调用方用 CHIP_MAX_LEVEL 完成", () => {
  assert.ok(chipUpgradeCost(2).coins > chipUpgradeCost(1).coins)
  assert.ok(chipUpgradeCost(2).material > chipUpgradeCost(1).material)
  assert.ok(chipDismantleMaterial(3) > chipDismantleMaterial(0))
})

test("SD 单件：损血每 10% 加 4%，封顶 24%", () => {
  assert.equal(sdDamageBonus(0), 0)
  assert.ok(Math.abs(sdDamageBonus(0.25) - 0.08) < 1e-9)
  assert.ok(Math.abs(sdDamageBonus(1) - SD_DAMAGE_CAP) < 1e-9)
})

test("MOD 携带名额已取消：出征分配不再有名额花费", () => {
  const base = { slots: BASE_SLOTS, apUpgrade: false, maxRarity: FREE_MAX_RARITY }
  assert.equal(allocationError(base, 99), null)
  assert.equal(allocationCost(base), 0)
})

test("HD+DT 追击：0.3× 固定段并 +1 Combo；NF+FL 追击随已损血递增并封顶于 ATK", () => {
  assert.deepEqual(chaseDamage({ attack: 1000, lostRatio: 0, hdDt: true, nfFl: false }), { amount: 300, combo: 1 })
  assert.deepEqual(chaseDamage({ attack: 1000, lostRatio: 0, hdDt: false, nfFl: false }), { amount: 0, combo: 0 })
  assert.equal(chaseDamage({ attack: 1000, lostRatio: 0.2, hdDt: false, nfFl: true }).amount, 100)
  assert.equal(chaseDamage({ attack: 1000, lostRatio: 1, hdDt: false, nfFl: true }).amount, 300)
  assert.equal(chaseDamage({ attack: 1000, lostRatio: -0.5, hdDt: false, nfFl: true }).amount, 0)
  assert.equal(chaseDamage({ attack: 1000, lostRatio: 0.5, hdDt: true, nfFl: true }).amount, 550)
  assert.equal(chaseDamage({ attack: 1000, lostRatio: 0.5, hdDt: true, nfFl: true }).combo, 1)
})

console.log(`\n${count} mod-chips tests passed`)
