import { asc, eq, inArray, sql } from "drizzle-orm"

import { type ChipDraft } from "@choke/shared/mod-chips/roll"
import { type ChipSnapshot, type ChipStars, type SubStat } from "@choke/shared/mod-chips/rules"
import type { Mod } from "@choke/shared/types"

import { userCardModSlots, userCards, userModChips } from "../db/schema"
import type { Tx } from "../tx"

type ChipRow = typeof userModChips.$inferSelect

/**
 * 卡上装备的胚子快照（槽位顺序）。卡册、市场、牌组等列表查询都用它补 `chips`，
 * 卡面的 MOD 标签和战力加成都由它推出。
 */
export const equippedChipsSql = sql<ChipSnapshot[]>`(
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ${userModChips.id},
    'kind', ${userModChips.kind},
    'stars', ${userModChips.stars},
    'level', ${userModChips.level},
    'subs', ${userModChips.subs}
  ) order by ${userCardModSlots.slot}), '[]'::jsonb)
  from ${userCardModSlots}
  inner join ${userModChips} on ${userModChips.id} = ${userCardModSlots.chipId}
  where ${userCardModSlots.userCardId} = ${userCards.id}
)`

export function chipSnapshotOf(row: Pick<ChipRow, "id" | "kind" | "stars" | "level" | "subs">): ChipSnapshot {
  return {
    id: row.id,
    kind: row.kind as Mod,
    stars: row.stars as ChipStars,
    level: row.level,
    subs: row.subs as { stat: SubStat; init: number }[],
  }
}

/** 一次性读出一批卡身上装备的胚子快照：按 userCardId 分组，槽位顺序 */
export async function loadEquippedChips(tx: Tx, userCardIds: number[]): Promise<Map<number, ChipSnapshot[]>> {
  const byCard = new Map<number, ChipSnapshot[]>()
  if (userCardIds.length === 0) return byCard
  const rows = await tx
    .select({
      userCardId: userCardModSlots.userCardId,
      id: userModChips.id,
      kind: userModChips.kind,
      stars: userModChips.stars,
      level: userModChips.level,
      subs: userModChips.subs,
    })
    .from(userCardModSlots)
    .innerJoin(userModChips, eq(userModChips.id, userCardModSlots.chipId))
    .where(inArray(userCardModSlots.userCardId, userCardIds))
    .orderBy(asc(userCardModSlots.slot))
  for (const row of rows) {
    const list = byCard.get(row.userCardId) ?? []
    list.push(chipSnapshotOf(row))
    byCard.set(row.userCardId, list)
  }
  return byCard
}

/** 把掷好的胚子入库（未绑定、未强化）。调用方必须已经 lockUser */
export async function grantModChips(tx: Tx, userId: string, drafts: readonly ChipDraft[]): Promise<void> {
  if (drafts.length === 0) return
  await tx.insert(userModChips).values(
    drafts.map((draft) => ({
      userId,
      kind: draft.kind,
      stars: draft.stars,
      subs: draft.subs,
    })),
  )
}
