import type { Mod } from "../../types"
import type { ModEffects, SynergyId } from "../../mod-chips/rules"
import type { BattleCard, BattleState } from "../types"

import { log } from "./core"

type Equipped = { modFx?: ModEffects }

export function hasMod(card: Equipped, mod: Mod): boolean {
  return card.modFx?.kinds.includes(mod) ?? false
}

export function hasSynergy(card: Equipped, id: SynergyId): boolean {
  return card.modFx?.synergies.includes(id) ?? false
}

export function teamHasMod(cards: BattleCard[], mod: Mod): boolean {
  return cards.some((c) => !c.down && hasMod(c, mod))
}

export function teamHasSynergy(cards: BattleCard[], id: SynergyId): boolean {
  return cards.some((c) => !c.down && hasSynergy(c, id))
}

function takeOnce(list: string[], key: string): boolean {
  if (list.includes(key)) return false
  list.push(key)
  return true
}

/** 全队效果（AP、免费防御、免 DOWN）同一回合只结算一次，不随持有人数叠加（§8.1 第 5 条） */
export function takeTeamTurnOnce(state: BattleState, key: string): boolean {
  const rt = state.modRuntime
  return rt ? takeOnce(rt.teamTurnOnce, key) : false
}

/** 全队效果每场只结算一次 */
export function takeTeamBattleOnce(state: BattleState, key: string): boolean {
  const rt = state.modRuntime
  return rt ? takeOnce(rt.teamBattleOnce, key) : false
}

/** EZ+NF：队友即将 DOWN 时，另一张持有 EZ+NF 的上场卡替它免掉这次 DOWN（全队每场一次） */
export function takeTeamNfShield(state: BattleState, target: BattleCard): boolean {
  if (state.modRuntime?.teamBattleOnce.includes("ez-nf:down")) return false
  const holder = state.cards.find((c) => c !== target && !c.down && hasSynergy(c, "ez-nf"))
  if (!holder) return false
  takeTeamBattleOnce(state, "ez-nf:down")
  log(state, `🛡️【${holder.name}】的绝对防线替【${target.name}】挡下了 DOWN！`)
  return true
}
