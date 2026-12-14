import type { Element } from "../../types"
import { MAX_SUPPORT_SLOTS, type BattleState, type SideSupportUnit } from "../types"
import { CARD_TRIGGER_CONFIG } from "../config"
import { defenseReductionOf } from "../rules"
import { evalCondition, intentsFor } from "../ai"

import { roll, hasTankAlive, teamEffectSum } from "./core"
import { hasSynergy } from "./mods"

/** 回合开始时算一次：本回合的意图和露出的窗口弱点（回合中途不再变） */
export function refreshEnemyIntents(state: BattleState) {
  state.enemy.intents = intentsFor(state.enemy.ai, state)
  const open = new Set<Element>()
  for (const window of state.enemy.weaknessWindows) {
    if (evalCondition(window.when, state)) for (const el of window.elements) open.add(el)
  }
  state.enemy.exposed = [...open]
}

/**
 * 每回合开始时为存活卡片掷 Boost(1.5×) / 必杀(3.0×) / 连击(×2)（§10.1）
 * 同一张卡最多获得 1 种，不叠加，回合末未消耗则作废
 */
export function rollCardTriggers(state: BattleState) {
  const bardBonus = teamEffectSum(state.cards, "triggerBonus")
  for (const card of state.cards) {
    card.trigger = null
    if (card.down) continue
    const modBonus = (card.modFx?.upkeepBonus ?? 0) + (card.face.resonance?.SPD ?? 0) / 10000
    const r = roll(state, "player")
    const critArtChance =
      CARD_TRIGGER_CONFIG.criticalArtBase +
      modBonus * CARD_TRIGGER_CONFIG.criticalArtModScale +
      bardBonus * CARD_TRIGGER_CONFIG.criticalArtBardScale
    // DT+SD：上一回合触发过空转奖励时，二连的概率翻倍（§8.3）
    const dtSdExtra =
      hasSynergy(card, "dt-sd") && state.modRuntime?.idleLastTurn
        ? CARD_TRIGGER_CONFIG.doubleCastBase +
          modBonus * CARD_TRIGGER_CONFIG.doubleCastModScale +
          bardBonus * CARD_TRIGGER_CONFIG.doubleCastBardScale
        : 0
    const doubleChance =
      critArtChance +
      CARD_TRIGGER_CONFIG.doubleCastBase +
      modBonus * CARD_TRIGGER_CONFIG.doubleCastModScale +
      bardBonus * CARD_TRIGGER_CONFIG.doubleCastBardScale +
      dtSdExtra
    const boostChance = doubleChance + CARD_TRIGGER_CONFIG.boostBase + modBonus + bardBonus
    if (r < critArtChance) {
      card.trigger = "critical_art"
    } else if (r < doubleChance) {
      card.trigger = "double_cast"
    } else if (r < boostChance) {
      card.trigger = "boost"
    }
    if (card.forcedBoost) {
      card.forcedBoost = false
      card.trigger = "boost"
    }
  }
}

/** 同步更新右侧支援栏中的「防御」侧面支援占格（§6.7 & §8.1 我方防御占用右侧支援 1 格，分四级；持续 1 回合） */
export function syncDefenseSupportSlot(state: BattleState) {
  const idx = state.playerSupports.findIndex((s) => s.id === "party-defense-slot")
  if (state.defenseTier <= 0) {
    if (idx >= 0) state.playerSupports.splice(idx, 1)
    return
  }
  const tankPresent = hasTankAlive(state.cards)
  const redPct = Math.round(defenseReductionOf(state.defenseTier, tankPresent) * 100)
  const unit: SideSupportUnit = {
    id: "party-defense-slot",
    name: `防御 Lv${state.defenseTier}`,
    kind: "defense",
    element: "earth",
    job: "tank",
    defenseTier: state.defenseTier,
    turns: 1,
    triggered: true,
    roleText: `本回合减伤 −${redPct}%`,
  }
  if (idx >= 0) {
    state.playerSupports[idx] = unit
  } else if (state.playerSupports.length < MAX_SUPPORT_SLOTS) {
    state.playerSupports.unshift(unit)
  } else {
    // 满 7 格且尚无防御槽时，优先替换强度最低的非防御支援，而非盲目覆盖末尾槽位
    let repIdx = -1
    state.playerSupports.forEach((s, i) => {
      if (s.kind === "defense") return
      if (repIdx < 0 || (s.tier ?? 1) < (state.playerSupports[repIdx]!.tier ?? 1)) repIdx = i
    })
    state.playerSupports[repIdx >= 0 ? repIdx : state.playerSupports.length - 1] = unit
  }
}

/**
 * 支援持续回合倒计时：敌方回合结束时调用，每个未标永久的支援 -1，归零即褪除（返回被褪除的单位）。
 * `eligible` 用来排除本回合中途生成的敌方支援（它们从下一个敌方回合开始计）
 */
export function ageSupports(units: SideSupportUnit[], eligible: (unit: SideSupportUnit) => boolean = () => true): SideSupportUnit[] {
  const expired: SideSupportUnit[] = []
  for (let i = units.length - 1; i >= 0; i -= 1) {
    const unit = units[i]!
    if (unit.permanent || unit.turns === undefined || !eligible(unit)) continue
    unit.turns -= 1
    if (unit.turns <= 0) {
      units.splice(i, 1)
      expired.unshift(unit)
    }
  }
  return expired
}

