import { prettifyError, z } from "zod"

/**
 * 卡的原生特质：抽卡时从下面 26 个里等概率掷一个，之后固定在这张卡实例上（不可重洗）。
 * 效果的代码实现在战斗引擎里按 id 分发；这里只放 id 清单、内容校验和抽取。
 * 文案（名称、问卷自嘲、简明效果）在 content/traits.json。
 */

export const TRAIT_IDS = [
  "one_miss_hero",
  "mindblock_retry",
  "mash_master",
  "acc_perfectionist",
  "skip_song_fast",
  "pp_farmer",
  "veteran_steady",
  "stream_ironhand",
  "nf_survivor",
  "blind_intuition",
  "hr_masochist",
  "slow_warmup",
  "group_chatter",
  "specialist_counter",
  "dt_reflex",
  "ez_reader",
  "hd_purist",
  "fl_memorizer",
  "so_spinner",
  "jump_sniper",
  "marathon_runner",
  "silver_s_choker",
  "skin_hopper",
  "wooting_rapid",
  "mod_scientist",
  "rank_grinder",
] as const

export type TraitId = (typeof TRAIT_IDS)[number]

const traitSchema = z.strictObject({
  name: z.string().min(1),
  quip: z.string().min(1),
  effect: z.string().min(1),
})

export type TraitDef = z.infer<typeof traitSchema>

/** 校验 content/traits.json：必须正好是 TRAIT_IDS 这 26 个，不多不少 */
export function parseTraitContent(raw: unknown): Record<TraitId, TraitDef> {
  const schema = z.strictObject({ traits: z.strictObject(Object.fromEntries(TRAIT_IDS.map((id) => [id, traitSchema]))) })
  const result = schema.safeParse(raw)
  if (!result.success) throw new Error(`content/traits.json 校验失败：\n${prettifyError(result.error)}`)
  return result.data.traits as Record<TraitId, TraitDef>
}

export function isTraitId(id: unknown): id is TraitId {
  return typeof id === "string" && (TRAIT_IDS as readonly string[]).includes(id)
}

/** 从词条库里均匀掷一个；random 与抽卡的其他掷数共用同一个随机源 */
export function rollTraitId(random: () => number, ids: readonly TraitId[] = TRAIT_IDS): TraitId {
  return ids[Math.floor(random() * ids.length)]!
}

/** 本人认领冷却时间 */
export const TRAIT_CLAIM_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000

/**
 * 特质计入战力的加成（0.03 = +3%）。
 * 所有特质均已接入战斗引擎，统一按等效 +3% 计入战力。
 */
export const TRAIT_POWER_BONUS: Record<TraitId, number> = Object.fromEntries(TRAIT_IDS.map((id) => [id, 0.03])) as Record<TraitId, number>

export function traitPowerBonus(id: string | null | undefined): number {
  return isTraitId(id) ? TRAIT_POWER_BONUS[id] : 0
}

/**
 * 卡实际生效的特质：本人认领的优先，没有认领就用抽卡时掷的。
 * 前后端和战斗引擎都只通过这里读特质。
 */
export function resolveEffectiveTrait(
  card: { verifiedTraitId?: string | null },
  userCard: { trait?: string | null },
): { traitId: TraitId | null; isVerified: boolean } {
  const verified = card.verifiedTraitId ?? null
  const raw = verified ?? userCard.trait ?? null
  return { traitId: isTraitId(raw) ? raw : null, isVerified: Boolean(verified) }
}
