import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { requireSelf, readSessionUser } from "../auth/guard"
import { rateLimit } from "../auth/rate-limit"
import { db } from "../db/client"
import { checkOsuDaily, getOsuDaily } from "../osu-daily"
import { getOsuDailyLeaderboard } from "../osu-daily-boards"
import { recordHiddenQuestEvent } from "../quest-events"
import { claimAllQuests, claimQuest, getQuests, signIn } from "../quests"
import { guardAbort } from "../tx"
import { requireFeature } from "../unlocks"

const paramsSchema = z.object({ userId: z.string() })
const dailyBoardQuery = z.strictObject({ day: z.string().optional() })
const questParamsSchema = z.object({ userId: z.string(), questId: z.string().min(1).max(64) })

export async function questRoutes(app: FastifyInstance) {
  const inviteTossLimit = rateLimit({ max: 30, windowMs: 60_000, accountOf: readSessionUser, ipBucket: false })
  app.get("/users/:userId/quests", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    return { ok: true, data: await getQuests(userId) }
  })

  /**
   * 前端上报「把邀请函扔出桌子」：事件只在浏览器里发生，服务端没法核实，所以只给一条小额一次性成就，
   * 再按账号限个频；重复上报不会重复记，也不返回成就名。
   */
  app.post("/users/:userId/quests/invite-toss", { preHandler: inviteTossLimit }, async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const achievement = await db.transaction((tx) => recordHiddenQuestEvent(tx, userId, "invite-toss"))
    return { ok: true, data: achievement ? { achievement } : {} }
  })

  app.post("/users/:userId/quests/claim-all", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    const result = await guardAbort(reply, () => claimAllQuests(userId))
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/quests/:questId/claim", async (request, reply) => {
    const params = questParamsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    const result = await guardAbort(reply, () => claimQuest(userId, params.questId))
    if (!result) return
    return { ok: true, data: result }
  })

  app.get("/users/:userId/osu-daily", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    return { ok: true, data: await getOsuDaily(userId) }
  })

  app.get("/users/:userId/osu-daily/leaderboard", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    const { day } = dailyBoardQuery.parse(request.query)
    const result = await guardAbort(reply, () => getOsuDailyLeaderboard(userId, day))
    if (result) return { ok: true, data: result }
  })

  app.post("/users/:userId/osu-daily/check", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    const result = await guardAbort(reply, () => checkOsuDaily(userId))
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/sign-in", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "quests"))) return
    const result = await guardAbort(reply, () => signIn(userId))
    if (!result) return
    return { ok: true, data: result }
  })
}
