/**
 * 聊天与社交：频道清单、消息规则和前后端共用的数据结构。
 * 前后端都从这里取频道、长度上限和推送门槛，不要各写一份。
 */
import { chatPlainText } from "./chat-faces"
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

// 不可见的双向文字控制符会被拿来伪造显示顺序。零宽连接符 U+200D 不在这里，见下面的 STRAY_ZWJ
const INVISIBLE = /[\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu
// 零宽连接符只在两个 emoji 之间有用（👨‍👩‍👧、🏳️‍🌈 靠它连成一个），其他位置的去掉，免得拿来凑隐形消息
const STRAY_ZWJ =
  /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d|\u200d(?!\p{Extended_Pictographic})/gu
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/gu

/** 清理发言：换行折成空格，去掉控制符和不可见字符，首尾去空白 */
export function normalizeChatBody(raw: string): string {
  return raw
    .replace(/\r\n|\r|\n/gu, " ")
    .replace(CONTROL, "")
    .replace(INVISIBLE, "")
    .replace(STRAY_ZWJ, "")
    .replace(/ {3,}/gu, "  ")
    .trim()
}

// 默认可忽略字符（零宽字符、变体选择符、韩文填充符等）和空白：正文只有这些时看上去就是空的
const BLANK_ONLY = /^[\p{Default_Ignorable_Code_Point}\p{White_Space}]*$/u

/**
 * 正文里有没有看得见的内容。清理时只去掉会被滥用的少数字符，组合 emoji 和变体选择符要原样保留，
 * 所以“全是不可见字符”要单独判：这种正文没带卡片时按空消息处理。
 */
export function hasVisibleText(text: string): boolean {
  return !BLANK_ONLY.test(text)
}

/**
 * 按字符（码点）数长度，单个 emoji 算一个。
 * 组合 emoji 按码点算（👨‍👩‍👧 算 5 个）：不按字形簇算，是因为一个字形簇可以叠任意多个组合符号，
 * 按簇算就挡不住超长的“一个字”。表情令牌 `[qq:14]` 也按它的字数算。
 */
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

/** 消息下面贴的一种表情：emoji 是表情编号（见 chat-faces），mine 是看的人自己有没有贴 */
export interface ChatReaction {
  emoji: string
  count: number
  mine: boolean
}

/** 推送里带的表情汇总：不分看的人，所以没有 mine */
export interface ChatReactionCount {
  emoji: string
  count: number
}

/** 贴表情的范围：频道消息 / 私聊消息 */
export type ChatReactionScope = "channel" | "dm"

/** 每人每条消息最多贴几种表情 */
export const CHAT_REACTION_MAX_PER_USER = 5
/** 每条消息最多出现几种表情 */
export const CHAT_REACTION_MAX_KINDS = 20
/** 贴表情的节流：任意 windowMs 内最多 burst 次（贴和撤都算），和发言限流分开 */
export const CHAT_REACTION_RATE = { burst: 20, windowMs: 10_000 } as const

/** 发出后多久之内可以撤回（和 QQ 一样 2 分钟）；前端按它决定显不显示「撤回」，服务端按它拒绝超时的撤回 */
export const CHAT_RECALL_WINDOW_MS = 2 * 60_000

/** 这条消息还在不在撤回时限里（按发出时间算，now 默认现在） */
export function canRecallAt(createdAt: string | Date, now = Date.now()): boolean {
  return now - new Date(createdAt).getTime() < CHAT_RECALL_WINDOW_MS
}

/** 引用回复的摘要最多几个字（按码点），多的截掉加「…」 */
export const CHAT_REPLY_PREVIEW_MAX = 40

/**
 * 引用回复里原消息的纯文字摘要：表情换成 `[微笑]` / `[比心]` 这类文字（chatPlainText），
 * 带卡的补「[卡牌]」，截到 CHAT_REPLY_PREVIEW_MAX 个字。前端的引用条和服务端的消息视图共用。
 */
export function chatReplyPreview(body: string, hasCard: boolean): string {
  const text = [chatPlainText(body).trim(), hasCard ? "[卡牌]" : ""].filter(Boolean).join(" ")
  const chars = Array.from(text)
  return chars.length > CHAT_REPLY_PREVIEW_MAX ? chars.slice(0, CHAT_REPLY_PREVIEW_MAX).join("") + "…" : text
}

/** 被引用的原消息状态：正常、已撤回、已删除（含找不到）、对读者不可见 */
export type ChatReplyState = "ok" | "recalled" | "deleted" | "hidden"

/**
 * 消息里的引用块。state 为 ok 时附文字摘要，其余状态的 preview 为空串。
 */
export interface ChatReplyRef {
  id: number
  sender: ChatUserBrief
  preview: string
  state: ChatReplyState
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
  /** 按第一次有人贴的先后排 */
  reactions: ChatReaction[]
  /** 表情状态的版本，见 ChatReactionEvent.version */
  reactionVersion: number
  createdAt: string
  /**
   * 发言人自己撤回了：body 为空、card / replyTo 为 null，mentions 和 reactions 是空数组，
   * 前端只显示「xxx 撤回了一条消息」。原文留在库里给举报和管理取证，不再下发
   */
  recalled: boolean
  /** 引用回复的原消息；不是回复时为 null */
  replyTo: ChatReplyRef | null
}

export interface DirectMessageView {
  id: number
  from: ChatUserBrief
  to: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  reactions: ChatReaction[]
  reactionVersion: number
  createdAt: string
  /** 同 ChatMessageView.recalled */
  recalled: boolean
  replyTo: ChatReplyRef | null
}

/**
 * 有人撤回了自己的消息。推送对象和这条消息原来的可见范围一致：
 * 频道广播（拉黑了发言人的人本来就看不到那条，跳过），私聊只推给双方（含自己的其他标签页）。
 * 私聊的 pair 是双方的公开编号（顺序不固定）。
 */
export type ChatRecallEvent = { type: "recall"; id: number } & (
  | { scope: "channel"; channel: ChatChannelId }
  | { scope: "dm"; pair: [number, number] }
)

/**
 * 有人贴或撤了表情，带上这条消息改完之后的完整汇总（不是增量）。
 * version 是这条消息表情状态的版本：每次真的改了数据就 +1，历史记录（reactionVersion）和贴表情回包用的是同一个，
 * 客户端只收比手上更新的那份，推送晚到、回包乱序都不会让旧数据盖掉新的。
 * 汇总不分看的人，所以不带 mine：by 是操作者的公开编号，emoji / on 是这一下改了什么，
 * 客户端拿 by 和自己比，决定自己那一项 mine 要不要跟着变，其余的 mine 沿用手上的。
 * 私聊的 pair 是双方的公开编号（顺序不固定），客户端取不是自己的那个当会话。
 */
export type ChatReactionEvent = {
  type: "reaction"
  id: number
  version: number
  reactions: ChatReactionCount[]
  emoji: string
  by: number
  on: boolean
} & (
  | { scope: "channel"; channel: ChatChannelId }
  | { scope: "dm"; pair: [number, number] }
)

/** WebSocket 上服务端推给客户端的事件；客户端只会发 {"type":"ping"} */
export type ChatEvent =
  | { type: "ready"; publicId: number }
  | { type: "pong" }
  | { type: "message"; message: ChatMessageView }
  | { type: "message_deleted"; channel: ChatChannelId; id: number }
  | { type: "dm"; message: DirectMessageView }
  | ChatReactionEvent
  | ChatRecallEvent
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
