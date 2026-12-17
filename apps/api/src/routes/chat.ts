import { and, desc, eq, inArray, isNull, lt, max } from "drizzle-orm"
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { z } from "zod"

import {
  CHAT_HISTORY_DEFAULT,
  CHAT_HISTORY_MAX,
  REPORT_NOTE_MAX,
  REPORT_REASON_IDS,
  isChatChannel,
  normalizeChatBody,
  type ChatChannelId,
  type ChatEvent,
} from "@choke/shared/chat"
import { ONLINE_WINDOW_MS } from "@choke/shared/plantation"

import { CORS_ORIGINS } from "../auth/env"
import { readSessionUser, requireSession } from "../auth/guard"
import { blockStateBetween, blockedIdsOf, visibleToViewer } from "../blocks"
import { chatHub } from "../chat/hub"
import { reactChannelMessage, reactDirectMessage, withReactions } from "../chat/reactions"
import { recallChannelMessage, recallDirectMessage } from "../chat/recall"
import { createReport } from "../chat/reports"
import {
  channelSummaries,
  dmUnreadByPeer,
  dmUnreadTotal,
  findPlayerByPublicId,
  loadDirectThread,
  markChannelRead,
  markDirectRead,
  sendChannelMessage,
  sendDirectMessage,
} from "../chat/service"
import { toDirectViews, toMessageViews } from "../chat/views"
import { db } from "../db/client"
import { chatMessages, directMessages, users } from "../db/schema"
import { recordBeat } from "../presence"
import { guardAbort } from "../tx"
import { requireFeature } from "../unlocks"

const historyQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(CHAT_HISTORY_MAX).default(CHAT_HISTORY_DEFAULT),
})
// 正文长度的精确上限（按字符数）在 prepareBody 里判；这里只防超大请求体
const sendBody = z.object({
  body: z.string().max(4000).default(""),
  cardUuid: z.uuid().optional(),
  // 引用回复的消息 id；是不是同频道 / 同一对话在服务里判
  replyTo: z.number().int().positive().optional(),
})
const readBody = z.object({ lastId: z.number().int().min(0) })
// 表情编号是否认识在服务里判（不认识返回 invalid_emoji）；这里只管形状
const reactBody = z.object({ emoji: z.string().min(1).max(32), on: z.boolean() })
const messageIdParams = z.object({ id: z.coerce.number().int().positive() })
const publicIdParams = z.object({ publicId: z.coerce.number().int().positive() })
const reportCommon = {
  reason: z.enum(REPORT_REASON_IDS),
  note: z.string().max(REPORT_NOTE_MAX * 2).default(""),
}
const reportBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("channel"), messageId: z.number().int().positive(), ...reportCommon }),
  z.object({ kind: z.literal("dm"), messageId: z.number().int().positive(), ...reportCommon }),
  z.object({ kind: z.literal("player"), publicId: z.number().int().positive(), ...reportCommon }),
])

function channelParam(request: FastifyRequest, reply: FastifyReply): ChatChannelId | null {
  const { channel } = (request.params ?? {}) as { channel?: string }
  if (!channel || !isChatChannel(channel)) {
    reply.code(404).send({ ok: false, error: { code: "channel_not_found", message: "没有这个频道" } })
    return null
  }
  return channel
}

function badReaction(reply: FastifyReply) {
  return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "贴表情的参数不对" } })
}

function badRecall(reply: FastifyReply) {
  return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "撤回的参数不对" } })
}

/** 浏览器的 WebSocket 不受 CORS 管，要自己对一遍来源，防止别的网站借登录 cookie 连进来 */
function originAllowed(request: FastifyRequest): boolean {
  const origin = request.headers.origin
  if (!origin) return true
  if (CORS_ORIGINS === false) {
    try {
      return new URL(origin).host === request.headers.host
    } catch {
      return false
    }
  }
  return CORS_ORIGINS.includes(origin.replace(/\/+$/, ""))
}

export async function chatRoutes(app: FastifyInstance) {
  // 频道列表和未读数：频道各一项，外加私聊的未读总数
  app.get("/chat/channels", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const [channels, dmUnread] = await Promise.all([channelSummaries(userId), dmUnreadTotal(userId)])
    return { ok: true, data: { channels, dmUnread } }
  })

  // 频道历史：不带 before 取最新一页；往上翻就把最早一条的 id 当 before。返回按时间从早到晚
  app.get("/chat/channels/:channel/messages", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const channel = channelParam(request, reply)
    if (!channel) return
    const { before, limit } = historyQuery.parse(request.query)

    const rows = await db
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.channel, channel),
          isNull(chatMessages.deletedAt),
          visibleToViewer(userId),
          before === undefined ? undefined : lt(chatMessages.id, before),
        ),
      )
      .orderBy(desc(chatMessages.id))
      .limit(limit + 1)
    const page = rows.slice(0, limit).reverse()
    const messages = await withReactions("channel", await toMessageViews(page, db, { viewerId: userId }), userId)
    return { ok: true, data: { messages, hasMore: rows.length > limit } }
  })

  app.post("/chat/channels/:channel/messages", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const channel = channelParam(request, reply)
    if (!channel) return
    const body = sendBody.parse(request.body ?? {})
    if (!(await requireFeature(reply, userId, "chat"))) return

    const message = await guardAbort(reply, () => sendChannelMessage(userId, channel, body))
    if (!message) return
    return { ok: true, data: { message } }
  })

  app.post("/chat/channels/:channel/read", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const channel = channelParam(request, reply)
    if (!channel) return
    const { lastId } = readBody.parse(request.body ?? {})
    await markChannelRead(userId, channel, lastId)
    return { ok: true, data: {} }
  })

  // 私聊会话列表：最近有往来的人，附最后一条消息和未读数
  app.get("/chat/dms", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return

    const [sent, received, unread] = await Promise.all([
      db
        .select({ peerId: directMessages.recipientId, last: max(directMessages.id) })
        .from(directMessages)
        .where(eq(directMessages.senderId, userId))
        .groupBy(directMessages.recipientId),
      db
        .select({ peerId: directMessages.senderId, last: max(directMessages.id) })
        .from(directMessages)
        .where(eq(directMessages.recipientId, userId))
        .groupBy(directMessages.senderId),
      dmUnreadByPeer(userId),
    ])
    const latest = new Map<string, number>()
    for (const row of [...sent, ...received]) {
      if (row.last != null) latest.set(row.peerId, Math.max(latest.get(row.peerId) ?? 0, row.last))
    }
    const recent = [...latest.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50)
    if (recent.length === 0) return { ok: true, data: { conversations: [] } }

    const [lastRows, peers] = await Promise.all([
      db
        .select()
        .from(directMessages)
        .where(
          inArray(
            directMessages.id,
            recent.map(([, id]) => id),
          ),
        ),
      db
        .select({
          id: users.id,
          publicId: users.publicId,
          username: users.username,
          osuId: users.osuId,
          lastSeenAt: users.lastSeenAt,
        })
        .from(users)
        .where(
          inArray(
            users.id,
            recent.map(([peerId]) => peerId),
          ),
        ),
    ])
    const lastViews = new Map((await toDirectViews(lastRows, db)).map((view) => [view.id, view]))
    const peerById = new Map(peers.map((peer) => [peer.id, peer]))
    const blocked = new Set(await blockedIdsOf(userId))
    const now = Date.now()
    return {
      ok: true,
      data: {
        conversations: recent.flatMap(([peerId, lastId]) => {
          const peer = peerById.get(peerId)
          const last = lastViews.get(lastId)
          if (!peer || !last) return []
          return [
            {
              peer: {
                publicId: peer.publicId,
                username: peer.username,
                osuId: peer.osuId,
                online: now - peer.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
              },
              last,
              unread: unread.get(peerId) ?? 0,
              blocked: blocked.has(peerId),
            },
          ]
        }),
      },
    }
  })

  app.get("/chat/dms/:publicId/messages", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)
    const { before, limit } = historyQuery.parse(request.query)

    const peer = await findPlayerByPublicId(publicId)
    if (!peer) return reply.code(404).send({ ok: false, error: { code: "not_found", message: "找不到这位玩家" } })

    const rows = await loadDirectThread(userId, peer.id, before, limit)
    const page = rows.slice(0, limit).reverse()
    return {
      ok: true,
      data: {
        peer: { publicId: peer.publicId, username: peer.username, osuId: peer.osuId },
        blockedByMe: (await blockStateBetween(userId, peer.id)).byMe,
        messages: await withReactions("dm", await toDirectViews(page, db), userId),
        hasMore: rows.length > limit,
      },
    }
  })

  app.post("/chat/dms/:publicId/messages", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)
    const body = sendBody.parse(request.body ?? {})
    if (!(await requireFeature(reply, userId, "chat"))) return

    const message = await guardAbort(reply, () => sendDirectMessage(userId, publicId, body))
    if (!message) return
    return { ok: true, data: { message } }
  })

  app.post("/chat/dms/:publicId/read", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const { publicId } = publicIdParams.parse(request.params)
    const { lastId } = readBody.parse(request.body ?? {})
    const peer = await findPlayerByPublicId(publicId)
    if (!peer) return reply.code(404).send({ ok: false, error: { code: "not_found", message: "找不到这位玩家" } })
    await markDirectRead(userId, peer.id, lastId)
    return { ok: true, data: {} }
  })

  // 贴表情 / 撤表情：body { emoji, on }。重复贴、重复撤都算成功；回包是这条消息贴完之后的表情版本和完整汇总
  app.post("/chat/channels/:channel/messages/:id/reactions", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const channel = channelParam(request, reply)
    if (!channel) return
    const params = messageIdParams.safeParse(request.params)
    const body = reactBody.safeParse(request.body ?? {})
    if (!params.success || !body.success) return badReaction(reply)
    if (!(await requireFeature(reply, userId, "chat"))) return

    const result = await guardAbort(reply, () => reactChannelMessage(userId, channel, params.data.id, body.data))
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/chat/dms/:publicId/messages/:id/reactions", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const peer = publicIdParams.safeParse(request.params)
    const params = messageIdParams.safeParse(request.params)
    const body = reactBody.safeParse(request.body ?? {})
    if (!peer.success || !params.success || !body.success) return badReaction(reply)
    if (!(await requireFeature(reply, userId, "chat"))) return

    const result = await guardAbort(reply, () =>
      reactDirectMessage(userId, peer.data.publicId, params.data.id, body.data),
    )
    if (!result) return
    return { ok: true, data: result }
  })

  // 撤回自己的消息：发出后 CHAT_RECALL_WINDOW_MS（2 分钟）内，幂等；禁言时也能撤回自己的话
  app.post("/chat/channels/:channel/messages/:id/recall", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const channel = channelParam(request, reply)
    if (!channel) return
    const params = messageIdParams.safeParse(request.params)
    if (!params.success) return badRecall(reply)

    const result = await guardAbort(reply, () => recallChannelMessage(userId, channel, params.data.id))
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/chat/dms/:publicId/messages/:id/recall", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const peer = publicIdParams.safeParse(request.params)
    const params = messageIdParams.safeParse(request.params)
    if (!peer.success || !params.success) return badRecall(reply)

    const result = await guardAbort(reply, () => recallDirectMessage(userId, peer.data.publicId, params.data.id))
    if (!result) return
    return { ok: true, data: result }
  })

  // 举报：频道消息 / 私聊消息 / 玩家本人。游客也能举报，每人每天有次数上限；理由选「其他」必须写备注
  app.post("/chat/reports", async (request, reply) => {
    const userId = requireSession(request, reply)
    if (!userId) return
    const body = reportBody.parse(request.body ?? {})
    const note = normalizeChatBody(body.note).slice(0, REPORT_NOTE_MAX)
    if (body.reason === "other" && !note) {
      return reply.code(400).send({ ok: false, error: { code: "note_required", message: "选择「其他」请写一句说明" } })
    }
    const target =
      body.kind === "player"
        ? ({ kind: "player", publicId: body.publicId } as const)
        : ({ kind: body.kind, messageId: body.messageId } as const)

    const result = await guardAbort(reply, () => createReport(userId, { target, reason: body.reason, note }))
    if (!result) return
    return { ok: true, data: result }
  })

  // 实时推送：服务端推新消息、私聊、删除、撤回、贴表情和禁言；客户端只需要每 25 秒发一次 {"type":"ping"}（同时算心跳）
  app.get(
    "/chat/ws",
    {
      websocket: true,
      preValidation: async (request, reply) => {
        if (!originAllowed(request)) {
          return reply.code(403).send({ ok: false, error: { code: "forbidden", message: "来源不被允许" } })
        }
        if (!requireSession(request, reply)) return reply
      },
    },
    (socket, request) => {
      const userId = readSessionUser(request)
      if (!userId) {
        socket.close(4401, "unauthorized")
        return
      }
      // 监听器要在任何 await 之前挂好，否则连上就发来的消息会丢
      const entry = chatHub.add(userId, socket)
      socket.on("message", (raw: { toString(): string }) => {
        chatHub.touch(entry)
        let type: unknown
        try {
          type = (JSON.parse(raw.toString()) as { type?: unknown }).type
        } catch {
          return
        }
        if (type !== "ping") return
        void recordBeat(userId).catch(() => {})
        socket.send(JSON.stringify({ type: "pong" } satisfies ChatEvent))
      })
      const cleanup = () => chatHub.remove(userId, entry)
      socket.on("close", cleanup)
      socket.on("error", cleanup)

      void (async () => {
        const [me] = await db
          .select({ publicId: users.publicId })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
        if (!me || !(await recordBeat(userId))) {
          socket.close(4401, "unauthorized")
          return
        }
        if (socket.readyState === 1) {
          socket.send(JSON.stringify({ type: "ready", publicId: me.publicId } satisfies ChatEvent))
        }
      })().catch((error) => {
        request.log.warn({ err: error }, "chat socket init failed")
        socket.close(1011, "internal")
      })
    },
  )
}
