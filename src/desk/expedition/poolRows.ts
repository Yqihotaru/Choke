import { battlePower } from "@/card/data"
import type { CardFaceData } from "@/card/types"
import type { HudOption } from "@/desk/hud/HudSelect"
import { toFace, type ApiUserCard } from "@/desk/session/api"
import { cardBattleStats } from "@/flat/expedition/metrics"
import { traitsOf } from "@choke/shared/auto-lineup"
import { RARITIES, type Rarity } from "@choke/shared/types"

/** 卡池里的一张卡：远征准备页和配队页共用，排序要用的数先算好 */
export interface PoolRow {
  row: ApiUserCard
  face: CardFaceData
  power: number
  hp: number
  isHero: boolean
  skillIds: string[]
  /** 技能强度：卡上技能的 power 之和（和 flat 版排序一致） */
  skillStrength: number
}

export function toPoolRow(row: ApiUserCard): PoolRow {
  const face = toFace(row)
  const skillIds = face.skills.map((skill) => skill.id)
  return {
    row,
    face,
    power: battlePower(face),
    hp: cardBattleStats(face, row.userCardId).hpContribution,
    isHero: !!face.isHero,
    skillIds,
    skillStrength: traitsOf(skillIds).skillStrength,
  }
}

export type PoolSortKey = "power" | "hp" | "skill" | "level" | "rarity" | "pp"

const SORT_LABEL: Record<PoolSortKey, string> = {
  power: "战力",
  hp: "HP 贡献",
  skill: "技能强度",
  level: "等级",
  rarity: "稀有度",
  pp: "PP",
}

export const POOL_SORT_OPTIONS: HudOption<PoolSortKey>[] = (
  Object.keys(SORT_LABEL) as PoolSortKey[]
).map((key) => ({ value: key, label: SORT_LABEL[key] }))

const RARITY_RANK = Object.fromEntries(
  RARITIES.map((rarity, index) => [rarity, index])
) as Record<Rarity, number>

function sortValue(r: PoolRow, key: PoolSortKey): number {
  switch (key) {
    case "power":
      return r.power
    case "hp":
      return r.hp
    case "skill":
      return r.skillStrength
    case "level":
      return r.row.level
    case "pp":
      return Number(r.row.pp ?? 0)
    case "rarity":
      return RARITY_RANK[r.row.rarity]
  }
}

/**
 * 排卡池：用不了的卡（blocked 返回 true）排到最后，其余按所选的键，
 * 同分再按战力、实例 id 定住顺序。返回新数组。
 */
export function sortPool(
  rows: readonly PoolRow[],
  key: PoolSortKey,
  desc: boolean,
  blocked: (r: PoolRow) => boolean
): PoolRow[] {
  const dir = desc ? -1 : 1
  const rank = (r: PoolRow) => (blocked(r) ? 1 : 0)
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (sortValue(a, key) - sortValue(b, key)) * dir ||
      b.power - a.power ||
      a.row.userCardId - b.row.userCardId
  )
}

/** 卡池里每种稀有度有几张：稀有度筛选只列有的 */
export function rarityCounts(rows: readonly PoolRow[]): Map<Rarity, number> {
  const counts = new Map<Rarity, number>()
  for (const r of rows)
    counts.set(r.row.rarity, (counts.get(r.row.rarity) ?? 0) + 1)
  return counts
}
