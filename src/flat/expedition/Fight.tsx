import { Suspense, useState } from "react"
import { createPortal } from "react-dom"

import { ClassicStage, ModernStage, readBattleUiMode, saveBattleUiMode, type BattleUiMode } from "@/battle/stages"
import { expeditionIsTutorial, type BattleHostHooks } from "@/battle/host"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { RewardChips, rewardLines } from "@/flat/ui/Rewards"
import { elementName } from "@/i18n/labels"
import { useT } from "@/i18n/messages"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { useFight } from "@/expedition/useFight"
import { retryBattle } from "@/expedition/api"
import "./run.css"

interface FightProps {
  userId: string
  userName: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  onExit: () => void
  onSettle: () => void
  onAbandon: () => void
}

/** 出征战斗运行在 body 的全屏层中；操作仍由同一引擎重放并按队列上传。 */
export function Fight({ userId, userName, view, onView, onExit, onSettle, onAbandon }: FightProps) {
  const battleView = view.battle!
  const t = useT()
  const [uiMode, setUiMode] = useState<BattleUiMode>(() => readBattleUiMode())
  const {
    state, serverStatus, synced, won, missingPoolCards, working, pending,
    actionError, syncError, confirmLeave, setConfirmLeave, leave, act, play, pump, guard,
  } = useFight(userId, view, onView, onExit, t)
  const host: BattleHostHooks = {
    exitLabel: t("fight.exitLabel"),
    onExit: () => void leave(),
    canRestart: false,
    syncNote:
      syncError ? (
        <>
          <b>{pending > 0 ? t("fight.unsavedTitle") : t("fight.stateBad")}</b>
          <span>
            {syncError}
            {pending > 0 ? t("fight.pendingSteps", { n: pending }) : ""}
          </span>
          {pending > 0 && (
            <button type="button" onClick={() => void pump()} data-sfx="none">
              {t("fight.retryUpload")}
            </button>
          )}
        </>
      ) : undefined,
    resultNote: won ? (
      <WinNote view={view} recorded={serverStatus === "won" && synced} syncError={syncError} />
    ) : (
      <>{syncError ?? (serverStatus === "lost" ? t("fight.lostNote") : t("fight.recording"))}</>
    ),
    resultActions: won ? (
      <>
        {syncError && <button type="button" onClick={() => void pump()} data-sfx="none">{t("fight.retryUpload")}</button>}
        <button type="button" disabled={serverStatus !== "won" || !synced} onClick={onExit} data-sfx="none">{t("fight.continue")}</button>
      </>
    ) : (
      <>
        {syncError && <button type="button" onClick={() => void pump()} data-sfx="none">{t("fight.retryUpload")}</button>}
        <button type="button" disabled={working || serverStatus !== "lost" || !synced} onClick={() => void guard(async () => onView(await retryBattle(userId)))} data-sfx="none">{t("fight.retrySeed")}</button>
        <button type="button" disabled={working || serverStatus !== "lost" || !synced} onClick={onSettle} data-sfx="none">{t("run.settleEarly")}</button>
        <button type="button" disabled={working} onClick={onAbandon} data-sfx="none">{t("fight.abandon")}</button>
      </>
    ),
  }

  const switchUi = () => {
    const next: BattleUiMode = uiMode === "classic" ? "modern" : "classic"
    saveBattleUiMode(next)
    setUiMode(next)
  }
  const Stage = uiMode === "modern" ? ModernStage : ClassicStage
  const noop = () => undefined

  if (missingPoolCards.length > 0) {
    return createPortal(
      <div className="xp-fight-screen">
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
    <div className="xp-fight-screen">
      <Suspense fallback={<div className="xp-fight-loading" role="status">{t("fight.loading")}</div>}>
        <Stage
          battle={state}
          playerName={userName}
          deck={[]}
          encounter={battleView.encounter}
          encounters={[]}
          tutorial={expeditionIsTutorial(view.mapId)}
          actionError={actionError}
          onSelectStage={noop}
          onStart={noop}
          onPlay={play}
          onDefend={(tier) => act({ type: "defend", tier })}
          onSwap={(slot, benchUid) => act({ type: "swap", slot, benchUid })}
          onEndTurn={() => act({ type: "endTurn" })}
          onRestart={noop}
          onSwitchUi={switchUi}
          host={host}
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

/** 胜利结算的说明：战果、击败的敌人、到现在攒下的战利品（结算时才真正发放） */
function WinNote({
  view,
  recorded,
  syncError,
}: {
  view: ExpeditionView
  recorded: boolean
  syncError: string | null
}) {
  const t = useT()
  const battle = view.battle!
  const enemy = battle.encounter.enemy
  const loot = rewardLines(battle.loot)
  const total = rewardLines(view.pending)
  const tierName =
    enemy.tier === "boss" ? "BOSS" : enemy.tier === "elite" ? t("fight.tierElite") : enemy.tier === "normal" ? t("fight.tierNormal") : enemy.tier
  return (
    <div className="xp-fight-win">
      <p>{recorded ? t("fight.winRecorded", { n: battle.stars ?? 0 }) : (syncError ?? t("fight.recording"))}</p>
      <p className="bk-note">
        {t("fight.defeated", { name: enemy.name, title: enemy.title, tier: tierName, element: elementName(enemy.element, t) })}
      </p>
      <div className="xp-fight-win__loot">
        <span className="bk-note">{t("fight.lootThis")}</span>
        {loot.length > 0 ? <RewardChips lines={loot} /> : <em>{t("fight.noDrop")}</em>}
      </div>
      <div className="xp-fight-win__loot">
        <span className="bk-note">{t("fight.totalPending")}</span>
        {total.length > 0 ? <RewardChips lines={total} /> : <em>{t("fight.noneYet")}</em>}
      </div>
    </div>
  )
}

