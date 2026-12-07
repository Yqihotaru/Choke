import { deriveStream } from "../rng"
import type { CardFaceData } from "../types"
import type { ChipSnapshot } from "../mod-chips/rules"
import { calcTeamHpMax, benchedCard, createBattleCard, type BattleState, type Enemy, type SideSupportUnit } from "./types"
import { SHIELD_MAX_BY_TIER } from "./config"
import type { EncounterSpec } from "./content"

import { refreshEnemyIntents, rollCardTriggers } from "./engine-parts/upkeep"
import { runPlayerTurnStartSequence } from "./engine-parts/turn"

export { ROMAN_TIER } from "./config"
export { evaluateStars } from "./stars"
export {
  comboMultiplier,
  defenseReductionOf,
  elementMultiplier,
  enemyDamageTier,
  mitigation,
} from "./rules"

export { aliveCards, hasTankAlive } from "./engine-parts/core"
export { effectiveApCost, canUseSkillReason, hasLegalAction } from "./engine-parts/legal"
export { statOf, manualDefenseTier, armorSupportTier, playerResist, incomingDamageFactor, effectiveEnemyDefenseTier } from "./engine-parts/stats"
export { healEfficiency } from "./engine-parts/damage"
export { playSkill, raiseDefense, swapBattleCard } from "./engine-parts/player"
export { endTurn } from "./engine-parts/turn"

/** 由遭遇数据生成敌人与敌方支援；意图在战斗状态建好后由脚本生成 */
function makeEnemyAndSupports(spec: EncounterSpec): { enemy: Enemy; enemySupports: SideSupportUnit[] } {
  const def = spec.enemy
  const shieldMax = def.shieldMax ?? SHIELD_MAX_BY_TIER[def.tier]
  const enemy: Enemy = {
    id: def.id,
    name: def.name,
    title: def.title,
    tier: def.tier,
    element: def.element,
    weaknesses: [...def.weaknesses],
    hiddenWeaknesses: [...def.hiddenWeaknesses],
    weaknessWindows: structuredClone(def.weaknessWindows),
    exposed: [],
    shield: shieldMax,
    shieldMax,
    traits: [...def.traits],
    hp: def.stats.hp,
    hpMax: def.stats.hp,
    atk: def.stats.atk,
    int: def.stats.int,
    def: def.stats.def,
    ai: structuredClone(def.ai),
    ...(def.supportCatalog ? { supportCatalog: structuredClone(def.supportCatalog) } : {}),
    intents: [],
    statuses: [],
    hardControl: null,
    hardControlCount: 0,
    buff: 0,
  }
  if (def.enrageOnInterrupt !== undefined) enemy.enrageOnInterrupt = def.enrageOnInterrupt
  const enemySupports = spec.supports.map((unit): SideSupportUnit => ({ ...unit }))
  return { enemy, enemySupports }
}

export interface BattleInputCard {
  uid: number
  cardId: string
  face: CardFaceData
  /** 装备的 MOD 胚子快照（出征时写进远征快照，战斗回放同样用这一份） */
  chips?: ChipSnapshot[]
}

export function createBattle(
  encounter: EncounterSpec,
  inputs: BattleInputCard[],
  options: {
    seed: string
    apMax: number
    bench?: BattleInputCard[]
    /** 开场队伍血量占最大生命的比例（0–1）；出征里上一场剩多少血，下一场就从多少血开始。缺省满血 */
    hpRatio?: number
  },
): BattleState {
  const cards = inputs.map((input) => createBattleCard(input.face, input.uid, input.cardId, input.chips))
  const bench = (options.bench ?? []).map((input) =>
    benchedCard(createBattleCard(input.face, input.uid, input.cardId, input.chips)),
  )

  const { enemy, enemySupports } = makeEnemyAndSupports(encounter)

  // AP 上限由出征前的点数分配决定（expedition-points），引擎不再自己判断
  const { apMax } = options
  const teamHpMax = calcTeamHpMax(cards, bench)
  const healSoftCap = encounter.healSoftCap === "unlimited" ? null : Math.round(teamHpMax * encounter.healSoftCap)

  // 开局被动侧面支援（目前没有技能提供，留空）
  const playerSupports: SideSupportUnit[] = []

  const state: BattleState = {
    encounterId: encounter.id,
    starConditions: structuredClone(encounter.stars),
    seed: options.seed,
    rng: {
      player: deriveStream(options.seed, "player"),
      enemy: deriveStream(options.seed, "enemy"),
    },
    idSeq: 0,
    turn: 1,
    phase: "player",
    ap: 2,
    apMax,
    combo: 0,
    maxCombo: 0,
    apSpentTotal: 0,
    downCount: 0,
    defenseTier: 0,
    interruptUsedThisTurn: false,
    hasActedThisTurn: false,
    swapCooldown: 0,
    teamHp: options.hpRatio === undefined ? teamHpMax : Math.max(1, Math.min(teamHpMax, Math.round(teamHpMax * options.hpRatio))),
    teamHpMax,
    healSoftCap,
    healed: 0,
    teamStatuses: [],
    cards,
    bench,
    enemySupports,
    playerSupports,
    enemy,
    hiddenFound: [],
    log: [
      encounter.intro ?? `讨伐开始：遭遇【${enemy.name}】！`,
      "提示：开局 2 AP 可继承，0 费技能可无消耗叠高 Combo！",
    ],
    selectedCard: null,
    events: [],
    actionSeq: 0,
  }

  if (cards.some((c) => c.modFx) || bench.some((c) => c.modFx)) {
    state.modRuntime = { teamTurnOnce: [], teamBattleOnce: [], idleLastTurn: false, pendingCombo: 0, ezCarry: 0 }
  }
  refreshEnemyIntents(state)
  rollCardTriggers(state)
  runPlayerTurnStartSequence(state)
  return state
}

export function cloneBattle(state: BattleState): BattleState {
  return structuredClone(state)
}

export function teamHpOf(state: BattleState): { hp: number; max: number } {
  return { hp: state.teamHp, max: state.teamHpMax }
}
