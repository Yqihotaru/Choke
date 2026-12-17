import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or } from "drizzle-orm"

import {
  REPORT_CONTEXT_AFTER,
  REPORT_CONTEXT_BEFORE,
  REPORT_DAILY_LIMIT,
  REPORT_REASONS,
  type ChatUserBrief,
  type ReportEvidenceLine,
  type ReportKind,
  type ReportReason,
  type ReportStatus,
  type ReportView,
} from "@choke/shared/chat"

import { db } from "../db/client"
import { chatMessages, chatReports, directMessages, users } from "../db/schema"
import { sendMail } from "../mail"
import { TxAbort, lockUser, type Tx } from "../tx"
import { deleteChannelMessage, muteUser } from "./moderation"
import { loadBriefs, toDirectViews, toMessageViews, type ChatMessageRow, type DirectMessageRow } from "./views"

export type ReportTarget =
  | { kind: "channel"; messageId: number }
  | { kind: "dm"; messageId: number }
  | { kind: "player"; publicId: number }

export interface ReportInput {
  target: ReportTarget
  reason: ReportReason
  note: string
}

const DAY_MS = 24 * 3600_000

async function channelEvidence(tx: Tx, message: ChatMessageRow): Promise<ReportEvidenceLine[]> {
  const base = and(
    eq(chatMessages.channel, message.channel),
    eq(chatMessages.kind, "text"),
    isNull(chatMessages.deletedAt),
  )
  const before = await tx
    .select()
    .from(chatMessages)
    .where(and(base, lt(chatMessages.id, message.id)))
    .orderBy(desc(chatMessages.id))
    .limit(REPORT_CONTEXT_BEFORE)
  const after = await tx
    .select()
    .from(chatMessages)
    .where(and(base, gt(chatMessages.id, message.id)))
    .orderBy(asc(chatMessages.id))
    .limit(REPORT_CONTEXT_AFTER)
  const views = await toMessageViews([...before.reverse(), message, ...after], tx, { raw: true })
  return views.map((view) => ({
    id: view.id,
    sender: view.sender,
    body: view.body,
    card: view.card,
    createdAt: view.createdAt,
    reported: view.id === message.id,
  }))
}

async function directEvidence(tx: Tx, message: DirectMessageRow): Promise<ReportEvidenceLine[]> {
  const pair = or(
    and(eq(directMessages.senderId, message.senderId), eq(directMessages.recipientId, message.recipientId)),
    and(eq(directMessages.senderId, message.recipientId), eq(directMessages.recipientId, message.senderId)),
  )
  const before = await tx
    .select()
    .from(directMessages)
    .where(and(pair, lt(directMessages.id, message.id)))
    .orderBy(desc(directMessages.id))
    .limit(REPORT_CONTEXT_BEFORE)
  const after = await tx
    .select()
    .from(directMessages)
    .where(and(pair, gt(directMessages.id, message.id)))
    .orderBy(asc(directMessages.id))
    .limit(REPORT_CONTEXT_AFTER)
  const views = await toDirectViews([...before.reverse(), message, ...after], tx, { raw: true })
  return views.map((view) => ({
    id: view.id,
    sender: view.from,
    body: view.body,
    card: view.card,
    createdAt: view.createdAt,
    reported: view.id === message.id,
  }))
}

/**
 * 提交举报。举报当时就把被举报的消息和前后几条存下来，管理员只看这份证据，不能翻别人的私聊。
 * 每人每天有次数上限；同一条消息不能重复举报；对同一个玩家，上一条没处理完之前不能再举报。
 */
export async function createReport(reporterId: string, input: ReportInput): Promise<{ id: number }> {
  return db.transaction(async (tx) => {
    // 串行化同一个人的举报，次数上限才不会被并发绕过
    await lockUser(tx, reporterId)
    const [recent] = await tx
      .select({ n: count() })
      .from(chatReports)
      .where(and(eq(chatReports.reporterId, reporterId), gte(chatReports.createdAt, new Date(Date.now() - DAY_MS))))
    if ((recent?.n ?? 0) >= REPORT_DAILY_LIMIT) {
      throw new TxAbort(429, "report_limit", `今天最多举报 ${REPORT_DAILY_LIMIT} 次，明天再来吧`, {
        limit: REPORT_DAILY_LIMIT,
      })
    }

    const { target } = input
    let targetUserId: string
    let channel: string | null = null
    let messageId: number | null = null
    let evidence: ReportEvidenceLine[] = []

    if (target.kind === "channel") {
      const [message] = await tx
        .select()
        .from(chatMessages)
        .where(and(eq(chatMessages.id, target.messageId), eq(chatMessages.kind, "text"), isNull(chatMessages.deletedAt)))
        .limit(1)
      if (!message) throw new TxAbort(404, "message_not_found", "找不到这条消息，或者已经被删除了")
      if (message.senderId === reporterId) throw new TxAbort(400, "self_report", "不能举报自己")
      targetUserId = message.senderId
      channel = message.channel
      messageId = message.id
      evidence = await channelEvidence(tx, message)
    } else if (target.kind === "dm") {
      const [message] = await tx.select().from(directMessages).where(eq(directMessages.id, target.messageId)).limit(1)
      // 不是自己参与的对话，一律当不存在，别让人靠这个接口探别人的私聊
      if (!message || (message.senderId !== reporterId && message.recipientId !== reporterId)) {
        throw new TxAbort(404, "message_not_found", "找不到这条私信")
      }
      if (message.senderId === reporterId) throw new TxAbort(400, "self_report", "不能举报自己发的消息")
      targetUserId = message.senderId
      messageId = message.id
      evidence = await directEvidence(tx, message)
    } else {
      const [player] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.publicId, target.publicId), isNull(users.sealedAt)))
        .limit(1)
      if (!player) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
      if (player.id === reporterId) throw new TxAbort(400, "self_report", "不能举报自己")
      targetUserId = player.id
    }

    const [targetRow] = await tx
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1)
    const [row] = await tx
      .insert(chatReports)
      .values({
        reporterId,
        kind: target.kind,
        targetUserId,
        targetName: targetRow?.username ?? "",
        messageId,
        channel,
        reason: input.reason,
        note: input.note,
        evidence,
      })
      .onConflictDoNothing()
      .returning({ id: chatReports.id })
    if (!row) throw new TxAbort(409, "already_reported", "你已经举报过了，管理员会处理")
    return { id: row.id }
  })
}

// ───────────── 管理员 ─────────────

const GONE: ChatUserBrief = { publicId: 0, username: "已注销的玩家", osuId: null }

export async function listReports(status: ReportStatus | "all", page: number, pageSize: number) {
  const where = status === "all" ? undefined : eq(chatReports.status, status)
  const [rows, [total], [open]] = await Promise.all([
    db
      .select()
      .from(chatReports)
      .where(where)
      // 待处理的先来的先看，处理过的新的在前
      .orderBy(status === "open" ? asc(chatReports.id) : desc(chatReports.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(chatReports).where(where),
    db.select({ n: count() }).from(chatReports).where(eq(chatReports.status, "open")),
  ])

  const briefs = await loadBriefs(
    rows.flatMap((row) => [row.reporterId, row.targetUserId]),
    db,
  )
  const targetIds = [...new Set(rows.map((row) => row.targetUserId))]
  const channelMessageIds = rows.filter((row) => row.kind === "channel" && row.messageId !== null).map((row) => row.messageId!)
  const [perTarget, deleted] = await Promise.all([
    targetIds.length
      ? db
          .select({ id: chatReports.targetUserId, n: count() })
          .from(chatReports)
          .where(inArray(chatReports.targetUserId, targetIds))
          .groupBy(chatReports.targetUserId)
      : [],
    channelMessageIds.length
      ? db
          .select({ id: chatMessages.id })
          .from(chatMessages)
          .where(and(inArray(chatMessages.id, channelMessageIds), isNotNull(chatMessages.deletedAt)))
      : [],
  ])
  const reportCount = new Map(perTarget.map((row) => [row.id, row.n]))
  const deletedIds = new Set(deleted.map((row) => row.id))
  const brief = (id: string): ChatUserBrief => {
    const found = briefs.get(id)
    return found ? { publicId: found.publicId, username: found.username, osuId: found.osuId } : GONE
  }

  const reports: ReportView[] = rows.map((row) => ({
    id: row.id,
    kind: row.kind as ReportKind,
    reason: row.reason as ReportReason,
    reasonLabel: REPORT_REASONS[row.reason as ReportReason] ?? row.reason,
    note: row.note,
    status: row.status as ReportStatus,
    action: row.action,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    handledNote: row.handledNote,
    reporter: brief(row.reporterId),
    target: brief(row.targetUserId),
    targetNameAtReport: row.targetName,
    targetReportCount: reportCount.get(row.targetUserId) ?? 0,
    channel: row.channel,
    messageId: row.messageId,
    messageDeleted: row.kind === "channel" && row.messageId !== null && deletedIds.has(row.messageId),
    evidence: row.evidence,
  }))
  return { reports, total: total?.n ?? 0, open: open?.n ?? 0 }
}

async function loadOpenReport(id: number) {
  const [report] = await db.select().from(chatReports).where(eq(chatReports.id, id)).limit(1)
  if (!report) throw new TxAbort(404, "report_not_found", "找不到这条举报")
  if (report.status !== "open") throw new TxAbort(409, "already_handled", "这条举报已经处理过了")
  return report
}

/** 关闭这条举报，同一条消息上别人还没处理的举报一并关掉（处理结果是同一个） */
async function closeReports(
  report: typeof chatReports.$inferSelect,
  status: Exclude<ReportStatus, "open">,
  action: string,
  adminId: string,
  note: string,
) {
  const sameMessage =
    report.messageId === null
      ? undefined
      : and(eq(chatReports.kind, report.kind), eq(chatReports.messageId, report.messageId))
  return db
    .update(chatReports)
    .set({ status, action, handledBy: adminId, handledAt: new Date(), handledNote: note })
    .where(and(eq(chatReports.status, "open"), sameMessage ? or(eq(chatReports.id, report.id), sameMessage) : eq(chatReports.id, report.id)))
    .returning({ id: chatReports.id, reporterId: chatReports.reporterId })
}

/** 通知写邮件；发不出去只记日志，不能让已经生效的处理（删消息、禁言）回头报错 */
async function notifyAll(jobs: { userId: string; title: string; body: string }[]) {
  await Promise.all(
    jobs.map((job) =>
      sendMail(job.userId, { kind: "system", title: job.title, body: job.body }).catch((error) => {
        console.error("[chat] 举报通知发送失败", error)
      }),
    ),
  )
}

function reporterJobs(
  closed: { reporterId: string }[],
  report: typeof chatReports.$inferSelect,
  outcome: "dismissed" | "actioned",
) {
  const label = REPORT_REASONS[report.reason as ReportReason] ?? report.reason
  const subject = report.targetName ? `玩家「${report.targetName}」` : "该玩家"
  const reporters = [...new Set(closed.map((row) => row.reporterId))]
  return reporters.map((userId) =>
    outcome === "actioned"
      ? {
          userId,
          title: "举报结果：已处理",
          body: `你举报的${subject}（${label}）已由管理员处理，谢谢你帮忙维护聊天环境。`,
        }
      : {
          userId,
          title: "举报结果：暂未发现违规",
          body: `你举报的${subject}（${label}）已由管理员查看，暂时没有发现违规。谢谢你的反馈，之后有问题欢迎继续举报。`,
        },
  )
}

export async function dismissReport(adminId: string, id: number, note: string) {
  const report = await loadOpenReport(id)
  const closed = await closeReports(report, "dismissed", "dismiss", adminId, note)
  await notifyAll(reporterJobs(closed, report, "dismissed"))
  return { handled: closed.length }
}

export interface ResolveOptions {
  deleteMessage: boolean
  muteMinutes?: number | undefined
  muteReason: string
  note: string
}

/** 处理举报：删消息和禁言可以单选也可以一起。先禁言再删，禁言失败（比如对方是管理员）时什么都不会改 */
export async function resolveReport(adminId: string, id: number, options: ResolveOptions) {
  const report = await loadOpenReport(id)
  if (!options.deleteMessage && !options.muteMinutes) {
    throw new TxAbort(400, "no_action", "至少选一项处理：删除消息或禁言；不需要处理就选驳回")
  }
  if (options.deleteMessage && (report.kind !== "channel" || report.messageId === null)) {
    throw new TxAbort(400, "cannot_delete", "只有频道消息能删除；私聊和玩家举报只能禁言")
  }

  const actions: string[] = []
  if (options.muteMinutes) {
    const label = REPORT_REASONS[report.reason as ReportReason] ?? report.reason
    await muteUser(adminId, report.targetUserId, options.muteMinutes, options.muteReason || `被举报：${label}`)
    actions.push(`mute:${options.muteMinutes}`)
  }
  if (options.deleteMessage && report.messageId !== null) {
    try {
      await deleteChannelMessage(adminId, report.messageId)
    } catch (error) {
      // 别的管理员已经删了：结果就是想要的，不算失败
      if (!(error instanceof TxAbort) || error.code !== "message_not_found") throw error
    }
    actions.push("delete")
  }
  const closed = await closeReports(report, "actioned", actions.join(","), adminId, options.note)

  // 被处理的人只会被告知结果和原因，不会知道是谁举报的
  const label = REPORT_REASONS[report.reason as ReportReason] ?? report.reason
  const effects: string[] = []
  if (options.deleteMessage) effects.push("你的一条聊天发言已被删除")
  if (options.muteMinutes) effects.push(`你已被禁言 ${formatMinutes(options.muteMinutes)}，期间不能在频道和私聊里发言`)
  await notifyAll([
    ...reporterJobs(closed, report, "actioned"),
    {
      userId: report.targetUserId,
      title: "聊天处理通知",
      body: `因「${label}」被举报并经管理员核实：${effects.join("；")}。请遵守聊天规范，如有疑问可联系管理员。`,
    },
  ])
  return { handled: closed.length, action: actions.join(",") }
}

function formatMinutes(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

// ───────────── 管理员展开上下文 ─────────────

const CONTEXT_MAX = 100

/**
 * 管理员按一条举报展开更多聊天记录。只能围绕被举报的那一条看：
 * 频道消息看同频道前后的发言（包括已删除的，标出来），私聊只看这两个人之间的对话。
 * 没有举报就没有入口；玩家本人的举报没有消息，不提供。
 */
export async function reportContext(reportId: number, before: number, after: number) {
  const [report] = await db.select().from(chatReports).where(eq(chatReports.id, reportId)).limit(1)
  if (!report) throw new TxAbort(404, "report_not_found", "找不到这条举报")
  if (report.messageId === null) {
    throw new TxAbort(400, "no_context", "玩家举报没有对应的消息，只有举报时存下的说明")
  }
  const take = (n: number) => Math.max(0, Math.min(CONTEXT_MAX, n))

  if (report.kind === "channel") {
    const [message] = await db.select().from(chatMessages).where(eq(chatMessages.id, report.messageId)).limit(1)
    if (!message) throw new TxAbort(404, "message_not_found", "这条消息已经不存在了")
    const base = and(eq(chatMessages.channel, message.channel), eq(chatMessages.kind, "text"))
    const [prev, next] = await Promise.all([
      db.select().from(chatMessages).where(and(base, lt(chatMessages.id, message.id))).orderBy(desc(chatMessages.id)).limit(take(before)),
      db.select().from(chatMessages).where(and(base, gt(chatMessages.id, message.id))).orderBy(asc(chatMessages.id)).limit(take(after)),
    ])
    const rows = [...prev.reverse(), message, ...next]
    const views = await toMessageViews(rows, db, { raw: true })
    const deleted = new Set(rows.filter((row) => row.deletedAt !== null).map((row) => row.id))
    return {
      kind: "channel" as const,
      lines: views.map((view) => ({
        id: view.id,
        sender: view.sender,
        body: view.body,
        card: view.card,
        createdAt: view.createdAt,
        reported: view.id === message.id,
        deleted: deleted.has(view.id),
      })),
    }
  }

  const [message] = await db.select().from(directMessages).where(eq(directMessages.id, report.messageId)).limit(1)
  if (!message) throw new TxAbort(404, "message_not_found", "这条私信已经不存在了")
  const pair = or(
    and(eq(directMessages.senderId, message.senderId), eq(directMessages.recipientId, message.recipientId)),
    and(eq(directMessages.senderId, message.recipientId), eq(directMessages.recipientId, message.senderId)),
  )
  const [prev, next] = await Promise.all([
    db.select().from(directMessages).where(and(pair, lt(directMessages.id, message.id))).orderBy(desc(directMessages.id)).limit(take(before)),
    db.select().from(directMessages).where(and(pair, gt(directMessages.id, message.id))).orderBy(asc(directMessages.id)).limit(take(after)),
  ])
  const views = await toDirectViews([...prev.reverse(), message, ...next], db, { raw: true })
  return {
    kind: "dm" as const,
    lines: views.map((view) => ({
      id: view.id,
      sender: view.from,
      body: view.body,
      card: view.card,
      createdAt: view.createdAt,
      reported: view.id === message.id,
      deleted: false,
    })),
  }
}
