import type { PanelId } from "@/desk/lib/panels"

/**
 * 桌上的固定物件：各面板入口 + 发牌按钮 + 种植园盆栽（点开是整页 /plantation，不是面板）。
 * 邮件例外：只在顶栏，不摆物件，这里留着给窗口标题用。
 */
export type DeskObjectId = PanelId | "button" | "plantation"

export interface DeskObjectMeta {
  label: string
  sub: string
  /** 物件名，用在提示和无障碍标签里 */
  thing: string
  w: number
  h: number
  /** 默认位置：相对桌面宽高的比例 */
  x: number
  y: number
}

export const OBJECT_META: Record<DeskObjectId, DeskObjectMeta> = {
  album: { label: "卡册", sub: "COLLECTION", thing: "活页夹", w: 172, h: 214, x: 0.03, y: 0.07 },
  codex: { label: "图鉴", sub: "CODEX", thing: "书签", w: 150, h: 196, x: 0.03, y: 0.05 },
  about: { label: "关于", sub: "ABOUT", thing: "便签", w: 128, h: 128, x: 0.735, y: 0.06 },
  market: { label: "市场", sub: "MARKET", thing: "价签盒", w: 156, h: 128, x: 0.825, y: 0.425 },
  backpack: { label: "背包", sub: "BACKPACK", thing: "纸盒", w: 188, h: 140, x: 0.035, y: 0.61 },
  packs: { label: "抽卡", sub: "GACHA", thing: "卡包展架", w: 176, h: 150, x: 0.215, y: 0.64 },
  button: { label: "发牌", sub: "DEAL", thing: "按钮", w: 124, h: 150, x: 0.39, y: 0.66 },
  deck: { label: "配队", sub: "LINEUP", thing: "卡套槽", w: 284, h: 118, x: 0.52, y: 0.46 },
  battle: { label: "远征", sub: "EXPEDITION", thing: "对战垫", w: 236, h: 148, x: 0.745, y: 0.68 },
  quests: { label: "任务", sub: "QUESTS", thing: "公告板", w: 204, h: 156, x: 0.39, y: 0.07 },
  shop: { label: "商店", sub: "SHOP", thing: "小摊位", w: 184, h: 150, x: 0.54, y: 0.685 },
  account: { label: "账号", sub: "ACCOUNT", thing: "工作证", w: 118, h: 176, x: 0.85, y: 0.05 },
  mail: { label: "邮件", sub: "MAIL", thing: "信封", w: 120, h: 160, x: 0.9, y: 0.5 },
  plantation: { label: "种植园", sub: "PLANTATION", thing: "盆栽", w: 150, h: 160, x: 0.58, y: 0.2 },
}

export const OBJECT_ORDER: DeskObjectId[] = [
  "album",
  "deck",
  "backpack",
  "packs",
  "battle",
  "market",
  "account",
  "quests",
  "shop",
  "button",
  "plantation",
]
