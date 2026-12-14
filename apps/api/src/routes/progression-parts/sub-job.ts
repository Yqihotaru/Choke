import { and, eq, gte, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { defaultSubJobFor, isSubJobOf, subJobUnlockCost, type SubJob } from "@choke/shared/sub-jobs"
import type { Job } from "@choke/shared/types"

import { requireSelf, readSessionUser } from "../../auth/guard"
import { rateLimit } from "../../auth/rate-limit"
import { userCards, users } from "../../db/schema"
import { EXPEDITION_LOCK_MESSAGE, anyLocked, listedUserCardIds } from "../../expedition/locks"
import { recordLedger } from "../../ledger"
import { recordHiddenQuestEvent } from "../../quest-events"
import type { Rarity } from "../../shared/cards"
import { noteSubJobSwitch } from "../../sub-job-burst"
import { TxAbort, lockUser, runTx } from "../../tx"
import { loadCard, paramsSchema } from "./shared"

const subJobBodySchema = z.object({
  subJob: z.string().min(1),
})

function effectiveUnlockedSet(job: Job, current: SubJob | null, unlocked: readonly SubJob[] | null | undefined): SubJob[] {
  const set = new Set<SubJob>()
  for (const item of unlocked ?? []) {
    if (isSubJobOf(item, job)) set.add(item)
  }
  if (current && isSubJobOf(current, job)) {
    set.add(current)
  } else if (set.size === 0) {
    // 兜底未回填的存量卡，与前端展示保持一致，默认视作已解锁首项子职业
    set.add(defaultSubJobFor(job))
  }
  return [...set]
}

export function registerSubJobRoutes(app: FastifyInstance) {
  // 切换不花钱也没冷却，这里只防脚本狂刷：按账号每分钟 300 次（5 次/秒），真人连点碰不到
  const switchLimit = rateLimit({
    max: Number(process.env.SUB_JOB_SWITCH_LIMIT) || 300,
    windowMs: 60_000,
    accountOf: readSessionUser,
    ipBucket: false,
  })

  /** 为单张卡解锁同大职业下的新子职业，并立即切换过去 */
  app.post("/users/:userId/cards/:userCardId/sub-job/unlock", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const body = subJobBodySchema.parse(request.body)

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const target = await loadCard(userId, userCardId, tx)
      if (!target) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")

      if (await anyLocked(tx, userId, [userCardId])) {
        throw new TxAbort(409, "expedition_locked", EXPEDITION_LOCK_MESSAGE)
      }
      const listed = await listedUserCardIds(tx, [userCardId])
      if (listed.has(userCardId)) {
        throw new TxAbort(400, "card_listed", "挂在市场上的卡不能更换子职业，先下架")
      }

      const job = target.job as Job
      if (!isSubJobOf(body.subJob, job)) {
        throw new TxAbort(400, "invalid_sub_job", "该子职业不属于这张卡的职业")
      }

      const unlocked = effectiveUnlockedSet(job, target.subJob, target.unlockedSubJobs)
      if (unlocked.includes(body.subJob)) {
        throw new TxAbort(400, "already_unlocked", "该子职业已解锁，可直接免费切换")
      }

      const cost = subJobUnlockCost(target.rarity as Rarity)
      const [paid] = await tx
        .update(users)
        .set({ coins: sql`${users.coins} - ${cost.coins}` })
        .where(and(eq(users.id, userId), gte(users.coins, cost.coins)))
        .returning({ coins: users.coins })
      if (!paid) {
        throw new TxAbort(400, "insufficient_coins", `需要 ${cost.coins} 金币才能解锁该子职业`)
      }

      const nextUnlocked: SubJob[] = [...unlocked, body.subJob]
      await tx
        .update(userCards)
        .set({
          subJob: body.subJob,
          unlockedSubJobs: nextUnlocked,
        })
        .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))

      await recordLedger(tx, userId, [{ kind: "coins", delta: -cost.coins, userCardId }], {
        source: "sub-job-unlock",
        sourceRef: String(userCardId),
      })

      return {
        userCardId,
        subJob: body.subJob,
        unlockedSubJobs: nextUnlocked,
        coins: paid.coins,
        cost: cost.coins,
      }
    })
    if (!result) return

    return { ok: true, data: result }
  })

  /** 在单张卡已解锁的子职业之间免费切换 */
  app.post("/users/:userId/cards/:userCardId/sub-job", { preHandler: switchLimit }, async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const body = subJobBodySchema.parse(request.body)

    const result = await runTx(reply, async (tx) => {
      let achievement: string | null = null
      const target = await loadCard(userId, userCardId, tx)
      if (!target) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")

      if (await anyLocked(tx, userId, [userCardId])) {
        throw new TxAbort(409, "expedition_locked", EXPEDITION_LOCK_MESSAGE)
      }
      const listed = await listedUserCardIds(tx, [userCardId])
      if (listed.has(userCardId)) {
        throw new TxAbort(400, "card_listed", "挂在市场上的卡不能更换子职业，先下架")
      }

      const job = target.job as Job
      if (!isSubJobOf(body.subJob, job)) {
        throw new TxAbort(400, "invalid_sub_job", "该子职业不属于这张卡的职业")
      }

      const unlocked = effectiveUnlockedSet(job, target.subJob, target.unlockedSubJobs)
      if (!unlocked.includes(body.subJob)) {
        throw new TxAbort(400, "sub_job_locked", "该子职业尚未解锁")
      }

      if (target.subJob !== body.subJob) {
        await tx
          .update(userCards)
          .set({ subJob: body.subJob })
          .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))

        if (noteSubJobSwitch(userId, userCardId)) {
          achievement = await recordHiddenQuestEvent(tx, userId, "sub-job-burst")
        }
      }

      return {
        userCardId,
        subJob: body.subJob,
        unlockedSubJobs: unlocked,
        // 这次切换刚解锁的隐藏成就名，前端弹一句提示；平时没有这个字段
        ...(achievement ? { achievement } : {}),
      }
    })
    if (!result) return

    return { ok: true, data: result }
  })
}
