import { nextRandom } from "../../rng"
import type { NumericEffectKey, SkillDef } from "../../skills"
import type { BattleCard, BattleEvent, BattleState, RngStream } from "../types"

/** 从指定随机流取一个 [0, 1) 的数，并推进流的状态 */
export function roll(state: BattleState, stream: RngStream): number {
  const [next, value] = nextRandom(state.rng[stream])
  state.rng[stream] = next
  return value
}

export function random(state: BattleState, stream: RngStream, min: number, max: number): number {
  return min + roll(state, stream) * (max - min)
}

export function pickOne<T>(state: BattleState, stream: RngStream, list: T[]): T {
  return list[Math.floor(roll(state, stream) * list.length)]!
}

/** 按权重抽一个（只消耗一次随机数） */
export function pickWeighted<T>(state: BattleState, stream: RngStream, list: T[], weight: (item: T) => number): T {
  const total = list.reduce((sum, item) => sum + weight(item), 0)
  let r = roll(state, stream) * total
  for (const item of list) {
    r -= weight(item)
    if (r < 0) return item
  }
  return list[list.length - 1]!
}

export function beginAction(state: BattleState) {
  state.events = []
  state.actionSeq += 1
}

export function emit(state: BattleState, event: BattleEvent) {
  state.events.push(event)
}

export function log(state: BattleState, line: string) {
  state.log.unshift(line)
  state.log = state.log.slice(0, 32)
}

export function aliveCards(cards: BattleCard[]): BattleCard[] {
  return cards.filter((card) => !card.down)
}

export function hasTankAlive(cards: BattleCard[]): boolean {
  return aliveCards(cards).some((card) => card.job === "tank")
}

/** 一张卡带着的被动技能（被 Down 则全部失效） */
export function passivesOf(card: BattleCard): SkillDef[] {
  return card.down ? [] : card.skills.filter((skill) => skill.passive)
}

export function cardEffectSum(card: BattleCard, key: NumericEffectKey): number {
  return passivesOf(card).reduce((sum, skill) => sum + (skill[key] ?? 0), 0)
}

/** 全队存活卡的某个数值效果之和 */
export function teamEffectSum(cards: BattleCard[], key: NumericEffectKey): number {
  return cards.reduce((sum, card) => sum + cardEffectSum(card, key), 0)
}

export function hasSwift(card: BattleCard): boolean {
  return passivesOf(card).some((skill) => skill.swift)
}

/** 抢攻率倍率：带多个迅捷取最高的那个 */
export function swiftRateOf(card: BattleCard): number {
  return Math.max(...passivesOf(card).filter((skill) => skill.swift).map((skill) => skill.swiftRate ?? 1))
}
