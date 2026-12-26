import { battlePower } from "@/card/data"
import type { CardFaceData } from "@/card/types"
import type { HudOption } from "@/desk/hud/HudSelect"
import { toFace, type ApiUserCard } from "@/desk/session/api"
import { cardBattleStats } from "@/expedition/metrics"
import { traitsOf, type CardTraits } from "@choke/shared/auto-lineup"
import { RARITIES, type Rarity } from "@choke/shared/types"
import { translate } from "@/i18n/messages"
import { getLocale } from "@/i18n/locale"

/** 卡池里的一张卡：远征准备页和配队页共用，排序要用的数先算好 */
export interface PoolRow {
  row: Pick<
    ApiUserCard,
    | "userCardId" | "uuid" | "name" | "job" | "rarity" | "level" | "pp"
    | "country" | "foil" | "cardType" | "listed" | "locked"
  >
  face: CardFaceData
  power: number
  hp: number
  isHero: boolean
  skillIds: string[]
  traits: CardTraits
}

export function toPoolRow(row: ApiUserCard) {
  const face = toFace(row)
  const skillIds = face.skills.map((skill) => skill.id)
  return {
    row,
    face,
    power: battlePower(face),
    hp: cardBattleStats(face, row.userCardId).hpContribution,
    isHero: !!face.isHero,
    skillIds,
    traits: traitsOf(skillIds),
  }
}

/** 远征只留排序和筛选用的实例字段。卡组右键详情仍需完整的原行。 */
export function toExpeditionRow(row: ApiUserCard): PoolRow {
  const { userCardId, uuid, name, job, rarity, level, pp, country, foil, cardType, listed, locked } = row
  const result: PoolRow = toPoolRow(row)
  result.row = { userCardId, name, job, rarity, level, pp, country, foil, cardType, listed, locked }
  if (uuid !== undefined) result.row.uuid = uuid
  return result
}

export type PoolSortKey = "power" | "hp" | "skill" | "level" | "rarity" | "pp"

const SORT_LABEL: Record<PoolSortKey, string> = {
  get power() {
    return translate(getLocale(), "desk.expedition.sortPower")
  },
  get hp() {
    return translate(getLocale(), "desk.expedition.sortHp")
  },
  get skill() {
    return translate(getLocale(), "desk.expedition.sortSkill")
  },
  get level() {
    return translate(getLocale(), "desk.expedition.sortLevel")
  },
  get rarity() {
    return translate(getLocale(), "desk.expedition.sortRarity")
  },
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
      return r.traits.skillStrength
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
  // 权限和占用状态每张只判断一次，避免在排序比较中反复查。
  const usable: PoolRow[] = []
  const excluded: PoolRow[] = []
  for (const row of rows) {
    if (blocked(row)) excluded.push(row)
    else usable.push(row)
  }
  const compare = (a: PoolRow, b: PoolRow) =>
    (sortValue(a, key) - sortValue(b, key)) * dir ||
    b.power - a.power ||
    a.row.userCardId - b.row.userCardId
  return usable.sort(compare).concat(excluded.sort(compare))
}

/** 卡池里每种稀有度有几张：稀有度筛选只列有的 */
export function rarityCounts(rows: readonly PoolRow[]): Map<Rarity, number> {
  const counts = new Map<Rarity, number>()
  for (const r of rows)
    counts.set(r.row.rarity, (counts.get(r.row.rarity) ?? 0) + 1)
  return counts
}
