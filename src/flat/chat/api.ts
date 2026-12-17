import { request } from "@/desk/session/api"
import type {
  ChatChannelId,
  ChatMessageView,
  ChatReaction,
  DirectMessageView,
  ReportReason,
} from "@choke/shared/chat"

export interface ChannelSummary {
  id: ChatChannelId
  label: string
  writable: boolean
  unread: number
  mentions: number
  lastMessageId: number
}

export interface PlayerRow {
  publicId: number
  username: string
  osuId: number | null
  level: number
  online: boolean
  lastSeenAt: string
  isSelf: boolean
  relation: { following: boolean; followedBy: boolean; friend: boolean }
  /** 我拉黑了他 */
  blocked: boolean
}

export interface PlayerPage {
  players: PlayerRow[]
  total: number
  page: number
  pageSize: number
}

export type PlayerScope = "online" | "all" | "friends" | "following" | "followers"

export interface DmConversation {
  peer: { publicId: number; username: string; osuId: number | null; online: boolean }
  last: DirectMessageView
  unread: number
  blocked: boolean
}

export interface BlockedPlayer {
  publicId: number
  username: string
  osuId: number | null
  level: number
  blockedAt: string
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
})

export function fetchChannels(signal?: AbortSignal) {
  return request<{ channels: ChannelSummary[]; dmUnread: number }>("/api/chat/channels", { signal })
}

export function fetchChannelMessages(
  channel: ChatChannelId,
  before?: number,
  signal?: AbortSignal,
) {
  const query = before ? `?before=${before}` : ""
  return request<{ messages: ChatMessageView[]; hasMore: boolean }>(
    `/api/chat/channels/${channel}/messages${query}`,
    { signal },
  )
}

/** 发言的可选项：识别出来的卡片分享、引用回复的消息 id */
export interface SendExtra {
  cardUuid?: string
  replyTo?: number
}

export function sendChannelMessage(channel: ChatChannelId, body: string, extra: SendExtra = {}) {
  return request<{ message: ChatMessageView }>(
    `/api/chat/channels/${channel}/messages`,
    json({ body, ...extra }),
  )
}

/** 撤回自己的消息（发出后 CHAT_RECALL_WINDOW_MS 内），重复撤回也算成功 */
export function recallChannelMessage(channel: ChatChannelId, id: number) {
  return request<{ id: number; recalled: true }>(
    `/api/chat/channels/${channel}/messages/${id}/recall`,
    { method: "POST" },
  )
}

export function markChannelRead(channel: ChatChannelId, lastId: number) {
  return request<unknown>(`/api/chat/channels/${channel}/read`, json({ lastId }))
}

export function fetchConversations(signal?: AbortSignal) {
  return request<{ conversations: DmConversation[] }>("/api/chat/dms", { signal })
}

export function fetchDirectThread(publicId: number, before?: number, signal?: AbortSignal) {
  const query = before ? `?before=${before}` : ""
  return request<{
    peer: { publicId: number; username: string; osuId: number | null }
    blockedByMe: boolean
    messages: DirectMessageView[]
    hasMore: boolean
  }>(`/api/chat/dms/${publicId}/messages${query}`, { signal })
}

export function sendDirectMessage(publicId: number, body: string, extra: SendExtra = {}) {
  return request<{ message: DirectMessageView }>(
    `/api/chat/dms/${publicId}/messages`,
    json({ body, ...extra }),
  )
}

export function recallDirectMessage(publicId: number, id: number) {
  return request<{ id: number; recalled: true }>(
    `/api/chat/dms/${publicId}/messages/${id}/recall`,
    { method: "POST" },
  )
}

/** 贴表情的回包：这条消息贴完之后的表情版本和完整汇总（mine 是自己的），拿来校正乐观更新 */
export interface ReactionResult {
  id: number
  version: number
  reactions: ChatReaction[]
}

export function reactChannelMessage(channel: ChatChannelId, id: number, emoji: string, on: boolean) {
  return request<ReactionResult>(
    `/api/chat/channels/${channel}/messages/${id}/reactions`,
    json({ emoji, on }),
  )
}

export function reactDirectMessage(publicId: number, id: number, emoji: string, on: boolean) {
  return request<ReactionResult>(
    `/api/chat/dms/${publicId}/messages/${id}/reactions`,
    json({ emoji, on }),
  )
}

export function markDirectRead(publicId: number, lastId: number) {
  return request<unknown>(`/api/chat/dms/${publicId}/read`, json({ lastId }))
}

export function fetchPlayer(publicId: number, signal?: AbortSignal) {
  return request<PlayerRow>(`/api/players/${publicId}`, {signal})
}

export function fetchPlayers(
  scope: PlayerScope,
  q: string,
  page: number,
  signal?: AbortSignal,
  sort?: "recent" | "level",
) {
  const params = new URLSearchParams({ page: String(page), pageSize: "20" })
  if (q) params.set("q", q)
  // 在线和所有人走 /players，其余是和我有关注关系的人
  const social = scope !== "online" && scope !== "all"
  params.set("scope", scope)
  params.set("sort", sort ?? (social || scope === "online" ? "recent" : "level"))
  return request<PlayerPage>(`/api/${social ? "friends" : "players"}?${params}`, { signal })
}

export function followPlayer(publicId: number) {
  return request<{ relation: PlayerRow["relation"] }>(`/api/friends/${publicId}/follow`, { method: "POST" })
}

export function unfollowPlayer(publicId: number) {
  return request<{ relation: PlayerRow["relation"] }>(`/api/friends/${publicId}/follow`, { method: "DELETE" })
}

export function fetchBlocks(signal?: AbortSignal) {
  return request<{ players: BlockedPlayer[]; limit: number }>("/api/blocks", { signal })
}

export function blockPlayer(publicId: number) {
  return request<unknown>(`/api/blocks/${publicId}`, { method: "POST" })
}

export function unblockPlayer(publicId: number) {
  return request<unknown>(`/api/blocks/${publicId}`, { method: "DELETE" })
}

export type ReportTarget =
  | { kind: "channel" | "dm"; messageId: number }
  | { kind: "player"; publicId: number }

export function submitReport(target: ReportTarget, reason: ReportReason, note: string) {
  return request<unknown>("/api/chat/reports", json({ ...target, reason, note }))
}
