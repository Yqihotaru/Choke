import { CONTENT } from "./content"
import { refundExpOf } from "./progression"
import type { Rarity } from "./types"

/** 数值在 content/economy.json */
const ECONOMY = CONTENT.economy

/** 闪卡分解 / 被喂掉时的精华基数。非闪卡不产精华。 */
export const ESSENCE_OF: Record<Rarity, number> = ECONOMY.foilEssence

export function essenceOf(rarity: Rarity, foil = false): number {
  return foil ? ESSENCE_OF[rarity] * ECONOMY.foilEssenceMultiplier : 0
}

/** 精华镀闪：给已有卡加闪卡外观。精华只能用于闪卡。 */
export const FOIL_COST = ECONOMY.foilCost

/** 精华重抽闪卡特效：换一种全息效果，只改外观 */
export const FOIL_REROLL_COST = ECONOMY.foilRerollCost

/** 市场单卡价格上限（金币） */
export const MARKET_MAX_PRICE = ECONOMY.marketMaxPrice

/** 回收单价（每日全价额度内；超出后按 NPC_RECYCLE_OVERFLOW_RATE 折价，保底 1 金币） */
export const NPC_RECYCLE_PRICES: Record<Rarity, number> = {
  C: 2,
  UC: 4,
  R: 8,
  E: 20,
  L: 50,
  Mythic: 120,
  Prismatic: 300,
}

export const NPC_RECYCLE_DAILY_LIMIT = 50
export const NPC_RECYCLE_OVERFLOW_RATE = 0.25
export const NPC_RECYCLE_EXP_DIVISOR = 1000

/** 普通卡使用同品质碎片升命座的数量（全品质统一 24 片 = 拆 6 张同品质卡） */
export const CONSTELLATION_SHARD_COST: Record<Rarity, number> = {
  C: 24,
  UC: 24,
  R: 24,
  E: 24,
  L: 24,
  Mythic: 24,
  Prismatic: 24,
}

export function constellationShardCost(rarity: Rarity): number {
  return CONSTELLATION_SHARD_COST[rarity]
}

export function npcRecyclePrice(rarity: Rarity): number {
  return NPC_RECYCLE_PRICES[rarity]
}

/** 培养过的卡按返还经验每 1,000 点额外 +1 金币；超出每日全价额度后按 25% 折价（保底 1 金币） */
export function npcRecycleValue(
  rarity: Rarity,
  level: number,
  exp: number,
  isHero: boolean,
  discounted = false,
): number {
  const base = NPC_RECYCLE_PRICES[rarity]
  const expBonus = Math.floor(refundExpOf(level, exp, rarity, isHero) / NPC_RECYCLE_EXP_DIVISOR)
  const full = base + expBonus
  return discounted ? Math.max(1, Math.floor(full * NPC_RECYCLE_OVERFLOW_RATE)) : full
}

/** 市场税率与规则（v0.3 §8.1 + 押金防乱挂 + 低价免税） */
export const MARKET_LIST_TAX_RATE = 0.02
export const MARKET_DEPOSIT_RATE = 0.05
export const MARKET_TRADE_TAX_RATE = 0.05
export const MARKET_TAX_FREE_THRESHOLD = 20
export const MARKET_LISTING_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** 求购单：每人同时挂的上限（价款冻结，不收税，上限只防刷屏） */
export const MARKET_BID_MAX_ACTIVE = 20

/** 成交税：低于免税阈值不收税，其余向下取整，前后端结算共用这一个函数。 */
export function marketTradeTax(price: number): number {
  if (price < MARKET_TAX_FREE_THRESHOLD) return 0
  return Math.floor(price * MARKET_TRADE_TAX_RATE)
}

/** 挂牌默认价：取 NPC 回收底价的 2 倍，扣完两项税后仍明显高于直接回收。 */
export function defaultListingPrice(rarity: Rarity): number {
  return NPC_RECYCLE_PRICES[rarity] * 2
}

/** 私下定向交易：有效期、每边卡数、同时待处理上限、附言长度 */
export const PRIVATE_TRADE_TTL_MS = 48 * 60 * 60 * 1000
export const PRIVATE_TRADE_MAX_CARDS = 5
export const PRIVATE_TRADE_MAX_PENDING = 10
export const PRIVATE_TRADE_NOTE_MAX = 60
/** 没有金币流转或金币低于免税阈值时，发起方付的固定手续费（不退） */
export const PRIVATE_TRADE_SWAP_FEE = 5
/** 收到卡的一方付出的对价（自己给出的卡底价 + 付出的金币）至少要达到所收卡底价总和的这个比例 */
export const PRIVATE_TRADE_FLOOR_RATIO = 1

/** 私下交易的卡底价：卡池卡 = 回收价 ×2，镜像卡 ×4；本体卡不能交易，返回 null */
export function tradeFloorPrice(rarity: Rarity, cardType: string): number | null {
  if (cardType === "pool") return NPC_RECYCLE_PRICES[rarity] * 2
  if (cardType === "mirror") return NPC_RECYCLE_PRICES[rarity] * 4
  return null
}

/**
 * 私下交易发起时向发起方收的手续费：金币流转达到免税阈值按挂牌税率（2%），否则收固定手续费。
 * 成交时另按 marketTradeTax 从收款方扣成交税。
 */
export function privateTradeInitiationFee(coins: number): number {
  const amount = Math.abs(coins)
  if (amount >= MARKET_TAX_FREE_THRESHOLD) return marketListingFees(amount).listTax
  return PRIVATE_TRADE_SWAP_FEE
}

/**
 * 防倾销校验：双方各自「给出的卡底价 + 付出的金币」都不能低于「收到的卡底价」× 比例。
 * coins 为正表示发起方付给接收方。返回不达标的一方，达标返回 null。
 */
export function privateTradeFloorViolation(
  initiatorValue: number,
  recipientValue: number,
  coins: number,
): { side: "initiator" | "recipient"; shortBy: number } | null {
  const initiatorGives = initiatorValue + Math.max(coins, 0)
  const recipientGives = recipientValue + Math.max(-coins, 0)
  const initiatorNeeds = Math.ceil(recipientValue * PRIVATE_TRADE_FLOOR_RATIO)
  const recipientNeeds = Math.ceil(initiatorValue * PRIVATE_TRADE_FLOOR_RATIO)
  if (initiatorGives < initiatorNeeds) return { side: "initiator", shortBy: initiatorNeeds - initiatorGives }
  if (recipientGives < recipientNeeds) return { side: "recipient", shortBy: recipientNeeds - recipientGives }
  return null
}

/** 确认价格时的两笔预扣：低于免税阈值免除税与押金，其余和服务端实际结算使用同一套舍入规则。 */
export function marketListingFees(price: number) {
  if (price < MARKET_TAX_FREE_THRESHOLD) {
    return { listTax: 0, deposit: 0, upfrontTotal: 0 }
  }
  const listTax = Math.max(1, Math.floor(price * MARKET_LIST_TAX_RATE))
  const deposit = Math.max(1, Math.floor(price * MARKET_DEPOSIT_RATE))
  return { listTax, deposit, upfrontTotal: listTax + deposit }
}
