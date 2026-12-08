import { PLANTATION, type CropId, type PlantationContent } from "./plantation-content"
import type { Rarity } from "./types"

export type { CropId } from "./plantation-content"

// 数值全部来自 content/plantation.json，这里只做派生和计算
const P = PLANTATION

export const MAX_PLOTS = P.plots.max
export const INITIAL_UNLOCKED_PLOTS = P.plots.initialUnlocked
export const MAX_WORKERS = P.workers.max
export const DAILY_WHIP_LIMIT = P.whip.dailyLimit
export const WHIP_BOOST_RATIO = P.whip.boostRatio
export const MAX_SPEED_BONUS = P.workers.maxSpeedBonus
export const MAX_YIELD_BONUS = P.workers.maxYieldBonus
/** 每天能偷菜的次数（被狗咬也算一次） */
export const DAILY_STEAL_LIMIT = P.steal.dailyLimit
/** 单块熟地累计最多被偷走的比例；达到后主人设防 */
export const MAX_STEAL_PERCENT = P.steal.maxPercent
/** 单次偷菜比例 */
export const SINGLE_STEAL_PERCENT = P.steal.singlePercent
/** 被看门狗咬住时赔偿的金币 */
export const DOG_BITE_PENALTY_GOLD = P.dogBite.penaltyGold
/** 被咬后鼠标肿手的持续时间 */
export const SWOLLEN_HAND_MS = P.dogBite.swollenMs
/** 心跳距今在这个时长内算在线（前端心跳每 20–40 秒一次） */
export const ONLINE_WINDOW_MS = P.online.windowMs
export const SIGNATURE_MAX_LENGTH = P.signature.maxLength
/** 看门狗拦截率上限 */
export const MAX_GUARD_RATE = P.guard.maxRate
/** 解锁各块地所需金币（键为槽位号） */
export const PLOT_UNLOCK_COSTS: Readonly<Record<number, number>> = Object.fromEntries(
  Object.entries(P.plots.unlockCosts).map(([slot, cost]) => [Number(slot), cost]),
)
export const WHIP_QUOTES: readonly string[] = P.whip.quotes

/**
 * 模组效果：DT / NC 加速、HR 加产量、HD 加拦截。
 * 数值暂时留在代码里，等确认后再搬进 content/，设计说明见 Design/PP种植园数值配置 v0.1.md。
 */
const MOD_DT_NC_SPEED = 0.08
const MOD_HR_YIELD = 0.1
const MOD_HD_GUARD = 0.12

export const CROP_IDS: readonly CropId[] = Object.keys(P.crops) as CropId[]

export interface CropDef {
  id: CropId
  name: string
  /** 成熟基础时长（毫秒） */
  durationMs: number
  /** 播种花费金币（0 表示免费） */
  seedCost: number
  /** 展示用虚拟 pp 数值（仅前端飘字 +XX pp! 用） */
  displayPp: number
  /** 基础产出 */
  reward: {
    coins: number
    expPool: number
    /** 固定产出普通卡包数（0 或 1） */
    normalPacks: number
  }
  desc: string
}

export const CROPS: Readonly<Record<CropId, CropDef>> = Object.fromEntries(
  Object.entries(P.crops).map(([id, crop]) => [
    id,
    {
      id,
      name: crop.name,
      durationMs: Math.round(crop.hours * 3_600_000),
      seedCost: crop.seedCost,
      displayPp: crop.displayPp,
      reward: crop.reward,
      desc: crop.desc,
    },
  ]),
) as Record<CropId, CropDef>

type RarityRow = PlantationContent["rarity"][Rarity]

function rarityTable(pick: (row: RarityRow) => number): Readonly<Record<Rarity, number>> {
  return Object.fromEntries(Object.entries(P.rarity).map(([rarity, row]) => [rarity, pick(row)])) as Record<Rarity, number>
}

const RARITY_SPEED_BONUS = rarityTable((row) => row.speedBonus)
const RARITY_YIELD_BONUS = rarityTable((row) => row.yieldBonus)
/** 看门狗基础拦截率（按稀有度） */
const RARITY_GUARD_RATE = rarityTable((row) => row.guardRate)

export interface WorkerSnapshot {
  slot: number
  userCardId: number
  cardId: string
  name: string
  rarity: Rarity
  level: number
  mods: string[]
  speedBonus: number
  yieldBonus: number
}

export interface GuardSnapshot {
  userCardId: number
  cardId: string
  name: string
  rarity: Rarity
  level: number
  mods: string[]
  /** 0..1 */
  interceptRate: number
}

export function isCropId(value: string): value is CropId {
  return (CROP_IDS as readonly string[]).includes(value)
}

export function calcWorkerBonus(rarity: Rarity, mods: readonly string[]): { speedBonus: number; yieldBonus: number } {
  const hasDt = mods.includes("DT") || mods.includes("NC")
  const hasHr = mods.includes("HR")
  return {
    speedBonus: RARITY_SPEED_BONUS[rarity] + (hasDt ? MOD_DT_NC_SPEED : 0),
    yieldBonus: RARITY_YIELD_BONUS[rarity] + (hasHr ? MOD_HR_YIELD : 0),
  }
}

export function calcGuardRate(rarity: Rarity, mods: readonly string[]): number {
  const bonus = mods.includes("HD") ? MOD_HD_GUARD : 0
  return Math.min(MAX_GUARD_RATE, RARITY_GUARD_RATE[rarity] + bonus)
}

export function totalWorkerBonuses(workers: readonly { speedBonus: number; yieldBonus: number }[]): {
  speedBonus: number
  yieldBonus: number
} {
  const rawSpeed = workers.reduce((sum, w) => sum + w.speedBonus, 0)
  const rawYield = workers.reduce((sum, w) => sum + w.yieldBonus, 0)
  return {
    speedBonus: Math.min(MAX_SPEED_BONUS, rawSpeed),
    yieldBonus: Math.min(MAX_YIELD_BONUS, rawYield),
  }
}

export function effectiveDurationMs(cropId: CropId, speedBonus: number): number {
  const clamped = Math.max(0, Math.min(MAX_SPEED_BONUS, speedBonus))
  return Math.max(P.duration.minMs, Math.round(CROPS[cropId].durationMs * (1 - clamped)))
}

export interface PlotSnapshot {
  slot: number
  unlocked: boolean
  unlockCost: number | null
  cropId: CropId | null
  plantedAt: number | null
  boostMs: number
  effectiveDurationMs: number
  elapsedMs: number
  remainingMs: number
  /** 0..1 */
  progress: number
  ready: boolean
  /** 累计被偷走的百分比（0..25） */
  stolenPercent: number
  /** 偷过这块地的邻居昵称 */
  stolenBy: string[]
}

export function evaluatePlot(
  slot: number,
  unlocked: boolean,
  row: { cropId: CropId; plantedAt: number; boostMs: number; stolenPercent?: number; stolenBy?: readonly string[] } | null,
  speedBonus: number,
  now: number,
): PlotSnapshot {
  const unlockCost = unlocked ? null : (PLOT_UNLOCK_COSTS[slot] ?? null)
  if (!unlocked || !row) {
    return {
      slot,
      unlocked,
      unlockCost,
      cropId: null,
      plantedAt: null,
      boostMs: 0,
      effectiveDurationMs: 0,
      elapsedMs: 0,
      remainingMs: 0,
      progress: 0,
      ready: false,
      stolenPercent: 0,
      stolenBy: [],
    }
  }
  const dur = effectiveDurationMs(row.cropId, speedBonus)
  const elapsedMs = Math.max(0, now - row.plantedAt + row.boostMs)
  const remainingMs = Math.max(0, dur - elapsedMs)
  const progress = Math.min(1, elapsedMs / dur)
  return {
    slot,
    unlocked,
    unlockCost: null,
    cropId: row.cropId,
    plantedAt: row.plantedAt,
    boostMs: row.boostMs,
    effectiveDurationMs: dur,
    elapsedMs,
    remainingMs,
    progress,
    ready: remainingMs === 0,
    stolenPercent: row.stolenPercent ?? 0,
    stolenBy: [...(row.stolenBy ?? [])],
  }
}

/** 收获产出；被偷过的地按剩余比例折损（有下限），卡包不受影响 */
export function computeHarvestReward(cropId: CropId, yieldBonus: number, stolenPercent = 0): {
  coins: number
  expPool: number
  normalPacks: number
  displayPp: number
} {
  const base = CROPS[cropId]
  const mult = 1 + Math.max(0, Math.min(MAX_YIELD_BONUS, yieldBonus))
  const remain = Math.max(P.harvest.stolenMinRemain, 1 - stolenPercent / 100)
  return {
    coins: Math.round(base.reward.coins * mult * remain),
    expPool: Math.round(base.reward.expPool * mult * remain),
    normalPacks: base.reward.normalPacks,
    displayPp: Math.round(base.displayPp * mult * remain),
  }
}

/** 偷菜收益：按本次偷到的比例折算作物产出，不含卡包 */
export function computeStealLoot(cropId: CropId, percent: number, yieldBonus: number): {
  coins: number
  expPool: number
  displayPp: number
} {
  const base = CROPS[cropId]
  const ratio = percent / 100
  const yieldFactor = 1 + Math.max(0, Math.min(MAX_YIELD_BONUS, yieldBonus))
  const packGold = base.reward.normalPacks > 0 ? Math.round(P.steal.packCoinsAtFull * ratio) : 0
  return {
    coins: Math.max(P.steal.minCoins, Math.round(base.reward.coins * yieldFactor * ratio) + packGold),
    expPool: Math.round(base.reward.expPool * yieldFactor * ratio),
    displayPp: Math.max(P.steal.minDisplayPp, Math.round(base.displayPp * yieldFactor * ratio)),
  }
}

export type PlantationLogKind =
  | "plant"
  | "whip"
  | "harvest"
  | "unlock"
  | "workers"
  | "guard"
  | "friend"
  | "steal"
  | "stolen"
  | "bite"
  | "guard-bite"

export interface PlantationLogView {
  id: number
  kind: PlantationLogKind
  message: string
  createdAt: string
}

export interface PlantationView {
  unlockedPlots: number
  maxPlots: number
  whipUsed: number
  whipLimit: number
  whipRemaining: number
  whipDay: string
  stealUsed: number
  stealLimit: number
  stealRemaining: number
  /** 被咬后肿手截止时间戳（毫秒），0 表示没有 */
  swollenUntil: number
  signature: string
  speedBonus: number
  yieldBonus: number
  plots: PlotSnapshot[]
  workers: WorkerSnapshot[]
  guard: GuardSnapshot | null
  logs: PlantationLogView[]
}

export interface FriendSummary {
  userId: string
  publicId: number
  name: string
  signature: string
  online: boolean
  stealableCount: number
  whippableCount: number
}

export interface FriendFarmView {
  userId: string
  publicId: number
  name: string
  plots: PlotSnapshot[]
  workers: WorkerSnapshot[]
  guard: GuardSnapshot | null
  speedBonus: number
  yieldBonus: number
  /** 以下三项是当前登录者自己的剩余次数 */
  whipRemaining: number
  stealRemaining: number
  swollenUntil: number
}
