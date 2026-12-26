/* =========================================================
   工作台页的动效小工具：只做状态与测量，视觉全在 workbench.css。
   约定：动画只用 translate / scale / opacity；WAAPI 不留 fill，放完不残留 transform，
   这样工作台板里的 position: fixed 弹层（FlatDialog / FlatSelect 走 top-layer，问卷走 portal）不会被困住。
   ========================================================= */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react"

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)"

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia?.(REDUCED_QUERY)
  if (!query) return () => undefined
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** 事件处理器里用：此刻系统是否开了「减少动态效果」 */
export function prefersReducedMotion() {
  return window.matchMedia?.(REDUCED_QUERY).matches ?? false
}

/** 组件里用：跟着系统设置实时变化 */
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeReduced,
    prefersReducedMotion,
    () => false
  )
}

export type SwitchPhase = "idle" | "exiting"

/**
 * 页内切场状态机（L2）：value 变了 → phase = "exiting"，旧内容先退 exitMs → shown 换成新值、phase 回 idle。
 * 内容用 key={shown} 重挂，入场关键帧自动重放；连点时以最后一次为准（上一个定时器会被清掉）。
 * 减弱动效时下一拍就换，不演退场。
 */
export function usePhaseSwitch<T>(value: T, exitMs = 200) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(value)
  const settled = Object.is(value, shown)
  useEffect(() => {
    if (settled) return
    const timer = window.setTimeout(
      () => setShown(() => value),
      reduced ? 0 : exitMs
    )
    return () => window.clearTimeout(timer)
  }, [settled, value, exitMs, reduced])
  const phase: SwitchPhase = settled ? "idle" : "exiting"
  return { shown, phase }
}

export interface FlipOptions {
  /** 参与 FLIP 的子项 */
  selector?: string
  /** 子项上写稳定 id 的属性 */
  idAttribute?: string
  duration?: number
  enabled?: boolean
}

/** 沿 offsetParent 累加纯布局坐标：不受 CSS translate / transform / WAAPI 动画与滚动影响 */
function layoutPos(el: HTMLElement) {
  let x = 0
  let y = 0
  let cur: HTMLElement | null = el
  while (cur) {
    x += cur.offsetLeft
    y += cur.offsetTop
    cur = cur.offsetParent as HTMLElement | null
  }
  return { x, y }
}

/**
 * 列表重排补间（FLIP）：每次渲染后按容器左上角量一遍各项纯布局位置（滚动、进场动画与补位动画都不会产生假位移），
 * 位移超过 1px 的项用 WAAPI 从旧位置滑回新位置。无 fill，放完即清；减弱动效时直接到位。
 */
export function useFlipList(
  ref: RefObject<HTMLElement | null>,
  {
    selector = "[data-flip-id]",
    idAttribute = "data-flip-id",
    duration = 420,
    enabled = true,
  }: FlipOptions = {}
) {
  const reduced = useReducedMotion()
  const last = useRef(new Map<string, { x: number; y: number }>())
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const origin = layoutPos(root)
    const next = new Map<string, { x: number; y: number }>()
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      const id = el.getAttribute(idAttribute)
      if (!id) continue
      const item = layoutPos(el)
      const pos = { x: item.x - origin.x, y: item.y - origin.y }
      next.set(id, pos)
      const before = last.current.get(id)
      if (!before || !enabled || reduced) continue
      const dx = before.x - pos.x
      const dy = before.y - pos.y
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
        duration,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      })
    }
    last.current = next
  })
}

/**
 * 滑动指示件：容器里放一枚 `.wb-indicator`（绝对定位，容器要 position: relative），
 * 每次渲染后把它对齐到 selector 命中的那一项，写 --ind-x / --ind-y / --ind-w / --ind-h。
 * 命中项变了就 280ms 滑过去；从「没有命中」变成「有命中」时原地出现（不滑），只做淡入 + 放大。
 * 只改这一个绝对定位元素，兄弟元素不重排。
 */
export function useSlidingIndicator(
  ref: RefObject<HTMLElement | null>,
  selector = '[aria-pressed="true"], [aria-selected="true"]'
) {
  const snapFrame = useRef(0)
  const place = useCallback(
    (snap: boolean) => {
      const root = ref.current
      const indicator = root?.querySelector<HTMLElement>(
        ":scope > .wb-indicator"
      )
      if (!root || !indicator) return
      const target = root.querySelector<HTMLElement>(selector)
      if (!target || target.offsetParent !== root) {
        indicator.removeAttribute("data-shown")
        return
      }
      const appearing = !indicator.hasAttribute("data-shown")
      if (snap || appearing) indicator.setAttribute("data-snap", "")
      indicator.style.setProperty("--ind-x", `${target.offsetLeft}px`)
      indicator.style.setProperty("--ind-y", `${target.offsetTop}px`)
      indicator.style.setProperty("--ind-w", `${target.offsetWidth}px`)
      indicator.style.setProperty("--ind-h", `${target.offsetHeight}px`)
      indicator.setAttribute("data-shown", "")
      if (indicator.hasAttribute("data-snap")) {
        cancelAnimationFrame(snapFrame.current)
        snapFrame.current = requestAnimationFrame(() => {
          indicator.removeAttribute("data-snap")
        })
      }
    },
    [ref, selector]
  )

  useLayoutEffect(() => {
    place(false)
  })

  // 窗口尺寸变了格子会重排：原地对齐，不滑。place 每次都现读 ref，容器晚于本 hook 挂载也照样生效
  useEffect(() => {
    const onResize = () => place(true)
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      cancelAnimationFrame(snapFrame.current)
    }
  }, [place])
}

/**
 * 记住最近一次非 null 的数据：useResource 重取期间会先回 null，
 * 页面拿这里的旧数据继续显示，并用 stale 标出「正在换新」。
 */
export function useStickyData<T>(data: T | null) {
  const [last, setLast] = useState(data)
  if (data !== null && data !== last) setLast(data)
  return { data: data ?? last, stale: data === null && last !== null }
}

/** 先摘再挂一个属性，让挂在它上面的 CSS 动画可以重放（连点也每次都演） */
export function restartAttr(el: Element | null, name: string, value = "") {
  if (!el) return
  el.removeAttribute(name)
  void (el as HTMLElement).offsetWidth
  el.setAttribute(name, value)
}
