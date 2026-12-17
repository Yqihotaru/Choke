import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { ApiError } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { refreshQuests } from "@/flat/quests/store"
import { refreshSupply } from "@/flat/supply/store"
import { mapName as mapDisplayName } from "@/i18n/maps"
import { useT } from "@/i18n/messages"
import { flushTutorialQueue, refreshProgress } from "@/tutorial/store"
import { setExpeditionScreen, setRunningMap } from "@/flat/tutorial/page-signals"
import type { ExpeditionPoolCard, ExpeditionSettlement, ExpeditionView } from "@choke/shared/expedition/view"

import {
  abandonExpedition,
  fetchCurrentExpedition,
  fetchExpeditionMaps,
  resumeExpedition,
  settleExpedition,
  suspendExpedition,
  type MapListing,
} from "@/expedition/api"
import { Fight } from "./Fight"
import { createCardPool } from "./cards"
import { getChapterVisual, type ChapterVisual } from "./chapterThemes"
import { LineupPicker } from "@/desk/expedition/LineupPicker"
import { Lobby } from "./Lobby"
import { Prepare } from "./Prepare"
import { RunView, type RunMenu } from "./RunView"
import { Settlement } from "./Settlement"
import { errorText } from "./util"
import "./expedition.css"

type Screen =
  | { name: "lobby" }
  | { name: "prepare"; map: MapListing }
  | { name: "run"; view: ExpeditionView }
  | { name: "settled"; result: ExpeditionSettlement; mapName: string; pool: readonly ExpeditionPoolCard[] }

const lobbyCache = new Map<string, { maps: MapListing[]; current: ExpeditionView | null }>()

/** 扁平外壳内的远征状态机；未结束的远征始终留在大厅横幅里。 */
export function ExpeditionPage() {
  const { user, notify, refreshUser, refreshPacks } = useFlat()
  const t = useT()
  const cached = lobbyCache.get(user.id)
  const [screen, setScreen] = useState<Screen>({ name: "lobby" })
  const [maps, setMaps] = useState<MapListing[] | null>(() => cached?.maps ?? null)
  const [mapsError, setMapsError] = useState<string | null>(null)
  const [current, setCurrent] = useState<ExpeditionView | null>(() => cached?.current ?? null)
  const [inBattle, setInBattle] = useState(false)
  const [lineupBusy, setLineupBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [abandonTarget, setAbandonTarget] = useState<string | null>(null)
  const [ambient, setAmbient] = useState<{ primary: string; secondary: string; phase: "idle" | "exiting" } | null>(null)
  const [bgHost] = useState<Element | null>(() =>
    typeof document !== "undefined" ? document.querySelector(".flat-app--arcade") : null,
  )
  const lobbyRequest = useRef(0)
  const hadCurrent = useRef(Boolean(cached?.current))

  const cardPool = useMemo(() => createCardPool(user.id), [user.id])
  useEffect(() => cardPool.clear, [cardPool])

  const handleLobbyAmbient = useCallback((visual: ChapterVisual | null, phase: "idle" | "exiting") => {
    if (!visual) return
    // getChapterVisual 每次返回新对象，值没变时保留旧状态，避免 Lobby 的 effect 与父组件互相触发无限重渲染
    setAmbient((prev) =>
      prev && prev.primary === visual.ambientPrimary && prev.secondary === visual.ambientSecondary && prev.phase === phase
        ? prev
        : { primary: visual.ambientPrimary, secondary: visual.ambientSecondary, phase },
    )
  }, [])

  const refreshMapsAfterFinalization = useCallback(async () => {
    const requestId = ++lobbyRequest.current
    try {
      const nextMaps = await fetchExpeditionMaps(user.id)
      if (requestId !== lobbyRequest.current) return
      setMaps(nextMaps)
      setMapsError(null)
      lobbyCache.set(user.id, { maps: nextMaps, current: null })
    } catch (reason) {
      if (requestId !== lobbyRequest.current) return
      setMaps(null)
      setMapsError(errorText(reason))
    }
  }, [user.id])

  /** 结算、放弃或到期后同步钱包、经验和任务，再取回最新地图进度。 */
  const refreshAfterFinalization = useCallback(async () => {
    refreshUser()
    refreshPacks()
    // 先等排队中的教程推进落库，再取进度：否则在途请求会让回包只同步等级，序章步骤推不过去
    await flushTutorialQueue()
    await Promise.allSettled([refreshProgress(user.id), refreshQuests(), refreshSupply()])
    await refreshMapsAfterFinalization()
  }, [refreshMapsAfterFinalization, refreshPacks, refreshUser, user.id])

  /** 进页和重试时一并读取当前远征与地图；序号阻止过期回包盖住较新的操作。 */
  const loadLobby = useCallback(async () => {
    const requestId = ++lobbyRequest.current
    let loadedCurrent: ExpeditionView | null = null
    let currentError: string | null = null
    try {
      loadedCurrent = await fetchCurrentExpedition(user.id)
    } catch (reason) {
      currentError = errorText(reason)
    }
    if (requestId !== lobbyRequest.current) return

    if (currentError === null) {
      const expired = hadCurrent.current && loadedCurrent === null
      hadCurrent.current = loadedCurrent !== null
      setCurrent(loadedCurrent)
      // 有进行中的远征时，续局只需要服务端保存的阵容。
      if (!loadedCurrent) void cardPool.load().catch(() => {})
      if (expired) {
        // 当前接口会顺便结算到期远征；其奖励走邮件，但经验和地图进度已经改变。
        await refreshAfterFinalization()
        return
      }
    }

    try {
      const nextMaps = await fetchExpeditionMaps(user.id)
      if (requestId !== lobbyRequest.current) return
      if (currentError !== null) throw new Error(currentError)
      setMaps(nextMaps)
      setMapsError(null)
      lobbyCache.set(user.id, { maps: nextMaps, current: loadedCurrent })
    } catch (reason) {
      if (requestId !== lobbyRequest.current) return
      if (!lobbyCache.has(user.id)) setMaps(null)
      setMapsError(errorText(reason))
    }
  }, [cardPool, refreshAfterFinalization, user.id])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadLobby(), 0)
    return () => {
      window.clearTimeout(timer)
      lobbyRequest.current += 1
    }
  }, [loadLobby])

  const screenKey = screen.name === "prepare"
    ? `prepare:${screen.map.id}`
    : screen.name === "run"
      ? `run:${inBattle ? screen.view.battle?.lineup.length === 0 ? "lineup" : "fight" : "map"}`
      : screen.name
  useLayoutEffect(() => {
    const main = document.querySelector(".flat-main")
    if (main) main.scrollTop = 0
  }, [screenKey])

  // 告诉新手引导卡远征在哪个画面：序章打着时它收成状态胶囊，结算没看完不弹毕业总结卡
  const screenMapId = screen.name === "run" ? screen.view.mapId : screen.name === "prepare" ? screen.map.id : null
  useEffect(() => {
    setExpeditionScreen(screen.name, screenMapId)
  }, [screen.name, screenMapId])
  useEffect(() => () => setExpeditionScreen(null), [])
  // 告诉新手引导卡有没有没打完的远征：打着的那张，或者大厅横幅上暂离的那张；大厅还没读到时先不改
  const runningMap =
    screen.name === "run"
      ? screen.view.mapId
      : screen.name === "settled"
        ? null
        : current
          ? current.mapId
          : maps === null
            ? undefined
            : null
  useEffect(() => {
    if (runningMap !== undefined) setRunningMap(runningMap)
  }, [runningMap])

  const finish = async (result: ExpeditionSettlement, mapName: string, pool: readonly ExpeditionPoolCard[]) => {
    setCurrent(null)
    hadCurrent.current = false
    setInBattle(false)
    cardPool.clear()
    setScreen({ name: "settled", result, mapName, pool })
    await refreshAfterFinalization()
  }

  const acting = useRef(false)
  const runAction = async (job: () => Promise<void>) => {
    if (acting.current) return
    acting.current = true
    setBusy(true)
    setActionError(null)
    try {
      await job()
    } catch (reason) {
      const message = errorText(reason)
      setActionError(message)
      notify(message, "error")
      if (reason instanceof ApiError && (reason.code === "expedition_expired" || reason.code === "no_expedition")) {
        setCurrent(null)
        hadCurrent.current = false
        setAbandonTarget(null)
        setInBattle(false)
        setScreen({ name: "lobby" })
        void refreshAfterFinalization()
      }
    } finally {
      acting.current = false
      setBusy(false)
    }
  }

  const resume = () => {
    if (!current) return
    const saved = current
    void runAction(async () => {
      lobbyRequest.current += 1
      cardPool.clear()
      const view = saved.status === "suspended" ? await resumeExpedition(user.id) : saved
      hadCurrent.current = true
      setCurrent(null)
      setActionError(null)
      setInBattle(false)
      setScreen({ name: "run", view })
    })
  }

  const suspend = () => {
    if (screen.name !== "run") return
    void runAction(async () => {
      const saved = await suspendExpedition(user.id)
      hadCurrent.current = true
      setCurrent(saved)
      setInBattle(false)
      setScreen({ name: "lobby" })
    })
  }

  const settle = () => {
    const mapName = screen.name === "run" ? mapDisplayName(screen.view.mapId, screen.view.map.name) : current ? mapDisplayName(current.mapId, current.map.name) : t("exp.lobby.title")
    const pool = screen.name === "run" ? screen.view.pool : current?.pool ?? []
    void runAction(async () => {
      await finish(await settleExpedition(user.id), mapName, pool)
    })
  }

  const requestAbandon = (mapName: string) => {
    setActionError(null)
    setAbandonTarget(mapName)
  }

  const confirmAbandon = () => {
    const mapName = abandonTarget ?? t("exp.lobby.title")
    const pool = screen.name === "run" ? screen.view.pool : current?.pool ?? []
    void runAction(async () => {
      const result = await abandonExpedition(user.id)
      setAbandonTarget(null)
      await finish(result, mapName, pool)
    })
  }

  const onView = (view: ExpeditionView) => {
    setScreen({ name: "run", view })
  }

  const onDone = () => {
    setScreen({ name: "lobby" })
    void cardPool.load().catch(() => {})
    setInBattle(false)
  }

  const abandonDialog = abandonTarget !== null && (
    <FlatDialog title={t("page.abandonTitle")} onClose={() => setAbandonTarget(null)} busy={busy}>
      <p className="bk-note">
        {t("page.abandonBody", { name: abandonTarget })}
      </p>
      {actionError && <p className="bk-error" role="alert">{actionError}</p>}
      <div className="xp-dialog-actions">
        <button type="button" className="bk-btn" disabled={busy} onClick={() => setAbandonTarget(null)}>
          {t("page.thinkAgain")}
        </button>
        <button type="button" className="bk-btn bk-btn--ghost xp-danger" disabled={busy} onClick={confirmAbandon}>
          {busy ? t("page.abandoning") : t("page.confirmAbandon")}
        </button>
      </div>
    </FlatDialog>
  )

  const prepareVisual = screen.name === "prepare" ? getChapterVisual(screen.map, 0) : null
  const ambientPortal =
    (screen.name === "lobby" || screen.name === "prepare") && (prepareVisual || ambient)
      ? createPortal(
          <div
            className="xp-acc-ambient"
            data-kind-phase={screen.name === "lobby" ? (ambient?.phase ?? "idle") : "idle"}
            style={
              {
                "--xp-acc-ambient-1": prepareVisual ? prepareVisual.ambientPrimary : ambient!.primary,
                "--xp-acc-ambient-2": prepareVisual ? prepareVisual.ambientSecondary : ambient!.secondary,
              } as CSSProperties
            }
            aria-hidden="true"
          />,
          bgHost ?? document.body,
        )
      : null

  if (screen.name === "prepare") {
    return (
      <>
        {ambientPortal}
        <Prepare
          userId={user.id}
          cardPool={cardPool}
          map={screen.map}
          onBack={() => setScreen({ name: "lobby" })}
          onStarted={(view) => {
            lobbyRequest.current += 1
            cardPool.clear()
            hadCurrent.current = true
            setCurrent(null)
            setActionError(null)
            setInBattle(false)
            setScreen({ name: "run", view })
          }}
        />
      </>
    )
  }

  if (screen.name === "run" && inBattle && screen.view.battle?.lineup.length) {
    return <>
      <Fight
        key={`${screen.view.battle.nodeId}:${screen.view.battle.seed}`}
        userId={user.id}
        userName={user.username}
        view={screen.view}
        onView={onView}
        onExit={() => setInBattle(false)}
        onSettle={settle}
        onAbandon={() => requestAbandon(mapDisplayName(screen.view.mapId, screen.view.map.name))}
      />
      {abandonDialog}
      {actionError && abandonTarget === null && (
        <FlatDialog title={t("page.opFailed")} onClose={() => setActionError(null)}>
          <p className="bk-error" role="alert">{actionError}</p>
          <div className="xp-dialog-actions">
            <button type="button" className="bk-btn" onClick={() => setActionError(null)}>{t("page.gotIt")}</button>
          </div>
        </FlatDialog>
      )}
    </>
  }

  if (screen.name === "run") {
    const menu: RunMenu = {
      busy,
      error: actionError,
      onSuspend: suspend,
      onSettle: settle,
      onAbandon: () => requestAbandon(mapDisplayName(screen.view.mapId, screen.view.map.name)),
    }
    return <>
      <RunView userId={user.id} view={screen.view} onView={onView} menu={menu} onEnterBattle={() => setInBattle(true)} />
      {inBattle && screen.view.battle?.lineup.length === 0 && (
        <FlatDialog className="xp-lineup-dialog" title={t("line.title")} busy={lineupBusy} onClose={() => setInBattle(false)}>
          <LineupPicker
            userId={user.id}
            view={screen.view}
            onView={onView}
            onBack={() => setInBattle(false)}
            onBusyChange={setLineupBusy}
          />
        </FlatDialog>
      )}
      {abandonDialog}
    </>
  }

  if (screen.name === "settled") {
    return <Settlement result={screen.result} mapName={screen.mapName} pool={screen.pool} onDone={onDone} />
  }

  return <>
    {ambientPortal}
    {actionError && abandonTarget === null && (
      <FlatDialog title={t("page.opFailed")} onClose={() => setActionError(null)}>
        <p className="bk-error" role="alert">{actionError}</p>
        <div className="xp-dialog-actions">
          <button type="button" className="bk-btn" onClick={() => setActionError(null)}>{t("page.gotIt")}</button>
        </div>
      </FlatDialog>
    )}
    <Lobby
      userId={user.id}
      maps={maps}
      mapsError={mapsError}
      onRetry={() => void loadLobby()}
      current={current}
      busy={busy}
      onResume={resume}
      onSettle={settle}
      onAbandon={() => requestAbandon(current ? mapDisplayName(current.mapId, current.map.name) : t("exp.lobby.title"))}
      onPick={(map) => {
        setActionError(null)
        setScreen({ name: "prepare", map })
      }}
      onAmbientChange={handleLobbyAmbient}
    />
    {abandonDialog}
  </>
}
