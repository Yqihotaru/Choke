import { useSyncExternalStore, type CSSProperties } from "react"

import type { FlatRouteId } from "../router"
import {
  isWorkbenchRoute,
  WB_THEMES,
  type WorkbenchGlow,
  type WorkbenchRoute,
} from "./workbenchThemes"

/* ---------- 临时染色仓库：页面（背包选中、更多悬停）把光晕临时染成别的颜色 ---------- */

export interface WorkbenchTint extends WorkbenchGlow {
  /** 只在这一页生效；换路由后壳层会清掉 */
  route: WorkbenchRoute
}

let current: WorkbenchTint | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setWorkbenchTint(next: WorkbenchTint) {
  if (
    current &&
    current.route === next.route &&
    current.a === next.a &&
    current.b === next.b
  )
    return
  current = next
  emit()
}

/** 清掉染色；传 keep 时，属于 keep 这一页的染色保留（子页面的 effect 比壳层先跑，刚设上的别被清掉） */
export function clearWorkbenchTint(keep?: FlatRouteId) {
  if (!current || current.route === keep) return
  current = null
  emit()
}

export function useWorkbenchTint() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null
  )
}

/* ---------- 壳层光晕单例 ---------- */

interface Props {
  /** 地址栏里的目标路由（点下去那一刻就变） */
  route: FlatRouteId
  /** 正在显示的路由（退场结束才换） */
  renderedRoute: FlatRouteId
  routePhase: "idle" | "exiting" | "entering"
  /** 正在显示的页被功能锁挡住 */
  locked: boolean
}

/**
 * 工作台六页共用的一层氛围双光晕（右上主光 + 左下副光），由 FlatApp 直接渲染，永远挂着：
 * - 首次进入工作台页：320ms 淡入；
 * - 工作台 → 工作台：一直亮着，点下去那一刻就按目标页流色 520ms；
 * - 工作台 → 其他页：点下去就 180ms 淡出，开包 / 远征自己的光晕接棒；
 * - 其他页 → 工作台：换页之后才 320ms 淡入（不和远征光晕叠色），颜色在看不见时已先换好；
 * - 页面临时染色：只在本页生效，520ms 流色。
 */
export function WorkbenchAmbient({
  route,
  renderedRoute,
  routePhase,
  locked,
}: Props) {
  const tint = useWorkbenchTint()
  const active =
    isWorkbenchRoute(route) && isWorkbenchRoute(renderedRoute) && !locked
  // 颜色跟目标页走：工作台之间切换时退场期间就开始流色；离开工作台时保持原色淡出
  const colorRoute = isWorkbenchRoute(route) ? route : renderedRoute
  const settled = route === renderedRoute && routePhase !== "exiting"
  let style: CSSProperties | undefined
  if (isWorkbenchRoute(colorRoute)) {
    const glow =
      tint && settled && tint.route === colorRoute
        ? tint
        : { a: WB_THEMES[colorRoute].glowA, b: WB_THEMES[colorRoute].glowB }
    style = { "--wb-amb-1": glow.a, "--wb-amb-2": glow.b } as CSSProperties
  }
  return (
    <div
      className="wb-ambient"
      data-active={active ? "" : undefined}
      style={style}
      aria-hidden
    />
  )
}
