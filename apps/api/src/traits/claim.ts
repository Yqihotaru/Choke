import { inArray, or, eq, max } from "drizzle-orm"

import { TRAIT_CLAIM_COOLDOWN_MS, type TraitId } from "@choke/shared/traits"

import type { db } from "../db/client"
import { cards } from "../db/schema"

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type ClaimResult = "claimed" | "cooldown" | "no_cards"

/**
 * 本人认领特质：把 verified_trait_id 写到这个 osu 账号的所有卡上（本体卡 osu_id，镜像卡 origin_osu_id）。
 * 冷却期内已认领过的不能改，返回 "cooldown"；找不到卡只记日志，返回 "no_cards"，不抛错。
 */
export async function claimTrait(tx: Transaction, osuId: number, traitId: TraitId, now = new Date()): Promise<ClaimResult> {
  const owned = await tx
    .select({ id: cards.id })
    .from(cards)
    .where(or(eq(cards.osuId, osuId), eq(cards.originOsuId, osuId)))
  if (owned.length === 0) {
    console.warn(`[trait-claim] osu_id=${osuId} 在卡池里没有卡，认领 ${traitId} 只记档案`)
    return "no_cards"
  }

  const [latest] = await tx
    .select({ at: max(cards.verifiedTraitUpdatedAt) })
    .from(cards)
    .where(inArray(cards.id, owned.map((row) => row.id)))
  const last = latest?.at ? new Date(latest.at).getTime() : null
  if (last !== null && now.getTime() - last < TRAIT_CLAIM_COOLDOWN_MS) return "cooldown"

  await tx
    .update(cards)
    .set({ verifiedTraitId: traitId, verifiedTraitUpdatedAt: now })
    .where(inArray(cards.id, owned.map((row) => row.id)))
  return "claimed"
}
