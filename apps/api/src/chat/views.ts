import { inArray, sql } from "drizzle-orm"

import {
  chatReplyPreview,
  type ChatCardSnapshot,
  type ChatChannelId,
  type ChatMessageView,
  type ChatReplyRef,
  type ChatUserBrief,
  type DirectMessageView,
} from "@choke/shared/chat"

import { visibleToViewer } from "../blocks"
import type { db } from "../db/client"
import { chatMessages, directMessages, users } from "../db/schema"

type Exec = Pick<typeof db, "select">
export type ChatMessageRow = typeof chatMessages.$inferSelect
export type DirectMessageRow = typeof directMessages.$inferSelect

const GONE: ChatUserBrief = { publicId: 0, username: "已注销的玩家", osuId: null }

export interface UserBrief extends ChatUserBrief {
  id: string
}

/** 按用户 id 取公开资料；内部用户 id 只在服务端用，不进消息视图 */
export async function loadBriefs(ids: string[], exec: Exec): Promise<Map<string, UserBrief>> {
  const unique = [...new Set(ids)]
  const map = new Map<string, UserBrief>()
  if (unique.length === 0) return map
  const rows = await exec
    .select({ id: users.id, publicId: users.publicId, username: users.username, osuId: users.osuId })
    .from(users)
    .where(inArray(users.id, unique))
  for (const row of rows) map.set(row.id, row)
  return map
}

const brief = (map: Map<string, UserBrief>, id: string): ChatUserBrief => {
  const found = map.get(id)
  return found ? { publicId: found.publicId, username: found.username, osuId: found.osuId } : GONE
}

/** raw：举报取证用，撤回了的消息也照给原文（只给管理员看的证据走这里，玩家看到的视图不能传） */
export interface ViewOptions {
  raw?: boolean
}

/** 被引用的原消息：只取拼引用块要的几列 */
interface ReplyTarget {
  id: number
  senderId: string
  body: string
  card: ChatCardSnapshot | null
  recalledAt: Date | null
  deletedAt?: Date | null
  visible?: boolean
}

/** 这一页里要引用的消息 id；撤回了的消息（不是取证时）不显示引用，不用查 */
const replyIdsOf = (rows: { replyToId: number | null; recalledAt: Date | null }[], raw: boolean) => [
  ...new Set(rows.flatMap((row) => (row.replyToId !== null && (raw || !row.recalledAt) ? [row.replyToId] : []))),
]

/**
 * 引用块包含公开发言人资料和原消息状态，只有可见且正常的原消息附摘要。找不到的当已删除。
 */
function replyRef(id: number, target: ReplyTarget | undefined, briefs: Map<string, UserBrief>): ChatReplyRef {
  if (!target) return { id, sender: GONE, preview: "", state: "deleted" }
  const state =
    target.visible === false ? "hidden" : target.deletedAt ? "deleted" : target.recalledAt ? "recalled" : "ok"
  return {
    id,
    sender: brief(briefs, target.senderId),
    preview: state === "ok" ? chatReplyPreview(target.body, target.card !== null) : "",
    state,
  }
}

/**
 * 频道消息转视图。被引用的原消息整页一次批量查（不是一条一条查），发言人、提及的人、原消息的发言人再一次批量查，
 * 所以不管一页多少条，最多两次查询。
 */
export async function toMessageViews(
  rows: ChatMessageRow[],
  exec: Exec,
  { raw = false, viewerId }: ViewOptions & { viewerId?: string } = {},
): Promise<ChatMessageView[]> {
  const replyIds = replyIdsOf(rows, raw)
  const targets: ReplyTarget[] =
    replyIds.length === 0
      ? []
      : await exec
          .select({
            id: chatMessages.id,
            senderId: chatMessages.senderId,
            body: chatMessages.body,
            card: chatMessages.card,
            recalledAt: chatMessages.recalledAt,
            deletedAt: chatMessages.deletedAt,
            visible: !raw && viewerId !== undefined ? visibleToViewer(viewerId).mapWith(Boolean) : sql<boolean>`true`,
          })
          .from(chatMessages)
          .where(inArray(chatMessages.id, replyIds))
  const targetById = new Map(targets.map((target) => [target.id, target]))
  const briefs = await loadBriefs(
    [...rows.flatMap((row) => [row.senderId, ...row.mentions]), ...targets.map((target) => target.senderId)],
    exec,
  )
  return rows.map((row) => {
    const recalled = row.recalledAt !== null
    const hide = recalled && !raw
    return {
      id: row.id,
      channel: row.channel as ChatChannelId,
      kind: row.kind === "pull" ? "pull" : "text",
      sender: brief(briefs, row.senderId),
      // 撤回的消息只标记，不下发正文、卡牌、提及和引用
      body: hide ? "" : row.body,
      card: hide ? null : (row.card ?? null),
      mentions: hide
        ? []
        : row.mentions
            .map((id) => briefs.get(id))
            .filter((user): user is UserBrief => Boolean(user))
            .map((user) => ({ publicId: user.publicId, username: user.username })),
      // 贴表情另外按看的人批量查（见 chat/reactions.ts 的 withReactions），新消息本来就没有，版本从 0 起
      reactions: [],
      reactionVersion: 0,
      createdAt: row.createdAt.toISOString(),
      recalled,
      replyTo:
        hide || row.replyToId === null ? null : replyRef(row.replyToId, targetById.get(row.replyToId), briefs),
    }
  })
}

/** 私聊消息转视图，查询次数同 toMessageViews：引用的原消息一次、双方和原发件人一次 */
export async function toDirectViews(
  rows: DirectMessageRow[],
  exec: Exec,
  { raw = false }: ViewOptions = {},
): Promise<DirectMessageView[]> {
  const replyIds = replyIdsOf(rows, raw)
  const targets: ReplyTarget[] =
    replyIds.length === 0
      ? []
      : await exec
          .select({
            id: directMessages.id,
            senderId: directMessages.senderId,
            body: directMessages.body,
            card: directMessages.card,
            recalledAt: directMessages.recalledAt,
          })
          .from(directMessages)
          .where(inArray(directMessages.id, replyIds))
  const targetById = new Map(targets.map((target) => [target.id, target]))
  const briefs = await loadBriefs(
    [...rows.flatMap((row) => [row.senderId, row.recipientId]), ...targets.map((target) => target.senderId)],
    exec,
  )
  return rows.map((row) => {
    const recalled = row.recalledAt !== null
    const hide = recalled && !raw
    return {
      id: row.id,
      from: brief(briefs, row.senderId),
      to: brief(briefs, row.recipientId),
      body: hide ? "" : row.body,
      card: hide ? null : (row.card ?? null),
      reactions: [],
      reactionVersion: 0,
      createdAt: row.createdAt.toISOString(),
      recalled,
      replyTo:
        hide || row.replyToId === null ? null : replyRef(row.replyToId, targetById.get(row.replyToId), briefs),
    }
  })
}
