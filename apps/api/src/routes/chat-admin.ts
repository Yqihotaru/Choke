import { desc, eq, gt, inArray } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { CHAT_MUTE_MAX_MINUTES } from "@choke/shared/chat"

import { requireAdmin } from "../auth/admin"
import { chatHub } from "../chat/hub"
import { deleteChannelMessage, muteUser } from "../chat/moderation"
import { dismissReport, listReports, reportContext, resolveReport } from "../chat/reports"
import { db } from "../db/client"
import { chatMutes, users } from "../db/schema"
import { guardAbort, TxAbort } from "../tx"

const idParams = z.object({ id: z.coerce.number().int().positive() })
const publicIdParams = z.object({ publicId: z.coerce.number().int().positive() })
const muteBody = z.object({
  minutes: z.number().int().min(1).max(CHAT_MUTE_MAX_MINUTES),
  reason: z.string().trim().max(200).default(""),
})
const reportsQuery = z.object({
  status: z.enum(["open", "dismissed", "actioned", "all"]).default("open"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
})
const dismissBody = z.object({ note: z.string().trim().max(200).default("") })
const contextQuery = z.object({
  before: z.coerce.number().int().min(0).max(100).default(30),
  after: z.coerce.number().int().min(0).max(100).default(30),
})
const resolveBody = z.object({
  deleteMessage: z.boolean().default(false),
  muteMinutes: z.number().int().min(1).max(CHAT_MUTE_MAX_MINUTES).optional(),
  muteReason: z.string().trim().max(200).default(""),
  note: z.string().trim().max(200).default(""),
})

/** 聊天管理：删消息、禁言、处理举报。每个接口都先过 requireAdmin */
export async function chatAdminRoutes(app: FastifyInstance) {
  // 删除频道消息（软删除，推给在线玩家让客户端把它撤掉）；私聊不在管理范围内
  app.delete("/admin/chat/messages/:id", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { id } = idParams.parse(request.params)
    const row = await guardAbort(reply, () => deleteChannelMessage(adminId, id))
    if (!row) return
    return { ok: true, data: { id: row.id } }
  })

  app.post("/admin/chat/mutes/:publicId", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { publicId } = publicIdParams.parse(request.params)
    const body = muteBody.parse(request.body ?? {})

    const until = await guardAbort(reply, async () => {
      const [target] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1)
      if (!target) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
      return muteUser(adminId, target.id, body.minutes, body.reason)
    })
    if (!until) return
    return { ok: true, data: { until: until.toISOString() } }
  })

  app.delete("/admin/chat/mutes/:publicId", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { publicId } = publicIdParams.parse(request.params)

    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1)
    if (!target) return reply.code(404).send({ ok: false, error: { code: "user_not_found", message: "找不到这位玩家" } })
    await db.delete(chatMutes).where(eq(chatMutes.userId, target.id))
    chatHub.sendTo(target.id, { type: "unmuted" })
    return { ok: true, data: {} }
  })

  app.get("/admin/chat/mutes", async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return
    const rows = await db
      .select()
      .from(chatMutes)
      .where(gt(chatMutes.mutedUntil, new Date()))
      .orderBy(desc(chatMutes.createdAt))
      .limit(200)
    const ids = [...new Set(rows.flatMap((row) => [row.userId, row.mutedBy]))]
    const people = ids.length
      ? await db
          .select({ id: users.id, publicId: users.publicId, username: users.username })
          .from(users)
          .where(inArray(users.id, ids))
      : []
    const byId = new Map(people.map((p) => [p.id, p]))
    return {
      ok: true,
      data: {
        mutes: rows.map((row) => ({
          user: byId.get(row.userId) ? { publicId: byId.get(row.userId)!.publicId, username: byId.get(row.userId)!.username } : null,
          mutedBy: byId.get(row.mutedBy)?.username ?? null,
          until: row.mutedUntil.toISOString(),
          reason: row.reason,
        })),
      },
    }
  })

  // 举报列表：默认只看待处理的，先来的在前。管理员只能看到举报时存下的证据，不能翻别人的私聊
  app.get("/admin/chat/reports", async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return
    const query = reportsQuery.parse(request.query)
    const result = await listReports(query.status, query.page, query.pageSize)
    return { ok: true, data: { ...result, page: query.page, pageSize: query.pageSize } }
  })

  // 展开更多上下文：只能围绕举报里的那一条看，每次访问都记日志（私聊属于敏感内容）
  app.get("/admin/chat/reports/:id/context", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { id } = idParams.parse(request.params)
    const query = contextQuery.parse(request.query)
    const result = await guardAbort(reply, () => reportContext(id, query.before, query.after))
    if (!result) return
    request.log.info({ adminId, reportId: id, kind: result.kind }, "管理员展开了举报的聊天上下文")
    return { ok: true, data: result }
  })

  // 驳回：同一条消息上别人还没处理的举报一并驳回
  app.post("/admin/chat/reports/:id/dismiss", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { id } = idParams.parse(request.params)
    const body = dismissBody.parse(request.body ?? {})
    const result = await guardAbort(reply, () => dismissReport(adminId, id, body.note))
    if (!result) return
    return { ok: true, data: result }
  })

  // 处理：删除消息（仅频道消息）和 / 或禁言，至少选一项
  app.post("/admin/chat/reports/:id/resolve", async (request, reply) => {
    const adminId = await requireAdmin(request, reply)
    if (!adminId) return
    const { id } = idParams.parse(request.params)
    const body = resolveBody.parse(request.body ?? {})
    const result = await guardAbort(reply, () => resolveReport(adminId, id, body))
    if (!result) return
    return { ok: true, data: result }
  })
}
