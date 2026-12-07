import { deriveStream, nextRandom } from "../rng"
import type { Mod } from "../types"
import {
  CHIP_HIGH_TIER_FLOOR,
  CHIP_SUB_COUNT,
  MOD_KINDS,
  SUB_STATS,
  SUB_STAT_RANGE,
  type ChipStars,
  type SubStat,
} from "./rules"

/** 掉落时还没入库的胚子：类型和小词条已经定死 */
export interface ChipDraft {
  kind: Mod
  stars: ChipStars
  subs: { stat: SubStat; init: number }[]
}

export interface ChipDropSpec {
  stars: ChipStars
  count: number
}

const round4 = (value: number) => Math.round(value * 10000) / 10000

/**
 * 按奖励里写死的星级和数量，用远征种子掷出胚子。
 * 同一个种子、同一个流名字永远掷出同样的结果，服务端重算和玩家看到的一致。
 */
export function rollChipDrafts(seed: string, stream: string, specs: readonly ChipDropSpec[]): ChipDraft[] {
  let rng = deriveStream(seed, `${stream}:mod-chips`)
  const drafts: ChipDraft[] = []
  const next = () => {
    const [state, roll] = nextRandom(rng)
    rng = state
    return roll
  }
  for (const spec of specs) {
    for (let n = 0; n < spec.count; n += 1) {
      const kind = MOD_KINDS[Math.min(MOD_KINDS.length - 1, Math.floor(next() * MOD_KINDS.length))]!
      const pool = [...SUB_STATS]
      const subs: ChipDraft["subs"] = []
      for (let i = 0; i < CHIP_SUB_COUNT[spec.stars]; i += 1) {
        const index = Math.min(pool.length - 1, Math.floor(next() * pool.length))
        const [stat] = pool.splice(index, 1)
        const [low, high] = SUB_STAT_RANGE[stat!]
        const floor = spec.stars === 5 ? CHIP_HIGH_TIER_FLOOR : 0
        const ratio = floor + (1 - floor) * next()
        subs.push({ stat: stat!, init: round4(low + (high - low) * ratio) })
      }
      drafts.push({ kind, stars: spec.stars, subs })
    }
  }
  return drafts
}
