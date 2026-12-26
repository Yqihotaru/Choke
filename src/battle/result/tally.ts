import { applyAction, replayBattle, type BattleAction, type ReplayInput } from "@choke/shared/battle/actions"
import { elementCycleMultiplier, type BattleInputCard } from "@choke/shared/battle/engine"
import type { ExpeditionBattleView, ExpeditionPoolCard } from "@choke/shared/expedition/view"
import type { CardFaceData } from "@choke/shared/types"

/** 一张卡在整场里打出的伤害；按本人（uid）累计，换下场再换回来也接着算 */
export interface CardTally {
  uid: number
  face: CardFaceData
  damage: number
  /** 最高一击 */
  best: number
}

export interface BattleTally {
  /** 上过场的卡，按伤害从高到低 */
  cards: CardTally[]
  /** 不属于任何一张卡的伤害：持续伤害、支援、反伤 */
  other: number
  total: number
  /** 打中弱点的伤害占全队伤害的比例（0–1） */
  weakShare: number
  /** 队伍承受的伤害 */
  taken: number
}

/**
 * 用开局输入和操作列表把整场重放一遍，累计每一步的事件。
 * 每个操作开始时引擎会清空 events，所以要逐步读；换人自己就是一个操作，
 * 所以某一步的 cardIndex 对应的就是这一步执行完时那个槽位上的卡。
 */
export function tallyBattle(input: ReplayInput, actions: readonly BattleAction[]): BattleTally {
  const { state } = replayBattle(input, [])
  const byUid = new Map<number, CardTally>()
  let other = 0
  let total = 0
  let weak = 0
  let taken = 0

  const collect = () => {
    for (const card of state.cards) {
      if (!byUid.has(card.uid)) byUid.set(card.uid, { uid: card.uid, face: card.face, damage: 0, best: 0 })
    }
    const { element, traits, weaknesses, hiddenWeaknesses, exposed } = state.enemy
    const activeWeaknesses = [...weaknesses, ...hiddenWeaknesses, ...exposed]
    for (const [index, event] of state.events.entries()) {
      if (event.type !== "damage") continue
      if (event.target === "party") {
        taken += event.amount
        continue
      }
      total += event.amount
      // 抢攻的伤害紧跟抢攻演出，沿用主动攻击的弱点判定。
      const previous = state.events[index - 1]
      const preemptive = previous?.type === "cutin" && previous.actor === "preemptive"
      if (event.isWeak ?? (preemptive && (activeWeaknesses.includes(event.element) ||
          elementCycleMultiplier(event.element, element, traits) >= 1.2))) weak += event.amount
      const card = event.cardIndex === undefined ? undefined : state.cards[event.cardIndex]
      const row = card && byUid.get(card.uid)
      if (!row) {
        other += event.amount
        continue
      }
      row.damage += event.amount
      row.best = Math.max(row.best, event.amount)
    }
  }

  // 开局的偷袭和抢攻发生在第一个操作之前
  collect()
  for (const action of actions) {
    if (applyAction(state, action)) break
    collect()
  }

  return {
    cards: [...byUid.values()].sort((a, b) => b.damage - a.damage),
    other,
    total,
    weakShare: total > 0 ? weak / total : 0,
    taken,
  }
}

/** 远征战斗的开局输入，和 useFight 重放用的是同一份 */
export function expeditionReplayInput(
  battle: ExpeditionBattleView,
  pool: readonly ExpeditionPoolCard[],
  playerName?: string,
): ReplayInput {
  const byId = new Map(pool.map((entry) => [entry.userCardId, entry.face]))
  const inputsOf = (ids: readonly number[]): BattleInputCard[] =>
    ids.flatMap((uid) => {
      const face = byId.get(uid)
      return face ? [{ uid, cardId: face.id, face }] : []
    })
  return {
    encounter: battle.encounter,
    cards: inputsOf(battle.lineup),
    bench: inputsOf(battle.bench),
    seed: battle.seed,
    apMax: battle.apMax,
    hpRatio: battle.hpRatioStart,
    playerName,
  }
}
