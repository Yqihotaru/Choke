// pnpm --filter @choke/api exec tsx scripts/backfill-traits.ts —— 一次性：给 trait_id 为空的老卡掷一个特质。
// 幂等：只更新仍为空的行，已有特质的卡不会被改。
import { and, eq, isNull } from "drizzle-orm"

import { rollTraitId } from "@choke/shared/traits"

import { db } from "../src/db/client"
import { userCards } from "../src/db/schema"

const pending = await db.select({ id: userCards.id }).from(userCards).where(isNull(userCards.trait))
let filled = 0
for (const row of pending) {
  const result = await db
    .update(userCards)
    .set({ trait: rollTraitId(Math.random) })
    .where(and(eq(userCards.id, row.id), isNull(userCards.trait)))
    .returning({ id: userCards.id })
  filled += result.length
}
console.log(`老卡补特质：待处理 ${pending.length} 张，已补 ${filled} 张`)
process.exit(0)
