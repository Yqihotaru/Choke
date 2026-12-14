import type { ReportContextLine, ReportView } from "@choke/shared/chat"
import type { MailAttachment, MailAudience, MailKind } from "@choke/shared/mail"

import { request } from "@/desk/session/api"

export interface AdminUserRow {
  id: string
  username: string
  publicId: number
  level: number
}

export interface AdminBatch {
  id: number
  adminId: string
  audience: MailAudience
  recipientCount: number
  kind: MailKind
  title: string
  body: string
  attachment: MailAttachment | null
  createdAt: string
}

export interface AdminMailPayload {
  audience: MailAudience
  kind: MailKind
  title: string
  body: string
  attachment: MailAttachment | null
  confirmCount?: number
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})

export function searchUsers(q: string): Promise<{ users: AdminUserRow[] }> {
  return request(`/api/admin/users?q=${encodeURIComponent(q)}`)
}

export function previewAudience(
  audience: MailAudience,
): Promise<{ recipients: number; sample: { id: string; username: string }[] }> {
  return request("/api/admin/mails/preview", json({ audience }))
}

export function sendAdminMail(payload: AdminMailPayload): Promise<{ batchId: number; recipients: number }> {
  return request("/api/admin/mails", json(payload))
}

export function fetchBatches(): Promise<{ batches: AdminBatch[] }> {
  return request("/api/admin/mail-batches")
}

// ───────────── 聊天举报与禁言 ─────────────

export type ReportStatusFilter = "open" | "dismissed" | "actioned" | "all"

export interface ReportPage {
  reports: ReportView[]
  total: number
  /** 待处理的总数，不受筛选影响 */
  open: number
  page: number
  pageSize: number
}

export interface ReportContext {
  kind: "channel" | "dm"
  lines: ReportContextLine[]
}

export interface ResolvePayload {
  deleteMessage: boolean
  muteMinutes?: number
  muteReason: string
  note: string
}

export interface MuteRow {
  user: { publicId: number; username: string } | null
  mutedBy: string | null
  until: string
  reason: string
}

export function fetchReports(
  status: ReportStatusFilter,
  page: number,
  signal?: AbortSignal,
): Promise<ReportPage> {
  return request(`/api/admin/chat/reports?status=${status}&page=${page}&pageSize=20`, { signal })
}

export function fetchReportContext(id: number, before = 30, after = 30): Promise<ReportContext> {
  return request(`/api/admin/chat/reports/${id}/context?before=${before}&after=${after}`)
}

export function dismissReport(id: number, note: string): Promise<{ handled: number }> {
  return request(`/api/admin/chat/reports/${id}/dismiss`, json({ note }))
}

export function resolveReport(id: number, payload: ResolvePayload): Promise<{ handled: number; action: string }> {
  return request(`/api/admin/chat/reports/${id}/resolve`, json(payload))
}

export function fetchMutes(signal?: AbortSignal): Promise<{ mutes: MuteRow[] }> {
  return request("/api/admin/chat/mutes", { signal })
}

export function muteUser(publicId: number, minutes: number, reason: string): Promise<{ until: string }> {
  return request(`/api/admin/chat/mutes/${publicId}`, json({ minutes, reason }))
}

export function unmuteUser(publicId: number): Promise<unknown> {
  return request(`/api/admin/chat/mutes/${publicId}`, { method: "DELETE" })
}
