import { CONTENT } from "./content"
import type { Rarity } from "./types"

/**
 * 前后端共用的固定配置。
 * 只放「语义唯一、两端都必须一致」的值；任何展示文案不要放这里。
 */

/** 主队槽位（第 4 章满编 7 上场 + 7 替补） */
export const DECK_SIZE = 14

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
