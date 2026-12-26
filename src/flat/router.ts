import { useSyncExternalStore } from "react"

import { deferWhileTraveling, layersNavigated } from "./ui/backLayer"
import { stepsToPrevious } from "./ui/backLayerPlan"

/**
 * 扁平界面自己的页面，路径都只有一段。
 * 还没搬过来的入口整页跳到拟物桌面（/home?panel=…）。
 */
export const FLAT_ROUTES = {
  home: "/",
  packs: "/packs",
  supply: "/supply",
  album: "/cards",
  deck: "/cards/deck",
  codex: "/cards/codex",
  backpack: "/backpack",
  quests: "/quests",
  daily: "/daily",
  achievements: "/achievements",
  shop: "/shop",
  market: "/market",
  /** 扁平界面没有这一页，只用来说明「暂未开放」 */
  modChips: "/mod-chips",
  more: "/more",
  chat: "/chat",
  expedition: "/expedition",
  account: "/account",
} as const

export const OWN_LISTINGS_PATH = `${FLAT_ROUTES.market}?view=own`
export const BIDS_PATH = `${FLAT_ROUTES.market}?view=bids`
export const TRADES_PATH = `${FLAT_ROUTES.market}?view=trades`

/** 从首页进推歌页：左上角的返回要回首页，不是任务页 */
export const DAILY_FROM_HOME_PATH = `${FLAT_ROUTES.daily}?from=home`

export type FlatRouteId = keyof typeof FLAT_ROUTES

const LEGACY_ROUTES: Record<string, FlatRouteId> = {
  "/deck": "deck",
  "/codex": "codex",
}

const CARD_UUID_RE = /^\/cards\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export function matchCardUuid(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/"
  const match = CARD_UUID_RE.exec(path)
  return match ? match[1]!.toLowerCase() : null
}

export function matchFlatRoute(pathname: string): FlatRouteId | null {
  const path = pathname.replace(/\/+$/, "") || "/"
  for (const id of Object.keys(FLAT_ROUTES) as FlatRouteId[]) {
    if (FLAT_ROUTES[id] === path) return id
  }
  if (matchCardUuid(path)) return "album"
  return LEGACY_ROUTES[path] ?? null
}

/**
 * 站内走过的上一页。只认路径变化（同页换参数、手机聊天抽屉都不算）；
 * 监听在模块载入时就挂上，早于页面自己的订阅，页面重渲染时读到的已经是新值。
 */
let trackedPath = window.location.pathname
let previousPath: string | null = null
function trackPath() {
  if (window.location.pathname === trackedPath) return
  previousPath = trackedPath
  trackedPath = window.location.pathname
}
window.addEventListener("popstate", trackPath)

/** 上一页是不是完整详情页（/cards/:uuid） */
export function cameFromCardPage(): boolean {
  return previousPath !== null && matchCardUuid(previousPath) !== null
}

/** 本次载入的标记：刷新之后换新，旧历史记录上的标记就不再作数 */
const SESSION = Math.random().toString(36).slice(2)

/** 从站内进来的回到来的那一页（等同浏览器后退）；直接打开链接、刷新过的去 fallback */
export function goBackOr(fallback: string) {
  if (deferWhileTraveling(() => goBackOr(fallback))) return
  const state = window.history.state
  if (state?.cardFrom !== SESSION) navigate(fallback)
  // 手机聊天抽屉、弹层在同一页多压了记录，要一起退掉
  else window.history.go(-stepsToPrevious(state))
}

const listeners = new Set<() => void>()

/** 壳内换页（navigate 或浏览器前进 / 后退）时通知；返回取消订阅函数 */
export const subscribeRoute = subscribe

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener("popstate", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("popstate", listener)
  }
}

const currentPath = () => window.location.pathname
const currentSearch = () => window.location.search

/** 壳内换页：只换地址和主区的内容，不重新加载 */
export function navigate(to: string, options: { replace?: boolean } = {}) {
  // 弹层刚关、多压的历史还在收回：等收完再换，不然会退错地方
  if (deferWhileTraveling(() => navigate(to, options))) return
  const url = new URL(to, window.location.origin)
  if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash === window.location.hash) return
  // 完整详情页记下「是从站内进来的」，它的返回键据此退回来处（goBackOr）
  const toCard = matchCardUuid(url.pathname) !== null
  const state = toCard && !options.replace ? { cardFrom: SESSION } : null
  // 手机聊天的临时返回标记不应留在游戏页之间。弹层压的那条留着（上面可能记着返回视图），退回来时 backLayer 自己收掉。
  if (options.replace || window.history.state?.chatDrawer) window.history.replaceState(state, "", url)
  else window.history.pushState(state, "", url)
  trackPath()
  layersNavigated()
  for (const listener of listeners) listener()
}

/** 现在在哪一页；地址对不上任何一页时按首页算 */
export function useRoute(): FlatRouteId {
  const path = useSyncExternalStore(subscribe, currentPath, currentPath)
  return matchFlatRoute(path) ?? "home"
}

export function useRoutePath(): string {
  return useSyncExternalStore(subscribe, currentPath, currentPath)
}

/** 选包等同页地址变化也要响应浏览器前进 / 后退。 */
export function useRouteSearch() {
  return useSyncExternalStore(subscribe, currentSearch, currentSearch)
}
