import type { ExpeditionPoolCard } from "@choke/shared/expedition/view"
import { applyExp, expToNext, isHeroCardId } from "@choke/shared/progression"

export interface CardProgress {
  card: ExpeditionPoolCard
  beforePct: number
  /** 加上这次的经验最多能升到几级；服务端只累加经验，升级要玩家自己去卡册点 */
  afterLevel: number
  afterPct: number
  levelsGained: number
}

function pctOf(level: number, exp: number, card: ExpeditionPoolCard): number {
  const hero = isHeroCardId(card.face.id)
  const need = expToNext(level, card.face.rarity, hero)
  if (need <= 0) return 100
  return Math.max(0, Math.min(100, (exp / need) * 100))
}

export function computeProgress(cards: readonly ExpeditionPoolCard[], gainedExp: number): CardProgress[] {
  return cards.map((card) => {
    const hero = isHeroCardId(card.face.id)
    const baseExp = card.exp ?? 0
    const after = applyExp(card.face.level, baseExp, gainedExp, card.face.rarity, hero)
    return {
      card,
      beforePct: pctOf(card.face.level, baseExp, card),
      afterLevel: after.level,
      afterPct: pctOf(after.level, after.exp, card),
      levelsGained: Math.max(0, after.level - card.face.level),
    }
  })
}
