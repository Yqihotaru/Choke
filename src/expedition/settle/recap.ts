import type { MapKind } from "@choke/shared/expedition/content"
import type { ExpeditionPoolCard, ExpeditionSettlement, ExpeditionView } from "@choke/shared/expedition/view"

/** 总结算画面要的全部数据：服务端的结算结果，加上结算前那份远征视图里的几样 */
export interface RunRecap {
  result: ExpeditionSettlement
  mapId: string
  mapName: string
  mapKind: MapKind
  pool: readonly ExpeditionPoolCard[]
  startedAt: string
  /** 结算完成时的本机时间（毫秒） */
  settledAt: number
  /** 本趟最后一场战斗的背景图名；没打过是 null */
  background: string | null
}

const BG_KEY = "choke:xp-last-bg"

/**
 * 记住本趟最后一场战斗的背景。view.battle 只有当前格子的战斗，
 * 走到剧情或终点就没了，所以每次拿到新视图时记一下，刷新页面也还在。
 */
export function rememberBattleBackground(view: ExpeditionView) {
  if (!view.battle) return
  const next = `${view.id}:${view.battle.encounter.background}`
  try {
    if (window.sessionStorage.getItem(BG_KEY) !== next) window.sessionStorage.setItem(BG_KEY, next)
  } catch {
    /* 存不了就用章节背景 */
  }
}

function lastBattleBackground(view: ExpeditionView): string | null {
  if (view.battle) return view.battle.encounter.background
  try {
    const saved = window.sessionStorage.getItem(BG_KEY)
    const prefix = `${view.id}:`
    return saved?.startsWith(prefix) ? saved.slice(prefix.length) : null
  } catch {
    return null
  }
}

/** 结算 / 放弃的请求成功后立刻调用；view 是结算前的那份 */
export function runRecap(result: ExpeditionSettlement, view: ExpeditionView, mapName: string): RunRecap {
  return {
    result,
    mapId: view.mapId,
    mapName,
    mapKind: view.map.kind,
    pool: view.pool,
    startedAt: view.startedAt,
    settledAt: Date.now(),
    background: lastBattleBackground(view),
  }
}
