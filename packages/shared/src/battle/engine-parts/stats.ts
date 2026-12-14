import type { BattleCard, BattleState, SideSupportUnit, StatusEffect } from "../types"
import {
  DEFENSE_REDUCTION_TANK,
  LOW_HP_THRESHOLD,
  ARMOR_RESIST_PER_TIER,
  BENCH_WEIGHT,
  FIELD_WEIGHT,
  SHELL_MIN_DAMAGE,
  TEAM_DAMAGE_REDUCE_CAP,
  TOTAL_DEFENSE_REDUCTION_CAP,
} from "../config"
import { defenseReductionOf, mitigation } from "../rules"

import { hasTankAlive, passivesOf, teamEffectSum } from "./core"

function supportStatBonus(supports: SideSupportUnit[], stat: "atk" | "int" | "def"): number {
  return supports
    .filter((s) => s.kind === "aura" && !s.bannedTurns && (s.stat === stat || (s.stat === "atk" && stat === "int")))
    .reduce((sum, s) => sum + (s.amount ?? 0), 0)
}

function statusBonus(statuses: StatusEffect[], stat: "atk" | "int" | "def"): number {
  return statuses
    .filter((status) => status.stat === stat)
    .reduce((sum, status) => sum + status.amount, 0)
}

/** 替补份额：替补卡该项数据之和 × BENCH_WEIGHT，平分给活着的上阵卡（单卡最多吃到正常份额的 2 倍） */
function benchShare(state: BattleState, stat: "atk" | "int" | "def"): number {
  if (state.bench.length === 0) return 0
  const alive = state.cards.filter((c) => !c.down).length
  const total = state.bench.reduce(
    (sum, c) => sum + c.stats[stat] * (c.trait === "group_chatter" ? 1.12 : 1),
    0,
  )
  const divisor = Math.max(1, alive, state.cards.length / 2)
  return (total * BENCH_WEIGHT) / divisor
}

export function statOf(state: BattleState, card: BattleCard, stat: "atk" | "int" | "def"): number {
  let value = card.stats[stat] * FIELD_WEIGHT + benchShare(state, stat)
  const lowHp = state.teamHp / Math.max(1, state.teamHpMax) < LOW_HP_THRESHOLD
  if (stat !== "def" && lowHp) {
    for (const skill of passivesOf(card)) if (skill.lowHpMul) value *= skill.lowHpMul
  }
  if (stat === "def") {
    for (const skill of passivesOf(card)) if (skill.defMul) value *= skill.defMul
  }
  const cardMod = statusBonus(card.statuses, stat)
  const teamMod = statusBonus(state.teamStatuses, stat)
  const supMod = supportStatBonus(state.playerSupports, stat)
  const chatterBonus = Math.min(
    0.03,
    state.cards.filter((c) => !c.down && c.trait === "group_chatter").length * 0.015,
  )
  const weakenMod =
    stat !== "def" && (card.statuses.some((s) => s.id === "weaken") || state.teamStatuses.some((s) => s.id === "weaken"))
      ? -0.2
      : 0
  return Math.max(1, Math.round(value * Math.max(0.2, 1 + cardMod + teamMod + supMod + chatterBonus + weakenMod)))
}

function armorBreakStacks(state: BattleState): number {
  return state.teamStatuses.find((s) => s.id === "armor_break")?.stacks ?? 0
}

/** 手动防御档位（右翼防御按钮 / guard 技能）：绝对伤害减免，扣除破防层数 */
export function manualDefenseTier(state: BattleState): number {
  return Math.max(0, state.defenseTier - armorBreakStacks(state))
}

/** 重装甲支援档位（如 warden_armor）：给全队 DEF / 魔法抗性加成，扣除破防层数 */
export function armorSupportTier(state: BattleState): number {
  const tier = state.playerSupports
    .filter((s) => s.kind === "armor" && !s.bannedTurns)
    .reduce((max, s) => Math.max(max, s.defenseTier ?? 0), 0)
  return Math.max(0, tier - armorBreakStacks(state))
}

/** 我方某张卡承受伤害时用的抗性（物理看 DEF，魔法看 INT），含重装甲加成 */
export function playerResist(state: BattleState, card: BattleCard, magic: boolean): number {
  const base = statOf(state, card, magic ? "int" : "def")
  return Math.round(base * (1 + ARMOR_RESIST_PER_TIER * armorSupportTier(state)))
}

/**
 * 承受伤害系数：重装甲（走 DEF/(DEF+K)）和手动防御（最终伤害减免）两个乘区叠加，
 * 总减伤不超过 TOTAL_DEFENSE_REDUCTION_CAP
 */
export function incomingDamageFactor(
  state: BattleState,
  resist: number,
  attackerAtk = 0,
  ignoreManual = false,
  target?: BattleCard,
): number {
  const manual = ignoreManual ? 0 : defenseReductionOf(manualDefenseTier(state), hasTankAlive(state.cards))
  const team = Math.min(TEAM_DAMAGE_REDUCE_CAP, teamEffectSum(state.cards, "teamDamageReduce"))
  const veteranTeam = state.turn <= 2 && state.cards.some((c) => !c.down && c.trait === "veteran_steady") ? 0.03 : 0
  const selfTraitReduce =
    (target?.trait === "veteran_steady" ? 0.03 : 0) +
    (target?.trait === "nf_survivor" && state.teamHp / Math.max(1, state.teamHpMax) < 0.4 ? 0.08 : 0) +
    (target?.trait === "so_spinner" ? 0.04 : 0)
  return Math.max(
    1 - TOTAL_DEFENSE_REDUCTION_CAP,
    (1 - mitigation(resist, attackerAtk)) *
      (1 - manual) *
      (1 - team) *
      (1 - veteranTeam) *
      (1 - selfTraitReduce) *
      (1 - (state.modRuntime?.ezCarry ?? 0)),
  )
}

/** 计算敌方当前生效的防御档位（来自左侧敌方装甲支援，扣除我方施加的破防层数） */
export function effectiveEnemyDefenseTier(state: BattleState): number {
  const enemyArmor = state.enemySupports
    .filter((s) => s.kind === "armor" && !s.bannedTurns)
    .reduce((max, s) => Math.max(max, s.defenseTier ?? 0), 0)
  const breakStacks = state.enemy.statuses.find((s) => s.id === "armor_break")?.stacks ?? 0
  return Math.max(0, enemyArmor - breakStacks)
}

/** 硬壳支援的伤害门槛：单段伤害低于它只算 SHELL_MIN_DAMAGE（500）；硬壳不能被拆除，也不受禁援影响 */
function shellThreshold(state: BattleState): number {
  return state.enemySupports.reduce((max, s) => (s.kind === "shell" ? Math.max(max, s.threshold ?? 0) : max), 0)
}

/** 我方每一段直接伤害（技能、侧面支援攻击、迅捷抢攻）最后都过这一道；持续伤害和反伤不过 */
export function applyShell(state: BattleState, damage: number): number {
  return damage < shellThreshold(state) ? Math.min(damage, SHELL_MIN_DAMAGE) : damage
}

export function enemyDefence(state: BattleState, magic: boolean): number {
  const base = magic ? state.enemy.int : state.enemy.def
  const bonus = statusBonus(state.enemy.statuses, magic ? "int" : "def")
  const enragePenalty = !magic && state.enemy.statuses.some((s) => s.id === "enrage") ? -0.3 : 0
  // 敌方防御档位已经为 0 时，破防层数改为削减 DEF（-20%/-40%/-70%/-90%）
  const enemyArmor = state.enemySupports.some((s) => s.kind === "armor" && !s.bannedTurns)
  const breakStacks = state.enemy.statuses.find((s) => s.id === "armor_break")?.stacks ?? 0
  const defBreakPenalty =
    !magic && !enemyArmor && breakStacks > 0
      ? -(DEFENSE_REDUCTION_TANK[Math.min(breakStacks, DEFENSE_REDUCTION_TANK.length - 1)] ?? 0)
      : 0
  return Math.max(1, Math.round(base * Math.max(0.1, 1 + bonus + enragePenalty + defBreakPenalty)))
}
