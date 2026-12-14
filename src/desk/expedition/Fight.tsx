import { Suspense, useState } from "react"
import { createPortal } from "react-dom"

import { ClassicStage, ModernStage, readBattleUiMode, saveBattleUiMode, type BattleUiMode } from "@/battle/stages"
import { expeditionIsTutorial, type BattleHostHooks } from "@/battle/host"
import { RewardChips, rewardLines } from "@/desk/ui/Rewards"
import { ELEMENT_LABEL } from "@/expedition/metrics"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { useFight } from "@/expedition/useFight"
import { retryBattle } from "@/expedition/api"
import { FlatDialog } from "./FlatDialog"
import { translate } from "@/i18n/messages"
import "./run.css"

const t = translate.bind(null, "zh")

interface FightProps {
  userId: string
  userName: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  onExit: () => void
  onSettle: () => void
  onAbandon: () => void
  /** 加在全屏层根节点上（桌面传 "hud" 换成 HUD 色板） */
  className?: string
}

/** 出征战斗运行在 body 的全屏层中；操作仍由同一引擎重放并按队列上传。 */
export function Fight({ userId, userName, view, onView, onExit, onSettle, onAbandon, className }: FightProps) {
  const battleView = view.battle!
  const [uiMode, setUiMode] = useState<BattleUiMode>(() => readBattleUiMode())
  const {
    state, serverStatus, synced, won, missingPoolCards, working, pending,
    actionError, syncError, confirmLeave, setConfirmLeave, leave, act, play, pump, guard,
  } = useFight(userId, view, onView, onExit, t)
  const host: BattleHostHooks = {
    exitLabel: "返回地图",
    onExit: () => void leave(),
    canRestart: false,
    syncNote:
      syncError ? (
        <>
          <b>{pending > 0 ? "操作未保存" : "战斗状态异常"}</b>
          <span>
            {syncError}
            {pending > 0 ? `（还有 ${pending} 步没传到服务器）` : ""}
          </span>
          {pending > 0 && (
            <button type="button" onClick={() => void pump()} data-sfx="none">
              重试上传
            </button>
          )}
        </>
      ) : undefined,
    resultNote: won ? (
      <WinNote view={view} recorded={serverStatus === "won" && synced} syncError={syncError} />
    ) : (
      <>{syncError ?? (serverStatus === "lost" ? "战败了。同种子重来不会惩罚，队伍血量回到进入本场前。" : "正在记录战果……")}</>
    ),
    resultActions: won ? (
      <>
        {syncError && <button type="button" onClick={() => void pump()} data-sfx="none">重试上传</button>}
        <button type="button" disabled={serverStatus !== "won" || !synced} onClick={onExit} data-sfx="none">继续前进</button>
      </>
    ) : (
      <>
        {syncError && <button type="button" onClick={() => void pump()} data-sfx="none">重试上传</button>}
        <button type="button" disabled={working || serverStatus !== "lost" || !synced} onClick={() => void guard(async () => onView(await retryBattle(userId)))} data-sfx="none">同种子重试</button>
        <button type="button" disabled={working || serverStatus !== "lost" || !synced} onClick={onSettle} data-sfx="none">到此结算</button>
        <button type="button" disabled={working} onClick={onAbandon} data-sfx="none">放弃出征</button>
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
      <div className={`xp-fight-screen ${className ?? ""}`}>
        <div className="xp-fight-loading" role="alert">
          <p>出征卡池缺少 {missingPoolCards.length} 张阵容卡，本地局面可能和服务端不一致。</p>
          <p className="bk-note">请返回地图后重新进入这场战斗；如果仍然出现，请刷新页面。</p>
          <button type="button" className="bk-btn" onClick={onExit}>
            ‹ 返回地图
          </button>
        </div>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div className={`xp-fight-screen ${className ?? ""}`}>
      <Suspense fallback={<div className="xp-fight-loading" role="status">正在载入战斗舞台…</div>}>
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
      {confirmLeave && <FlatDialog title="离开战斗？" onClose={() => setConfirmLeave(false)}>
        <p>有几步操作还没存到服务端。现在离开会丢掉这些操作。</p>
        <div className="xp-dialog-actions">
          <button type="button" className="bk-btn bk-btn--ghost" onClick={() => setConfirmLeave(false)}>继续战斗</button>
          <button type="button" className="bk-btn bk-btn--main" onClick={onExit}>确认离开</button>
        </div>
      </FlatDialog>}
    </div>,
    document.body,
  )
}

const TIER_LABEL: Record<string, string> = { boss: "BOSS", elite: "精英", normal: "常规" }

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
  const battle = view.battle!
  const enemy = battle.encounter.enemy
  const loot = rewardLines(battle.loot)
  const total = rewardLines(view.pending)
  return (
    <div className="xp-fight-win">
      <p>{recorded ? `本场 ★ ${battle.stars ?? 0}，战果已记录` : (syncError ?? "正在记录战果……")}</p>
      <p className="bk-note">
        击败 {enemy.name}（{enemy.title}）· {TIER_LABEL[enemy.tier] ?? enemy.tier} · {ELEMENT_LABEL[enemy.element] ?? enemy.element}
      </p>
      <div className="xp-fight-win__loot">
        <span className="bk-note">本场战利品（到结算时发放）</span>
        {loot.length > 0 ? <RewardChips lines={loot} /> : <em>这场没有掉落</em>}
      </div>
      <div className="xp-fight-win__loot">
        <span className="bk-note">远征累计攒下</span>
        {total.length > 0 ? <RewardChips lines={total} /> : <em>还没有</em>}
      </div>
    </div>
  )
}

