/** 开始确认时，替补按原顺序填空首发，已在首发的卡保留自己的格子。 */
export function fillStarterSlots(starters: readonly (number | null)[], bench: readonly number[]) {
  let promoted = 0
  return {
    starters: starters.map((id) => {
      if (id !== null || promoted >= bench.length) return id
      return bench[promoted++]
    }),
    bench: bench.slice(promoted),
  }
}

/** 换成最新卡池后，保留还可用的卡和原位置，记录被移出的卡。 */
export function retainAvailableLineup(
  starters: readonly (number | null)[],
  bench: readonly number[],
  available: ReadonlySet<number>,
) {
  const removed: number[] = []
  const keep = (id: number) => {
    if (available.has(id)) return true
    removed.push(id)
    return false
  }
  return {
    starters: starters.map((id) => (id !== null && keep(id) ? id : null)),
    bench: bench.filter(keep),
    removed,
  }
}
