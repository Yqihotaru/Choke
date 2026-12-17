import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import { playSfx } from "@/audio/sfx"
import { useTheme } from "@/components/theme-provider"
import { useT } from "@/i18n/messages"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import { useOrbDrag } from "./ui/useOrbDrag"
import { useFlat } from "./context"
import { Link } from "./Link"
import { NAV_ICONS } from "./nav-icons"
// 导航表的文件名不能只和这个文件差大小写：Windows 和 macOS 的文件系统不分大小写，"./Nav" 会解析到它头上
import {
  MORE_ITEMS,
  RAIL_FOOT,
  RAIL_GROUPS,
  TAB_HERO,
  TABS,
  hrefOf,
  type NavItem,
} from "./nav-items"
import { useIncomingTrades } from "./market/trade-store"
import { useChatBadge } from "./chat/unread-store"
import { useQuests } from "./quests/store"
import { useSupply } from "./supply/store"
import { useRoute, type FlatRouteId } from "./router"
import { flatTutorialRoute } from "./tutorial/flat-script"

export interface Badge {
  text: string
  /** 绿色：有东西可以领。其余是中性的数量 */
  good?: boolean
  /** 红色：有人在等你处理（收到的私下交易请求） */
  alert?: boolean
}

/** 入口上的角标，按导航项的 id 给 */
export function useBadges(): Partial<Record<string, Badge>> {
  const t = useT()
  const { packs } = useFlat()
  const quests = useQuests().data
  const supply = useSupply().data
  const incomingTrades = useIncomingTrades()
  const chat = useChatBadge()
  const packTotal = packs
    ? Object.values(packs).reduce((sum, count) => sum + count, 0)
    : 0
  return {
    packs:
      packTotal > 0
        ? { text: packTotal > 999 ? "999+" : String(packTotal) }
        : undefined,
    supply: supply?.canClaim
      ? {
          text: supply.boxes.some((b) => !b.locked && b.full)
            ? t("nav.badge.full")
            : t("nav.badge.ready"),
          good: true,
        }
      : undefined,
    achievements:
      quests && quests.claimable > 0
        ? { text: String(quests.claimable), good: true }
        : undefined,
    market:
      incomingTrades > 0
        ? {
            text: incomingTrades > 99 ? "99+" : String(incomingTrades),
            alert: true,
          }
        : undefined,
    chat:
      chat.unread > 0
        ? {
            text: chat.unread > 99 ? "99+" : String(chat.unread),
            alert: chat.urgent,
          }
        : undefined,
  }
}

/**
 * 一个入口，侧栏、底部标签、「更多」页共用。三种去法：
 * 壳内换页、整页跳到还没搬过来的旧页面、或者功能没解锁（点了只弹提示）。
 */
export function NavEntry({
  item,
  className,
  current,
  children,
}: {
  item: NavItem
  className: string
  /** 不传就按地址判断是不是当前页；底部的「更多」要把标签上没有的页面也算作自己的 */
  current?: boolean
  children: ReactNode
}) {
  const { progress, notify, toggleChat } = useFlat()
  const route = useRoute()
  const lock = item.feature ? featureLockHint(item.feature, progress) : null
  if (lock) {
    return (
      <button
        type="button"
        className={className}
        data-locked
        data-sfx="none"
        title={lock}
        onClick={(event) => {
          playSfx("deny")
          notify(lock)
          // 抖一下：先摘掉再挂上，连点也能每次重放
          const el = event.currentTarget
          el.removeAttribute("data-shake")
          void el.offsetWidth
          el.setAttribute("data-shake", "")
        }}
        onAnimationEnd={(event) =>
          event.currentTarget.removeAttribute("data-shake")
        }
      >
        {children}
      </button>
    )
  }
  if (item.route === "chat" && route !== "chat") {
    return (
      <button type="button" className={className} data-sfx="tab" onClick={toggleChat}>
        {children}
      </button>
    )
  }
  if (item.route) {
    // 新手引导这一步要去的页面：入口上亮一圈，到了就灭
    const beacon = flatTutorialRoute(progress)
    return (
      <Link
        to={hrefOf(item)}
        className={className}
        aria-current={(current ?? item.route === route) ? "page" : undefined}
        data-sfx="tab"
        data-flat-tutorial={
          beacon === item.route && route !== beacon ? "" : undefined
        }
      >
        {children}
      </Link>
    )
  }
  return (
    <a href={hrefOf(item)} className={className}>
      {children}
    </a>
  )
}

/**
 * 卡册、展示与预设队、图鉴三页共用导航上的「卡册」一项。
 * 背包有自己的入口，开包和背包各亮各的，按地址判断即可
 */
const inCardPages = (route: FlatRouteId) =>
  route === "album" || route === "deck" || route === "codex"

function RailEntry({
  item,
  badge,
  hint,
  current,
}: {
  item: NavItem
  badge?: Badge
  hint?: boolean
  current?: boolean
}) {
  const { progress } = useFlat()
  const t = useT()
  // 锁着的入口不显示数量，改写还差什么
  const lockTag = item.feature ? featureLockTag(item.feature, progress) : null
  const Icon = NAV_ICONS[item.id]
  return (
    <NavEntry item={item} className="fl-nav" current={current}>
      {Icon && <Icon className="fl-nav__icon" aria-hidden />}
      <span className="fl-nav__text">
        {t(item.labelKey)}
        {hint && <small>{t(item.hintKey)}</small>}
      </span>
      {lockTag ? (
        <span className="fl-nav__badge">{lockTag}</span>
      ) : (
        badge && (
          // key：数字一变重新挂载，鼓一下
          <span
            key={badge.text}
            className={[
              "fl-nav__badge",
              badge.good && "fl-nav__badge--good",
              badge.alert && "fl-nav__badge--alert",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {badge.text}
          </span>
        )
      )}
    </NavEntry>
  )
}

/** 宽屏左边的侧栏 */
export function Sidebar({ brand }: { brand: string }) {
  const route = useRoute()
  const badges = useBadges()
  const { user } = useFlat()
  const isAdmin = !!user?.isAdmin
  return (
    <nav className="flat-rail" aria-label="主导航">
      <img className="flat-rail__brand" src={brand} alt="Choke!" />
      {RAIL_GROUPS.map((group, index) => {
        const visible = group.filter((item) => isAdmin || item.id !== "plantation")
        if (visible.length === 0) return null
        return (
          <Fragment key={group[0].id}>
            {index > 0 && <span className="flat-rail__sep" aria-hidden />}
            {visible.map((item) => (
              <RailEntry
                key={item.id}
                item={item}
                badge={badges[item.id]}
                current={item.id === "album" ? inCardPages(route) : undefined}
              />
            ))}
          </Fragment>
        )
      })}
      <div className="flat-rail__foot">
        <RailEntry item={RAIL_FOOT} hint />
      </div>
    </nav>
  )
}

/** 全站底部浮动玻璃 Dock 导航栏：平时收成大号 Choke! 圆球，悬停高亮、点击点亮并向右缓停弹出，离开 5 秒后标志闪一下再收回 */
export function BottomDock() {
  const t = useT()
  const { resolvedTheme } = useTheme()
  const route = useRoute()
  const badges = useBadges()
  const { user, progress } = useFlat()
  const isAdmin = !!user?.isAdmin
  const beacon = flatTutorialRoute(progress)
  const items = RAIL_GROUPS.flat().filter((item) => isAdmin || item.id !== "plantation")
  const [expanded, setExpanded] = useState(false)
  const [closingFlash, setClosingFlash] = useState(false)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dockWidth, setDockWidth] = useState(64)
  const dockRef = useRef<HTMLElement>(null)
  const orbRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const drawerId = useId()
  const timerRef = useRef<number | null>(null)
  const flashTimerRef = useRef<number | null>(null)
  const hoveredRef = useRef(false)
  const focusedRef = useRef(false)
  const closingRef = useRef(false)
  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current)
      flashTimerRef.current = null
    }
  }

  // 收起前焦点若还在抽屉里（抽屉马上 inert），先把焦点交回圆球，免得掉到 body 上
  const collapse = () => {
    if (drawerRef.current?.contains(document.activeElement)) {
      orbRef.current?.focus()
    }
    setExpanded(false)
  }

  const triggerCloseWithFlash = () => {
    if (closingRef.current) return
    closingRef.current = true
    clearTimers()
    setClosingFlash(true)
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null
      closingRef.current = false
      setClosingFlash(false)
      collapse()
    }, 560)
  }

  const scheduleCollapse = () => {
    if (
      closingRef.current ||
      !expanded ||
      hoveredRef.current ||
      focusedRef.current
    )
      return
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      if (!hoveredRef.current && !focusedRef.current) {
        triggerCloseWithFlash()
      }
    }, 5000)
  }

  useEffect(() => () => clearTimers(), [])

  // 空白处点击的监听只随 expanded 挂 / 摘；收回动作每次渲染都换新，经 ref 取最新的，不必重挂监听
  const closeWithFlashRef = useRef(triggerCloseWithFlash)
  useEffect(() => {
    closeWithFlashRef.current = triggerCloseWithFlash
  })

  useEffect(() => {
    const el = dockRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.borderBoxSize?.[0]?.inlineSize ?? el.offsetWidth
      if (w > 0) setDockWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 点击页面空白处时，如果处于展开状态则自动闪光收回
  useEffect(() => {
    if (!expanded) return
    const onPointerDown = (event: PointerEvent) => {
      if (dockRef.current?.contains(event.target as Node | null)) return
      hoveredRef.current = false
      focusedRef.current = false
      closeWithFlashRef.current()
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [expanded])

  const hasAnyGood = Object.values(badges).some(
    (badge) => badge?.good || badge?.alert
  )

  const clampOffset = (nx: number, ny: number) => {
    const rect = dockRef.current?.getBoundingClientRect()
    const w = rect?.width ?? 64
    const h = rect?.height ?? 64
    const maxX = Math.max(0, window.innerWidth / 2 - w / 2 - 12)
    const minY = -Math.max(0, window.innerHeight - 14 - h - 12)
    return {
      x: Math.max(-maxX, Math.min(maxX, Math.round(nx))),
      y: Math.max(minY, Math.min(0, Math.round(ny))),
    }
  }

  const {dragging, handlers} = useOrbDrag(offset, ({x,y}) => setOffset(clampOffset(x,y)), () => {
    closingRef.current = false
    clearTimers()
    setClosingFlash(false)
    setExpanded(prev => !prev)
  })
  const maxSafeX =
    typeof window !== "undefined"
      ? Math.max(0, window.innerWidth / 2 - dockWidth / 2 - 12)
      : 0
  const displayX = Math.max(-maxSafeX, Math.min(maxSafeX, offset.x))

  return (
    <footer
      className="arc-dock-wrap"
      data-dragging={dragging ? "" : undefined}
      style={
        {
          "--dock-x": `${displayX}px`,
          "--dock-y": `${offset.y}px`,
        } as CSSProperties
      }
    >
      <nav
        ref={dockRef}
        className={[
          "arc-dock",
          "arc-glass-capsule",
          expanded ? "is-expanded" : "is-collapsed",
          closingFlash && "is-closing-flash",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label="主导航"
        onKeyDown={(event) => {
          if (!expanded || event.key !== "Escape") return
          event.preventDefault()
          closingRef.current = false
          clearTimers()
          setClosingFlash(false)
          setExpanded(false)
          orbRef.current?.focus()
        }}
        onMouseEnter={() => {
          hoveredRef.current = true
          closingRef.current = false
          clearTimers()
          setClosingFlash(false)
        }}
        onMouseLeave={() => {
          hoveredRef.current = false
          scheduleCollapse()
        }}
        onFocus={() => {
          focusedRef.current = true
          closingRef.current = false
          clearTimers()
          setClosingFlash(false)
        }}
        onBlur={(event) => {
          if (!dockRef.current?.contains(event.relatedTarget as Node | null)) {
            focusedRef.current = false
            scheduleCollapse()
          }
        }}
      >
        <button
          ref={orbRef}
          type="button"
          className="arc-dock__orb"
          aria-expanded={expanded}
          aria-controls={drawerId}
          aria-label={expanded ? "收起导航栏" : "展开导航栏（可拖动位置）"}
          data-sfx="tab"
          // 导航收着时新手引导要去的入口看不见，先让圆球亮起来
          data-flat-tutorial={
            !expanded && beacon && route !== beacon ? "" : undefined
          }
          {...handlers}
        >
          <img
            src={
              resolvedTheme === "light"
                ? "/brand/choke-icon-dark.svg"
                : "/brand/choke-icon.svg"
            }
            alt=""
            draggable={false}
          />
          {!expanded && hasAnyGood && (
            <i className="arc-dock__orb-dot" aria-hidden />
          )}
        </button>

        <div
          ref={drawerRef}
          id={drawerId}
          className="arc-dock__drawer"
          inert={!expanded}
        >
          <div className="arc-dock__items">
            {items.map((item) => {
              const Icon = NAV_ICONS[item.id]
              const badge = badges[item.id]
              const isCurrent =
                item.id === "album" ? inCardPages(route) : undefined
              return (
                <NavEntry
                  key={item.id}
                  item={item}
                  className="arc-dock__item"
                  current={isCurrent}
                >
                  {Icon && <Icon className="arc-dock__icon" aria-hidden />}
                  <span>{t(item.labelKey)}</span>
                  {badge && (
                    <span
                      className={[
                        "arc-dock__badge",
                        badge.good && "arc-dock__badge--good",
                        badge.alert && "arc-dock__badge--alert",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {badge.text}
                    </span>
                  )}
                </NavEntry>
              )
            })}
          </div>
        </div>
      </nav>
    </footer>
  )
}

const BALL_KEY = "choke.chat.ball"
function ballPosition(x: number, y: number, settle: boolean) {
  // 手机上有固定底栏：球最低停在底栏上方，不压住标签
  const tabs = document.querySelector(".flat-tabs")?.getBoundingClientRect()
  const floor = tabs?.height ? tabs.top : innerHeight
  const maxX = Math.max(14, innerWidth - 60), maxY = Math.max(14, floor - 60)
  x = Math.max(14, Math.min(maxX, x))
  y = Math.max(14, Math.min(maxY, y))
  if (settle) {
    if (x < 40) x = 14
    if (x > maxX - 26) x = maxX
    if (y < 40) y = 14
    if (y > maxY - 26) y = maxY
    const dock = document.querySelector(".arc-dock__orb")?.getBoundingClientRect()
    if (dock && x < dock.right + 8 && x + 54 > dock.left && y < dock.bottom + 8 && y + 54 > dock.top)
      y = dock.top >= 76 ? dock.top - 60 : Math.min(maxY, dock.bottom + 14)
  }
  return {x,y}
}
function savedBall() {
  try {
    const point = JSON.parse(localStorage.getItem(BALL_KEY) ?? "null")
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y))
      return ballPosition(point.x * (innerWidth - 46), point.y * (innerHeight - 46), true)
  } catch { /* 无存储时使用默认位置 */ }
  return ballPosition(innerWidth - 60, innerHeight - 138, true)
}

export function ChatLauncher({ minimized, quiet = false }: { minimized: boolean; quiet?: boolean }) {
  const { toggleChat, chatMemory } = useFlat()
  const { unread, urgent } = useChatBadge()
  const previous = useRef(unread)
  const ball = useRef<HTMLButtonElement>(null)
  const [point, setPoint] = useState(savedBall)
  const {dragging, handlers} = useOrbDrag(point, ({x,y}, end) => {
    const next = ballPosition(x,y,end)
    setPoint(next)
    if (end) {
      try {
        localStorage.setItem(BALL_KEY, JSON.stringify({x: next.x / (innerWidth - 46), y: next.y / (innerHeight - 46)}))
      } catch { /* 禁用存储时仍可移动 */ }
    }
  }, toggleChat)
  useEffect(() => { if (!dragging) chatMemory.rememberBall(point.x) }, [point.x, dragging, chatMemory])
  useEffect(() => {
    const resize = () => setPoint(savedBall())
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])
  useEffect(() => {
    if (!quiet && urgent && unread > previous.current && !document.querySelector(".xp-fight-screen") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      ball.current?.animate([{boxShadow:"0 0 0 0 #ff66aa99"},{boxShadow:"0 0 0 10px #ff66aa00"}], {duration:420})
    }
    previous.current = unread
  }, [unread, urgent, quiet])
  const Icon = NAV_ICONS.chat
  return (
    <button type="button" className="chat-launch" data-mini={minimized || undefined}
      aria-label={unread ? `打开聊天，${unread} 条未读` : "打开聊天"}
      title="打开聊天（可拖动位置）" ref={ball} {...handlers}
      data-dragging={dragging || undefined} data-urgent={(!quiet && urgent) || undefined}
      style={{left: `clamp(max(14px, env(safe-area-inset-left)), ${point.x}px, calc(100vw - 46px - max(14px, env(safe-area-inset-right))))`, top: `clamp(max(14px, env(safe-area-inset-top)), ${point.y}px, calc(100dvh - 46px - max(14px, env(safe-area-inset-bottom))))`}}>
      {Icon && <Icon aria-hidden />}
      {!!unread && <b>{unread > 99 ? "99+" : unread}</b>}
    </button>
  )
}

/** 窄屏底部的标签栏 */
export function TabBar() {
  const t = useT()
  const route = useRoute()
  const badges = useBadges()
  const { resolvedTheme } = useTheme()
  // 卡册、图鉴和卡组是一组，没有自己的标签；其余标签上没有的页面（从「更多」进去的那些）都算在「更多」名下
  const inCards = inCardPages(route)
  const offTabs = !inCards && !TABS.some((item) => item.route === route)
  // 「更多」里有东西可以领：标签上亮一个绿点；有人私聊 / @ 我（聊天在「更多」里）：亮粉点
  const moreAlert = MORE_ITEMS.some((item) => badges[item.id]?.alert)
  const moreHasGood = moreAlert || MORE_ITEMS.some((item) => badges[item.id]?.good)
  return (
    <nav className="flat-tabs" aria-label="主导航">
      {TABS.map((item) => {
        const isMore = item.route === "more"
        const isHero = item.id === TAB_HERO
        const Icon = NAV_ICONS[item.id]
        const count = item.id === "packs" ? badges.packs : undefined
        return (
          <NavEntry
            key={item.id}
            item={item}
            className={isHero ? "fl-tab fl-tab--hero" : "fl-tab"}
            current={
              isMore
                ? offTabs || route === "more"
                : item.route === "album"
                  ? inCards
                  : undefined
            }
          >
            {/* 正中的远征是一颗 Choke! 圆球，和电脑上的导航球同一个样子 */}
            {isHero ? (
              <span className="fl-tab__orb" aria-hidden>
                <img
                  src={
                    resolvedTheme === "light"
                      ? "/brand/choke-icon-dark.svg"
                      : "/brand/choke-icon.svg"
                  }
                  alt=""
                  draggable={false}
                />
              </span>
            ) : (
              Icon && (
                <span className="fl-tab__icon" aria-hidden>
                  <Icon />
                </span>
              )
            )}
            <span className="fl-tab__label">{t(item.labelKey)}</span>
            {isMore && moreHasGood && (
              <i
                className="fl-tab__dot"
                data-alert={moreAlert || undefined}
                role="img"
                aria-label={moreAlert ? "有新消息" : "有可以领的"}
              />
            )}
            {count && (
              // key：数量一变就重新挂载，鼓一下
              <span
                key={count.text}
                className="fl-tab__count"
                aria-label={`${count.text} 个卡包`}
              >
                {count.text}
              </span>
            )}
          </NavEntry>
        )
      })}
    </nav>
  )
}
