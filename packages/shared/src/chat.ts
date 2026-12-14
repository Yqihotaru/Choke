/**
 * 聊天与社交：频道清单、消息规则和前后端共用的数据结构。
 * 前后端都从这里取频道、长度上限和推送门槛，不要各写一份。
 */
import { RARITIES, type CardSkillRef, type Job, type Rarity } from "./types"

export const CHAT_CHANNEL_IDS = ["general", "pulls"] as const
export type ChatChannelId = (typeof CHAT_CHANNEL_IDS)[number]

export interface ChatChannelDef {
  id: ChatChannelId
  label: string
  /** 玩家能不能在里面发言；pulls 只由系统在开包时写入 */
  writable: boolean
}

export const CHAT_CHANNELS: Record<ChatChannelId, ChatChannelDef> = {
  general: { id: "general", label: "综合", writable: true },
  pulls: { id: "pulls", label: "抽卡", writable: false },
}

export function isChatChannel(id: string): id is ChatChannelId {
  return (CHAT_CHANNEL_IDS as readonly string[]).includes(id)
}

/** 单条消息上限（按字符数，不是字节） */
export const CHAT_MAX_LENGTH = 500
/** 历史记录每页条数 */
export const CHAT_HISTORY_DEFAULT = 50
export const CHAT_HISTORY_MAX = 100
/** 一条消息最多提及几个人，多的忽略 */
export const CHAT_MAX_MENTIONS = 5

/** 发言限流：相邻两条至少隔 minIntervalMs，任意 windowMs 内最多 burst 条（频道和私聊合计） */
export const CHAT_RATE = { minIntervalMs: 1_000, burst: 8, windowMs: 15_000 } as const

/** 禁言时长上限：30 天 */
export const CHAT_MUTE_MAX_MINUTES = 60 * 24 * 30

/** 抽卡频道收录的最低稀有度 */
export const PULL_FEED_MIN_RARITY: Rarity = "Mythic"

export function isPullFeedRarity(rarity: string): boolean {
  const rank = RARITIES.indexOf(rarity as Rarity)
  return rank >= RARITIES.indexOf(PULL_FEED_MIN_RARITY)
}

/** 关注上限，防止拿关注当收藏夹刷库 */
export const FOLLOW_LIMIT = 500
/** 拉黑名单上限 */
export const BLOCK_LIMIT = 200

/** 举报：理由、备注长度、每人每天次数；证据里带上被举报那条之前几条、之后几条 */
export const REPORT_REASONS = {
  spam: "刷屏或广告",
  abuse: "辱骂或骚扰",
  inappropriate: "不当内容",
  impersonation: "冒充他人",
  other: "其他",
} as const
export type ReportReason = keyof typeof REPORT_REASONS
export const REPORT_REASON_IDS = Object.keys(REPORT_REASONS) as [ReportReason, ...ReportReason[]]
export const REPORT_NOTE_MAX = 200
export const REPORT_DAILY_LIMIT = 20
export const REPORT_CONTEXT_BEFORE = 3
export const REPORT_CONTEXT_AFTER = 2
/** 举报的对象：频道消息、私聊消息、玩家本人（比如冒充名字） */
export type ReportKind = "channel" | "dm" | "player"
export type ReportStatus = "open" | "dismissed" | "actioned"

/** 举报时存下的证据：被举报的那条和前后几条，之后消息被删或改不影响管理员看到当时的样子 */
export interface ReportEvidenceLine {
  id: number
  sender: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  createdAt: string
  /** 被举报的就是这一条 */
  reported: boolean
}

/** 管理后台的举报列表项 */
export interface ReportView {
  id: number
  kind: ReportKind
  reason: ReportReason
  reasonLabel: string
  note: string
  status: ReportStatus
  /** 处理动作：dismiss / delete / mute:<分钟>，多个用逗号隔开 */
  action: string | null
  createdAt: string
  handledAt: string | null
  handledNote: string
  reporter: ChatUserBrief
  target: ChatUserBrief
  /** 举报当时被举报人的用户名 */
  targetNameAtReport: string
  /** 这个人一共被举报过几次（含已处理的） */
  targetReportCount: number
  channel: string | null
  messageId: number | null
  /** 频道消息已经被删掉了 */
  messageDeleted: boolean
  evidence: ReportEvidenceLine[]
}

/** 管理员按举报展开的上下文里的一行 */
export interface ReportContextLine {
  id: number
  sender: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  createdAt: string
  reported: boolean
  deleted: boolean
}

/** WebSocket 上客户端多久没动静就断开；客户端每 25 秒发一次 ping */
export const CHAT_SOCKET_IDLE_MS = 90_000
export const CHAT_SOCKET_PING_MS = 25_000
/** 同一个账号最多同时开几条连接（多个标签页） */
export const CHAT_SOCKET_MAX_PER_USER = 5

// 不可见的双向文字控制符会被拿来伪造显示顺序
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/gu

/** 清理发言：换行折成空格，去掉控制符和不可见字符，首尾去空白 */
export function normalizeChatBody(raw: string): string {
  return raw
    .replace(/\r\n|\r|\n/gu, " ")
    .replace(CONTROL, "")
    .replace(INVISIBLE, "")
    .replace(/ {3,}/gu, "  ")
    .trim()
}

/** 按字符（码点）数长度，一个 emoji 算一个 */
export function chatLength(text: string): number {
  return Array.from(text).length
}

/**
 * 提取 @ 提及的名字：`@name`（字母数字下划线连字符）或 `@[带 空格 的名字]`。
 * 大小写不敏感去重，最多 CHAT_MAX_MENTIONS 个。
 */
export function extractMentionNames(body: string): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const match of body.matchAll(/@\[([^\]\n]{1,30})\]|@([\p{L}\p{N}_-]{1,30})/gu)) {
    const name = (match[1] ?? match[2] ?? "").trim()
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    names.push(name)
    if (names.length >= CHAT_MAX_MENTIONS) break
  }
  return names
}

const CARD_UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
// 域名部分遇到空白或中文标点就停（中文里链接后面常常直接跟字，不加空格）
const CARD_LINK_HOST = "https?:\\/\\/[^\\s/?#，。！？、；：（）()「」『』【】《》<>\"']+"
const CARD_LINK = new RegExp(
  `(?<![\\w/.:-])(?:(${CARD_LINK_HOST}))?\\/cards\\/(${CARD_UUID})(?![0-9a-f-])(?:[?#][^\\s，。！？、；：）」』】》]*)?`,
  "gi",
)

export interface FoundCardLink {
  uuid: string
  /** 去掉这条链接之后剩下的文字，多余的空白已收拢 */
  rest: string
}

/**
 * 在输入的文字里找第一条卡片分享链接（卡面详情页「复制链接」得到的 `<站点>/cards/<uuid>`）。
 * 带域名的必须和 origin 是同一个站点，不带域名的 `/cards/<uuid>` 也认；外站、格式不对的都不算。
 * 只认格式和域名，这张卡是否真的存在由调用方去问服务端。
 */
export function findCardLink(text: string, origin: string): FoundCardLink | null {
  const site = (value: string) => {
    try {
      return new URL(value).origin === origin
    } catch {
      return false
    }
  }
  for (const match of text.matchAll(CARD_LINK)) {
    const [whole, host, uuid] = match
    if (!uuid || (host && !site(host))) continue
    const start = match.index ?? 0
    const rest = (text.slice(0, start) + " " + text.slice(start + whole.length))
      .replace(/\s+([，。！？、；：）」』】》,.!?;:)])/gu, "$1")
      .replace(/\s+/g, " ")
      .trim()
    return { uuid: uuid.toLowerCase(), rest }
  }
  return null
}

export interface ChatUserBrief {
  publicId: number
  username: string
  /** 前端用它拼 osu! 头像地址；邮箱账号没绑定时为 null */
  osuId: number | null
}

/** 消息里携带的卡牌快照：发出那一刻的样子，之后卡升级、转手都不改这条消息 */
export interface ChatCardSnapshot {
  uuid: string
  cardId: string
  name: string
  rarity: Rarity
  /** 职业；聊天里的卡片链接要显示。早期发出的消息没有这个字段 */
  job?: Job
  serial: number
  level: number
  constellation: number
  foil: boolean
  foilEffect: string | null
  /** 战力；开包播报来不及算时为 null */
  bp: number | null
  skillRefs: CardSkillRef[]
  art: string | null
}

export interface ChatMessageView {
  id: number
  channel: ChatChannelId
  /** text 是玩家发言，pull 是系统播报的抽卡 */
  kind: "text" | "pull"
  sender: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  mentions: { publicId: number; username: string }[]
  createdAt: string
}

export interface DirectMessageView {
  id: number
  from: ChatUserBrief
  to: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  createdAt: string
}

/** WebSocket 上服务端推给客户端的事件；客户端只会发 {"type":"ping"} */
export type ChatEvent =
  | { type: "ready"; publicId: number }
  | { type: "pong" }
  | { type: "message"; message: ChatMessageView }
  | { type: "message_deleted"; channel: ChatChannelId; id: number }
  | { type: "dm"; message: DirectMessageView }
  | { type: "muted"; until: string }
  | { type: "unmuted" }

/**
 * 服务端实际发出的一帧：一个事件，或者几个事件合在一起（聊天热闹时 100 毫秒内的广播并成一帧，
 * 里面的事件保持发生的先后顺序）。只有一个事件时不包，所以老客户端平时照常能读。
 */
export type ChatFrame = ChatEvent | { type: "batch"; events: ChatEvent[] }

/** 把一帧拆成按顺序的事件列表 */
export function framedEvents(frame: ChatFrame): ChatEvent[] {
  return frame.type === "batch" ? frame.events : [frame]
}
