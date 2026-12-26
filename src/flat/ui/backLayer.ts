import { useEffect, useEffectEvent } from "react"

import { layerDepth, layersToClose, planLayerMove } from "./backLayerPlan"
import { isNarrow, subscribeNarrow } from "./narrow"

interface Layer {
  /** 打开时所在的页面；换页后留在旧页上的层不再占历史 */
  path: string
  close: () => void
}

/** 从别的页退回来时等页面挂好再对账：页面可能会把离开前的弹层重新打开 */
const ARRIVE_MS = 600
/** 自己发起的后退一直没有回音时，过这么久就当它结束了 */
const TRAVEL_MS = 500

/** 开着的层，后开的在后 */
const layers: Layer[] = []
let path = window.location.pathname
let settleTimer = 0
/** 自己发起的 history.go 还没落地 */
let travelTimer = 0
/** 刚按返回退过的条数 */
let ahead = 0
/** 收回途中带着的返回视图标记（cards/returnView.ts 写在被收掉的那条上） */
let carriedView: unknown
let queued: (() => void)[] = []

const here = () => layerDepth(window.history.state)
const openHere = () =>
  layers.filter((layer) => layer.path === window.location.pathname)

function scheduleSettle(delay = 0) {
  window.clearTimeout(settleTimer)
  settleTimer = window.setTimeout(settle, delay)
}

function travel(delta: number) {
  travelTimer = window.setTimeout(() => {
    // 退不动（前面没有记录了）：把标记摘掉，免得反复去退
    const { backLayer, chatDrawer, ...rest } = window.history.state ?? {}
    if (delta < 0 && (backLayer || chatDrawer))
      window.history.replaceState(rest, "")
    arrive()
  }, TRAVEL_MS)
  window.history.go(delta)
}

function arrive() {
  window.clearTimeout(travelTimer)
  travelTimer = 0
  if (carriedView !== undefined) {
    const state = window.history.state
    if (state?.returnView === undefined)
      window.history.replaceState({ ...state, returnView: carriedView }, "")
    carriedView = undefined
  }
  const runs = queued
  queued = []
  for (const run of runs) run()
  scheduleSettle()
}

/** 让历史和开着的层对上。总是晚一拍跑：同一拍里关一层又开一层、严格模式重复挂载都只看最后结果 */
function settle() {
  if (travelTimer) return
  const move = planLayerMove(here(), isNarrow() ? openHere().length : 0, ahead)
  ahead = 0
  if (move.kind === "go") {
    if (move.delta < 0) carriedView = window.history.state?.returnView
    travel(move.delta)
  } else if (move.kind === "push") {
    for (let i = 0; i < move.count; i += 1)
      window.history.pushState(
        { ...window.history.state, backLayer: here() + 1 },
        ""
      )
  } else if (
    // 聊天抽屉里点链接离开后，抽屉那条会留在原页上；退回来时抽屉已经关了，一起收掉
    window.history.state?.chatDrawer &&
    !document.querySelector(".chat-window")
  )
    travel(-1)
}

window.addEventListener("popstate", () => {
  const moved = window.location.pathname !== path
  path = window.location.pathname
  if (travelTimer) return arrive()
  if (moved) return scheduleSettle(ARRIVE_MS)
  if (isNarrow()) {
    const open = openHere()
    ahead = layersToClose(open.length, here())
    if (ahead > 0) for (const layer of open.slice(-ahead).reverse()) layer.close()
  }
  scheduleSettle()
})
subscribeNarrow(() => scheduleSettle())
// 弹层或聊天抽屉开着时刷新：它们没了，多压的那条还在
if (here() > 0 || window.history.state?.chatDrawer) scheduleSettle(ARRIVE_MS)

/** 正在收回历史时先别换页（会退错地方）：返回 true 表示 run 已排队，收完再跑 */
export function deferWhileTraveling(run: () => void): boolean {
  if (!travelTimer) return false
  queued.push(run)
  return true
}

/** 壳内换页后由 router 调用 */
export function layersNavigated() {
  path = window.location.pathname
}

/**
 * 手机上按返回只关最上面的弹层，不离开整页。open 为 true 时占一层，
 * 按返回时调用 onClose；用按钮、Esc、点遮罩关掉时，多压的历史自己收回。
 * onClose 里可以不关（正忙），这一层会留着。
 */
export function useBackLayer(open: boolean, onClose: () => void): void {
  const close = useEffectEvent(onClose)
  useEffect(() => {
    if (!open) return
    const layer: Layer = {
      path: window.location.pathname,
      close: () => close(),
    }
    layers.push(layer)
    scheduleSettle()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      scheduleSettle()
    }
  }, [open])
}
