import { BENCH_HP_WEIGHT, BENCH_WEIGHT, FIELD_WEIGHT } from "./config"
import { mitigation } from "./rules"
import { calcTeamHpMax, type BattleCard } from "./types"

/**
 * 队伍战斗属性：只对已有的卡面数值做求和与平均，不引入新规则。
 * 攻击/智力按上场 FIELD_WEIGHT、替补 BENCH_WEIGHT 计入，与战斗里的 statOf 口径一致。
 */
export interface TeamBattleStats {
  /** 队伍血量上限（与战斗 teamHpMax 相同：上场 × 5 + 替补 × 1） */
  hpMax: number
  atk: number
  int: number
  /** 上场卡的物理减伤率平均值（由 DEF 算出） */
  physicalReduction: number
  /** 上场卡的魔法减伤率平均值（由 INT 算出） */
  magicReduction: number
  /** 上场卡暴击率平均值（百分数） */
  crit: number
  /** 上场卡命中率平均值（百分数） */
  hit: number
  /** 上场带迅捷被动的卡数 */
  swiftCount: number
}

export function benchHpBonusOf(benchRawHp: readonly number[]): number {
  return Math.round(benchRawHp.reduce((sum, hp) => sum + hp, 0) * BENCH_HP_WEIGHT)
}

export function teamBattleStats(field: BattleCard[], bench: BattleCard[] = []): TeamBattleStats {
  const sumField = (pick: (card: BattleCard) => number) => field.reduce((sum, card) => sum + pick(card), 0)
  const sumBench = (pick: (card: BattleCard) => number) => bench.reduce((sum, card) => sum + pick(card), 0)
  const avgField = (pick: (card: BattleCard) => number) => (field.length === 0 ? 0 : sumField(pick) / field.length)

  return {
    hpMax: field.length === 0 ? 0 : calcTeamHpMax(field, bench),
    atk: Math.round(sumField((card) => card.stats.atk) * FIELD_WEIGHT + sumBench((card) => card.stats.atk) * BENCH_WEIGHT),
    int: Math.round(sumField((card) => card.stats.int) * FIELD_WEIGHT + sumBench((card) => card.stats.int) * BENCH_WEIGHT),
    physicalReduction: avgField((card) => mitigation(card.stats.def * FIELD_WEIGHT)),
    magicReduction: avgField((card) => mitigation(card.stats.int * FIELD_WEIGHT)),
    crit: avgField((card) => card.stats.crit),
    hit: avgField((card) => card.stats.hit),
    swiftCount: field.filter((card) => card.skills.some((skill) => skill.passive && skill.swift)).length,
  }
}
