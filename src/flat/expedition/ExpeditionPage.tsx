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
import type { ExpeditionSettlement, ExpeditionView } from "@choke/shared/expedition/view"

import {
  abandonExpedition,
  fetchCurrentExpedition,
  fetchExpeditionMaps,
  resumeExpedition,
  settleExpedition,
  submitLineup,
  suspendExpedition,
  type MapListing,
} from "@/expedition/api"
import { Fight } from "@/expedition/Fight"
import { createCardPool } from "./cards"
import { getChapterVisual, type ChapterVisual } from "@/expedition/chapterThemes"
import { LineupPicker } from "@/desk/expedition/LineupPicker"
import { defaultBattleLineup } from "@/desk/expedition/memory"
import { Lobby } from "./Lobby"
import { Prepare } from "./Prepare"
import { BattleSlashCurtain, type BattleSlashTone } from "@/expedition/BattleSlashCurtain"
import { kindOf, layoutMap, stepCountOf } from "@/expedition/layout"
import { RunView, type RunMenu } from "@/expedition/RunView"
import { ms, TIMING, type BannerRect } from "@/expedition/resumeTransition"
import { expeditionIsTutorial } from "@/battle/host"
import { rememberBattleBackground, runRecap, type RunRecap } from "@/expedition/settle/recap"
import { shouldRestoreBattleResult } from "@/expedition/settle/restoreBattleResult"
import { RunSettlement } from "@/expedition/settle/RunSettlement"
import { errorText } from "./util"
import "./expedition.css"
import "./run-skin.css"

type Screen =
  | { name: "lobby" }
  | { name: "prepare"; map: MapListing }
  | { name: "run"; view: ExpeditionView }
  | { name: "settled"; recap: RunRecap }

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
  const [settleTarget, setSettleTarget] = useState<string | null>(null)
  const [ambient, setAmbient] = useState<{ primary: string; secondary: string; phase: "idle" | "exiting" } | null>(null)
  const [bgHost] = useState<Element | null>(() =>
    typeof document !== "undefined" ? document.querySelector(".flat-app--arcade") : null,
  )
  const [resumingLobby, setResumingLobby] = useState(false)
  const [curtainRect, setCurtainRect] = useState<BannerRect | null>(null)
  const [enterChoreo, setEnterChoreo] = useState(false)
  const choreoTimers = useRef<number[]>([])
  const pendingResumeView = useRef<ExpeditionView | null>(null)
  const [slashInfo, setSlashInfo] = useState<{
    tone: BattleSlashTone
    step: number
    title: string
    subtitle?: string
    phase: "closing" | "opening"
  } | null>(null)
  const [slashMinHold, setSlashMinHold] = useState(false)
  const [slashBattleReady, setSlashBattleReady] = useState(false)
  const [fightReveal, setFightReveal] = useState(false)
  const slashTimers = useRef<number[]>([])

  const clearSlashTimers = useCallback(() => {
    for (const id of slashTimers.current) window.clearTimeout(id)
    slashTimers.current = []
  }, [])

  useEffect(() => () => clearSlashTimers(), [clearSlashTimers])

  const clearChoreoTimers = useCallback(() => {
    for (const id of choreoTimers.current) window.clearTimeout(id)
    choreoTimers.current = []
  }, [])

  const skipChoreo = useCallback(() => {
    clearChoreoTimers()
    setResumingLobby(false)
    setCurtainRect(null)
    setEnterChoreo(false)
    const pending = pendingResumeView.current
    if (pending) {
      pendingResumeView.current = null
      setCurrent(null)
      setActionError(null)
      setInBattle(false)
      setScreen({ name: "run", view: pending })
    }
  }, [clearChoreoTimers])

  useEffect(() => () => clearChoreoTimers(), [clearChoreoTimers])

  useEffect(() => {
    if (!resumingLobby && !curtainRect && !enterChoreo) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === " ") {
        event.preventDefault()
        skipChoreo()
      }
    }
    const onPointer = () => skipChoreo()
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointer)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointer)
    }
  }, [resumingLobby, curtainRect, enterChoreo, skipChoreo])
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
  const refreshAfterFinalization = useCallback(async (requestId?: number) => {
    refreshUser()
    refreshPacks()
    // 先等排队中的教程推进落库，再取进度：否则在途请求会让回包只同步等级，序章步骤推不过去
    await flushTutorialQueue()
    await Promise.allSettled([refreshProgress(user.id), refreshQuests(), refreshSupply()])
    if (requestId === undefined || requestId === lobbyRequest.current) await refreshMapsAfterFinalization()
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
      if (loadedCurrent && shouldRestoreBattleResult(loadedCurrent)) {
        setCurrent(null)
        setScreen({ name: "run", view: loadedCurrent })
        setInBattle(true)
      } else {
        setCurrent(loadedCurrent)
      }
      // 有进行中的远征时，续局只需要服务端保存的阵容。
      if (!loadedCurrent) void cardPool.load().catch(() => {})
      if (expired) {
        // 当前接口会顺便结算到期远征；其奖励走邮件，但经验和地图进度已经改变。
        await refreshAfterFinalization(requestId)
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

  useLayoutEffect(() => {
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

  const finish = async (result: ExpeditionSettlement, mapName: string, from: ExpeditionView) => {
    setCurrent(null)
    hadCurrent.current = false
    setInBattle(false)
    cardPool.clear()
    setScreen({ name: "settled", recap: runRecap(result, from, mapName) })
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
    if (!current || resumingLobby) return
    const saved = current
    const bannerEl = document.querySelector<HTMLElement>(".xp-hud-banner")
    const rect: BannerRect | null = bannerEl
      ? (() => {
          const r = bannerEl.getBoundingClientRect()
          return { left: r.left, top: r.top, width: r.width, height: r.height }
        })()
      : null

    void runAction(async () => {
      lobbyRequest.current += 1
      cardPool.clear()
      const view = saved.status === "suspended" ? await resumeExpedition(user.id) : saved
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      if (reduced || !rect || rect.width <= 0 || rect.height <= 0) {
        hadCurrent.current = true
        setCurrent(null)
        setActionError(null)
        setInBattle(false)
        setScreen({ name: "run", view })
        return
      }

      clearChoreoTimers()
      hadCurrent.current = true
      pendingResumeView.current = view
      setResumingLobby(true)

      // 750ms: 挂载全屏 FLIP 展开遮罩并切换 RunView（藏在遮罩下方同步启动编排时间轴）
      const tExpand = window.setTimeout(() => {
        pendingResumeView.current = null
        setResumingLobby(false)
        setCurtainRect(rect)
        setEnterChoreo(true)
        setCurrent(null)
        setActionError(null)
        setInBattle(false)
        setScreen({ name: "run", view })
      }, ms(TIMING.expandStart))

      // 2050ms: 边框与遮罩已完全淡出，彻底卸载 fixed 遮罩层避免拦截事件
      const tCurtainOff = window.setTimeout(() => {
        setCurtainRect(null)
      }, ms(TIMING.borderFadeStart + TIMING.borderFadeDur + 150))

      // 4650ms: 整套入场编排结束，回到静止终态
      const tDone = window.setTimeout(() => {
        setEnterChoreo(false)
      }, ms(TIMING.totalDur))

      choreoTimers.current = [tExpand, tCurtainOff, tDone]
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

  const executeSettle = (mapName: string) => {
    const from = screen.name === "run" ? screen.view : current
    if (!from) return
    void runAction(async () => {
      const result = await settleExpedition(user.id)
      setSettleTarget(null)
      await finish(result, mapName, from)
    })
  }

  const settle = () => {
    const mapName = screen.name === "run" ? mapDisplayName(screen.view.mapId, screen.view.map.name) : current ? mapDisplayName(current.mapId, current.map.name) : t("exp.lobby.title")
    const atEnd = screen.name === "run" ? screen.view.atEnd : Boolean(current?.atEnd)
    setActionError(null)
    // 通关结算不用再问；中途结算才弹提前结算确认
    if (atEnd) {
      executeSettle(mapName)
      return
    }
    setSettleTarget(mapName)
  }

  const confirmSettle = () => {
    executeSettle(settleTarget ?? t("exp.lobby.title"))
  }

  const requestAbandon = (mapName: string) => {
    setActionError(null)
    setAbandonTarget(mapName)
  }

  const confirmAbandon = () => {
    const mapName = abandonTarget ?? t("exp.lobby.title")
    const from = screen.name === "run" ? screen.view : current
    if (!from) return
    void runAction(async () => {
      const result = await abandonExpedition(user.id)
      setAbandonTarget(null)
      await finish(result, mapName, from)
    })
  }

  const onView = (view: ExpeditionView) => {
    rememberBattleBackground(view)
    setScreen({ name: "run", view })
  }

  const enterBattle = () => {
    if (screen.name !== "run" || inBattle || acting.current || slashTimers.current.length > 0) return
    const battle = screen.view.battle
    if (!battle) return
    const currentView = screen.view
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

    const launchImmediate = () => {
      if (battle.lineup.length > 0) {
        setInBattle(true)
        return
      }
      const lineup = defaultBattleLineup(user.id, currentView)
      void runAction(async () => {
        const next = await submitLineup(user.id, lineup)
        setScreen({ name: "run", view: next })
        setInBattle(true)
      })
    }

    if (reduced) {
      launchImmediate()
      return
    }

    clearSlashTimers()
    const node = currentView.map.nodes[currentView.position]
    const kind = node ? kindOf(node) : "battle"
    const enemy = battle.encounter.enemy
    const tone: BattleSlashTone =
      kind === "boss" || enemy.tier === "boss"
        ? "boss"
        : kind === "danger" || enemy.tier === "elite"
          ? "elite"
          : "normal"
    const layout = layoutMap(currentView.map)
    const step = stepCountOf(layout, currentView.position)
    const preview = currentView.nodePreviews[currentView.position]
    const title = preview?.encounter?.name ?? enemy.name

    setSlashMinHold(false)
    setSlashBattleReady(false)
    setSlashInfo({
      tone,
      step,
      title,
      subtitle: battle.encounter.stars.length > 0 ? `★ ${battle.encounter.stars.length} 挑战` : undefined,
      phase: "closing",
    })

    // 门控 1：合拢(360ms) + 最少停留(900ms) = 1260ms
    const tHold = window.setTimeout(() => {
      setSlashMinHold(true)
    }, 1260)
    slashTimers.current = [tHold]

    // 门控 2：后台同步触发真实进战状态/阵容提交
    if (battle.lineup.length > 0) {
      setInBattle(true)
      setSlashBattleReady(true)
    } else {
      const lineup = defaultBattleLineup(user.id, currentView)
      void (async () => {
        if (acting.current) return
        acting.current = true
        setBusy(true)
        setActionError(null)
        try {
          const next = await submitLineup(user.id, lineup)
          setScreen({ name: "run", view: next })
          setInBattle(true)
          setSlashBattleReady(true)
        } catch (reason) {
          clearSlashTimers()
          setSlashInfo(null)
          setSlashMinHold(false)
          setSlashBattleReady(false)
          setActionError(reason instanceof Error ? reason.message : t("util.error"))
        } finally {
          acting.current = false
          setBusy(false)
        }
      })()
    }
  }

  // 双门控（最少展示时间 && 战斗就绪）同时满足后，拉开斜拉门揭示战斗界面
  useEffect(() => {
    if (!slashInfo || slashInfo.phase !== "closing" || !slashMinHold || !slashBattleReady) return
    const tOpen = window.setTimeout(() => {
      setFightReveal(true)
      setSlashInfo((prev) => (prev ? { ...prev, phase: "opening" } : null))
    }, 0)
    const tDone = window.setTimeout(() => {
      slashTimers.current = []
      setSlashInfo(null)
      setSlashMinHold(false)
      setSlashBattleReady(false)
      setFightReveal(false)
    }, 480)
    slashTimers.current.push(tOpen, tDone)
  }, [slashInfo, slashMinHold, slashBattleReady])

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

  const settleDialog = settleTarget !== null && (
    <FlatDialog title="确认到此结算？" onClose={() => { if (!busy) setSettleTarget(null) }}>
      <p>提前结算会立刻结束「{settleTarget}」本次远征，可带走已获奖励，但会错过关底首通卡包与通关经验。</p>
      <p className="bk-note">如果你刚在战斗中落败，也可以返回战斗画面选择「免费重试本战（不丢进度）」。</p>
      {actionError && <p className="bk-error" role="alert">{actionError}</p>}
      <div className="xp-dialog-actions">
        <button type="button" className="bk-btn" disabled={busy} onClick={() => setSettleTarget(null)}>
          {t("page.thinkAgain")}
        </button>
        <button type="button" className="bk-btn bk-btn--main" disabled={busy} onClick={confirmSettle}>
          {busy ? "结算中…" : "确认结算"}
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
          onBack={(startFailed) => {
            setScreen({ name: "lobby" })
            if (startFailed) void loadLobby()
          }}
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

  const slashCurtain = slashInfo ? (
    <BattleSlashCurtain
      phase={slashInfo.phase}
      tone={slashInfo.tone}
      step={slashInfo.step}
      title={slashInfo.title}
      subtitle={slashInfo.subtitle}
      ready={slashBattleReady}
    />
  ) : null

  if (screen.name === "run" && inBattle && screen.view.battle?.lineup.length) {
    return <>
      <Fight
        key={`${screen.view.battle.nodeId}:${screen.view.battle.seed}:${screen.view.battle.retries}`}
        className={fightReveal ? "xp-fight-reveal" : undefined}
        userId={user.id}
        userName={user.username}
        view={screen.view}
        onView={onView}
        onExit={() => setInBattle(false)}
        onSettle={settle}
        onAbandon={() => requestAbandon(mapDisplayName(screen.view.mapId, screen.view.map.name))}
      />
      {slashCurtain}
      {abandonDialog}
      {settleDialog}
      {actionError && abandonTarget === null && settleTarget === null && (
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
    const curtain = curtainRect
      ? createPortal(
          <div
            className="xp-resume-curtain"
            style={
              {
                "--xp-rc-tx": `${Math.round(curtainRect.left)}px`,
                "--xp-rc-ty": `${Math.round(curtainRect.top)}px`,
                "--xp-rc-sx": curtainRect.width / Math.max(1, window.innerWidth),
                "--xp-rc-sy": curtainRect.height / Math.max(1, window.innerHeight),
                "--xp-rc-dur": `${ms(TIMING.expandDur)}ms`,
                "--xp-rc-border-delay": `${ms(TIMING.borderFadeStart - TIMING.expandStart)}ms`,
                "--xp-rc-border-dur": `${ms(TIMING.borderFadeDur)}ms`,
                "--xp-rc-fade-delay": `${ms(TIMING.stageInStart - TIMING.expandStart)}ms`,
              } as CSSProperties
            }
            aria-hidden="true"
          >
            <div className="xp-resume-curtain__frame" />
          </div>,
          document.body,
        )
      : null

    return <>
      <RunView
        userId={user.id}
        view={screen.view}
        onView={onView}
        menu={menu}
        notify={notify}
        portalRoot={document.querySelector(".flat-app")}
        enterChoreo={enterChoreo}
        onEnterBattle={enterBattle}
      />
      {curtain}
      {slashCurtain}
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
      {settleDialog}
    </>
  }

  if (screen.name === "settled") {
    const { recap } = screen
    // 序章结算时新手引导正指着「收下」，不给第二条路
    const again = expeditionIsTutorial(recap.mapId) ? undefined : maps?.find((map) => map.id === recap.mapId && map.startable)
    return (
      <RunSettlement
        recap={recap}
        skin="flat"
        onAgain={again && (() => setScreen({ name: "prepare", map: again }))}
        onDone={onDone}
      />
    )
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
      resuming={resumingLobby}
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
    {settleDialog}
  </>
}
