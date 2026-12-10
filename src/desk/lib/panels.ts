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

/** 面板外壳对外暴露的句柄 */
export interface PanelHandle {
  /** 播完收起动画再通知外面关掉 */
  close: () => void
  /** 提到最上面（已经在最上面就什么都不做） */
  raise: () => void
  /** 是不是最上面那个窗口 */
  isTop: () => boolean
}
