import type { ApiUserCard } from "@/desk/session/api"
import { applyExpWithBreakthrough } from "@choke/shared/progression"

export function workbenchTargetLevel(
  card: Pick<ApiUserCard, "level" | "exp" | "rarity">,
  isHero: boolean,
  coins: number,
  previewLevel: number,
): number {
  const reachable = applyExpWithBreakthrough(card.level, card.exp, 0, card.rarity, isHero, coins)
  return Math.min(reachable.level, previewLevel)
}

/** 服务端的单次上限：每种碎片一次最多喂这么多，超过会整个请求被拒 */
const MAX_SHARDS_PER_FEED = 10_000

/** 一种碎片最多能选几片；room 是扣掉其他已选材料后的剩余空间。选了喂卡时不能溢出，否则最后的喂卡会被拒 */
export function maxShardCount(room: number, perUnit: number, owned: number, hasFodder: boolean): number {
  const need = (hasFodder ? Math.floor : Math.ceil)(Math.max(0, room) / perUnit)
  return Math.max(0, Math.min(owned, need, MAX_SHARDS_PER_FEED))
}
