import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { ApiError } from "@/desk/session/api"
import {
  abandonExpedition,
  fetchCurrentExpedition,
  fetchExpeditionMaps,
  resumeExpedition,
  settleExpedition,
  suspendExpedition,
  type MapListing,
} from "@/expedition/api"
import { rememberBattleBackground, runRecap, type RunRecap } from "@/expedition/settle/recap"
import { shouldRestoreBattleResult } from "@/expedition/settle/restoreBattleResult"
import { mapName } from "@/i18n/maps"
import type { ExpeditionSettlement, ExpeditionView } from "@choke/shared/expedition/view"

import { errorText } from "./util"

/** 桌上远征处在哪一步：书里看大厅 / 准备；地图铺在桌上；结算印在书里远征章的书页上 */
export type DeskRunScreen =
  | { name: "lobby" }
  | { name: "map"; view: ExpeditionView }
  | { name: "settled"; recap: RunRecap }

export interface DeskRun {
  maps: MapListing[] | null
  mapsError: string | null
  /** 没结束的那一次（进行中 / 保存退出）；地图铺开时这里也是同一份 */
  current: ExpeditionView | null
  screen: DeskRunScreen
  busy: boolean
  error: string | null
  clearError: () => void
  reload: () => void
  /** 出征成功：直接铺开地图 */
  started: (view: ExpeditionView) => void
  resume: () => void
  /** 收起地图 = 保存并退出 */
  suspend: () => void
  settle: () => void
  abandon: () => void
  /** 地图上走格、剧情、战斗回包 */
  update: (view: ExpeditionView) => void
  /** 结算页点「收下」：回地图目录 */
  closeSettlement: () => void
}

/**
 * 桌上远征的状态：书里的远征章节和桌上铺开的地图共用这一份。
 * 规则都在服务端，这里只管什么时候取、取回来放哪。
 * afterFinal：结算 / 放弃 / 到期后，钱包、经验、卡包这些要刷新。
 * onSettled：自己结算 / 放弃拿到结果后调用，桌面借它把书翻到远征章看结算。
 */
export function useDeskRun(userId: string | null, afterFinal: () => void, onSettled: () => void): DeskRun {
  const [maps, setMaps] = useState<MapListing[] | null>(null)
  const [mapsError, setMapsError] = useState<string | null>(null)
  const [current, setCurrent] = useState<ExpeditionView | null>(null)
  const [screen, setScreen] = useState<DeskRunScreen>({ name: "lobby" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)
  const had = useRef(false)
  const afterFinalRef = useRef(afterFinal)
  const onSettledRef = useRef(onSettled)
  useEffect(() => {
    afterFinalRef.current = afterFinal
    onSettledRef.current = onSettled
  }, [afterFinal, onSettled])

  const load = useCallback(async (id: string) => {
    const seq = ++request.current
    try {
      const [view, list] = await Promise.all([fetchCurrentExpedition(id), fetchExpeditionMaps(id)])
      if (seq !== request.current) return
      // 上次还有、这次没了：到点被服务端自动结算了，奖励走邮件
      if (had.current && view === null) afterFinalRef.current()
      had.current = view !== null
      setCurrent(view)
      if (view && shouldRestoreBattleResult(view)) setScreen({ name: "map", view })
      setMaps(list)
      setMapsError(null)
    } catch (reason) {
      if (seq !== request.current) return
      setMapsError(errorText(reason))
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    const timer = window.setTimeout(() => void load(userId), 0)
    return () => {
      window.clearTimeout(timer)
      request.current += 1
    }
  }, [userId, load])

  const reload = useCallback(() => {
    if (userId) void load(userId)
  }, [userId, load])

  const acting = useRef(false)
  const run = useCallback(
    async (job: () => Promise<void>) => {
      if (acting.current) return
      acting.current = true
      setBusy(true)
      setError(null)
      try {
        await job()
      } catch (reason) {
        setError(errorText(reason))
        // 远征已经没了（到期 / 别处结算）：回到大厅重新取
        if (reason instanceof ApiError && (reason.code === "expedition_expired" || reason.code === "no_expedition")) {
          had.current = false
          setCurrent(null)
          setScreen({ name: "lobby" })
          afterFinalRef.current()
          reload()
        }
      } finally {
        acting.current = false
        setBusy(false)
      }
    },
    [reload],
  )

  const finish = useCallback(
    (result: ExpeditionSettlement, from: ExpeditionView) => {
      had.current = false
      setCurrent(null)
      setScreen({ name: "settled", recap: runRecap(result, from, mapName(from.mapId, from.map.name)) })
      afterFinalRef.current()
      onSettledRef.current()
      reload()
    },
    [reload],
  )

  const update = useCallback((view: ExpeditionView) => {
    rememberBattleBackground(view)
    had.current = true
    setCurrent(view)
    setScreen({ name: "map", view })
  }, [])

  return useMemo<DeskRun>(() => ({
    maps,
    mapsError,
    current,
    screen,
    busy,
    error,
    clearError: () => setError(null),
    reload,
    started: update,
    update,
    resume: () => {
      if (!userId || !current) return
      const saved = current
      void run(async () => update(saved.status === "suspended" ? await resumeExpedition(userId) : saved))
    },
    suspend: () => {
      if (!userId) return
      void run(async () => {
        const saved = await suspendExpedition(userId)
        setCurrent(saved)
        setScreen({ name: "lobby" })
      })
    },
    settle: () => {
      if (!userId || !current) return
      const from = current
      void run(async () => finish(await settleExpedition(userId), from))
    },
    abandon: () => {
      if (!userId || !current) return
      const from = current
      void run(async () => finish(await abandonExpedition(userId), from))
    },
    closeSettlement: () => setScreen({ name: "lobby" }),
  }), [maps, mapsError, current, screen, busy, error, reload, update, userId, run, finish])
}
