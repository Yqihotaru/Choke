/** 下标就是格号；空格用 null，不能用筛选或 splice 删掉。 */
export type CardSlots = (number | null)[]

export function makeCardSlots(size: number, cards: readonly (number | null)[] = []): CardSlots {
  return Array.from({ length: size }, (_, index) => cards[index] ?? null)
}

/** 槽里的卡和落点交换；卡池里的新卡直接替换落点。 */
export function placeCard(slots: CardSlots, id: number, to: number): CardSlots {
  const from = slots.indexOf(id)
  if (from === to || to < 0 || to >= slots.length) return slots
  const next = slots.slice()
  if (from !== -1) next[from] = slots[to]
  next[to] = id
  return next
}

export function removeCard(slots: CardSlots, id: number): CardSlots {
  const from = slots.indexOf(id)
  if (from === -1) return slots
  const next = slots.slice()
  next[from] = null
  return next
}
