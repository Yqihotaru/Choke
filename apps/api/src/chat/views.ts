import { inArray } from "drizzle-orm"

import type { ChatChannelId, ChatMessageView, ChatUserBrief, DirectMessageView } from "@choke/shared/chat"

import type { db } from "../db/client"
import { users, type chatMessages, type directMessages } from "../db/schema"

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

export async function toMessageViews(rows: ChatMessageRow[], exec: Exec): Promise<ChatMessageView[]> {
  const briefs = await loadBriefs(
    rows.flatMap((row) => [row.senderId, ...row.mentions]),
    exec,
  )
  return rows.map((row) => ({
    id: row.id,
    channel: row.channel as ChatChannelId,
    kind: row.kind === "pull" ? "pull" : "text",
    sender: brief(briefs, row.senderId),
    body: row.body,
    card: row.card ?? null,
    mentions: row.mentions
      .map((id) => briefs.get(id))
      .filter((user): user is UserBrief => Boolean(user))
      .map((user) => ({ publicId: user.publicId, username: user.username })),
    createdAt: row.createdAt.toISOString(),
  }))
}

export async function toDirectViews(rows: DirectMessageRow[], exec: Exec): Promise<DirectMessageView[]> {
  const briefs = await loadBriefs(
    rows.flatMap((row) => [row.senderId, row.recipientId]),
    exec,
  )
  return rows.map((row) => ({
    id: row.id,
    from: brief(briefs, row.senderId),
    to: brief(briefs, row.recipientId),
    body: row.body,
    card: row.card ?? null,
    createdAt: row.createdAt.toISOString(),
  }))
}
