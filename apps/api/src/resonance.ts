import { eq } from "drizzle-orm"

import {
  RESONANCE_ATTRIBUTES,
  type ResonanceAttribute,
  type ResonanceSummaryMap,
} from "@choke/shared/resonance"

import { db } from "./db/client"
import { heroResonance } from "./db/schema"
import type { Tx } from "./tx"

/** 读取玩家本体卡的吞噬共鸣各属性累计 bp；没有任何共鸣记录时返回 undefined */
export async function loadResonanceTotalBp(
  executor: typeof db | Tx,
  userId: string,
): Promise<ResonanceSummaryMap | undefined> {
  const rows = await executor
    .select({
      attribute: heroResonance.attribute,
      valueBp: heroResonance.valueBp,
    })
    .from(heroResonance)
    .where(eq(heroResonance.userId, userId))

  if (rows.length === 0) return undefined

  const totals: Record<ResonanceAttribute, number> = { ATK: 0, DEF: 0, SPD: 0, CRIT: 0 }
  for (const row of rows) {
    if ((RESONANCE_ATTRIBUTES as readonly string[]).includes(row.attribute)) {
      totals[row.attribute as ResonanceAttribute] += row.valueBp
    }
  }
  return totals
}
