import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"

import { ClassicStage, ModernStage, readBattleUiMode, saveBattleUiMode, type BattleUiMode } from "@/battle/stages"
import { expeditionIsTutorial, type BattleHostHooks, type BattleOutcome } from "@/battle/host"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useT } from "@/i18n/messages"
import type { EncounterSummary } from "@choke/shared/battle/content"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { useFight } from "@/expedition/useFight"
import { battleResultId, trackBattleResultReload } from "@/expedition/settle/restoreBattleResult"
import { fetchCurrentExpedition, retryBattle, submitLineup } from "@/expedition/api"
import { ApiError } from "@/desk/session/api"
import "./run.css"

const ClassicFightStage = memo(ClassicStage)
const ModernFightStage = memo(ModernStage)
const NO_ENCOUNTERS: EncounterSummary[] = []
const noop = () => undefined

/** 重打本场。上一次其实已经生效、只是回包丢了时，服务端会说「还没打完」：按它现在的进度接着走 */
async function restartBattle(userId: string): Promise<ExpeditionView> {
  try {
    return await retryBattle(userId)
  } catch (reason) {
    const fresh = reason instanceof ApiError && reason.code === "not_finished" ? await fetchCurrentExpedition(userId) : null
    if (!fresh?.battle) throw reason
    return fresh
  }
}

interface FightProps {
  userId: string
  userName: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  onExit: () => void
  onSettle: () => void
  onAbandon: () => void
  /** 加在全屏层根节点上（桌面用 "hud" 换成 HUD 色板） */
  className?: string
}

/** 出征战斗运行在 body 的全屏层中；操作仍由同一引擎重放并按队列上传。 */
export function Fight({ userId, userName, view, onView, onExit, onSettle, onAbandon, className }: FightProps) {
  const battleView = view.battle!
  const t = useT()
  const [uiMode, setUiMode] = useState<BattleUiMode>(() => readBattleUiMode())
  // 同一场战斗的遭遇是固定快照，每次上传回包都会重新反序列化它。
  const [encounter] = useState(() => battleView.encounter)
  useLayoutEffect(() => {
    // 舞台盖住外壳时只标记一次，出招增删的节点无需参与匹配。
    const root = document.documentElement
    root.setAttribute("data-xp-fighting", "")
    return () => root.removeAttribute("data-xp-fighting")
  }, [])
  const {
    state, tally, serverStatus, synced, missingPoolCards, working, pending,
    actionError, syncError, requestError, confirmLeave, setConfirmLeave, leave, act, play, pump, guard,
  } = useFight(userId, view, onView, onExit, t, userName)
  const restoredResult = synced && serverStatus === state.phase ? battleResultId(view) : null
  useEffect(() => {
    if (restoredResult) return trackBattleResultReload(restoredResult)
  }, [restoredResult])
  const isFreshFight =
    serverStatus !== "won" &&
    serverStatus !== "lost" &&
    state.phase === "player" &&
    state.turn === 1 &&
    state.defenseTier === 0 &&
    !state.cards.some((c) => c.acted || c.thisTurnSkills.length > 0)
  const rematch = () =>
    void guard(async () => {
      const fresh = await restartBattle(userId)
      if (fresh.battle && fresh.battle.lineup.length === 0) {
        const fallback = view.pool.slice(0, view.allocation.slots).map((c) => c.userCardId)
        const lineup = battleView.lineup.length === view.allocation.slots ? battleView.lineup : fallback
        // 重打已经生效，只是没能自动上阵：按服务端的进度走（多半是选人页），别停在旧的结算上
        onView(
          await submitLineup(userId, lineup).catch(
            async () => (await fetchCurrentExpedition(userId).catch(() => null)) ?? fresh,
          ),
        )
        return
      }
      onView(fresh)
    })
  /** 重打后阵容是空的，两边的宿主会自己打开选人页 */
  const changeLineup = () => void guard(async () => onView(await restartBattle(userId)))
  const battleSeed = String(battleView.seed ?? "")
  const [startedSeed, setStartedSeed] = useState<string | null>(() => (isFreshFight ? null : battleSeed))
  const showPrepare = isFreshFight && startedSeed !== battleSeed
  const prepareDeck = useMemo(() => state.cards.map((card) => card.face), [state.cards])
  const partyHp = useMemo(() => ({ current: state.teamHp, max: state.teamHpMax }), [state.teamHp, state.teamHpMax])
  const start = useCallback(() => setStartedSeed(battleSeed), [battleSeed])
  const defend = useCallback((tier?: number) => act({ type: "defend", tier }), [act])
  const swap = useCallback((slot: number, benchUid: number) => act({ type: "swap", slot, benchUid }), [act])
  const endTurn = useCallback(() => act({ type: "endTurn" }), [act])
  const switchUi = useCallback(() => {
    const next: BattleUiMode = uiMode === "classic" ? "modern" : "classic"
    saveBattleUiMode(next)
    setUiMode(next)
  }, [uiMode])

  // 普通上传成功只更新宿主进度。只有错误提示才需要把同步状态传进舞台。
  const unsaved = syncError ? pending : 0
  const host = useMemo<BattleHostHooks>(() => ({
    exitLabel: t("fight.exitLabel"),
    onExit: () => void leave(),
    canRestart: false,
    syncNote:
      syncError ? (
        <>
          <b>{unsaved > 0 ? t("fight.unsavedTitle") : t("fight.stateBad")}</b>
          <span>
            {syncError}
            {unsaved > 0 ? t("fight.pendingSteps", { n: unsaved }) : ""}
          </span>
          {unsaved > 0 && (
            <button type="button" onClick={() => void pump()} data-sfx="none">
              {t("fight.retryUpload")}
            </button>
          )}
        </>
      ) : undefined,
  }), [t, leave, syncError, unsaved, pump])
  // tally 只在分出胜负后才有，战斗进行中舞台收到的一直是 undefined
  const outcome: BattleOutcome | undefined = tally ? {
    tally,
    skin: className === "hud" ? "desk" : "flat",
    reward: { loot: battleView.loot, pending: view.pending },
    sync: syncError
      ? { state: "failed", message: syncError, onRetryUpload: pending > 0 ? () => void pump() : undefined, onLeave: () => void leave() }
      : { state: synced && serverStatus === state.phase ? "saved" : "saving" },
    busy: working,
    error: requestError,
    actions: {
      kind: "expedition",
      onRetry: rematch,
      onChangeLineup: changeLineup,
      onContinue: onExit,
      onSettle,
      onAbandon,
    },
  } : undefined
  const Stage = uiMode === "modern" ? ModernFightStage : ClassicFightStage

  if (missingPoolCards.length > 0) {
    return createPortal(
      <div className={`xp-fight-screen${className ? ` ${className}` : ""}`}>
        <div className="xp-fight-loading" role="alert">
          <p>{t("fight.missingCards", { n: missingPoolCards.length })}</p>
          <p className="bk-note">{t("fight.missingHint")}</p>
          <button type="button" className="bk-btn" onClick={onExit}>
            ‹ {t("fight.exitLabel")}
          </button>
        </div>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div className={`xp-fight-screen${className ? ` ${className}` : ""}`}>
      <Suspense fallback={<div className="xp-fight-loading" role="status">{t("fight.loading")}</div>}>
        <Stage
          battle={showPrepare ? null : state}
          playerName={userName}
          deck={prepareDeck}
          bench={state.bench}
          partyHp={partyHp}
          apMax={state.apMax}
          encounter={encounter}
          encounters={NO_ENCOUNTERS}
          tutorial={expeditionIsTutorial(view.mapId)}
          actionError={actionError}
          onSelectStage={noop}
          onStart={start}
          autoIntro={false}
          onPlay={play}
          onDefend={defend}
          onSwap={swap}
          onEndTurn={endTurn}
          onRestart={noop}
          onSwitchUi={switchUi}
          host={host}
          outcome={outcome}
        />
      </Suspense>
      {confirmLeave && <FlatDialog title={t("fight.leaveTitle")} onClose={() => setConfirmLeave(false)}>
        <p>{t("fight.leaveBody")}</p>
        <div className="xp-dialog-actions">
          <button type="button" className="bk-btn bk-btn--ghost" onClick={() => setConfirmLeave(false)}>{t("fight.stay")}</button>
          <button type="button" className="bk-btn bk-btn--main" onClick={onExit}>{t("fight.leave")}</button>
        </div>
      </FlatDialog>}
    </div>,
    document.body,
  )
}
