import { sql } from "drizzle-orm"

import { cards, userCards } from "../db/schema"

/**
 * 生效特质列：本人认领（cards.verified_trait_id）优先，否则用抽卡掷的（user_cards.trait）。
 * 规则与 packages/shared 的 resolveEffectiveTrait 一致，查询里直接展开这一段，避免把整行拉回 TS 再算。
 * 使用处的查询必须已经 join 了 cards。
 */
export const effectiveTraitColumns = {
  trait: sql<string | null>`coalesce(${cards.verifiedTraitId}, ${userCards.trait})`,
  traitVerified: sql<boolean>`(${cards.verifiedTraitId} is not null)`,
}
