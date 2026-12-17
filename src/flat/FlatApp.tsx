import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from "react"
import { LuHouse, LuLock } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { PageLoading } from "@/components/PageLoading"
import { useDeskSession } from "@/desk/session/useDeskSession"
import { useT } from "@/i18n/messages"
import {
  TRIANGLE_AMBIENT,
  TRIANGLE_OPACITY,
  TRIANGLE_SIZE,
  usePercent,
  useTriangleCount,
} from "@/quality"
import {
  refreshProgress,
  useProgressSynced,
  useTutorialProgress,
} from "@/tutorial/store"
import { useUnlockToasts } from "@/tutorial/unlock-toast"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import { CardPageTabs } from "./cards/CardPages"
import { RAIL_GROUPS } from "./nav-items"
import { FlatContext, type FlatContextValue, type Notify } from "./context"
import { Link } from "./Link"
import { BottomDock, ChatLauncher, TabBar } from "./Nav"
import { HomePage } from "./pages/HomePage"
import { FlatOnboard } from "./onboarding/FlatOnboard"
import { MorePage } from "./pages/MorePage"
import {
  FLAT_ROUTES,
  matchCardUuid,
  matchFlatRoute,
  useRoute,
  useRoutePath,
  navigate,
  type FlatRouteId,
} from "./router"
import { FEATURE_ROUTE } from "./tutorial/flat-script"
import { FlatPageHint } from "./tutorial/FlatPageHint"
import { FlatTutorialGuide } from "./tutorial/FlatTutorialGuide"
import { useAmbientColor } from "./ui/ambient"
import { LobbyBackdrop } from "./ui/LobbyBackdrop"
import { pickTriangles } from "./ui/bgTriangles"
import { clearWorkbenchTint, WorkbenchAmbient } from "./ui/WorkbenchAmbient"
import { isWorkbenchRoute, WB_EXIT_MS } from "./ui/workbenchThemes"
import { Topbar } from "./Topbar"
import { WelcomePage } from "./welcome/WelcomePage"

// 控件样式是 bk-*（ui/book.css），亮色主题覆盖在 ui/light.css；desk-surface.css 仅由拟物桌面懒加载
import "@/ui/book.css"
import "@/ui/light.css"
import "./flat.css"
import "./theme.css"
import "./pages/arcade-lobby.css"
// 扁平子页共用的街机底座（--arc-* 令牌挂在根上 + 面板、按钮、切换舱等零件），排在大厅样式之后
import "./arcade-ui.css"
// 手机固定底栏（照导航球的样子），排在大厅样式之后
import "./tab-bar.css"
// 七个子页（商店 / 市场 / 背包 / 补给 / 任务 / 成就 / 更多）的「远征工作台」底座，全是 opt-in 的 .wb-* 新类
import "./ui/workbench.css"

// 页面按路由拆成单独的 chunk：进首页不用下载远征、市集等页面的代码；切页时利用退场动画预取目标页面
const pageLoaders = {
  packs: () =>
    import("./packs/PacksPage").then((m) => ({ default: m.PacksPage })),
  supply: () =>
    import("./supply/SupplyPage").then((m) => ({ default: m.SupplyPage })),
  album: () =>
    import("./cards/AlbumPage").then((m) => ({ default: m.AlbumPage })),
  cardInspect: () =>
    import("./cards/CardInspectPage").then((m) => ({
      default: m.CardInspectPage,
    })),
  deck: () => import("./cards/DeckPage").then((m) => ({ default: m.DeckPage })),
  codex: () =>
    import("./cards/CodexPage").then((m) => ({ default: m.CodexPage })),
  backpack: () =>
    import("./packs/BackpackPage").then((m) => ({ default: m.BackpackPage })),
  quests: () =>
    import("./quests/QuestsPage").then((m) => ({ default: m.QuestsPage })),
  achievements: () =>
    import("./quests/AchievementsPage").then((m) => ({
      default: m.AchievementsPage,
    })),
  shop: () => import("./shop/ShopPage").then((m) => ({ default: m.ShopPage })),
  market: () =>
    import("./market/MarketPage").then((m) => ({ default: m.MarketPage })),
  chat: () => import("./chat/ChatPage").then((m) => ({ default: m.ChatPage })),
  expedition: () =>
    import("./expedition/ExpeditionPage").then((m) => ({
      default: m.ExpeditionPage,
    })),
  account: () =>
    import("./account/AccountPage").then((m) => ({ default: m.AccountPage })),
}

const LOBBY_BG_ROUTES = new Set<FlatRouteId>([
  "home",
  "backpack",
  "album",
  "deck",
  "codex",
  "supply",
  "quests",
  "achievements",
  "market",
  "shop",
  "chat",
  "account",
])

/** 个数越多，三角形整体越大：16 个起放大到 1.7 倍，28 个起放大到 2.6 倍，50 个时能大面积盖住背景 */
function triangleScale(count: number) {
  return count >= 28 ? 2.6 : count >= 16 ? 1.7 : 1
}

/** 把 percent% 的位置均匀地标成氛围色，而不是挤在前面 */
function isAmbientSlot(idx: number, percent: number) {
  return (
    Math.floor(((idx + 1) * percent) / 100) > Math.floor((idx * percent) / 100)
  )
}

const ChatPage = lazy(pageLoaders.chat)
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
  chat: ChatPage,
  expedition: lazy(pageLoaders.expedition),
  account: lazy(pageLoaders.account),
}

const CardInspectPage = lazy(pageLoaders.cardInspect)
const PAGE_ITEMS = RAIL_GROUPS.flat()

/** 进度多久取不回来就给「重试」 */
const SLOW_MS = 8000

/**
 * 扁平界面的入口。不分设备，所有登录玩家都在这里玩：
 * 没领新手礼包的先看领取页（FlatOnboard），领完进外壳，引导没走完的外壳里挂一张精简引导卡。
 * 没登录的人只能看 `/` 欢迎页和公开卡牌档案，其余页面送回拟物桌面（登录邀请在那边）。
 */
export function FlatApp() {
  const {
    user,
    userReady,
    userError,
    packState,
    packError,
    setPackState,
    refreshUser,
    refreshPacks,
    logout,
  } = useDeskSession()
  const userId = user?.id ?? null
  const activeUserId = useRef<string | null>(null)
  useLayoutEffect(() => {
    activeUserId.current = userId
    return () => {
      activeUserId.current = null
    }
  }, [userId])
  const setPacks = useCallback(
    (counts: Record<string, number>) => {
      if (userId && activeUserId.current === userId)
        setPackState({ userId, data: counts })
    },
    [userId, setPackState]
  )
  const reloadPacks = useCallback(() => {
    if (userId && activeUserId.current === userId) refreshPacks()
  }, [userId, refreshPacks])
  const progress = useTutorialProgress(userId)
  // 引导走到哪一步要以服务端为准，等拿到那份再进外壳
  const synced = useProgressSynced(userId)

  // 没登录的人访问 `/` 看欢迎页，访问 `/cards/:uuid` 看公开卡牌档案；其余扁平页面送回桌面（登录邀请在那边）
  const routePath = useRoutePath()
  const publicCardUuid = matchCardUuid(routePath)
  const guest = user === null && userReady && userError === null
  const welcome = guest && matchFlatRoute(routePath) === "home"
  const allowPublicCard =
    Boolean(publicCardUuid) && (guest || (user !== null && !user.onboarded))
  const leave = guest && !welcome && !allowPublicCard
  useEffect(() => {
    if (leave) window.location.replace("/home")
  }, [leave])

  // 断网时进度会一直等不到，等久了给个出口
  const waiting = user !== null && user.onboarded && !synced
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!waiting || slow) return
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(timer)
  }, [waiting, slow])

  if (user !== null && user.onboarded && synced) {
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
  if (allowPublicCard) {
    return (
      <Suspense fallback={<PageLoading />}>
        <CardInspectPage guest />
      </Suspense>
    )
  }
  if (user !== null && !user.onboarded) {
    return (
      <FlatOnboard
        username={user.username}
        refreshError={userError}
        onDone={() => {
          refreshUser()
          refreshPacks()
        }}
      />
    )
  }
  return (
    <>
      <PageLoading />
      {((user === null && userError) || (waiting && slow)) && (
        <div className="flat-gate" role="status">
          <span>
            {user === null ? userError : "进度一直没取回来，可能是网络不通。"}
          </span>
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
          <a className="bk-btn bk-btn--sm bk-btn--ghost fl-desk-link" href="/home">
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
  | "user"
  | "progress"
  | "packs"
  | "packError"
  | "refreshUser"
  | "refreshPacks"
  | "setPacks"
  | "logout"
>

/** 外壳本体：侧栏（窄屏是底部标签）、顶栏、主区和提示条，并把共用的数据交给页面 */
function FlatShell({
  user,
  progress,
  packs,
  packError,
  refreshUser,
  refreshPacks,
  setPacks,
  logout,
}: ShellProps) {
  const route = useRoute()
  const routePath = useRoutePath()
  const inspectUuid = matchCardUuid(routePath)
  // 毕业、绑上 osu! 之后弹「功能解锁」，点一下去对应页面
  useUnlockToasts(user.id, {
    onOpen: (feature) =>
      navigate(FLAT_ROUTES[FEATURE_ROUTE[feature] ?? "home"]),
  })
  const triangleCount = useTriangleCount()
  const sizePercent = usePercent(TRIANGLE_SIZE)
  const opacityPercent = usePercent(TRIANGLE_OPACITY)
  const ambientPercent = usePercent(TRIANGLE_AMBIENT)
  useAmbientColor()

  const [initialEnter, setInitialEnter] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setInitialEnter(false), 2400)
    return () => window.clearTimeout(timer)
  }, [])

  const [renderedRoute, setRenderedRoute] = useState(route)
  const [routePhase, setRoutePhase] = useState<"idle" | "exiting" | "entering">(
    "idle"
  )
  const [persistLobbyBg, setPersistLobbyBg] = useState(false)
  const [packRetract, setPackRetract] = useState(false)
  const renderedRouteRef = useRef(renderedRoute)
  useEffect(() => {
    renderedRouteRef.current = renderedRoute
  }, [renderedRoute])

  useEffect(() => {
    if (route === renderedRouteRef.current) {
      // 退场途中又点回了当前页（A→B→A 落在退场窗口内）：上一轮的换页计时已被清掉，
      // 这里撤销退场让原页重新进场，否则会一直停在 exiting、各区透明
      const back = window.setTimeout(
        () =>
          setRoutePhase((phase) => (phase === "exiting" ? "entering" : phase)),
        0
      )
      return () => window.clearTimeout(back)
    }
    // 路由刚变就并行预加载目标懒 chunk（退场窗口 320ms 刚好用来下载），切页时再包一层 startTransition，
    // 即使极慢网络下 chunk 还没到，React 也会留住旧页与共享头舱，不触发 Suspense 闪白
    const loader =
      route in pageLoaders
        ? pageLoaders[route as keyof typeof pageLoaders]
        : null
    if (loader) void loader().catch(() => undefined)

    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    if (reduced) {
      const immediate = window.setTimeout(() => {
        startTransition(() => {
          setPersistLobbyBg(false)
          setRenderedRoute(route)
          setRoutePhase("idle")
          setInitialEnter(false)
        })
      }, 0)
      return () => window.clearTimeout(immediate)
    }

    const from = renderedRouteRef.current
    const bothLobbyBg = LOBBY_BG_ROUTES.has(from) && LOBBY_BG_ROUTES.has(route)
    const hasPackRetract =
      from === "packs" &&
      !!document.querySelector(
        '.fl-gacha[data-tilted="true"], .fl-deal[data-shown="true"]'
      )
    // 工作台页走自己的逐区退场时长；查不到再落回原来的分段（首页、远征的过场与这里的时长强耦合）
    const exitMs = isWorkbenchRoute(from)
      ? WB_EXIT_MS
      : from === "home"
        ? 480
        : from === "expedition"
          ? document.querySelector(".xp-prep")
            ? 640
            : 340
          : from === "packs"
            ? document.querySelector(".fl-gacha")
              ? hasPackRetract
                ? 1100
                : 720
              : 200
            : from === "backpack"
              ? document.querySelector(".bp-layout")
                ? 600
                : 200
              : 200
    const startExit = window.setTimeout(() => {
      setPersistLobbyBg(bothLobbyBg)
      setPackRetract(hasPackRetract)
      setRoutePhase("exiting")
    }, 0)
    const swapTimer = window.setTimeout(() => {
      setPackRetract(false)
      startTransition(() => {
        setRenderedRoute(route)
        setRoutePhase("entering")
        // 第一次站内换页就摘掉首访标记：新页不再叠 760ms 的「等顶栏进完」延迟
        setInitialEnter(false)
      })
    }, exitMs)

    return () => {
      window.clearTimeout(startExit)
      window.clearTimeout(swapTimer)
    }
  }, [route])

  // 换页后清掉上一页留下的光晕临时染色（新页自己刚设上的保留：子页面的 effect 比这里先跑）
  useEffect(() => {
    clearWorkbenchTint(renderedRoute)
  }, [renderedRoute])

  useEffect(() => {
    if (routePhase !== "entering") return
    const idleTimer = window.setTimeout(() => {
      setRoutePhase("idle")
      setPersistLobbyBg(false)
    }, 220)
    return () => window.clearTimeout(idleTimer)
  }, [routePhase])

  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    },
    []
  )
  /** kind 不传：只显示不出声。错误多停一会儿；字多的（一长串奖励）按字数多停一会儿 */
  const notify = useCallback<Notify>((text, kind) => {
    setToast((last) => ({
      id: (last?.id ?? 0) + 1,
      text,
      error: kind === "error",
    }))
    if (kind)
      playSfx(
        kind === "error" ? "error" : kind === "success" ? "success" : "tick"
      )
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    const stay =
      kind === "error"
        ? 4000
        : Math.min(6000, Math.max(1800, 900 + text.length * 80))
    toastTimer.current = window.setTimeout(() => setToast(null), stay)
  }, [])

  const [chatMode, setChatMode] = useState<"closed" | "open" | "mini">("closed")
  const [floating, setFloating] = useState<Awaited<ReturnType<typeof pageLoaders.chat>> | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const toggleChat = useCallback(() => {
    setChatMode(mode => mode === "open" ? "mini" : "open")
  }, [])
  useEffect(() => {
    if (chatMode !== "open" || floating || loadFailed) return
    let cancelled = false
    pageLoaders.chat().then(mod => {
      if (!cancelled) setFloating(mod)
    }, () => {
      if (!cancelled) setLoadFailed(true)
    })
    return () => { cancelled = true }
  }, [chatMode, floating, loadFailed])
  const wasOpen = useRef(false)
  useLayoutEffect(() => {
    if (wasOpen.current && chatMode !== "open") {
      const ball = document.querySelector<HTMLButtonElement>(".chat-launch")
      const target = ball?.offsetWidth ? ball : document.querySelector<HTMLButtonElement>(".arc-dock__orb")
      target?.focus({preventScroll: true})
    }
    wasOpen.current = chatMode === "open"
  }, [chatMode])
  const [chatMemory] = useState<FlatContextValue["chatMemory"]>(() => ({
    rememberBall(x) { this.ballX = x },
    expanded: false,
    setExpanded(value) { this.expanded = value },
    location: { room: "general", tab: "messages", thread: true },
    remember(location) { this.location = location },
    settled: new EventTarget(),
    drafts: new Map(),
    recalledDrafts: new Map(),
    anchors: new Map(),
    sending: new Set(),
  }))
  const value = useMemo<FlatContextValue>(
    () => ({
      toggleChat,
      chatMemory,
      user,
      progress,
      packs,
      packError,
      notify,
      refreshUser,
      refreshPacks,
      setPacks,
      routePhase,
      logout,
    }),
    [
      toggleChat,
      chatMemory,
      user,
      progress,
      packs,
      packError,
      notify,
      refreshUser,
      refreshPacks,
      setPacks,
      routePhase,
      logout,
    ]
  )

  const Page = PAGES[renderedRoute]
  const t = useT()
  const item = PAGE_ITEMS.find((entry) => entry.route === renderedRoute)
  // 任务页自己管理锁定状态；新页面直接访问也要遵守导航上的同一套条件。
  const lock =
    item?.feature && renderedRoute !== "quests"
      ? featureLockHint(item.feature, progress)
      : null
  const lockTag =
    lock && item?.feature ? featureLockTag(item.feature, progress) : null
  const isHome = renderedRoute === "home" && !lock
  const isExpedition = renderedRoute === "expedition" && !lock
  const isPacks = renderedRoute === "packs" && !lock
  const isBackpack = renderedRoute === "backpack" && !lock
  const isWorkbench = isWorkbenchRoute(renderedRoute) && !lock
  const hasLobbyBg = !lock && LOBBY_BG_ROUTES.has(renderedRoute)
  const questsLocked = featureLockHint("quests", progress) !== null
  return (
    <FlatContext.Provider value={value}>
      <div
        className={`flat-app flat-app--arcade ${isHome ? "is-home" : ""} ${isExpedition ? "is-expedition" : ""} ${isPacks ? "is-packs" : ""} ${isBackpack ? "is-backpack" : ""} ${isWorkbench ? "is-workbench" : ""} ${initialEnter ? "is-initial-enter" : ""}`}
        data-route-phase={routePhase}
        data-route-to={routePhase === "exiting" ? route : undefined}
        data-pack-retract={packRetract ? "" : undefined}
        data-lobby-bg-persist={persistLobbyBg ? "" : undefined}
      >
        {hasLobbyBg && (
          <LobbyBackdrop userId={user.id} questsLocked={questsLocked} />
        )}
        <div
          className="arcade-lobby__bg-tris"
          style={
            {
              "--tri-scale": (triangleScale(triangleCount) * sizePercent) / 100,
            } as CSSProperties
          }
          aria-hidden
        >
          {pickTriangles(triangleCount).map((tri, idx) => (
            <svg
              key={tri.id}
              className={[
                "arcade-bg-tri",
                tri.pink && "is-pink",
                isAmbientSlot(idx, ambientPercent) && "is-ambient",
              ]
                .filter(Boolean)
                .join(" ")}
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
              <polygon
                points="50,6 96,90 4,90"
                fill="currentColor"
                fillOpacity={Math.min(
                  0.9,
                  (tri.opacity * opacityPercent) / 100
                )}
              />
            </svg>
          ))}
        </div>
        <div className="arcade-lobby__vignette" aria-hidden />
        <WorkbenchAmbient
          route={route}
          renderedRoute={renderedRoute}
          routePhase={routePhase}
          locked={!!lock}
        />

        <a
          className="fl-skip"
          href="#flat-main"
          data-sfx="none"
          onClick={(event) => {
            event.preventDefault()
            document.getElementById("flat-main")?.focus()
          }}
        >
          {t("shell.skip")}
        </a>
        <Topbar activeRoute={renderedRoute} routePhase={routePhase} />
        {/* key：换页时主区重新挂载，滚动回到顶上 */}
        <main
          className="flat-main"
          id="flat-main"
          tabIndex={-1}
          key={renderedRoute === "album" ? `album:${inspectUuid ?? ""}` : renderedRoute}
        >
          {lock ? (
            // 页名已经在顶栏的斜杠面包屑里，这里不再放大标题，只留地标名给读屏
            <section className="arc-page" aria-label={item && t(item.labelKey)}>
              {(renderedRoute === "album" ||
                renderedRoute === "deck" ||
                renderedRoute === "codex") && <CardPageTabs />}
              <div className="arc-lock" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuLock />
                </span>
                <p className="arc-empty__title">{item && t(item.labelKey)}</p>
                {lockTag && (
                  <span className="arc-pill arc-pill--purple">{lockTag}</span>
                )}
                <p className="arc-empty__text">{lock}</p>
                <div className="arc-empty__actions">
                  <Link
                    to={FLAT_ROUTES.home}
                    className="arc-btn"
                    data-sfx="tab"
                  >
                    <LuHouse aria-hidden />
                    {t("nav.home")}
                  </Link>
                </div>
              </div>
            </section>
          ) : (
            <Suspense fallback={<PageLoading />}>
              {renderedRoute === "album" && inspectUuid ? (
                <CardInspectPage />
              ) : (
                <Page />
              )}
            </Suspense>
          )}
        </main>
        {/* 电脑用导航球、手机用固定底栏，两套都挂着，按 899px 断点由样式二选一 */}
        <BottomDock />
        <TabBar />
        {/* key 带 hint: 前缀：卡册页主区 key 是 album:<uuid>，不加前缀两者会撞 */}
        {!lock && (
          <FlatPageHint
            key={`hint:${renderedRoute}:${inspectUuid ?? ""}`}
            route={renderedRoute}
            inspecting={renderedRoute === "album" && !!inspectUuid}
          />
        )}
        {!progress.tutorialDone && (
          <FlatTutorialGuide renderedRoute={renderedRoute} />
        )}
        {toast && (
          <div
            // key：连着两条提示时，第二条重新走一遍进场动画；加前缀免得和同级的主区、提示条撞 key
            key={`toast:${toast.id}`}
            className={`flat-toast ${toast.error ? "is-error" : ""}`}
            role={toast.error ? "alert" : "status"}
            aria-live={toast.error ? "assertive" : "polite"}
          >
            {toast.text}
          </div>
        )}
      </div>
      {renderedRoute !== "chat" && (
        chatMode !== "closed" && floating ? <floating.default minimized={chatMode === "mini"} onClose={() => {
            chatMemory.setExpanded(false)
            setChatMode("closed")
          }} /> : chatMode === "open" ? ( <div className="chat-wait" role="status">
            {loadFailed ? <button onClick={() => setLoadFailed(false)}>聊天加载失败，点击重试</button> : "正在打开聊天…"}
            <button onClick={toggleChat}>取消</button>
          </div>
        ) : (
          <ChatLauncher minimized={chatMode === "mini"} />
        )
      )}
    </FlatContext.Provider>
  )
}
