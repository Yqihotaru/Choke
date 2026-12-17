/**
 * QFace 以外的表情，手写维护（chat-faces-data.ts 是生成物，写进去会被 sync-qq-faces 覆盖）。
 *
 * - osu! 页签：经典皮肤的 Mod 图标、评级字母、osu! 模式判定。编号带 `osu:` 前缀，不和 QQ 的数字编号撞；
 *   正文令牌就是 `[编号]`，比如 `[osu:HD]`。素材 © ppy Pty Ltd，CC BY-NC 4.0，前端用 CSS 加了动画。
 * - Emoji 补充：㊗ 和 🐖，发的是字符本身；QFace 里没有它们的图，前端用自托管的 Noto Emoji 静态图（Apache 2.0）。
 *   编号和 QFace 的 Emoji 一样不带变体选择符 U+FE0F，带不带都认成同一个（见 chat-faces.ts 的 reactionKeyOf）。
 *
 * 图片放在 public/chat-faces/osu/ 和 public/chat-faces/noto/，地址在前端 src/flat/chat/faces.ts 里拼。
 */
import type { ChatFace, OsuFaceGroup } from "./chat-faces"

const osu = (code: string, name: string, group: OsuFaceGroup): ChatFace => ({
  id: `osu:${code}`,
  name,
  kind: "osu",
  anim: false,
  group,
})

const MODS = ["HD", "HR", "DT", "EZ", "HT", "NC", "FL", "NF", "SD", "PF", "RX"]

// 评级按游戏里从高到低：XH 银 SS、X 金 SS、SH 银 S、S、A、B、C、D
const RANKS: [string, string][] = [
  ["XH", "银 SS"],
  ["X", "SS"],
  ["SH", "银 S"],
  ["S", "S"],
  ["A", "A"],
  ["B", "B"],
  ["C", "C"],
  ["D", "D"],
]

export const CHAT_FACE_EXTRA: readonly ChatFace[] = [
  ...MODS.map((mod) => osu(mod, mod, "mod")),
  ...RANKS.map(([code, label]) => osu(`rank-${code}`, `${label} 评级`, "rank")),
  // 激（g）/ 喝（k）是连击段结束时的变体，紧跟在对应判定后面
  osu("hit300", "300", "hit"),
  osu("hit300g", "300 激", "hit"),
  osu("hit300k", "300 喝", "hit"),
  osu("hit100", "100", "hit"),
  osu("hit100k", "100 喝", "hit"),
  osu("hit50", "50", "hit"),
  osu("miss", "Miss", "hit"),
  { id: "\u3297", name: "祝贺", kind: "emoji", anim: false },
  { id: "\u{1f416}", name: "小猪", kind: "emoji", anim: false },
]
