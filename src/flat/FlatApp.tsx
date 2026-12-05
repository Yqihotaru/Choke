import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"
import { PageLoading } from "@/components/PageLoading"
import { useDeskSession } from "@/desk/session/useDeskSession"
import { refreshProgress, useProgressSynced, useTutorialProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"

import { CardPageTabs } from "./cards/CardPages"
import { RAIL_GROUPS } from "./nav-items"
import { FlatContext, type FlatContextValue, type Notify } from "./context"
import { BottomDock } from "./Nav"
import { HomePage } from "./pages/HomePage"
import { MorePage } from "./pages/MorePage"
import { matchFlatRoute, useRoute, type FlatRouteId } from "./router"
import { Topbar } from "./Topbar"
import { WelcomePage } from "./welcome/WelcomePage"

// 顶栏的等级条和邮箱按钮是桌面的（desk.css），控件是 bk-*（book.css），亮色的取值在 light.css。
// 现在它们跟着桌面一起进了主包；这里写明依赖，哪天桌面改成懒加载也不会丢样式。
import "@/desk/desk.css"
import "@/desk/book.css"
import "@/desk/light.css"
import "./flat.css"
import "./theme.css"
import "./pages/arcade-lobby.css"

// 页面按路由拆成单独的 chunk：进首页不用下载远征、市集等页面的代码；首屏之后空闲时再预取，换页不卡
const pageLoaders = {
  packs: () => import("./packs/PacksPage").then((m) => ({ default: m.PacksPage })),
  supply: () => import("./supply/SupplyPage").then((m) => ({ default: m.SupplyPage })),
  album: () => import("./cards/AlbumPage").then((m) => ({ default: m.AlbumPage })),
  deck: () => import("./cards/DeckPage").then((m) => ({ default: m.DeckPage })),
  codex: () => import("./cards/CodexPage").then((m) => ({ default: m.CodexPage })),
  backpack: () => import("./packs/BackpackPage").then((m) => ({ default: m.BackpackPage })),
  quests: () => import("./quests/QuestsPage").then((m) => ({ default: m.QuestsPage })),
  achievements: () => import("./quests/AchievementsPage").then((m) => ({ default: m.AchievementsPage })),
  shop: () => import("./shop/ShopPage").then((m) => ({ default: m.ShopPage })),
  market: () => import("./market/MarketPage").then((m) => ({ default: m.MarketPage })),
  expedition: () => import("./expedition/ExpeditionPage").then((m) => ({ default: m.ExpeditionPage })),
}

const BG_TRIANGLES = [
  { x: 4, size: 156, dur: 28, delay: -6, opacity: 0.03, pink: false, restY: 18 },
  { x: 11, size: 64, dur: 17, delay: -12, opacity: 0.04, pink: false, restY: 64 },
  { x: 17, size: 112, dur: 23, delay: -3, opacity: 0.032, pink: false, restY: 38 },
  { x: 23, size: 48, dur: 15, delay: -9, opacity: 0.048, pink: true, restY: 78 },
  { x: 29, size: 140, dur: 30, delay: -21, opacity: 0.026, pink: false, restY: 22 },
  { x: 35, size: 74, dur: 19, delay: -14, opacity: 0.038, pink: false, restY: 52 },
  { x: 41, size: 54, dur: 16, delay: -5, opacity: 0.044, pink: true, restY: 14 },
  { x: 46, size: 96, dur: 22, delay: -17, opacity: 0.034, pink: false, restY: 70 },
  { x: 52, size: 168, dur: 32, delay: -11, opacity: 0.024, pink: false, restY: 42 },
  { x: 58, size: 62, dur: 18, delay: -2, opacity: 0.042, pink: false, restY: 84 },
  { x: 63, size: 88, dur: 21, delay: -15, opacity: 0.036, pink: true, restY: 30 },
  { x: 69, size: 46, dur: 14, delay: -8, opacity: 0.046, pink: false, restY: 58 },
  { x: 74, size: 128, dur: 26, delay: -19, opacity: 0.028, pink: false, restY: 12 },
  { x: 80, size: 70, dur: 19, delay: -4, opacity: 0.038, pink: false, restY: 74 },
  { x: 85, size: 108, dur: 24, delay: -13, opacity: 0.032, pink: true, restY: 46 },
  { x: 90, size: 58, dur: 16, delay: -10, opacity: 0.042, pink: false, restY: 26 },
  { x: 95, size: 144, dur: 29, delay: -22, opacity: 0.026, pink: false, restY: 66 },
  { x: 8, size: 82, dur: 20, delay: -16, opacity: 0.035, pink: true, restY: 44 },
  { x: 32, size: 42, dur: 13, delay: -7, opacity: 0.045, pink: false, restY: 88 },
  { x: 55, size: 118, dur: 25, delay: -20, opacity: 0.03, pink: false, restY: 16 },
  { x: 77, size: 52, dur: 15, delay: -1, opacity: 0.044, pink: false, restY: 54 },
  { x: 92, size: 86, dur: 21, delay: -18, opacity: 0.036, pink: false, restY: 34 },
] as const

const PAGES: Record<FlatRouteId, ComponentType> = {
  home: HomePage,
  more: MorePage,
  packs: lazy(pageLoaders.packs),
  supply: lazy(pageLoaders.supply),
  album: lazy(pageLoaders.album),
  deck: lazy(pageLoaders.deck),
  codex: lazy(pageLoaders.codex),
  backpack: lazy(pageLoaders.backpack),
  quests: lazy(pageLoaders.quests),
  achievements: lazy(pageLoaders.achievements),
  shop: lazy(pageLoaders.shop),
  market: lazy(pageLoaders.market),
  expedition: lazy(pageLoaders.expedition),
}

function prefetchPages() {
  const run = () => {
    for (const load of Object.values(pageLoaders)) void load().catch(() => undefined)
  }
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 5000 })
  else globalThis.setTimeout(run, 2000)
}
const PAGE_ITEMS = RAIL_GROUPS.flat()

/** 进度多久取不回来就给「重试」 */
const SLOW_MS = 8000

/**
 * 扁平界面的入口。只给走完新手引导的玩家用：
 * 没登录、没领新手礼包、引导没走完的，都送回拟物桌面（登录、礼包和引导都在那边）；
 * 唯一的例外是没登录的人访问 `/`：给他欢迎页。
 */
export function FlatApp() {
  const { user, userReady, userError, packState, packError, setPackState, refreshUser, refreshPacks, logout } = useDeskSession()
  const userId = user?.id ?? null
  const activeUserId = useRef<string | null>(null)
  useLayoutEffect(() => {
    activeUserId.current = userId
    return () => { activeUserId.current = null }
  }, [userId])
  const setPacks = useCallback((counts: Record<string, number>) => {
    if (userId && activeUserId.current === userId) setPackState({ userId, data: counts })
  }, [userId, setPackState])
  const reloadPacks = useCallback(() => {
    if (userId && activeUserId.current === userId) refreshPacks()
  }, [userId, refreshPacks])
  const progress = useTutorialProgress(userId)
  // 进度是本机缓存还是服务端给的，决定了要不要把人送回桌面，所以必须等到服务端那份
  const synced = useProgressSynced(userId)

  // 序章要在远征里打：教程停在这两步时，只放行远征这一页，其余页面仍送回桌面
  const prologueExpedition =
    (progress.tutorialStep === "expedition-entry" || progress.tutorialStep === "prologue") &&
    matchFlatRoute(window.location.pathname) === "expedition"
  const tutorialOk = progress.tutorialDone || prologueExpedition

  // 没登录的人访问 `/` 看欢迎页；访问其余扁平页面仍送回桌面（登录邀请在那边）
  const guest = user === null && userReady && userError === null
  const welcome = guest && matchFlatRoute(window.location.pathname) === "home"
  const leave = user === null
    ? guest && !welcome
    : !user.onboarded || (synced && !tutorialOk)
  useEffect(() => {
    if (leave) window.location.replace("/home")
  }, [leave])

  const loggedIn = user !== null
  useEffect(() => {
    if (loggedIn) prefetchPages()
  }, [loggedIn])

  // 断网时进度会一直等不到，等久了给个出口
  const waiting = user !== null && user.onboarded && !synced
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!waiting || slow) return
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [waiting, slow])

  if (user !== null && user.onboarded && synced && tutorialOk) {
    return (
      <FlatShell
        key={user.id}
        user={user}
        progress={progress}
        packs={packState?.userId === user.id ? packState.data : null}
        packError={packError}
        refreshUser={refreshUser}
        refreshPacks={reloadPacks}
        setPacks={setPacks}
        logout={logout}
      />
    )
  }
  if (welcome) return <WelcomePage />
  return (
    <>
      <PageLoading />
      {((user === null && userError) || (waiting && slow)) && (
        <div className="flat-gate" role="status">
          <span>{user === null ? userError : "进度一直没取回来，可能是网络不通。"}</span>
          <button
            type="button"
            className="bk-btn bk-btn--sm"
            onClick={() => {
              if (user === null) refreshUser()
              else {
                setSlow(false)
                void refreshProgress(userId)
              }
            }}
          >
            重试
          </button>
          <a className="bk-btn bk-btn--sm bk-btn--ghost" href="/home">
            回拟物桌面
          </a>
        </div>
      )}
    </>
  )
}

interface Toast {
  id: number
  text: string
  error: boolean
}

type ShellProps = Pick<
  FlatContextValue,
  "user" | "progress" | "packs" | "packError" | "refreshUser" | "refreshPacks" | "setPacks" | "logout"
>

/** 外壳本体：侧栏（窄屏是底部标签）、顶栏、主区和提示条，并把共用的数据交给页面 */
function FlatShell({ user, progress, packs, packError, refreshUser, refreshPacks, setPacks, logout }: ShellProps) {
  const route = useRoute()

  const [initialEnter, setInitialEnter] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setInitialEnter(false), 2400)
    return () => window.clearTimeout(timer)
  }, [])

  const [renderedRoute, setRenderedRoute] = useState(route)
  const [routePhase, setRoutePhase] = useState<"idle" | "exiting" | "entering">("idle")
  const renderedRouteRef = useRef(renderedRoute)
  useEffect(() => {
    renderedRouteRef.current = renderedRoute
  }, [renderedRoute])

  useEffect(() => {
    if (route === renderedRouteRef.current) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      const immediate = window.setTimeout(() => {
        setRenderedRoute(route)
        setRoutePhase("idle")
      }, 0)
      return () => window.clearTimeout(immediate)
    }

    const exitMs = renderedRouteRef.current === "home" ? 480 : 200
    const startExit = window.setTimeout(() => setRoutePhase("exiting"), 0)
    const swapTimer = window.setTimeout(() => {
      setRenderedRoute(route)
      setRoutePhase("entering")
    }, exitMs)

    return () => {
      window.clearTimeout(startExit)
      window.clearTimeout(swapTimer)
    }
  }, [route])

  useEffect(() => {
    if (routePhase !== "entering") return
    const idleTimer = window.setTimeout(() => {
      setRoutePhase("idle")
    }, 220)
    return () => window.clearTimeout(idleTimer)
  }, [routePhase])

  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    },
    [],
  )
  /** kind 不传：只显示不出声。错误多停一会儿；字多的（一长串奖励）按字数多停一会儿 */
  const notify = useCallback<Notify>((text, kind) => {
    setToast((last) => ({ id: (last?.id ?? 0) + 1, text, error: kind === "error" }))
    if (kind) playSfx(kind === "error" ? "error" : kind === "success" ? "success" : "tick")
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    const stay = kind === "error" ? 4000 : Math.min(6000, Math.max(1800, 900 + text.length * 80))
    toastTimer.current = window.setTimeout(() => setToast(null), stay)
  }, [])

  const value = useMemo<FlatContextValue>(
    () => ({ user, progress, packs, packError, notify, refreshUser, refreshPacks, setPacks, logout }),
    [user, progress, packs, packError, notify, refreshUser, refreshPacks, setPacks, logout],
  )

  const Page = PAGES[renderedRoute]
  const item = PAGE_ITEMS.find((entry) => entry.route === renderedRoute)
  // 任务页自己管理锁定状态；新页面直接访问也要遵守导航上的同一套条件。
  const lock = item?.feature && renderedRoute !== "quests" ? featureLockHint(item.feature, progress) : null
  const isHome = renderedRoute === "home" && !lock
  return (
    <FlatContext.Provider value={value}>
      <div
        className={`flat-app flat-app--arcade ${isHome ? "is-home" : ""} ${initialEnter ? "is-initial-enter" : ""}`}
        data-route-phase={routePhase}
      >
        <div className="arcade-lobby__bg-tris" aria-hidden>
          {BG_TRIANGLES.map((tri, idx) => (
            <svg
              key={idx}
              className={`arcade-bg-tri${tri.pink ? " is-pink" : ""}`}
              viewBox="0 0 100 100"
              fill="none"
              style={
                {
                  "--tri-x": `${tri.x}%`,
                  "--tri-size": `${tri.size}px`,
                  "--tri-dur": `${tri.dur}s`,
                  "--tri-delay": `${tri.delay}s`,
                  "--tri-rest-y": `${tri.restY}vh`,
                } as CSSProperties
              }
            >
              <polygon points="50,6 96,90 4,90" fill="currentColor" fillOpacity={tri.opacity} />
            </svg>
          ))}
        </div>
        <div className="arcade-lobby__vignette" aria-hidden />

        <a
          className="fl-skip"
          href="#flat-main"
          data-sfx="none"
          onClick={(event) => {
            event.preventDefault()
            document.getElementById("flat-main")?.focus()
          }}
        >
          跳到主内容
        </a>
        <Topbar activeRoute={renderedRoute} routePhase={routePhase} />
        {/* key：换页时主区重新挂载，滚动回到顶上 */}
        <main className="flat-main" id="flat-main" tabIndex={-1} key={renderedRoute}>
          {lock ? (
            <div className="fl-page">
              <h1 className="fl-page__title">{item?.label}</h1>
              {(renderedRoute === "album" || renderedRoute === "deck" || renderedRoute === "codex") && <CardPageTabs />}
              <div className="fl-lock">{lock}</div>
            </div>
          ) : (
            <Suspense fallback={<PageLoading />}>
              <Page />
            </Suspense>
          )}
        </main>
        <BottomDock />
        {toast && (
          <div
            // key：连着两条提示时，第二条重新走一遍进场动画
            key={toast.id}
            className={`flat-toast ${toast.error ? "is-error" : ""}`}
            role={toast.error ? "alert" : "status"}
            aria-live={toast.error ? "assertive" : "polite"}
          >
            {toast.text}
          </div>
        )}
      </div>
    </FlatContext.Provider>
  )
}
