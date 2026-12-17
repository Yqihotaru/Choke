#!/usr/bin/env node
/**
 * 从 koishijs/QFace 拉 QQ 表情索引，生成聊天用的表情表 packages/shared/src/chat-faces-data.ts。
 *
 *   node scripts/sync-qq-faces.mjs
 *   node scripts/sync-qq-faces.mjs --from /path/to/_index.v2.json   # 用本地下载好的索引
 *
 * 只收三类：emojiType 0（小黄脸）、1（超级表情）、4（Emoji）；
 * 节日（3）、骰子 / 猜拳（2）、戳一下（5）不收，已下架和没有静态图的也不收，
 * SKIP_STICKERS 里的超级表情也不收。
 * 图片不下载，前端直接用 QFace 的在线地址（见 src/flat/chat/faces.ts）。
 */

import fs from "node:fs"
import path from "node:path"

const INDEX_URL = "https://koishi.js.org/QFace/assets/qq_emoji/_index.v2.json"
const OUT = path.resolve(
  import.meta.dirname,
  "../packages/shared/src/chat-faces-data.ts"
)
const KIND_BY_TYPE = { 0: "face", 1: "sticker", 4: "emoji" }
/** 不收的超级表情：画面是第三方角色、品牌或来源不明的系列形象 */
const SKIP_STICKERS = new Set([
  "368", "369", "370", "371", "372", "373", "374", "375", "398", "399",
  "404", "405", "406", "407", "408", "409", "410", "411", "412", "413",
  "423", "433", "434", "435", "436", "437", "438", "439", "440", "441",
  "442", "504", "505", "506", "507", "508", "509", "510", "511", "515",
  "524",
])

async function loadIndex() {
  const at = process.argv.indexOf("--from")
  if (at > 0) return JSON.parse(fs.readFileSync(process.argv[at + 1], "utf8"))
  const res = await fetch(INDEX_URL)
  if (!res.ok) throw new Error(`拉取索引失败：HTTP ${res.status}`)
  return res.json()
}

/** 数字编号按数值排在前面，Unicode 表情按码点排在后面 */
function compareId(a, b) {
  const na = /^\d+$/.test(a)
  const nb = /^\d+$/.test(b)
  if (na && nb) return Number(a) - Number(b)
  if (na !== nb) return na ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

const index = await loadIndex()
const faces = Object.values(index.emojis)
  .filter((item) => item.emojiType in KIND_BY_TYPE && !item.removed)
  .filter((item) => !(item.emojiType === 1 && SKIP_STICKERS.has(String(item.emojiId))))
  .filter((item) =>
    item.assets?.some(
      (asset) => asset.type === "png" && asset.name === `${item.emojiId}.png`
    )
  )
  .map((item) => ({
    id: String(item.emojiId),
    name: String(item.describe).replace(/^\//, ""),
    kind: KIND_BY_TYPE[item.emojiType],
    anim: item.assets.some((asset) => asset.type === "apng"),
  }))
  .sort((a, b) => compareId(a.id, b.id))

const lines = faces.map(
  (face) =>
    `  { id: ${JSON.stringify(face.id)}, name: ${JSON.stringify(face.name)}, kind: "${face.kind}", anim: ${face.anim} },`
)
const count = (kind) => faces.filter((face) => face.kind === kind).length
const source = `/**
 * QQ 表情表。生成物，用 \`node scripts/sync-qq-faces.mjs\` 重新生成，不要手改。
 * 数据来自 koishijs/QFace（索引同步于 ${index.syncedAt}）。
 * 小黄脸 ${count("face")} 个、超级表情 ${count("sticker")} 个、Emoji ${count("emoji")} 个。
 */
import type { ChatFace } from "./chat-faces"

export const CHAT_FACE_LIST: readonly ChatFace[] = [
${lines.join("\n")}
]
`
fs.writeFileSync(OUT, source)
console.log(
  `已写入 ${path.relative(process.cwd(), OUT)}：共 ${faces.length} 个（小黄脸 ${count("face")}、超级表情 ${count("sticker")}、Emoji ${count("emoji")}）`
)
