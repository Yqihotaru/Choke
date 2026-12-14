import type { Mod } from "../types"

/**
 * MOD 芯片规则（Design/MOD 系统 v0.1.md §6、§8）。纯函数，前后端共用。
 * 芯片的随机结果在掉落时一次性掷定，之后只随等级把既有数值拉满，不会再歪词条。
 */

export const MOD_KINDS: readonly Mod[] = ["DT", "HD", "HR", "EZ", "NF", "SD", "FL"]

/** 原版互斥：同一张卡不能同时装这两对 */
export const MOD_MUTEX: readonly (readonly [Mod, Mod])[] = [
  ["HR", "EZ"],
  ["SD", "NF"],
]

export const MOD_SLOT_COUNT = 3

export const SUB_STATS = ["atk", "int", "def", "hp", "crit", "critDmg", "upkeep", "interrupt", "pen"] as const
export type SubStat = (typeof SUB_STATS)[number]

/** 小词条数值范围（小数形式，0.02 = +2%）。见 §8.4 */
export const SUB_STAT_RANGE: Record<SubStat, readonly [number, number]> = {
  atk: [0.02, 0.06],
  int: [0.02, 0.06],
  def: [0.025, 0.075],
  hp: [0.025, 0.075],
  crit: [0.015, 0.045],
  critDmg: [0.04, 0.12],
  upkeep: [0.01, 0.03],
  interrupt: [0.02, 0.05],
  pen: [0.02, 0.06],
}

/** 单卡 3 个芯片的小词条合计上限：+20%，超出按比例压回，防止数值炸穿 */
export const SUB_STAT_CARD_CAP = 0.2

export const CHIP_STARS = [1, 2, 3, 4, 5] as const
export type ChipStars = (typeof CHIP_STARS)[number]

/** 星级只卡「小词条数量」和「强化上限」（§8.5） */
export const CHIP_SUB_COUNT: Record<ChipStars, number> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 2 }
export const CHIP_MAX_LEVEL: Record<ChipStars, number> = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 5 }
/** 5 星芯片的小词条初始档位至少落在范围的这一比例以上（高初始档位） */
export const CHIP_HIGH_TIER_FLOOR = 0.5

export const SYNERGIES = [
  { id: "hd-dt", name: "极速破盾", mods: ["HD", "DT"] },
  { id: "hr-dt", name: "高速硬岩", mods: ["HR", "DT"] },
  { id: "hd-hr", name: "精准读图", mods: ["HD", "HR"] },
  { id: "hr-sd", name: "以命换伤", mods: ["HR", "SD"] },
  { id: "dt-sd", name: "空转蓄爆", mods: ["DT", "SD"] },
  { id: "ez-nf", name: "绝对防线", mods: ["EZ", "NF"] },
  { id: "hd-ez", name: "节奏校准", mods: ["HD", "EZ"] },
  { id: "hd-fl", name: "暗影背板", mods: ["HD", "FL"] },
  { id: "nf-fl", name: "绝境微光", mods: ["NF", "FL"] },
] as const satisfies readonly { id: string; name: string; mods: readonly [Mod, Mod] }[]

export type SynergyId = (typeof SYNERGIES)[number]["id"]

/** 单件与联合的数值（§8.2 / §8.3）。战斗引擎只读这里，调数值改这一处 */
export const FL_INTERRUPT_BONUS = 0.08
export const FL_STATUS_BONUS = 0.08
export const FL_EXECUTE_HP = 0.35
export const FL_EXECUTE_BONUS = 0.12
export const SD_STEP_LOST = 0.1
export const SD_STEP_PCT = 0.04
export const SD_DAMAGE_CAP = 0.24
export const HR_DAMAGE_TAKEN = 0.1
export const HD_TAUNT_WEIGHT = 0.7
export const EZ_DEFENSE_CARRY = 0.05
export const HD_DT_CHASE_RATE = 0.3
export const HD_HR_WEAK_BONUS = 0.12
export const HR_DT_SHELL_COMBO = 5
export const DT_SD_FIRST_HIT = 1.3
export const HR_SD_DAMAGE_TAKEN = 0.15
export const HR_SD_CRIT_ART = 3.6
/** NF+FL 破甲追击：攻击 × min(CAP, RATE × 目标已损血比例)，CAP 封顶于自身 ATK */
export const NF_FL_CHASE_RATE = 0.5
export const NF_FL_CHASE_CAP = 0.3

/** §8.3 追击伤害量（纯函数）：HD+DT 的 0.3× 固定段（同时 +1 Combo），NF+FL 的破甲段（按已损血比例递增并封顶于 ATK） */
export function chaseDamage(input: { attack: number; lostRatio: number; hdDt: boolean; nfFl: boolean }): {
  amount: number
  combo: number
} {
  let amount = 0
  if (input.hdDt) amount += input.attack * HD_DT_CHASE_RATE
  if (input.nfFl) amount += input.attack * Math.min(NF_FL_CHASE_CAP, NF_FL_CHASE_RATE * Math.max(0, input.lostRatio))
  return {
    amount: Math.round(amount),
    combo: input.hdDt ? 1 : 0,
  }
}

/** SD 单件：全队每损失 10% 血量，本卡伤害 +4%，封顶 +24%。lostRatio 为 0–1 的损失比例 */
export function sdDamageBonus(lostRatio: number): number {
  const steps = Math.floor(Math.max(0, lostRatio) / SD_STEP_LOST + 1e-9)
  return Math.min(SD_DAMAGE_CAP, steps * SD_STEP_PCT)
}

/** 一个已经掷定的芯片快照：掉落即定，之后只有 level 会变 */
export interface ChipSnapshot {
  /** 芯片实例 id；战斗快照里也保留，方便回放对账 */
  id: number
  kind: Mod
  stars: ChipStars
  level: number
  /** 明牌小词条：stat 与 Lv0 时的数值；Lv0 之后的数值由 chipSubValue 推出 */
  subs: { stat: SubStat; init: number }[]
}

export function isChipStars(value: number): value is ChipStars {
  return (CHIP_STARS as readonly number[]).includes(value)
}

/** 升到 nextLevel 需要的金币和升级素材：等级越高越贵，素材只能由分解芯片得到 */
export function chipUpgradeCost(nextLevel: number): { coins: number; material: number } {
  return { coins: 200 * nextLevel, material: nextLevel }
}

/** 分解芯片得到的升级素材：未强化的少，强化过的多（不能交易，所以不走金币换材料） */
export function chipDismantleMaterial(level: number): number {
  return 1 + level * 2
}

/** 小词条在某个等级下的数值：从 Lv0 的初始档位线性拉到范围上限 */
export function chipSubValue(sub: { stat: SubStat; init: number }, stars: ChipStars, level: number): number {
  const top = SUB_STAT_RANGE[sub.stat][1]
  const max = CHIP_MAX_LEVEL[stars]
  const at = Math.min(Math.max(level, 0), max)
  return sub.init + ((top - sub.init) * at) / max
}

/** 检查一组芯片能否同时装在一张卡上：类型不重复、不踩互斥。返回中文原因，合法返回 null */
export function loadoutError(kinds: readonly Mod[]): string | null {
  if (kinds.length > MOD_SLOT_COUNT) return "每张卡最多 3 个芯片"
  if (new Set(kinds).size !== kinds.length) return "同一种 MOD 每张卡只能装 1 个"
  for (const [a, b] of MOD_MUTEX) {
    if (kinds.includes(a) && kinds.includes(b)) return `${a} 与 ${b} 互斥，不能同时装`
  }
  return null
}

/** 当前激活的 2 件套联合机制（三个芯片凑成三角时会同时点亮 3 组） */
export function activeSynergies(kinds: readonly Mod[]): SynergyId[] {
  return SYNERGIES.filter((s) => s.mods.every((m) => kinds.includes(m))).map((s) => s.id)
}

/** 战斗里真正用到的效果汇总。没有装备芯片时整个为 null，战斗行为与以前一致 */
export interface ModEffects {
  kinds: Mod[]
  synergies: SynergyId[]
  /** 小词条合计（已压到 SUB_STAT_CARD_CAP 以内） */
  subs: Record<SubStat, number>
  /** 暴击伤害倍率：基础 1.5，HR 提到 1.65，小词条暴击伤害叠加在上面 */
  critMult: number
  /** 回合维护掷 Boost / 必杀 / 二连的额外概率（HD 与小词条） */
  upkeepBonus: number
  /** DT：本卡伤害技能额外叠加的 Combo 层数 */
  comboBonus: number
  /** EZ：自己进入 DOWN 后清醒倒计时减少的回合数 */
  downTurnsCut: number
  /** NF：每场战斗可免疫几次导致 DOWN 的攻击 */
  nfCharges: number
  /** SD：本卡 DOWN 时全队回复的 AP */
  sdApOnDown: number
}

export function subStatTotals(chips: readonly ChipSnapshot[]): Record<SubStat, number> {
  const totals = Object.fromEntries(SUB_STATS.map((stat) => [stat, 0])) as Record<SubStat, number>
  for (const chip of chips) {
    for (const sub of chip.subs) {
      totals[sub.stat] += chipSubValue(sub, chip.stars, chip.level)
    }
  }
  const sum = SUB_STATS.reduce((acc, stat) => acc + totals[stat], 0)
  if (sum > SUB_STAT_CARD_CAP) {
    const scale = SUB_STAT_CARD_CAP / sum
    for (const stat of SUB_STATS) totals[stat] *= scale
  }
  for (const stat of SUB_STATS) totals[stat] = Math.round(totals[stat] * 10000) / 10000
  return totals
}

/** 芯片小词条折成战力加成（0.06 = +6%）：攻、智、防、血四项面板的平均；暴击、打断等由战力公式单独折算 */
export function chipPowerBonus(chips: readonly ChipSnapshot[]): number {
  if (chips.length === 0) return 0
  const totals = subStatTotals(chips)
  return Math.round(((totals.atk + totals.int + totals.def + totals.hp) / 4) * 10000) / 10000
}

/** 小词条与联合机制之外的单件：NF 每场一次免疫导致 DOWN 的攻击。用掉返回 true */
export function takeNfCharge(card: { modFx?: ModEffects }): boolean {
  const fx = card.modFx
  if (!fx || fx.nfCharges <= 0) return false
  fx.nfCharges -= 1
  return true
}

/** 由装备的芯片快照算出战斗效果；没有芯片返回 null */
export function buildModEffects(chips: readonly ChipSnapshot[]): ModEffects | null {
  if (chips.length === 0) return null
  const kinds = chips.map((chip) => chip.kind)
  const has = (mod: Mod) => kinds.includes(mod)
  const subs = subStatTotals(chips)
  return {
    kinds,
    synergies: activeSynergies(kinds),
    subs,
    critMult: 1.5 + (has("HR") ? 0.15 : 0) + subs.critDmg,
    upkeepBonus: (has("HD") ? 0.05 : 0) + subs.upkeep,
    comboBonus: has("DT") ? 1 : 0,
    downTurnsCut: has("EZ") ? 1 : 0,
    nfCharges: has("NF") ? 1 : 0,
    sdApOnDown: has("SD") ? 1 : 0,
  }
}
