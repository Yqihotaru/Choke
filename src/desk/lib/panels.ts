/** 桌面上能打开的面板：每个面板对应桌上一个物件，一物一界面 */
export type PanelId =
  | "album"
  | "deck"
  | "backpack"
  | "battle"
  | "packs"
  | "market"
  | "account"
  | "codex"
  | "about"
  | "quests"
  | "shop"
  | "mail"

export const PANEL_IDS: PanelId[] = [
  "packs",
  "album",
  "codex",
  "deck",
  "backpack",
  "battle",
  "market",
  "account",
  "quests",
  "shop",
  "mail",
]

/** 面板外壳对外暴露的句柄：播完收起动画再通知外面关掉 */
export interface PanelHandle {
  close: () => void
}
