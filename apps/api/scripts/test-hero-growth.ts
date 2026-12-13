// pnpm test --only hero-growth —— 本体卡成长：等级上限 80（基础养成同普通卡）、命座上限 12、命座倍率方案 B。
import { basePower } from "@choke/shared/battle/types"
import { RARITY_BASE, heroConstellationFactor } from "@choke/shared/config"
import {
  applyExp,
  applyExpWithBreakthrough,
  breakthroughCoinCost,
  constellationCap,
  expToNext,
  levelCap,
  totalExpAtLevel,
} from "@choke/shared/progression"
import { RESONANCE_TOTAL_CAP } from "@choke/shared/resonance"
import { RARITIES, type Rarity } from "@choke/shared/types"

import { face } from "./lib/battle-bot"

const failures: string[] = []
let count = 0
function check(name: string, ok: boolean, detail = "") {
  count += 1
  if (!ok) failures.push(`${name}${detail ? `：${detail}` : ""}`)
  console.log(`${ok ? "✔" : "✘"} ${name}${!ok && detail ? ` → ${detail}` : ""}`)
}

const hero = (rarity: Rarity, level: number, constellation: number) => ({
  ...face("hero-1", "warrior", rarity, level, constellation, []),
  isHero: true,
})
const normal = (rarity: Rarity, level: number, constellation: number) =>
  face("n-1", "warrior", rarity, level, constellation, [])

// ---------- 1. 上限 ----------
check("等级上限：本体卡 80，和普通卡一样", levelCap(true) === 80 && levelCap(false) === 80)
check("命座上限：本体卡 12，普通卡 6", constellationCap(true) === 12 && constellationCap(false) === 6)

// ---------- 2. 经验：本体卡按 Prismatic 的表，和稀有度无关 ----------
check(
  "经验：本体卡 1→80 总量等于 Prismatic 普通卡",
  totalExpAtLevel(80, "C", true) === totalExpAtLevel(80, "Prismatic", false),
  `${totalExpAtLevel(80, "C", true)} vs ${totalExpAtLevel(80, "Prismatic", false)}`,
)
check(
  "经验：本体卡各稀有度升级成本一致",
  RARITIES.every((r) => expToNext(30, r, true) === expToNext(30, "Prismatic", true)),
)
check("经验：Lv12 的本体卡还能继续升", expToNext(12, "R", true) > 0)
{
  const r = applyExp(1, 0, totalExpAtLevel(80, "R", true) + 999, "R", true)
  check("经验：灌满后停在 80，多出的经验作废", r.level === 80 && r.exp === 0 && r.wasted === 999, JSON.stringify(r))
}

// ---------- 3. 战力：等级和普通卡同一条线 ----------
check(
  "战力：本体卡 0 命时和同稀有度同等级普通卡一样",
  RARITIES.every((r) => basePower(hero(r, 50, 0)) === basePower(normal(r, 50, 0))),
)
check("战力：本体卡升到 80 级会继续变强", basePower(hero("L", 80, 0)) > basePower(hero("L", 12, 0)) * 3)

// ---------- 4. 命座倍率 ----------
check("命座：0 命倍率 1", RARITIES.every((r) => heroConstellationFactor(r, 0) === 1))
check(
  "命座：1~6 命和同稀有度普通卡完全一样",
  RARITIES.every((r) => [0, 1, 2, 3, 4, 5, 6].every((n) => basePower(hero(r, 80, n)) === basePower(normal(r, 80, n)))),
)
check(
  "命座：7~12 命严格递增",
  RARITIES.every((r) => Array.from({ length: 6 }, (_, i) => heroConstellationFactor(r, 7 + i)).every((v, i, a) => v > (i === 0 ? heroConstellationFactor(r, 6) : a[i - 1]!))),
)
{
  const prismaticFull = RARITY_BASE.Prismatic * 1.96 * 1.5
  const powers = RARITIES.map((r) => RARITY_BASE[r] * heroConstellationFactor(r, 12))
  check(
    "命座：任何稀有度的本体 12 命都落在 Prismatic 普通卡满命 ×1.5",
    powers.every((p) => Math.abs(p - prismaticFull) < 1e-6),
    powers.join(","),
  )
  check(
    "命座：本体 12 命 Lv80 是 Prismatic 普通卡 6 命 Lv80 的 1.5 倍",
    (() => {
      const ratio = basePower(hero("C", 80, 12)) / basePower(normal("Prismatic", 80, 6))
      return ratio > 1.499 && ratio < 1.501
    })(),
  )
  check(
    "命座：Prismatic 本体 6 命到 12 命涨 50%",
    (() => {
      const ratio = basePower(hero("Prismatic", 80, 12)) / basePower(hero("Prismatic", 80, 6))
      return ratio > 1.499 && ratio < 1.501
    })(),
  )
}
check("命座：超过上限按上限算", heroConstellationFactor("R", 99) === heroConstellationFactor("R", 12))

// ---------- 5. 共鸣与突破 ----------
check("共鸣：总槽位上限 12，和本体命座上限一致", RESONANCE_TOTAL_CAP === constellationCap(true))
check(
  "突破：本体卡和普通卡一样收金币",
  breakthroughCoinCost(40) === 300 && breakthroughCoinCost(70) === 700 && breakthroughCoinCost(30) === 0,
)
{
  const r = applyExpWithBreakthrough(40, 0, totalExpAtLevel(80, "R", true), "R", true, 0)
  check("突破：本体卡 40 级没金币会停住", r.level === 40 && r.blockedCost === 300, JSON.stringify(r))
}

console.log(`\n${count} 项检查，未通过 ${failures.length}`)
if (failures.length > 0) {
  console.log(failures.map((f) => `  - ${f}`).join("\n"))
  process.exit(1)
}
