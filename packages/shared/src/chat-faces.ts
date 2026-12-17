/**
 * 聊天里的表情：分类、令牌格式和前后端共用的解析。
 * QQ 表情表在 chat-faces-data.ts（生成物，用 `node scripts/sync-qq-faces.mjs` 重新生成）；
 * osu! 表情和补充的 Emoji 在 chat-faces-extra.ts（手写）。
 * 图片地址只在前端 src/flat/chat/faces.ts 拼，这里不关心图片从哪来。
 *
 * 四类表情的发法：
 * - 小黄脸：嵌在文字里，令牌 `[qq:14]`（名字跨类重名，所以一律用编号）
 * - Emoji：嵌在文字里，直接发 Unicode 字符本身，表里有的显示成图
 * - 超级表情：单独发一条，整条正文就是 `[sticker:319]`
 * - osu!：嵌在文字里，令牌就是带前缀的编号加方括号，`[osu:HD]`
 * 贴表情（reaction）四类都能用，key 就是表情编号。
 */
import { CHAT_FACE_LIST } from "./chat-faces-data"
import { CHAT_FACE_EXTRA } from "./chat-faces-extra"

export type ChatFaceKind = "face" | "emoji" | "sticker" | "osu"

/** osu! 表情的三组：Mod 图标、评级字母、判定，前端按组配不同的动效 */
export type OsuFaceGroup = "mod" | "rank" | "hit"

export interface ChatFace {
  /** 小黄脸、超级表情是数字编号；Emoji 是字符本身（不带 U+FE0F）；osu! 是 `osu:HD` 这种 */
  id: string
  /** 名字，已去掉开头的 `/` */
  name: string
  kind: ChatFaceKind
  /** 有没有动图 */
  anim: boolean
  /** 只有 osu! 表情有 */
  group?: OsuFaceGroup
}

/** 选择器里的分类顺序和名字（osu! 按品牌规范写小写） */
export const CHAT_FACE_KINDS: readonly { id: ChatFaceKind; label: string }[] = [
  { id: "face", label: "小黄脸" },
  { id: "emoji", label: "Emoji" },
  { id: "sticker", label: "超级表情" },
  { id: "osu", label: "osu!" },
]

export const CHAT_FACES: readonly ChatFace[] = [
  ...CHAT_FACE_LIST,
  ...CHAT_FACE_EXTRA,
]

const BY_ID = new Map(CHAT_FACES.map((face) => [face.id, face]))

export function faceById(id: string): ChatFace | undefined {
  return BY_ID.get(id)
}

export function facesOfKind(kind: ChatFaceKind): ChatFace[] {
  return CHAT_FACES.filter((face) => face.kind === kind)
}

/**
 * 贴表情的规范编号：认识的返回表里的编号，不认识返回 null。
 * Emoji 后面跟着的 U+FE0F 去掉再查（输入法打出的 ㊗️ 带它，表里的 ㊗ 不带），两种写法算同一个表情。
 */
export function reactionKeyOf(key: string): string | null {
  const face = BY_ID.get(key) ?? BY_ID.get(key.replace(/\ufe0f$/u, ""))
  return face && (face.id === key || face.kind === "emoji") ? face.id : null
}

/** 能不能拿来贴表情：四类表情的编号都可以，Emoji 带不带 U+FE0F 都行 */
export function isReactionKey(key: string): boolean {
  return reactionKeyOf(key) !== null
}

/**
 * 快捷贴表情条要显示的表情：最近用过的（新的在前）里挑能贴的，换成规范编号去重，
 * 不够 count 个时用 fallback 按顺序补齐，同样跳过重复和不能贴的。
 */
export function quickReactionKeys(
  recent: readonly string[],
  fallback: readonly string[],
  count = 6
): string[] {
  const out: string[] = []
  for (const key of [...recent, ...fallback]) {
    if (out.length >= count) break
    const id = reactionKeyOf(key)
    if (id !== null && !out.includes(id)) out.push(id)
  }
  return out
}

/** 小黄脸在正文里的令牌 */
export const faceToken = (id: string) => `[qq:${id}]`
/** 超级表情消息的正文 */
export const stickerToken = (id: string) => `[sticker:${id}]`

/** 嵌进文字的写法：小黄脸 `[qq:14]`、osu! `[osu:HD]`、Emoji 就是字符本身；超级表情不嵌，见 stickerToken */
export function inlineToken(face: ChatFace): string {
  if (face.kind === "face") return faceToken(face.id)
  if (face.kind === "osu") return `[${face.id}]`
  return face.id
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")
// 表里的 Emoji 按长度从长到短排，避免短的先吃掉长的前半截。
// 前后挨着零宽连接符或肤色修饰的，是组合 emoji（👨‍👩‍👧）的一部分，不拆出来替换；
// 后面跟着的变体选择符 U+FE0F 一起吃掉（输入法打出的 ☺️ 带它，表里的 ☺ 不带）；
// 跟着文本变体选择符 U+FE0E 的（☀︎）是要按文字显示的，整个留着不换图，也不把选择符拆出来
const EMOJI_SOURCE = CHAT_FACES.filter((face) => face.kind === "emoji")
  .map((face) => face.id)
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join("|")
const FACE_PATTERN = new RegExp(
  `\\[qq:(\\d{1,6})\\]|\\[(osu:[\\w-]{1,16})\\]|(?<!\\u200d)(${EMOJI_SOURCE})(?!\\ufe0e|\\ufe0f?[\\u200d\\u{1f3fb}-\\u{1f3ff}])\\ufe0f?`,
  "gu"
)

export type FaceSegment = string | { face: ChatFace; raw: string }

/**
 * 把一段文字拆成普通文字和表情：`[qq:14]` 换成小黄脸，`[osu:HD]` 换成 osu! 表情，表里有的 Emoji 换成对应表情。
 * 不认识的编号、类别对不上的编号（比如 `[qq:319]`）原样当文字。
 */
export function parseFaceTokens(text: string): FaceSegment[] {
  const out: FaceSegment[] = []
  let last = 0
  for (const match of text.matchAll(FACE_PATTERN)) {
    const raw = match[0]
    const [, qq, osu, emoji] = match
    const face = faceById(qq ?? osu ?? emoji!)
    if (!face) continue
    if (qq !== undefined && face.kind !== "face") continue
    if (osu !== undefined && face.kind !== "osu") continue
    const start = match.index ?? 0
    if (start > last) out.push(text.slice(last, start))
    out.push({ face, raw })
    last = start + raw.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** 整条正文恰好是一个超级表情时返回它，否则 null */
export function stickerOf(body: string): ChatFace | null {
  const match = /^\[sticker:(\d{1,6})\]$/u.exec(body)
  const face = match ? faceById(match[1]!) : undefined
  return face?.kind === "sticker" ? face : null
}

/**
 * 纯文字版：`[qq:14]` → `[微笑]`，`[sticker:319]` → `[比心]`，`[osu:HD]` → `[HD]`，Emoji 字符保持原样。
 * 给私聊列表预览、管理后台举报证据这类只能显示文字的地方用。
 */
export function chatPlainText(body: string): string {
  return body.replace(
    /\[(qq|sticker):(\d{1,6})\]|\[(osu:[\w-]{1,16})\]/gu,
    (raw, type: string | undefined, id: string | undefined, osu?: string) => {
      const kind = osu ? "osu" : type === "qq" ? "face" : "sticker"
      const face = faceById(osu ?? id!)
      return face?.kind === kind ? `[${face.name}]` : raw
    }
  )
}
