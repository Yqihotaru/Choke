import { useEffect, useState } from "react"

import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import type { DeskRun } from "@/desk/expedition/useDeskRun"
import type { Notify } from "@/flat/context"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { Fight } from "./Fight"
import { LineupPicker } from "./LineupPicker"
import { RunView, type RunMenu } from "./RunView"
import "@/desk/hud/hud.css"
import "@/desk/hud/hud-compat.css"
import "@/desk/expedition/expedition.css"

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
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [fighting, setFighting] = useState(false)
  const [confirm, setConfirm] = useState<"settle" | "abandon" | null>(null)

  const lineupOpen =
    fighting && Boolean(view.battle && view.battle.lineup.length === 0)
  // 战斗层挂在 body 上，根节点带 .hud 读 HUD 色板，不挂扁平的 flat-ui
  const inFight =
    fighting && Boolean(view.battle && view.battle.lineup.length > 0)

  // Esc：先关确认条，再关布阵。两层都带 data-hud-overlay（HudPanel 的 HUD_OVERLAY 认它），
  // 底下的卡册不会被同一下 Esc 一起关掉；消费掉就标 defaultPrevented，别人已经消费过的不再处理
  useEffect(() => {
    if (!confirm && !lineupOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      if (confirm) setConfirm(null)
      else setFighting(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirm, lineupOpen])

  // 战斗挂在 body 上盖住全屏；地图留在下面不卸载，只是藏起来。
  // 以前打仗时把地图整个换掉，打完回来地图重新挂载、淡入，那一下会露出底下的桌面
  const fight = inFight && view.battle && (
    <Fight
      key={`${view.battle.nodeId}:${view.battle.seed}`}
      userId={userId}
      userName={userName}
      view={view}
      className="hud"
      onView={run.update}
      onExit={() => setFighting(false)}
      onSettle={() => {
        setFighting(false)
        run.settle()
      }}
      onAbandon={() => {
        setFighting(false)
        setConfirm("abandon")
      }}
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
            onEnterBattle={() => setFighting(true)}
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
            aria-label="战前布阵"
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

      {confirm && (
        <div className="xp-desk-layer" data-hud-overlay>
          <div
            className="xp-desk-layer__scrim"
            aria-hidden
            onClick={() => setConfirm(null)}
          />
          <div
            className="xp-desk-confirm"
            role="dialog"
            aria-label={confirm === "abandon" ? "确认放弃" : "确认结算"}
          >
            <ConfirmBar
              danger={confirm === "abandon"}
              busy={run.busy}
              message={
                confirm === "abandon"
                  ? `放弃「${view.map.name}」后拿不到任何奖励，攒下的战利品清空，锁定的卡立即解锁。`
                  : "现在结算只拿已经攒下的奖励。"
              }
              confirmLabel={confirm === "abandon" ? "确认放弃" : "结算"}
              onCancel={() => setConfirm(null)}
              onConfirm={() => {
                setConfirm(null)
                if (confirm === "abandon") run.abandon()
                else run.settle()
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
