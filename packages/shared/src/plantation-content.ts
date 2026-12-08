import { prettifyError, z } from "zod"

import plantationRaw from "../../../content/plantation.json" with { type: "json" }

/**
 * 种植园的数值、作物表、鞭子台词、稀有度表：内容写在 content/plantation.json。
 * 这里只做校验；plantation.ts 从 PLANTATION 取值，前后端共用同一份。
 * 模组（HD / DT / NC / HR）的具体效果暂时还在 plantation.ts 里，见 Design/PP种植园数值配置 v0.1.md。
 */

const nonNegInt = z.number().int().min(0)
const posInt = z.number().int().min(1)
const ratio = z.number().min(0).max(1)

const cropIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, "作物 id 只能用小写字母、数字和连字符")

const cropSchema = z.strictObject({
  name: z.string().min(1),
  /** 成熟基础时长（小时），可以是小数 */
  hours: z.number().positive().max(72),
  /** 播种花费金币（0 表示免费） */
  seedCost: nonNegInt,
  /** 展示用虚拟 pp 数值（仅前端飘字 +XX pp! 用） */
  displayPp: posInt,
  reward: z.strictObject({
    coins: nonNegInt,
    expPool: nonNegInt,
    /** 固定产出普通卡包数（0 或 1） */
    normalPacks: z.number().int().min(0).max(1),
  }),
  desc: z.string().min(1),
})

const rarityRowSchema = z.strictObject({
  /** 基础加速 */
  speedBonus: ratio,
  /** 基础产量加成 */
  yieldBonus: ratio,
  /** 看门狗基础拦截率 */
  guardRate: ratio,
})

export const plantationSchema = z.strictObject({
  plots: z.strictObject({
    max: posInt.max(12),
    initialUnlocked: posInt,
    /** 键是槽位号（字符串形式），值是解锁金币；只写未开垦的地 */
    unlockCosts: z.record(z.string(), nonNegInt),
  }),
  workers: z.strictObject({
    max: posInt.max(6),
    maxSpeedBonus: ratio,
    maxYieldBonus: ratio,
  }),
  whip: z.strictObject({
    dailyLimit: posInt,
    /** 单次鞭子推进的比例（相对作物基础时长） */
    boostRatio: ratio,
    quotes: z.array(z.string().min(1)).min(1),
  }),
  steal: z.strictObject({
    dailyLimit: posInt,
    singlePercent: posInt.max(100),
    maxPercent: posInt.max(100),
    minCoins: nonNegInt,
    minDisplayPp: nonNegInt,
    /** 偷到整块（100%）时，卡包作物额外折算的金币 */
    packCoinsAtFull: nonNegInt,
  }),
  harvest: z.strictObject({
    /** 被偷过的地收获时，最低保留的产出比例 */
    stolenMinRemain: ratio,
  }),
  dogBite: z.strictObject({
    penaltyGold: nonNegInt,
    swollenMs: nonNegInt,
  }),
  online: z.strictObject({
    windowMs: posInt,
  }),
  signature: z.strictObject({
    maxLength: posInt.max(200),
  }),
  guard: z.strictObject({
    maxRate: ratio,
  }),
  duration: z.strictObject({
    /** 加速后作物成熟时长的下限 */
    minMs: posInt,
  }),
  rarity: z.strictObject({
    C: rarityRowSchema,
    UC: rarityRowSchema,
    R: rarityRowSchema,
    E: rarityRowSchema,
    L: rarityRowSchema,
    Mythic: rarityRowSchema,
    Prismatic: rarityRowSchema,
  }),
  crops: z.record(cropIdSchema, cropSchema),
})
export type PlantationContent = z.infer<typeof plantationSchema>

/** 校验 content/plantation.json：格式之外，还要检查开垦价格与槽位对得上、作物至少一种 */
export function parsePlantationContent(raw: unknown): PlantationContent {
  const result = plantationSchema.safeParse(raw)
  if (!result.success) throw new Error(`content/plantation.json 校验失败：\n${prettifyError(result.error)}`)
  const content = result.data

  const problems: string[] = []
  const { max, initialUnlocked, unlockCosts } = content.plots
  if (initialUnlocked > max) problems.push("plots.initialUnlocked 不能大于 plots.max")
  const lockedSlots = Array.from({ length: Math.max(0, max - initialUnlocked) }, (_, i) => initialUnlocked + i)
  for (const slot of lockedSlots) {
    if (!Object.hasOwn(unlockCosts, String(slot))) problems.push(`plots.unlockCosts 缺少槽位 ${slot} 的解锁价格`)
  }
  for (const key of Object.keys(unlockCosts)) {
    if (!lockedSlots.includes(Number(key))) problems.push(`plots.unlockCosts.${key}：这个槽位不是未开垦的地`)
  }
  if (content.steal.singlePercent > content.steal.maxPercent) {
    problems.push("steal.singlePercent 不能大于 steal.maxPercent")
  }
  if (Object.keys(content.crops).length === 0) problems.push("crops 至少要有一种作物")
  if (problems.length > 0) {
    throw new Error(`content/plantation.json 校验失败：\n${problems.map((p) => `  ${p}`).join("\n")}`)
  }
  return content
}

export const PLANTATION: PlantationContent = parsePlantationContent(plantationRaw)

/** 作物 id 取自 JSON 的键，写错 id 在编译期就能发现；新增作物时 CropArt 等按 id 写的映射会因缺项而报错 */
export type CropId = keyof typeof plantationRaw.crops
