import type { Job } from "./types"

/** 吞噬共鸣属性：与设计文档 v0.3 §7.5 一致 */
export const RESONANCE_ATTRIBUTES = ["ATK", "DEF", "SPD", "CRIT"] as const
export type ResonanceAttribute = (typeof RESONANCE_ATTRIBUTES)[number]

/** 每次共鸣固定 +50 bp（+0.5%） */
export const RESONANCE_VALUE_BP = 50
/** 单属性最多叠加 3 次（+1.5%） */
export const RESONANCE_ATTR_CAP = 3
/** 总共鸣槽位上限 12 个（+6.0%），和本体卡命座上限一致 */
export const RESONANCE_TOTAL_CAP = 12

const JOB_PRIMARY_ATTR: Record<Job, ResonanceAttribute> = {
  tank: "DEF",
  warrior: "ATK",
  mage: "CRIT",
  support: "SPD",
}

/** 根据镜像卡的职业计算吞噬后提供的共鸣属性（MOD 不再参与） */
export function resonanceAttributeOf(job: Job): ResonanceAttribute {
  return JOB_PRIMARY_ATTR[job]
}

export interface ResonanceRecord {
  sourceCardId: string
  attribute: ResonanceAttribute
  valueBp: number
  slot: number
}

export interface ResonanceSummary {
  totalBpByAttr: Record<ResonanceAttribute, number>
  countsByAttr: Record<ResonanceAttribute, number>
  totalSlots: number
}

export type ResonanceSummaryMap = Partial<Record<ResonanceAttribute, number>>

/** 计算吞噬共鸣带来的总战力加成比例（50 bp = +0.5% = 0.005，上限 600 bp = +6%） */
export function resonancePowerBonus(resonance?: ResonanceSummaryMap | null): number {
  if (!resonance) return 0
  let totalBp = 0
  for (const attr of RESONANCE_ATTRIBUTES) {
    totalBp += resonance[attr] ?? 0
  }
  return totalBp / 10000
}

export function summarizeResonance(records: readonly ResonanceRecord[]): ResonanceSummary {
  const totalBpByAttr: Record<ResonanceAttribute, number> = { ATK: 0, DEF: 0, SPD: 0, CRIT: 0 }
  const countsByAttr: Record<ResonanceAttribute, number> = { ATK: 0, DEF: 0, SPD: 0, CRIT: 0 }
  for (const r of records) {
    totalBpByAttr[r.attribute] += r.valueBp
    countsByAttr[r.attribute] += 1
  }
  return {
    totalBpByAttr,
    countsByAttr,
    totalSlots: records.length,
  }
}
