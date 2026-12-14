import { CONTENT } from "./content"
import type { Rarity } from "./types"

/**
 * 前后端共用的固定配置。
 * 只放「语义唯一、两端都必须一致」的值；任何展示文案不要放这里。
 */

/** 主队槽位（第 4 章满编 7 上场 + 7 替补） */
export const DECK_SIZE = 14

/** 本体卡固定个体值（千分比，1050 = 105%） */
export const HERO_ROLL_BP = 1050

/** 每个卡包开出的张数（content/packs.json） */
export const PACK_SIZE = CONTENT.packs.packSize

export { MARKET_UNLOCK_LEVEL } from "./player"

/** 侧面上限：敌我各 7 格 */
export const MAX_SUPPORT_SLOTS = 7

/** 七档品质基础值；压缩比约 2.86×（C 700 → Prismatic 2,000），兼顾朋友卡养成与高稀抽取价值 */
export const RARITY_BASE: Record<Rarity, number> = {
  C: 700,
  UC: 820,
  R: 960,
  E: 1120,
  L: 1350,
  Mythic: 1650,
  Prismatic: 2000,
}

/** 命座单颗收益率：品质越高加成越高（C 10% → Prismatic 16%） */
export const CONSTELLATION_BONUS: Record<Rarity, number> = {
  C: 0.1,
  UC: 0.11,
  R: 0.12,
  E: 0.13,
  L: 0.14,
  Mythic: 0.15,
  Prismatic: 0.16,
}

/**
 * 本体卡的命座倍率（乘在 basePower 上，和等级无关）。
 * 前 normal 个命座（6 命）和同稀有度的普通卡完全一样；之后线性补到满命，
 * 满命固定落在「Prismatic 普通卡 6 命满命 × capVsPrismatic」，所以任何稀有度的本体满命战力都一样。
 * 只用加乘除，不用 pow，保证各端复算逐位一致。
 */
export function heroConstellationFactor(rarity: Rarity, constellation: number): number {
  const { capVsPrismatic } = CONTENT.progression.card.heroConstellation
  const { normal: normalCap, hero: heroCap } = CONTENT.progression.card.constellationCap
  const n = Math.min(Math.max(constellation, 0), heroCap)
  if (n <= normalCap) return 1 + CONSTELLATION_BONUS[rarity] * n
  const atBase = 1 + CONSTELLATION_BONUS[rarity] * normalCap
  const prismaticFull = RARITY_BASE.Prismatic * (1 + CONSTELLATION_BONUS.Prismatic * normalCap) * capVsPrismatic
  const atCap = Math.max(atBase, prismaticFull / RARITY_BASE[rarity])
  return atBase + ((atCap - atBase) * (n - normalCap)) / (heroCap - normalCap)
}
