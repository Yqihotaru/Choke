import {
  createContext,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react"

import { playSfx } from "@/audio/sfx"
import { CardDragLayer } from "@/desk/shell/DragGhost"
import { onDeskData } from "@/desk/session/events"
import type { PanelHandle, PanelId } from "@/desk/lib/panels"

import { HudIcon, type HudIconName } from "./HudIcon"
import "./hud.css"
import "./hud-panel.css"
import "./hud-compat.css"

/** 面板外壳提供给面板内容的东西 */
export interface PanelApi {
  id: PanelId
  /** 播完收起动画再关掉 */
  close: () => void
  /** 切到另一个面板（背包 → 抽卡这类跳转） */
  open: (id: PanelId) => void
  /** 桌面数据变了（开包、收卡……）会加一；面板拿它当重新加载的依据 */
  revision: number
  invalidate: () => void
  /** 等展开动画播完：预加载、重渲染放在这之后，不抢动画帧 */
  whenIdle: () => Promise<void>
}

export const PanelContext = createContext<PanelApi | null>(null)

export function usePanel(): PanelApi {
  const panel = use(PanelContext)
  if (!panel) throw new Error("usePanel 只能用在 HudPanel 里面")
  return panel
}

interface TitleState {
  icon: HudIconName
  name: string
  status?: ReactNode
}

/** 面板内容用 HudTitle 把标题和状态交给窗口的标题栏 */
const TitleContext = createContext<((title: TitleState) => void) | null>(null)

interface Props {
  ref?: Ref<PanelHandle>
  id: PanelId
  /** 无障碍名称（面板名），也是标题栏的默认标题 */
  label: string
  /** 标题栏的默认图标 */
  icon: HudIconName
  /** 从哪里展开（视口坐标，通常是被点的物件中心） */
  origin?: { x: number; y: number } | null
  onClose: () => void
  onOpen: (id: PanelId) => void
  /** 加在根节点上的面板专属 class */
  className?: string
  /**
   * window：带标题栏的实底窗口（默认）。
   * bare：没有窗框，内容自己就是窗口（卡册 / 图鉴那本书），按住书皮的边挪动。
   */
  frame?: "window" | "bare"
  /** 记住位置用的键；卡册和图鉴是同一本书，共用一个位置 */
  placeKey?: string
  /** 已经有别的窗口开着时（没挪过的）靠哪边打开：书靠左，其它板子靠右 */
  dock?: "left" | "right"
  children: ReactNode
}

const OPEN_MS = 280
const CLOSE_MS = 180
const PLACE_KEY = "choke.hud.window-place.v1"

/** 窗口位置按"可移动范围里的比例"记：窗口或桌面大小变了也还在原来那一片，不会跑出去 */
interface Place {
  fx: number
  fy: number
}

function readPlace(key: string): Place | null {
  try {
    const all = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "{}") as Record<
      string,
      Place
    >
    const place = all[key]
    return place && Number.isFinite(place.fx) && Number.isFinite(place.fy)
      ? place
      : null
  } catch {
    return null
  }
}

function savePlace(key: string, place: Place) {
  try {
    const all = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "{}") as Record<
      string,
      Place
    >
    all[key] = place
    localStorage.setItem(PLACE_KEY, JSON.stringify(all))
  } catch {
    // 存不了就算了：下次从中间打开
  }
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** 盖在窗口上面的弹层：它们开着时 Esc 先交给它们 */
export const HUD_OVERLAY =
  ".card-detail, .op, .about-policy-layer, .backpack-modal, .xp-chat-modal, [data-hud-overlay], [aria-modal='true']:not(.hud-panel)"

/** 按下的地方是这些（或长在这些里面）就不拖窗口 */
const GRIP_STOP =
  "button, a, input, select, textarea, label, summary, [contenteditable], " +
  "[role='tab'], [role='button'], [role='option'], [role='listbox'], [role='slider'], " +
  "[data-draggable], [data-card-drop], [data-no-grip]"

/** 按下后挪过这么多（px）才算拖窗，否则只是单击把手 */
const MOVE_SLOP = 3
/** 拖窗手势怎么结束的：松手、被打断（取消 / 失焦 / 丢失捕获）、窗口卸载 */
type MoveEnd = "up" | "cancel" | "unmount"

/** 同时开着的窗口（书 + 一个面板）：后点的在上面，Esc 只关最上面那个；正在收起的不在栈里 */
const stack: symbol[] = []
/** 栈里每个窗口的根节点 */
const stackEls = new Map<symbol, HTMLElement>()

/**
 * 层级按栈序重排：两扇窗永远只占 10、11，不会越点越高，
 * 压过 z-index 40 的远征地图和群聊。
 */
function restack() {
  stack.forEach((id, index) => {
    const el = stackEls.get(id)
    if (el) el.style.zIndex = String(10 + index)
  })
}

/** 移出活动栈（开始收起或卸载） */
function leaveStack(id: symbol) {
  const index = stack.indexOf(id)
  if (index < 0) return
  const wasTop = index === stack.length - 1
  stack.splice(index, 1)
  const el = stackEls.get(id)
  stackEls.delete(id)
  restack()
  // 收起中的窗口：原来在最上面就留在最上面播完；被压着的退到所有窗口底下
  if (el) el.style.zIndex = String(wasTop ? 10 + stack.length : 9)
}

/**
 * 打开的桌面物件：悬浮在桌面上的窗口，桌面不压暗、照常能用。
 * - 从被点的物件位置长出来，关闭时缩回去。
 * - 按住标题栏（书是书皮的边、实体板是外框和顶栏空白）能挪到桌上任意位置，位置记在本地，下次打开还在那里。
 * - 标题栏的关闭键、Esc 都能关；有详情 / 确认弹窗开着时 Esc 先交给弹窗。
 * - 拿起卡牌时所有窗口变淡、让出桌面（data-carrying：来源窗口最淡，别的窗口半淡），卡可以直接放到桌上。
 * - 窗口平时不带 transform / contain，面板里 portal 到 body 的弹窗不受影响。
 */
export function HudPanel({
  ref,
  id,
  label,
  icon,
  origin,
  onClose,
  onOpen,
  className,
  frame = "window",
  placeKey = id,
  dock = "right",
  children,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const winRef = useRef<HTMLDivElement>(null)
  const [leaving, setLeaving] = useState(false)
  const leaveTimer = useRef<number | null>(null)
  const [revision, setRevision] = useState(0)
  const invalidate = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => onDeskData(null, invalidate), [invalidate])
  const [title, setTitle] = useState<TitleState>({ icon, name: label })
  const [me] = useState(() => Symbol(id))

  const [opened] = useState(() => {
    let resolve: () => void = () => {}
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    return { promise, resolve }
  })
  useEffect(() => {
    const timer = window.setTimeout(opened.resolve, OPEN_MS)
    return () => window.clearTimeout(timer)
  }, [opened])
  const whenIdle = useCallback(() => opened.promise, [opened])

  const close = useCallback(() => {
    if (leaveTimer.current) return
    setLeaving(true)
    // 收起中的窗口立刻让出栈顶：isTop / Esc / 新窗口靠边都只看还开着的
    leaveStack(me)
    playSfx("close")
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    leaveTimer.current = window.setTimeout(
      () => {
        leaveTimer.current = null
        onClose()
      },
      reduce ? 0 : CLOSE_MS
    )
  }, [me, onClose])

  useEffect(
    () => () => {
      if (leaveTimer.current) window.clearTimeout(leaveTimer.current)
    },
    []
  )

  // ---------- 叠放：后打开 / 后点的在上面 ----------
  const raise = useCallback(() => {
    if (leaveTimer.current) {
      // 收起动画还没播完又被打开：取消收起，旧计时器不再把这一格清空
      window.clearTimeout(leaveTimer.current)
      leaveTimer.current = null
      setLeaving(false)
      playSfx("open")
      winRef.current?.focus({ preventScroll: true })
    }
    if (stack.at(-1) === me) return
    const index = stack.indexOf(me)
    if (index >= 0) stack.splice(index, 1)
    stack.push(me)
    if (rootRef.current) stackEls.set(me, rootRef.current)
    restack()
  }, [me])
  useLayoutEffect(() => {
    raise()
    return () => leaveStack(me)
  }, [me, raise])

  useImperativeHandle(
    ref,
    () => ({ close, raise, isTop: () => stack.at(-1) === me }),
    [close, raise, me]
  )

  // ---------- 位置 ----------
  // 没挪过的窗口：单开放中间；已经有别的窗口开着时按 dock 靠边（书靠左、板子靠右），尽量少挡住彼此
  const [initialPlace] = useState<Place>(() => readPlace(placeKey) ??
    (stack.length > 0
      ? { fx: dock === "left" ? 0 : 1, fy: 0.5 }
      : { fx: 0.5, fy: 0.5 }))
  const place = useRef(initialPlace)
  const layout = useCallback(() => {
    const root = rootRef.current
    const win = winRef.current
    if (!root || !win) return
    const freeX = Math.max(0, root.clientWidth - win.offsetWidth)
    const freeY = Math.max(0, root.clientHeight - win.offsetHeight)
    win.style.left = `${Math.round(freeX * place.current.fx)}px`
    win.style.top = `${Math.round(freeY * place.current.fy)}px`
  }, [])
  useLayoutEffect(() => {
    layout()
    const observer = new ResizeObserver(layout)
    if (rootRef.current) observer.observe(rootRef.current)
    if (winRef.current) observer.observe(winRef.current)
    return () => observer.disconnect()
  }, [layout])

  // 展开动画的原点放在物件上（相对窗口）
  useLayoutEffect(() => {
    const win = winRef.current
    if (!win || !origin) return
    const rect = win.getBoundingClientRect()
    win.style.setProperty("--hud-from", `${origin.x - rect.left}px ${origin.y - rect.top}px`)
  }, [origin])

  /** 正在进行的拖窗手势：一扇窗只跟一根指针；卸载时也要收尾 */
  const moveEnd = useRef<((reason: MoveEnd) => void) | null>(null)
  useEffect(() => () => moveEnd.current?.("unmount"), [])

  /**
   * 按住标题栏（或书皮）拖动窗口；松手时记下位置。
   * 只认按下的那根指针；挪过 MOVE_SLOP 才算拖（data-moving 禁止选字），
   * 失焦、丢失指针捕获、取消、卸载都会收尾。没拖动的单击把焦点交给这扇窗。
   */
  const startMove = (event: ReactPointerEvent<HTMLElement>) => {
    const root = rootRef.current
    const win = winRef.current
    if (!root || !win || event.button !== 0 || !event.isPrimary) return
    if (moveEnd.current) return
    // 按下就拦住：不顺手选中把手上的字、不拖起图片；焦点在单击收尾时补上
    event.preventDefault()
    const pointerId = event.pointerId
    const startX = event.clientX
    const startY = event.clientY
    const left0 = win.offsetLeft
    const top0 = win.offsetTop
    const freeX = Math.max(0, root.clientWidth - win.offsetWidth)
    const freeY = Math.max(0, root.clientHeight - win.offsetHeight)
    let left = left0
    let top = top0
    let moved = false
    let frame = 0
    // 单独写 translate，拿起尚在展开的窗口时不覆盖关键帧的 scale。
    const applyMove = () => {
      frame = 0
      win.style.translate = `${left - left0}px ${top - top0}px`
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      const dx = e.clientX - startX
      const dy = e.clientY - startY
      if (!moved) {
        if (Math.hypot(dx, dy) < MOVE_SLOP) return
        moved = true
        win.dataset.moving = ""
        win.setPointerCapture(pointerId)
        win.addEventListener("lostpointercapture", onLost)
      }
      left = Math.min(freeX, Math.max(0, left0 + dx))
      top = Math.min(freeY, Math.max(0, top0 + dy))
      if (!frame) frame = window.requestAnimationFrame(applyMove)
    }
    const finish = (reason: MoveEnd) => {
      moveEnd.current = null
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      win.style.translate = ""
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onCancel)
      window.removeEventListener("blur", onBlur)
      win.removeEventListener("lostpointercapture", onLost)
      if (win.hasPointerCapture(pointerId)) win.releasePointerCapture(pointerId)
      delete win.dataset.moving
      if (reason === "unmount") return
      if (!moved) {
        // 按下时拦掉了浏览器的聚焦：单击把手要把焦点同步到被置顶的这扇窗
        if (reason === "up" && !win.contains(document.activeElement))
          win.focus({ preventScroll: true })
        return
      }
      if (left === left0 && top === top0) return
      win.style.left = `${left}px`
      win.style.top = `${top}px`
      place.current = {
        fx: freeX ? clamp01(left / freeX) : 0.5,
        fy: freeY ? clamp01(top / freeY) : 0.5,
      }
      savePlace(placeKey, place.current)
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === pointerId) finish("up")
    }
    const onCancel = (e: PointerEvent) => {
      if (e.pointerId === pointerId) finish("cancel")
    }
    const onLost = (e: PointerEvent) => {
      if (e.pointerId === pointerId) finish("cancel")
    }
    const onBlur = () => finish("cancel")
    moveEnd.current = finish
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onCancel)
    window.addEventListener("blur", onBlur)
  }

  const onBarPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target as Element
    if (target.closest(GRIP_STOP)) return
    startMove(event)
  }

  /**
   * 没有标题栏的窗口按把手挪：
   * - data-window-grip（不带值）只认自己：书皮露出来的边、公告板框、实体板外框、列间缝；
   * - data-window-grip="deep" 连带子孙都能拖（实体板顶栏），但按在交互控件上不拖。
   */
  const onBarePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target as Element
    const grip = target.closest("[data-window-grip]")
    if (!grip || !event.currentTarget.contains(grip)) return
    const stop = target.closest(GRIP_STOP)
    if (stop && grip.contains(stop)) return
    if (grip !== target && grip.getAttribute("data-window-grip") !== "deep")
      return
    startMove(event)
  }

  // 打开：音效；焦点移进窗口，关掉后还给触发者
  useEffect(() => {
    playSfx("open")
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    winRef.current?.focus({ preventScroll: true })
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      if (stack.at(-1) !== me) return
      // 详情、确认弹窗、开包层这些盖在窗口上的弹层开着时，Esc 先关它们
      if (document.querySelector(HUD_OVERLAY)) return
      close()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [close, me])

  const api = useMemo<PanelApi>(
    () => ({ id, close, open: onOpen, revision, invalidate, whenIdle }),
    [id, close, onOpen, revision, invalidate, whenIdle]
  )

  return (
    <div
      ref={rootRef}
      className={`hud hud-panel ${leaving ? "is-leaving" : ""} ${className ?? ""}`}
      data-panel={id}
    >
      <div
        ref={winRef}
        className={`hud-window ${frame === "bare" ? "is-bare" : "hud-plate"}`}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onPointerDownCapture={raise}
        onPointerDown={frame === "bare" ? onBarePointerDown : undefined}
      >
        {frame === "window" && (
          <header
            className="hud-window__bar"
            onPointerDown={onBarPointerDown}
            title="按住拖动"
          >
            <HudIcon name={title.icon} />
            <b>{title.name}</b>
            {title.status != null && title.status !== "" && (
              <span>{title.status}</span>
            )}
            <button
              type="button"
              className="hud-window__close"
              aria-label="关闭"
              data-sfx="none"
              data-tutorial-id="hud-close"
              onClick={close}
            >
              <HudIcon name="close" />
            </button>
          </header>
        )}
        <div className="hud-panel__stage">
          <TitleContext value={setTitle}>
            <PanelContext value={api}>{children}</PanelContext>
          </TitleContext>
        </div>
      </div>
      <CardDragLayer root={rootRef} />
    </div>
  )
}

/** 面板名和一句状态：写进窗口的标题栏，自己不占位置 */
export function HudTitle({
  icon,
  name,
  status,
}: {
  icon: HudIconName
  name: string
  status?: ReactNode
}) {
  const setTitle = use(TitleContext)
  useLayoutEffect(() => {
    setTitle?.({ icon, name, status })
  }, [setTitle, icon, name, status])
  return null
}
