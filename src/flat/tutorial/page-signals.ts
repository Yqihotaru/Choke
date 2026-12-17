import { useSyncExternalStore } from "react"

/**
 * 页面告诉新手引导卡的状态（单向：页面写，引导卡读）。
 * - 远征页现在在哪个画面：序章打着、刚结算的时候引导卡先藏起来，结算没看完不弹毕业总结卡；
 * - 有没有没打完的远征、是哪张图：离开远征页也留着，引导卡在别的页也知道序章已经开打，讲「继续远征」；
 * - 开包页的翻牌层开没开着：开够包也要等结算层关掉才算这一步做完，打勾才看得见。
 * 远征画面和开包层在页面卸下时要清回默认值，免得引导卡以为还在远征页、还在开包。
 */

export type ExpeditionScreenName = "lobby" | "prepare" | "run" | "settled"

export interface ExpeditionScreen {
  name: ExpeditionScreenName
  /** 正在准备 / 正在打 / 刚结算的地图；大厅是 null */
  mapId: string | null
}

const listeners = new Set<() => void>()
let expedition: ExpeditionScreen | null = null
let packsDealing = false
let runningMap: string | null = null

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 远征页换画面时调；卸下时传 null。结算画面不传地图时沿用刚才打的那张 */
export function setExpeditionScreen(
  name: ExpeditionScreenName | null,
  mapId: string | null = null
) {
  const next: ExpeditionScreen | null =
    name === null
      ? null
      : {
          name,
          mapId:
            mapId ?? (name === "settled" ? (expedition?.mapId ?? null) : null),
        }
  if (next?.name === expedition?.name && next?.mapId === expedition?.mapId)
    return
  expedition = next
  emit()
}

export function useExpeditionScreen(): ExpeditionScreen | null {
  return useSyncExternalStore(subscribe, () => expedition)
}

/** 开包页：正在开包或者翻牌结算层开着时为 true；卸下时传 false */
export function setPacksDealing(dealing: boolean) {
  if (dealing === packsDealing) return
  packsDealing = dealing
  emit()
}

export function usePacksDealing(): boolean {
  return useSyncExternalStore(subscribe, () => packsDealing)
}

/** 远征页：没打完的远征在哪张图（正在打或者暂离），没有就是 null。卸下时不清 */
export function setRunningMap(mapId: string | null) {
  if (mapId === runningMap) return
  runningMap = mapId
  emit()
}

export function useRunningMap(): string | null {
  return useSyncExternalStore(subscribe, () => runningMap)
}
