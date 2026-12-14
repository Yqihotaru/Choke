// pnpm --filter @choke/api exec tsx scripts/backfill-sub-jobs.ts —— 一次性：给 sub_job 为空的老卡补一个默认子职业并写入 unlocked_sub_jobs。
// 幂等：只更新 sub_job 仍为空的行，已有子职业的卡不会被改。
import { and, eq, isNull } from "drizzle-orm"

import { defaultSubJobFor } from "@choke/shared/sub-jobs"
import type { Job } from "@choke/shared/types"

import { db } from "../src/db/client"
import { cards, userCards } from "../src/db/schema"

const pending = await db
  .select({ id: userCards.id, job: cards.job })
  .from(userCards)
  .innerJoin(cards, eq(userCards.cardId, cards.id))
  .where(isNull(userCards.subJob))

let filled = 0
for (const row of pending) {
  const subJob = defaultSubJobFor(row.job as Job)
  const result = await db
    .update(userCards)
    .set({ subJob, unlockedSubJobs: [subJob] })
    .where(and(eq(userCards.id, row.id), isNull(userCards.subJob)))
    .returning({ id: userCards.id })
  filled += result.length
}

console.log(`老卡补子职业：待处理 ${pending.length} 张，已补 ${filled} 张`)
process.exit(0)
