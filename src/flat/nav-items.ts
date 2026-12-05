import type { FeatureId } from "@choke/shared/unlocks"

import { FLAT_ROUTES, type FlatRouteId } from "./router"

export interface NavItem {
  id: string
  label: string
  /** 一句话说明：「更多」页的卡片上写，侧栏里只有家园写 */
  hint: string
  /** 新界面自己的页面：壳内换页 */
  route?: FlatRouteId
  /** 还没搬过来的功能：整页跳到原来的桌面 */
  href?: string
  /** 有解锁条件的功能：没解锁时入口显示成锁着的，点了只弹提示 */
  feature?: FeatureId
}

const desk = (panel: string) => `/home?panel=${panel}`

const ITEMS = {
  home: { id: "home", label: "首页", hint: "今天能做什么都在这里", route: "home" },
  expedition: { id: "expedition", label: "远征", hint: "带上卡组出门闯地图", route: "expedition" },
  packs: { id: "packs", label: "开包", hint: "开卡包拿新卡", route: "packs", feature: "packs" },
  supply: { id: "supply", label: "补给", hint: "离线自动攒物资、选倾向、一键领取", route: "supply" },
  album: {
    id: "album",
    label: "卡册",
    hint: "看卡、养卡、分解和回收",
    route: "album",
    feature: "album",
  },
  deck: { id: "deck", label: "卡组", hint: "排出战的七张卡", route: "deck", feature: "deck" },
  quests: { id: "quests", label: "任务", hint: "每日签到与今日打歌悬赏", route: "quests", feature: "quests" },
  achievements: { id: "achievements", label: "成就", hint: "成就进度与一次性里程碑奖励", route: "achievements", feature: "quests" },
  // 商店不设解锁条件（《养成与经济前端对接清单》§9），所以没有 feature
  shop: { id: "shop", label: "商店", hint: "每天每周限购的补给和碎片箱", route: "shop" },
  codex: { id: "codex", label: "图鉴", hint: "全部卡牌和收集进度", route: "codex", feature: "codex" },
  // 市场没绑定 osu! 也能进去看，只是不能交易，所以入口不上锁
  market: { id: "market", label: "市场", hint: "和别的玩家买卖卡牌", route: "market" },
  backpack: {
    id: "backpack",
    label: "背包",
    hint: "卡包、碎片与经验池",
    route: "backpack",
    feature: "backpack",
  },
  account: { id: "account", label: "账号", hint: "绑定 osu!、签到、退出登录", href: desk("account") },
  more: { id: "more", label: "更多", hint: "其余的入口", route: "more" },
  desk: { id: "desk", label: "拟物桌面", hint: "摆满物件的桌面", href: "/home" },
} satisfies Record<string, NavItem>

/** 侧栏分三段，段间一道细线：玩（出门、排队）、收藏（开包、看卡；图鉴在卡册顶部切换，背包在开包页内）、日常和交易 */
export const RAIL_GROUPS: readonly (readonly NavItem[])[] = [
  [ITEMS.home, ITEMS.expedition, ITEMS.deck],
  [ITEMS.packs, ITEMS.album],
  [ITEMS.supply, ITEMS.quests, ITEMS.achievements, ITEMS.shop, ITEMS.market],
]
export const RAIL_FOOT: NavItem = ITEMS.desk

/**
 * 窄屏的底部标签：最多五个，放不下的都在「更多」里。远征是核心玩法，放正中间、做成凸起的大按钮；
 * 卡册没有自己的标签，和图鉴一起算在「卡组」名下（三页顶上有切换条）
 */
export const TABS: readonly NavItem[] = [ITEMS.home, ITEMS.deck, ITEMS.expedition, ITEMS.packs, ITEMS.more]
/** 底栏正中间那一格 */
export const TAB_HERO = ITEMS.expedition.id

/** 卡组、卡册、图鉴三页顶上的切换条，共用侧栏的解锁规则。窄屏底栏只有「卡组」，另外两页从这里切 */
export const CARD_PAGES: readonly NavItem[] = [ITEMS.deck, ITEMS.album, ITEMS.codex]

/** 「更多」页：底部标签里没有的全部入口 */
export const MORE_ITEMS: readonly NavItem[] = [
  ITEMS.album,
  ITEMS.supply,
  ITEMS.quests,
  ITEMS.achievements,
  ITEMS.shop,
  ITEMS.codex,
  ITEMS.market,
  ITEMS.backpack,
  ITEMS.account,
  ITEMS.desk,
]

export const hrefOf = (item: NavItem) => (item.route ? FLAT_ROUTES[item.route] : (item.href ?? "/home"))
