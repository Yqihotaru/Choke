import { useEffect, useState } from "react"

import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import type { DeskRun } from "@/desk/expedition/useDeskRun"
import type { Notify } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { submitLineup } from "@/expedition/api"
import { shouldRestoreBattleResult } from "@/expedition/settle/restoreBattleResult"
import { Fight } from "@/expedition/Fight"
import { LineupPicker } from "./LineupPicker"
import { defaultBattleLineup } from "./memory"
import { RunView, type RunMenu } from "@/expedition/RunView"
import "@/desk/hud/hud.css"
import "@/desk/hud/hud-compat.css"
import "@/desk/expedition/expedition.css"
import "./run-skin.css"
import { useT } from "@/i18n/messages"

interface Props {
  userId: string
  userName: string
  run: DeskRun
  view: ExpeditionView
  notify: Notify
}

/**
 * 桌上铺开的远征地图：铺满桌面，呈现顶栏、地块详情、群聊手机和抽屉。
 * 外层套 .hud：扁平界面读的 --bk-* 由 hud-compat.css 换成 HUD 色板，按钮、输入框也换成 HUD 皮。
 * 战前布阵盖在地图上，战斗全屏。
 */
export function MapSpread({ userId, userName, run, view, notify }: Props) {
  const t = useT()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [fighting, setFighting] = useState(() => shouldRestoreBattleResult(view))
  const [entering, setEntering] = useState(false)
  const [confirm, setConfirm] = useState<"settle" | "abandon" | null>(null)

  const enterBattle = () => {
    if (entering || !view.battle) return
    if (view.battle.lineup.length > 0) {
      setFighting(true)
      return
    }
    setEntering(true)
    void submitLineup(userId, defaultBattleLineup(userId, view))
      .then((next) => {
        run.update(next)
        setFighting(true)
      })
      .catch((err) => {
        notify(err instanceof Error ? err.message : String(err), "error")
      })
      .finally(() => setEntering(false))
  }

  const lineupOpen =
    fighting && Boolean(view.battle && view.battle.lineup.length === 0)
  // 战斗层挂在 body 上，根节点带 .hud 读 HUD 色板，不挂扁平的 flat-ui
  const inFight =
    fighting && Boolean(view.battle && view.battle.lineup.length > 0)

  // Esc：先关确认条，再关布阵。两层都带 data-hud-overlay（HudPanel 的 HUD_OVERLAY 认它），
  // 底下的卡册不会被同一下 Esc 一起关掉；消费掉就标 defaultPrevented，别人已经消费过的不再处理
  useEffect(() => {
    if (inFight || (!confirm && !lineupOpen)) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      if (confirm) setConfirm(null)
      else setFighting(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirm, inFight, lineupOpen])

  // 战斗挂在 body 上盖住全屏；地图留在下面不卸载，只是藏起来。
  // 以前打仗时把地图整个换掉，打完回来地图重新挂载、淡入，那一下会露出底下的桌面
  const fight = inFight && view.battle && (
    <Fight
      key={`${view.battle.nodeId}:${view.battle.seed}:${view.battle.retries}`}
      userId={userId}
      userName={userName}
      view={view}
      className="hud"
      onView={run.update}
      onExit={() => setFighting(false)}
      onSettle={() => setConfirm("settle")}
      onAbandon={() => setConfirm("abandon")}
    />
  )

  const menu: RunMenu = {
    busy: run.busy,
    error: run.error,
    onSuspend: run.suspend,
    // 通关结算不用再问；中途结算、放弃都要确认
    onSettle: () => (view.atEnd ? run.settle() : setConfirm("settle")),
    onAbandon: () => setConfirm("abandon"),
  }

  const confirmTitle = confirm === "abandon" ? t("desk.expedition.confirmAbandonAria") : t("desk.expedition.confirmSettleAria")
  const cancelConfirm = () => setConfirm(null)
  const confirmation = confirm && (
    <ConfirmBar
      danger={confirm === "abandon"}
      busy={run.busy}
      message={confirm === "abandon" ? t("desk.expedition.abandonBody", { name: view.map.name }) : t("desk.expedition.settleBody")}
      confirmLabel={confirm === "abandon" ? confirmTitle : t("desk.expedition.settle")}
      onCancel={cancelConfirm}
      onConfirm={() => {
        cancelConfirm()
        if (confirm === "abandon") run.abandon()
        else run.settle()
      }}
    />
  )

  return (
    <div
      ref={setHost}
      className="xp-desk-spread hud"
      data-fighting={inFight || undefined}
    >
      {fight}
      {/* 群聊窗口要挂在这一层里（压在桌面提示条下面），等拿到节点再画，免得先挂到 body 又搬过来。
          布阵 / 确认 / 战斗盖在上面时，下面的地图整个 inert：点不到、Tab 不进去，读屏也不会读到地图上的「进入战斗」 */}
      <div
        className="xp-desk-spread__map"
        inert={inFight || lineupOpen || confirm !== null}
      >
        {host && (
          <RunView
            userId={userId}
            view={view}
            onView={run.update}
            menu={menu}
            notify={notify}
            portalRoot={host}
            onEnterBattle={enterBattle}
          />
        )}
      </div>

      {lineupOpen && (
        <div className="xp-desk-layer" data-hud-overlay>
          <div
            className="xp-desk-layer__scrim"
            aria-hidden
            onClick={() => setFighting(false)}
          />
          <div
            className="xp-desk-layer__panel"
            role="dialog"
            aria-label={t("desk.expedition.lineupTitle")}
          >
            <LineupPicker
              userId={userId}
              view={view}
              onView={run.update}
              onBack={() => setFighting(false)}
            />
          </div>
        </div>
      )}

      {confirmation && (inFight ? (
        <FlatDialog title={confirmTitle} onClose={cancelConfirm} busy={run.busy}>
          {confirmation}
        </FlatDialog>
      ) : (
        <div className="xp-desk-layer" data-hud-overlay>
          <div
            className="xp-desk-layer__scrim"
            aria-hidden
            onClick={cancelConfirm}
          />
          <div
            className="xp-desk-confirm"
            role="dialog"
            aria-label={confirmTitle}
          >
            {confirmation}
          </div>
        </div>
      ))}
    </div>
  )
}
