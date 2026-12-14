/* =========================================================
   扁平端「远征工作台」各页的主题表：唯一真相源。
   顶栏面包屑、壳层氛围光晕都从这里取色；workbench.css 里 [data-wb="…"] 的
   --wb-accent / --wb-accent-text 与这里逐页同值，改一处要同步另一处。
   ========================================================= */

import type { Rarity } from "@/card/types"

import type { FlatRouteId } from "../router"

/** 用工作台底座的各页（背包已改用上游的大厅背景版）（页面根上写 data-wb，壳层给 .flat-app 加 is-workbench） */
export type WorkbenchRoute =
  "chat" | "shop" | "market" | "supply" | "quests" | "achievements" | "more"

export interface WorkbenchTheme {
  /** 主题色（描边、斜杠、柔光），亮色下随 --arc-* 自动换成压深版 */
  accent: string
  /** 彩色小字用的版本，压在板材上过 4.5:1 */
  accentText: string
  /** 主光晕（右上 82% 16%） */
  glowA: string
  /** 副光晕（左下 14% 86%） */
  glowB: string
  /** 巨幅水印短码 */
  watermark: string
}

export const WB_THEMES: Record<WorkbenchRoute, WorkbenchTheme> = {
  chat: {
    accent: "var(--arc-cyan)",
    accentText: "var(--arc-cyan-text)",
    glowA: "rgb(56 189 248 / 0.22)",
    glowB: "rgb(167 139 250 / 0.14)",
    watermark: "CHAT",
  },
  shop: {
    accent: "var(--arc-amber)",
    accentText: "var(--arc-amber-text)",
    glowA: "rgb(251 146 60 / 0.22)",
    glowB: "rgb(250 204 21 / 0.16)",
    watermark: "SHOP",
  },
  market: {
    accent: "var(--arc-good)",
    accentText: "var(--arc-good-text)",
    glowA: "rgb(52 211 153 / 0.22)",
    glowB: "rgb(56 189 248 / 0.16)",
    watermark: "TRADE",
  },
  supply: {
    accent: "var(--arc-gold)",
    accentText: "var(--arc-gold-text)",
    glowA: "rgb(250 204 21 / 0.2)",
    glowB: "rgb(52 211 153 / 0.14)",
    watermark: "CARGO",
  },
  // 任务与成就的主、副光晕互为镜像：两页之间切换时，两团光沿对角线交换颜色
  quests: {
    accent: "var(--arc-purple)",
    accentText: "var(--arc-purple-text)",
    glowA: "rgb(167 139 250 / 0.22)",
    glowB: "rgb(251 146 60 / 0.16)",
    watermark: "DAILY",
  },
  achievements: {
    accent: "var(--arc-amber)",
    accentText: "var(--arc-amber-text)",
    glowA: "rgb(251 146 60 / 0.22)",
    glowB: "rgb(167 139 250 / 0.16)",
    watermark: "SS",
  },
  // 中枢页用品牌双色；主题色是中性灰，亮色下斜杠对比度约 6:1
  more: {
    accent: "var(--arc-dim)",
    accentText: "var(--arc-dim)",
    glowA: "rgb(255 102 170 / 0.14)",
    glowB: "rgb(56 189 248 / 0.12)",
    watermark: "MORE",
  },
}

export function isWorkbenchRoute(
  route: FlatRouteId | string | null | undefined
): route is WorkbenchRoute {
  return typeof route === "string" && Object.hasOwn(WB_THEMES, route)
}

/** 工作台页的退场时长：逐区反序退场最后一段 120ms 起 + 180ms 时长 = 300ms，留 20ms 余量 */
export const WB_EXIT_MS = 320

/** 背包水印：卡包池码（键是卡池 id / 神秘卡包 id） */
export const WB_POOL_MARK: Readonly<Record<string, string>> = {
  normal: "STD",
  golden: "GOLD",
  radiant: "RAD",
  sky: "SKY",
  starter: "NEW",
  bulk: "BULK",
  prism: "PRISM",
  mystery: "MYST",
}

/** 背包水印：碎片稀有度码 */
export const WB_RARITY_MARK: Readonly<Record<Rarity, string>> = {
  C: "C",
  UC: "UC",
  R: "R",
  E: "E",
  L: "L",
  Mythic: "MYTH",
  Prismatic: "PRISM",
}

/** 临时染色的一对光晕色（主 / 副） */
export interface WorkbenchGlow {
  a: string
  b: string
}

/** 由一个主题色派生光晕：主光晕 22%、副光晕 12% */
export function glowFrom(color: string): WorkbenchGlow {
  return {
    a: `color-mix(in srgb, ${color} 22%, transparent)`,
    b: `color-mix(in srgb, ${color} 12%, transparent)`,
  }
}

/**
 * 「更多」页磁贴悬停时的光晕染色（键是 nav-items 里的入口 id）。
 * 非工作台目的地也有色：种植园 lime、图鉴 / 账号 cyan、拟物桌面 osu 粉。
 */
export const WB_TINT: Readonly<Record<string, WorkbenchGlow>> = {
  supply: { a: WB_THEMES.supply.glowA, b: WB_THEMES.supply.glowB },
  quests: { a: WB_THEMES.quests.glowA, b: WB_THEMES.quests.glowB },
  achievements: {
    a: WB_THEMES.achievements.glowA,
    b: WB_THEMES.achievements.glowB,
  },
  shop: { a: WB_THEMES.shop.glowA, b: WB_THEMES.shop.glowB },
  market: { a: WB_THEMES.market.glowA, b: WB_THEMES.market.glowB },
  backpack: { a: "rgb(167 139 250 / 0.22)", b: "rgb(236 72 153 / 0.14)" },
  codex: { a: "rgb(56 189 248 / 0.22)", b: "rgb(167 139 250 / 0.12)" },
  chat: { a: WB_THEMES.chat.glowA, b: WB_THEMES.chat.glowB },
  plantation: { a: "rgb(163 230 53 / 0.2)", b: "rgb(52 211 153 / 0.12)" },
  account: { a: "rgb(56 189 248 / 0.2)", b: "rgb(255 102 170 / 0.12)" },
  desk: { a: "rgb(255 102 170 / 0.2)", b: "rgb(56 189 248 / 0.12)" },
}
