import { and, desc, eq, getTableColumns, sql } from "drizzle-orm"

import { db } from "../db/client"
import { EXPEDITION_LOCK_MESSAGE, anyLocked, privateTradeLockedIds } from "../expedition/locks"
import { cards, deckSlots, marketListings, userCards } from "../db/schema"
import { equippedChipsSql } from "../mod-chips/service"
import { effectiveTraitColumns } from "../traits/effective"
import { MARKET_MAX_PRICE } from "../shared/cards"
import { TxAbort, type Tx } from "../tx"

/** 挂单和求购单共用的市场工具：卡行列、价格带、可交易检查 */

export const instanceColumns = {
  userCardId: userCards.id,
  uuid: userCards.uuid,
  level: userCards.level,
  constellation: userCards.constellation,
  exp: userCards.exp,
  serial: userCards.serial,
  rollBp: userCards.rollBp,
  ...effectiveTraitColumns,
  subJob: userCards.subJob,
  skillRefs: userCards.skillRefs,
  chips: equippedChipsSql,
  foil: userCards.foil,
  foilEffect: userCards.foilEffect,
}
export const cardColumns = { ...getTableColumns(cards), ...instanceColumns, isProtected: userCards.isProtected }
export const listingCardColumns = {
  id: cards.id,
  name: cards.name,
  rarity: cards.rarity,
  job: cards.job,
  no: cards.no,
  total: cards.total,
  country: cards.country,
  globalRank: cards.globalRank,
  pp: cards.pp,
  profileUrl: cards.profileUrl,
  art: cards.art,
  banner: cards.banner,
  version: cards.version,
  pulled: cards.pulled,
  ...instanceColumns,
  // 买家只会获得卡，挂单预览不计入卖家装备的芯片。
  chips: sql<[]>`'[]'::jsonb`,
}
/** 只有卡定义、没有实例的卡面信息（求购单没有具体哪一张） */
export const cardDefColumns = {
  id: cards.id,
  cardType: cards.cardType,
  name: cards.name,
  rarity: cards.rarity,
  job: cards.job,
  no: cards.no,
  total: cards.total,
  country: cards.country,
  globalRank: cards.globalRank,
  pp: cards.pp,
  profileUrl: cards.profileUrl,
  art: cards.art,
  banner: cards.banner,
  version: cards.version,
  pulled: cards.pulled,
}

export async function loadCard(userId: string, userCardId: number, executor: Tx | typeof db = db) {
  const [row] = await executor
    .select(cardColumns)
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(and(eq(userCards.userId, userId), eq(userCards.id, userCardId)))
    .limit(1)
  return row ?? null
}

export type LoadedCard = NonNullable<Awaited<ReturnType<typeof loadCard>>>

export async function priceBandOf(cardId: string, executor: Tx | typeof db = db) {
  const sold = await executor
    .select({ price: marketListings.price })
    .from(marketListings)
    .innerJoin(userCards, eq(userCards.id, marketListings.userCardId))
    .where(and(eq(userCards.cardId, cardId), eq(marketListings.status, "sold")))
    .orderBy(desc(marketListings.id))
    .limit(20)
  if (sold.length === 0) return null
  const avgPrice = Math.round(sold.reduce((s, r) => s + r.price, 0) / sold.length)
  return {
    avgPrice,
    minPrice: Math.max(1, Math.floor(avgPrice * 0.6)),
    maxPrice: Math.min(MARKET_MAX_PRICE, Math.ceil(avgPrice * 1.4)),
    sampleCount: sold.length,
  }
}

/**
 * 这张卡现在能不能拿去交易：不是本体卡、没锁定、不在卡组、不在出征、没在别的挂单里。
 * action 只用来拼提示语（上架 / 出售）。
 */
export async function assertCardTradable(tx: Tx, userId: string, card: LoadedCard, action: string) {
  if (card.id.startsWith("hero-")) {
    throw new TxAbort(400, "hero_not_tradable", `本体卡不能${action}`)
  }
  if (card.isProtected) {
    throw new TxAbort(400, "card_protected", `已锁定的卡不能${action}，请先解锁`)
  }

  const [inDeck] = await tx
    .select({ id: deckSlots.userCardId })
    .from(deckSlots)
    .where(and(eq(deckSlots.userId, userId), eq(deckSlots.userCardId, card.userCardId)))
    .limit(1)
  if (inDeck) {
    throw new TxAbort(400, "in_deck", `先从卡组里移出再${action}`)
  }
  if (await anyLocked(tx, userId, [card.userCardId])) {
    throw new TxAbort(400, "in_expedition", EXPEDITION_LOCK_MESSAGE)
  }

  const [listed] = await tx
    .select({ id: marketListings.id })
    .from(marketListings)
    .where(and(eq(marketListings.userCardId, card.userCardId), eq(marketListings.status, "active")))
    .limit(1)
  if (listed) {
    throw new TxAbort(400, "already_listed", "这张卡已经在市场里")
  }
  if ((await privateTradeLockedIds(tx, [card.userCardId])).size > 0) {
    throw new TxAbort(400, "in_private_trade", "这张卡正在一笔待处理的私下交易里，先撤回或等对方处理")
  }
}
