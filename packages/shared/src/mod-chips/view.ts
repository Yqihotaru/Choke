import type { Mod } from "../types"
import { CHIP_MAX_LEVEL, SUB_STAT_RANGE, chipDismantleMaterial, chipSubValue, chipUpgradeCost, type ChipStars, type SubStat } from "./rules"

/** 前端展示用的芯片视图：数值由服务端按等级算好 */
export interface ModChipView {
  id: number
  kind: Mod
  stars: ChipStars
  level: number
  maxLevel: number
  /** 强化到 Lv1 即绑定，不能交易 */
  bound: boolean
  subs: { stat: SubStat; value: number; top: number }[]
  equipped: { userCardId: number; slot: number } | null
  listed: boolean
  /** 撤单使用，不依赖公开市场的时限和条数上限 */
  listingId?: number
  /** 满级时为 null */
  upgrade: { coins: number; material: number } | null
  dismantleMaterial: number
}

export interface ModChipListingView {
  id: number
  sellerId: string
  price: number
  deposit: number
  createdAt: string
  chip: ModChipView
}

export function chipView(input: {
  id: number
  kind: Mod
  stars: ChipStars
  level: number
  bound: boolean
  subs: { stat: SubStat; init: number }[]
  equipped: { userCardId: number; slot: number } | null
  listingId: number | null
}): ModChipView {
  const maxLevel = CHIP_MAX_LEVEL[input.stars]
  return {
    id: input.id,
    kind: input.kind,
    stars: input.stars,
    level: input.level,
    maxLevel,
    bound: input.bound,
    subs: input.subs.map((sub) => ({
      stat: sub.stat,
      value: chipSubValue(sub, input.stars, input.level),
      top: SUB_STAT_RANGE[sub.stat][1],
    })),
    equipped: input.equipped,
    listed: input.listingId !== null,
    listingId: input.listingId ?? undefined,
    upgrade: input.level < maxLevel ? chipUpgradeCost(input.level + 1) : null,
    dismantleMaterial: chipDismantleMaterial(input.level),
  }
}
