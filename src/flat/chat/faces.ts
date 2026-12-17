import {
  CHAT_REACTION_MAX_KINDS,
  CHAT_REACTION_MAX_PER_USER,
  type ChatReaction,
} from "@choke/shared/chat"
import {
  faceById,
  parseFaceTokens,
  quickReactionKeys,
  stickerOf,
  type OsuFaceGroup,
} from "@choke/shared/chat-faces"

/**
 * QQ 表情图片的在线地址（koishijs/QFace，允许跨域）。以后改成自托管只改这一处。
 * 版权和外链依赖的问题记在「内测前待办与系统规划」的上线待办里。
 */
export const FACE_BASE = "https://koishi.js.org/QFace/assets/qq_emoji"

// Emoji 类的编号就是字符本身，放进路径要转义
const dir = (id: string) => encodeURIComponent(id)

/** 静态图（128px，约 10–18KB）：动图没轮到播放时、减少动态效果时都用它 */
export function faceStaticUrl(id: string): string {
  return `${FACE_BASE}/${dir(id)}/png/${dir(id)}.png`
}

const animUrl = (id: string) => `${FACE_BASE}/${dir(id)}/apng/${dir(id)}.png`

/** 动图（超级表情约 190–550KB），超级表情消息的大图用；没有动图的退回静态图 */
export function faceAnimUrl(id: string): string {
  return faceById(id)?.anim ? animUrl(id) : faceStaticUrl(id)
}

/** 一个表情的图片地址：静态图必有，动图可选（给 FaceImage 用，不关心图从哪来） */
export interface FaceSrc {
  still: string
  anim?: string
  /** 没有动图、靠 CSS 动起来的（osu! 表情），按组配不同的动效，见 chat.css 的 [data-motion] */
  motion?: OsuFaceGroup
}

/**
 * 自托管的图（public/chat-faces/）：osu! 素材 © ppy Pty Ltd（CC BY-NC 4.0），
 * 补充 Emoji 用 googlefonts/noto-emoji 的 2D/png/128（Apache 2.0）。署名见 public/chat-faces/CREDITS.md。
 */
const LOCAL_BASE = "/chat-faces"
const NOTO: Record<string, string> = {
  "\u3297": "congrats",
  "\u{1f416}": "pig",
}

// osu:HD → mod-hd.png，osu:rank-XH → rank-xh.png，osu:hit300 → hit300.png
const osuFile = (id: string, group: OsuFaceGroup) => {
  const code = id.slice("osu:".length).toLowerCase()
  return group === "mod" ? `mod-${code}` : code
}

/**
 * 小黄脸、贴表情、快捷贴表情条、表情面板用的地址。
 * 带动图的小黄脸（约 100–140KB）和超级表情（约 190–550KB）给动图；
 * Emoji 在 QFace 里只有静态图，不去请求不存在的动图地址；
 * osu! 表情用自托管的静态图并带上动效类型；补充的 Emoji 用自托管的 Noto 静态图。
 */
export function faceSrc(id: string): FaceSrc {
  const face = faceById(id)
  if (face?.group)
    return {
      still: `${LOCAL_BASE}/osu/${osuFile(face.id, face.group)}.png`,
      motion: face.group,
    }
  const noto = NOTO[id]
  if (noto) return { still: `${LOCAL_BASE}/noto/${noto}.png` }
  return face && face.kind !== "emoji" && face.anim
    ? { still: faceStaticUrl(id), anim: animUrl(id) }
    : { still: faceStaticUrl(id) }
}

/** 快捷贴表情条的默认表情（最近用过的不够 6 个时补齐）：赞、比心、笑哭、doge、好的、捂脸 */
export const QUICK_REACTIONS = ["76", "319", "182", "179", "👌", "264"] as const

/** 悬停消息时快捷条显示的 6 个：最近用过的在前，不够用默认的补齐（打开快捷条时算一次，点的时候不重排） */
export function readQuickReactions(userId: string): string[] {
  return quickReactionKeys(readRecentFaces(userId), QUICK_REACTIONS)
}

const RECENT_MAX = 24
const recentKey = (userId: string) => `choke.chat.faces.recent:${userId}`

/** 最近用过的表情，按账号存在本机，最多 24 个，新的在前 */
export function readRecentFaces(userId: string): string[] {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(recentKey(userId)) ?? "[]"
    )
    return Array.isArray(raw)
      ? raw.filter(
          (id): id is string => typeof id === "string" && !!faceById(id)
        )
      : []
  } catch {
    return []
  }
}

/** 发出去的消息里用到的表情记进最近：超级表情整条一个，其余按出现顺序记，最后一个排最前 */
export function pushRecentFacesIn(userId: string, body: string) {
  const sticker = stickerOf(body)
  const ids = sticker
    ? [sticker.id]
    : parseFaceTokens(body).flatMap((part) =>
        typeof part === "string" ? [] : [part.face.id]
      )
  for (const id of ids) pushRecentFace(userId, id)
}

export function pushRecentFace(userId: string, id: string): string[] {
  const next = [id, ...readRecentFaces(userId).filter((x) => x !== id)].slice(
    0,
    RECENT_MAX
  )
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(next))
  } catch {
    /* 存不下就只在这次打开里生效 */
  }
  return next
}

/** 贴上一种新表情会不会超上限；超了返回提示文案（和服务端的上限一致） */
export function reactionLimitHint(
  reactions: ChatReaction[],
  emoji: string
): string | null {
  const existing = reactions.find((r) => r.emoji === emoji)
  if (existing?.mine) return null
  if (reactions.filter((r) => r.mine).length >= CHAT_REACTION_MAX_PER_USER)
    return `每条消息最多贴 ${CHAT_REACTION_MAX_PER_USER} 种表情`
  if (!existing && reactions.length >= CHAT_REACTION_MAX_KINDS)
    return `这条消息的表情已经满 ${CHAT_REACTION_MAX_KINDS} 种了`
  return null
}

/**
 * 改一种表情的数量：count 是新的总数（0 就去掉这一项），mine 不传表示不变。
 * 显示乐观更新时用它（见 reactions.ts 的 withPending）；新出现的表情排在最后，和服务端“按第一次贴的先后”一致。
 */
export function setReaction(
  list: ChatReaction[],
  emoji: string,
  count: number,
  mine?: boolean
): ChatReaction[] {
  const at = list.findIndex((r) => r.emoji === emoji)
  if (count <= 0) return at < 0 ? list : list.filter((_, i) => i !== at)
  if (at < 0) return [...list, { emoji, count, mine: mine ?? false }]
  return list.map((r, i) =>
    i === at ? { emoji, count, mine: mine ?? r.mine } : r
  )
}
