import type { FeatureId } from "@choke/shared/unlocks"

import type { MessageKey } from "@/i18n/messages"

import { MARKET_ENABLED } from "@choke/shared/feature-flags"
import { FLAT_ROUTES, type FlatRouteId } from "./router"

export interface NavItem {
  id: string
  /** 词典 key：显示名字用 t(labelKey) */
  labelKey: MessageKey
  /** 新界面自己的页面：壳内换页 */
  route?: FlatRouteId
  /** 还没搬过来的功能：整页跳到原来的桌面 */
  href?: string
  /** 有解锁条件的功能：没解锁时入口显示成锁着的，点了只弹提示 */
  feature?: FeatureId
}

const ITEMS = {
  home: {
    id: "home",
    labelKey: "nav.home",
    route: "home",
  },
  expedition: {
    id: "expedition",
    labelKey: "nav.expedition",
    route: "expedition",
  },
  packs: {
    id: "packs",
    labelKey: "nav.packs",
    route: "packs",
    feature: "packs",
  },
  supply: {
    id: "supply",
    labelKey: "nav.supply",
    route: "supply",
  },
  album: {
    id: "album",
    labelKey: "nav.album",
    route: "album",
    feature: "album",
  },
  deck: {
    id: "deck",
    labelKey: "nav.deck",
    route: "deck",
    feature: "deck",
  },
  quests: {
    id: "quests",
    labelKey: "nav.quests",
    route: "quests",
    feature: "quests",
  },
  achievements: {
    id: "achievements",
    labelKey: "nav.achievements",
    route: "achievements",
    feature: "quests",
  },
  // 商店不设解锁条件（《archive/养成与经济前端对接清单》§9），所以没有 feature
  shop: {
    id: "shop",
    labelKey: "nav.shop",
    route: "shop",
  },
  codex: {
    id: "codex",
    labelKey: "nav.codex",
    route: "codex",
    feature: "codex",
  },
  // 市场没绑定 osu! 也能进去看，只是不能交易，所以入口不上锁
  market: {
    id: "market",
    labelKey: "nav.market",
    route: "market",
  },
  // 聊天没绑定 osu! 也能进去看，只是不能发言，所以入口不上锁
  chat: {
    id: "chat",
    labelKey: "nav.chat",
    route: "chat",
  },
  backpack: {
    id: "backpack",
    labelKey: "nav.backpack",
    route: "backpack",
    feature: "backpack",
  },
  account: {
    id: "account",
    labelKey: "nav.account",
    route: "account",
  },
  more: {
    id: "more",
    labelKey: "nav.more",
    route: "more",
  },
  plantation: {
    id: "plantation",
    labelKey: "nav.plantation",
    href: "/plantation",
  },
  desk: {
    id: "desk",
    labelKey: "nav.desk",
    href: "/home",
  },
} satisfies Record<string, NavItem>

/** 侧栏分三段，段间一道细线：玩（出门）、收藏（开包、背包、卡册；预设队与图鉴在卡册顶部切换）、日常和交易 */
export const RAIL_GROUPS: readonly (readonly NavItem[])[] = [
  [ITEMS.home, ITEMS.expedition],
  [ITEMS.packs, ITEMS.backpack, ITEMS.album],
  [
    ITEMS.supply,
    ITEMS.plantation,
    ITEMS.quests,
    ITEMS.achievements,
    ITEMS.shop,
    ...(MARKET_ENABLED ? [ITEMS.market] : []),
    ITEMS.chat,
  ],
]
export const RAIL_FOOT: NavItem = ITEMS.desk

/**
 * 窄屏的底部标签：最多五个，放不下的都在「更多」里。远征是核心玩法，放正中间、做成凸起的大按钮；
 * 预设队与图鉴一起算在「卡册」名下（三页顶上有切换条）
 */
export const TABS: readonly NavItem[] = [
  ITEMS.home,
  ITEMS.album,
  ITEMS.expedition,
  ITEMS.packs,
  ITEMS.more,
]
/** 底栏正中间那一格 */
export const TAB_HERO = ITEMS.expedition.id

/** 卡册、展示与预设队、图鉴三页顶上的切换条，共用侧栏的解锁规则。窄屏底栏只有「卡册」，另外两页从这里切 */
export const CARD_PAGES: readonly NavItem[] = [
  ITEMS.album,
  ITEMS.deck,
  ITEMS.codex,
]

/** 「更多」页：底部标签里没有的全部入口 */
export const MORE_ITEMS: readonly NavItem[] = [
  ITEMS.supply,
  ITEMS.plantation,
  ITEMS.quests,
  ITEMS.achievements,
  ITEMS.shop,
  ITEMS.codex,
  ...(MARKET_ENABLED ? [ITEMS.market] : []),
  ITEMS.chat,
  ITEMS.backpack,
  ITEMS.account,
  ITEMS.desk,
]

export const hrefOf = (item: NavItem) =>
  item.route ? FLAT_ROUTES[item.route] : (item.href ?? "/home")
