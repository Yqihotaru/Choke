import type { ExpeditionView } from "@choke/shared/expedition/view"

const KEY = "choke:xp-result-reload"

export function battleResultId(view: ExpeditionView): string | null {
  const battle = view.battle
  if (!battle || (battle.status !== "won" && battle.status !== "lost")) return null
  return `${view.id}:${battle.nodeId}:${battle.seed}:${battle.retries}:${battle.status}`
}

export function shouldRestoreBattleResult(view: ExpeditionView): boolean {
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  if (navigation?.type !== "reload") return false
  try {
    const id = battleResultId(view)
    return id !== null && sessionStorage.getItem(KEY) === id
  } catch {
    return false
  }
}

/** 只在页面离开时记住已保存的终局，局内主动点返回地图不会写这个标记。 */
export function trackBattleResultReload(id: string): () => void {
  try {
    if (sessionStorage.getItem(KEY) === id) sessionStorage.removeItem(KEY)
  } catch {
    return () => undefined
  }
  const remember = () => {
    try {
      sessionStorage.setItem(KEY, id)
    } catch {
      // 存储不可用时仍可从地图继续远征。
    }
  }
  window.addEventListener("pagehide", remember)
  return () => window.removeEventListener("pagehide", remember)
}
