import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react"

import { playDropSfx, playLiftSfx } from "@/audio/sfx"
import {
  cloneDragFace,
  listenForCardMoves,
  suppressCardDragClick,
} from "@/desk/lib/drag"
import {
  DEFAULT_CARD_FACE,
  PREPARE_MOTION_SELECTORS,
  landCard,
  tiltCard,
  type MotionSelectors,
} from "./prepareMotion"

export type DragSource =
  | { source: "pool"; cardId: number }
  | { source: "starter"; slotIdx: number; cardId: number }
  | { source: "bench"; benchIdx: number; cardId: number }

interface DropHandlers {
  toStarter: (slot: number, card: DragSource) => void
  toBench: (card: DragSource) => void
  toPool: (card: DragSource) => void
  /** 手机：替补一排四格，每格单独接卡（有卡互换，空着移过去） */
  toBenchSlot?: (slot: number, card: DragSource) => void
}

/** 拖拽要在页面里找的元素；默认是远征准备页的一套，配队页传自己的 */
export interface DragSelectors extends MotionSelectors {
  /** 能拿起来拖的卡（悬停预备拖影、长按屏蔽系统菜单都认它） */
  dragButton: string
  /** 拖影里放卡面的那一层 */
  dragCard: string
}

const PREPARE_SELECTORS: DragSelectors = {
  ...PREPARE_MOTION_SELECTORS,
  dragButton:
    ".xp-pick__tile:not([data-in-lineup]), .xp-prep__slot.is-filled, .xp-prep__bench-card",
  dragCard: ".xp-prep__drag-card",
}

interface DragOptions {
  /** 触摸要先按住这么久才抬卡，之前手指一动就当作滚动页面；0 = 和鼠标一样按下即可拖 */
  touchHoldMs?: number
  /** 不给就是远征准备页的类名 */
  selectors?: DragSelectors
}

/** 起拖要用到的那几项；长按到点时手里只有一份快照，不是真的 PointerEvent */
type Press = Pick<
  PointerEvent,
  "pointerId" | "clientX" | "clientY" | "isPrimary" | "button" | "pointerType"
> & { preventDefault?: () => void; currentTarget?: EventTarget | null }

const DROP_ZONE =
  "[data-drop-slot], [data-drop-bench], [data-drop-bench-slot], [data-drop-pool]"
/** 按住期间手指挪动超过这么多就算在滑页面，不再等长按 */
const HOLD_SLOP = 8

/**
 * 触摸长按：按住 ms 不动才回调；先挪动、松手、被浏览器接管成滚动（pointercancel）都作废。
 * 返回取消函数。
 */
function waitForHold(
  e: Press,
  ms: number,
  onHold: (press: Press) => void
) {
  const { pointerId, clientX: x0, clientY: y0 } = e
  let last: Press = e
  const controller = new AbortController()
  const { signal } = controller
  const cancel = () => controller.abort()
  const timer = window.setTimeout(() => {
    cancel()
    onHold(last)
  }, ms)
  signal.addEventListener("abort", () => window.clearTimeout(timer))
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== pointerId) return
      if (Math.hypot(event.clientX - x0, event.clientY - y0) > HOLD_SLOP)
        cancel()
      else last = event
    },
    { signal }
  )
  const end = (event: PointerEvent) => {
    if (event.pointerId === pointerId) cancel()
  }
  window.addEventListener("pointerup", end, { signal })
  window.addEventListener("pointercancel", end, { signal })
  window.addEventListener("scroll", cancel, { signal, capture: true, passive: true })
  return cancel
}

/** 落槽与下一次按下可能在同一帧。先由稳定的配队区接住，槽位更新后再交给新卡。 */
function catchSlotPress(workspace: HTMLElement, target: HTMLElement) {
  let press: PointerEvent | undefined
  const catchPress = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    workspace.setPointerCapture(event.pointerId)
    press = event
  }
  target.addEventListener("pointerdown", catchPress, true)
  return () => {
    target.removeEventListener("pointerdown", catchPress, true)
    return press && workspace.hasPointerCapture(press.pointerId) ? press : null
  }
}

/** 只准备鼠标停留的那一张。保持透明但参与布局，起拖时无需重新排版整张卡。 */
function preparePreview(
  ghost: HTMLElement,
  button: HTMLElement,
  rect: DOMRect,
  selectors: DragSelectors
) {
  const face = button.querySelector<HTMLElement>(
    selectors.cardFace ?? DEFAULT_CARD_FACE
  )
  const holder = ghost.querySelector<HTMLElement>(selectors.dragCard)
  if (!face || !holder) return null
  const controller = new AbortController()
  holder.replaceChildren(cloneDragFace(face, controller.signal))
  // 沿用原卡的宽度，避免起拖时卡面突然缩放或切到另一套容器查询排版。
  ghost.style.width = `${rect.width}px`
  ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`
  ghost.hidden = false
  const clear = () => {
    ghost.hidden = true
    delete ghost.dataset.landing
    holder.style.transform = ""
    holder.replaceChildren()
  }
  controller.signal.addEventListener("abort", () => {
    delete ghost.dataset.lifted
    if (!ghost.hasAttribute("data-landing")) clear()
  })
  return { button, controller, holder, clear }
}

/** 按下时一次读完，避免快速抓取时刚挂上拖影就强制浏览器同步排版。 */
function measureGrab(
  workspace: HTMLElement,
  ghost: HTMLElement,
  source: DragSource["source"],
  button: HTMLElement,
  event: Pick<PointerEvent, "clientX" | "clientY">
) {
  const rect = button.getBoundingClientRect()
  const zones = Array.from(workspace.querySelectorAll<HTMLElement>(DROP_ZONE))
    .filter((zone) => !zone.dataset.dropPool || source !== "pool")
    .map((zone) => {
      const key =
        zone.dataset.dropSlot ??
        (zone.dataset.dropBench !== undefined ||
        zone.dataset.dropBenchSlot !== undefined
          ? "bench"
          : "pool")
      const hint = ghost.querySelector<HTMLElement>(`[data-hint="${key}"]`)
      return { zone, hint, rect: zone.getBoundingClientRect() }
    })

  return {
    rect,
    zones,
    grabX: event.clientX - rect.left,
    grabY: event.clientY - rect.top,
  }
}

/** 开始拖动只写合成层属性，滚动或窗口大小变化时才重新测量落点。 */
function trackDrag(
  workspace: HTMLElement,
  ghost: HTMLElement,
  preview: NonNullable<ReturnType<typeof preparePreview>>,
  source: DragSource["source"],
  { zones, grabX, grabY }: ReturnType<typeof measureGrab>,
  reduced: boolean,
  signal: AbortSignal
) {
  const { button, holder } = preview
  const tilt = reduced ? null : tiltCard(holder, grabX, grabY, signal)
  let hovered: (typeof zones)[number] | undefined
  const hover = (next: typeof hovered) => {
    if (next === hovered) return
    hovered?.zone.removeAttribute("data-drop-over")
    hovered?.hint?.removeAttribute("data-visible")
    hovered = next
    hovered?.zone.setAttribute("data-drop-over", "")
    hovered?.hint?.setAttribute("data-visible", "")
  }
  let x = 0
  let y = 0
  let active = false
  const updateTarget = () => {
    hover(
      zones.find(
        ({ rect }) =>
          x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
      )
    )
  }
  const measure = () => {
    for (const item of zones) item.rect = item.zone.getBoundingClientRect()
    if (active) updateTarget()
  }
  window.addEventListener("resize", measure, { signal })
  window.addEventListener("scroll", measure, { signal, capture: true })
  signal.addEventListener("abort", () => {
    if (!active) return
    hover(undefined)
    delete button.dataset.draggingSource
    delete workspace.dataset.dragging
  })

  return (event: Pick<PointerEvent, "clientX" | "clientY">) => {
    // 首次原始位移和随后合并的移动可能落在同一点。
    if (active && x === event.clientX && y === event.clientY) return
    if (!active) {
      active = true
      ghost.dataset.lifted = ""
      workspace.dataset.dragging = source
      button.dataset.draggingSource = ""
    }
    x = event.clientX
    y = event.clientY
    ghost.style.transform = `translate3d(${x - grabX}px, ${y - grabY}px, 0)`
    tilt?.(x, y)
    updateTarget()
  }
}

/** 抬卡、移动、取消都在独立拖影上处理。只有确定放入目标后才更新阵容。 */
export function usePrepareDrag(
  handlers: DropHandlers,
  picked: number[],
  { touchHoldMs = 0, selectors = PREPARE_SELECTORS }: DragOptions = {}
) {
  const workspaceRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const handlersRef = useRef(handlers)
  const holdMsRef = useRef(touchHoldMs)
  const selectorsRef = useRef(selectors)
  /** 长按抬起的这一次拖动：配队区的 touchmove 要拦下，页面才不跟着滚 */
  const holding = useRef(false)
  const waiting = useRef<(() => void) | null>(null)
  const preview = useRef<ReturnType<typeof preparePreview>>(null)
  const landing = useRef<{
    finish: () => void
    onCommit: () => void
    duration: number
  } | null>(null)
  const hoverTimer = useRef(0)
  const pressed = useRef(false)
  useLayoutEffect(() => {
    handlersRef.current = handlers
    holdMsRef.current = touchHoldMs
    selectorsRef.current = selectors
  })
  // 只在要长按的布局（手机）挂：touchstart 时就得有非被动的 touchmove 监听，抬卡后 preventDefault 才拦得住滚动
  useLayoutEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace || touchHoldMs <= 0) return
    const controller = new AbortController()
    workspace.addEventListener(
      "touchmove",
      (event) => {
        if (holding.current && event.cancelable) event.preventDefault()
      },
      { passive: false, signal: controller.signal }
    )
    // 长按在安卓上会弹系统菜单，配队区里不要
    workspace.addEventListener(
      "contextmenu",
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(selectorsRef.current.dragButton)
        )
          event.preventDefault()
      },
      { signal: controller.signal }
    )
    return () => {
      controller.abort()
      waiting.current?.()
      waiting.current = null
    }
  }, [touchHoldMs])
  useLayoutEffect(() => {
    landing.current?.onCommit()
  }, [picked])
  useLayoutEffect(() => {
    const workspace = workspaceRef.current
    const ghost = ghostRef.current
    if (!workspace || !ghost) return
    const onHover = (event: PointerEvent) => {
      const button = event.target
      if (
        event.pointerType !== "mouse" ||
        pressed.current ||
        landing.current ||
        !(button instanceof HTMLButtonElement) ||
        !button.matches(selectorsRef.current.dragButton)
      )
        return
      window.clearTimeout(hoverTimer.current)
      if (event.type === "pointerleave") {
        preview.current?.controller.abort()
        preview.current = null
        return
      }
      if (event.buttons || button.disabled) return
      // 快速扫过卡册不生成拖影。若在定时器前按下，由按下事件直接准备。
      hoverTimer.current = window.setTimeout(() => {
        if (!button.isConnected || button.disabled || !button.matches(":hover"))
          return
        preview.current?.controller.abort()
        preview.current = preparePreview(
          ghost,
          button,
          button.getBoundingClientRect(),
          selectorsRef.current
        )
      }, 32)
    }
    workspace.addEventListener("pointerenter", onHover, true)
    workspace.addEventListener("pointerleave", onHover, true)
    return () => {
      workspace.removeEventListener("pointerenter", onHover, true)
      workspace.removeEventListener("pointerleave", onHover, true)
      window.clearTimeout(hoverTimer.current)
      landing.current?.finish()
      preview.current?.controller.abort()
      preview.current = null
    }
  }, [])

  // 悬停、点击和拖动复用同一个卡面，窗口变化后重新对齐原卡宽度。
  const getPreview = useCallback(
    (ghost: HTMLElement, button: HTMLElement, rect: DOMRect) => {
      window.clearTimeout(hoverTimer.current)
      landing.current?.finish()
      if (preview.current?.button !== button) {
        preview.current?.controller.abort()
        preview.current = preparePreview(
          ghost,
          button,
          rect,
          selectorsRef.current
        )
      } else {
        ghost.style.width = `${rect.width}px`
      }
      return preview.current
    },
    []
  )

  /** 点击、键盘选卡也从原卡起飞，槽位由配队逻辑决定。 */
  const animateToggle = (id: number, to: number | "bench" | "pool") => {
    const workspace = workspaceRef.current
    const ghost = ghostRef.current
    if (!workspace || !ghost || pressed.current) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const card = `[data-card-id="${id}"]`
    const { lineup, poolTile } = selectorsRef.current
    const button = workspace.querySelector<HTMLElement>(
      to === "pool" ? `${lineup} ${card}` : `${poolTile}${card}`
    )
    const target = workspace.querySelector<HTMLElement>(
      typeof to === "number" ? `[data-drop-slot="${to}"]` : `[data-drop-${to}]`
    )
    if (!button || !target) return
    const rect = button.getBoundingClientRect()
    const prepared = getPreview(ghost, button, rect)
    if (!prepared) return
    preview.current = null
    prepared.holder.style.transformOrigin = "center"
    ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`
    landing.current = landCard(
      workspace,
      ghost,
      prepared,
      target,
      rect,
      true,
      () => {
        prepared.clear()
        landing.current = null
      },
      selectorsRef.current
    )
    prepared.controller.abort()
  }

  const beginPendingDrag = useCallback(
    function begin(
      e: ReactPointerEvent<HTMLElement> | PointerEvent | Press,
      card: DragSource,
      button = e.currentTarget as HTMLElement,
      held = false
    ) {
      const workspace = workspaceRef.current
      const ghost = ghostRef.current
      if (
        !workspace ||
        !ghost ||
        pressed.current ||
        !e.isPrimary ||
        e.button !== 0
      )
        return
      // 手机：先等长按，期间手指一动就是在滑页面，什么也不做
      if (!held && e.pointerType !== "mouse" && holdMsRef.current > 0) {
        waiting.current?.()
        const { pointerId, isPrimary, pointerType } = e
        waiting.current = waitForHold(e, holdMsRef.current, (at) => {
          waiting.current = null
          if (!button.isConnected) return
          navigator.vibrate?.(12)
          begin(
            {
              pointerId,
              isPrimary,
              pointerType,
              button: 0,
              clientX: at.clientX,
              clientY: at.clientY,
            },
            card,
            button,
            true
          )
        })
        return
      }
      if (e.pointerType === "mouse") e.preventDefault?.()
      const { pointerId, clientX: startX, clientY: startY } = e
      const grab = measureGrab(workspace, ghost, card.source, button, e)
      const prepared = getPreview(ghost, button, grab.rect)
      if (!prepared) return
      const controller = new AbortController()
      const { signal } = controller
      try {
        button.setPointerCapture(pointerId)
      } catch {
        // 长按到点前手指可能已经抬起，指针不在了就不拖
        preview.current = null
        prepared.controller.abort()
        return
      }
      pressed.current = true
      holding.current = held
      // 长按已经确认要拖，不再等位移阈值
      const threshold = held ? 0 : e.pointerType === "mouse" ? 4 : 6
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches
      const move = trackDrag(
        workspace,
        ghost,
        prepared,
        card.source,
        grab,
        reduced,
        signal
      )
      let released: (() => void) | undefined
      let awaitingClick = false
      const cancel = () => controller.abort()
      prepared.controller.signal.addEventListener("abort", cancel, { signal })
      signal.addEventListener("abort", () => {
        pressed.current = false
        holding.current = false
        if (!awaitingClick) {
          preview.current = null
          prepared.controller.abort()
        }
        if (button.hasPointerCapture(pointerId))
          button.releasePointerCapture(pointerId)
      })

      const onMove = (event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">) => {
        if (event.pointerId !== pointerId) return
        if (!released) {
          if (
            Math.hypot(event.clientX - startX, event.clientY - startY) <
            threshold
          )
            return
          stopEarlyMoves()
          released = suppressCardDragClick(pointerId)
          playLiftSfx("tick")
        }
        move(event)
      }

      const land = (target: HTMLElement | null) => {
        if (released && !reduced) {
          const slot = target?.dataset.dropSlot
          const takePress =
            target && slot !== undefined
              ? catchSlotPress(workspace, target)
              : null
          const motion = landCard(
            workspace,
            ghost,
            prepared,
            target,
            grab.rect,
            false,
            () => {
              takePress?.()
              prepared.clear()
              landing.current = null
            },
            selectorsRef.current
          )
          landing.current = {
            ...motion,
            onCommit() {
              const arriving = motion.onCommit()
              const press = takePress?.()
              if (arriving && press) {
                begin(
                  press,
                  {
                    source: "starter",
                    slotIdx: Number(slot),
                    cardId: card.cardId,
                  },
                  arriving
                )
              }
            },
          }
        }
        cancel()
      }
      const onEnd = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return
        if (event.type === "lostpointercapture" && event.target !== button)
          return
        if (event.type === "pointerup" && !released && !reduced) {
          // 保留已排版的卡面给紧接着的 click。浏览器没发 click 也会清理。
          awaitingClick = true
          window.setTimeout(() => {
            if (preview.current === prepared && !pressed.current) {
              preview.current = null
              prepared.controller.abort()
            }
          }, 0)
        }
        if (event.type !== "pointerup" || !released) return cancel()
        released()
        // 只在松手时按实际命中确认落点，避免浮层遮挡或布局变化导致误放。
        const target = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>(DROP_ZONE)
        if (
          !target ||
          !workspace.contains(target) ||
          target === button ||
          (target.dataset.dropBench && card.source === "bench") ||
          (target.dataset.dropBenchSlot !== undefined &&
            !handlersRef.current.toBenchSlot) ||
          (target.dataset.dropPool && card.source === "pool")
        )
          return land(null)
        land(target)
        // 松手只启动合成动画，阵容和统计更新允许被下一次输入打断。
        startTransition(() => {
          if (target.dataset.dropSlot !== undefined)
            handlersRef.current.toStarter(Number(target.dataset.dropSlot), card)
          else if (target.dataset.dropBenchSlot !== undefined)
            handlersRef.current.toBenchSlot?.(
              Number(target.dataset.dropBenchSlot),
              card
            )
          else if (target.dataset.dropBench) handlersRef.current.toBench(card)
          else handlersRef.current.toPool(card)
        })
        playDropSfx(
          target.dataset.dropPool ? "tick" : "select",
          landing.current?.duration
        )
      }
      const stopEarlyMoves = listenForCardMoves(onMove, signal)
      window.addEventListener("pointerup", onEnd, { signal })
      window.addEventListener("pointercancel", onEnd, { signal })
      window.addEventListener("lostpointercapture", onEnd, { signal })
      window.addEventListener("blur", cancel, { signal })
      window.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") land(null)
        },
        { signal }
      )
      // 长按到点：卡立刻在手指下抬起来，不用再挪一下才有反馈
      if (held) onMove({ pointerId, clientX: startX, clientY: startY })
    },
    [getPreview]
  )

  return { workspaceRef, ghostRef, beginPendingDrag, animateToggle }
}
