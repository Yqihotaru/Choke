import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { FiChevronDown, FiChevronRight, FiGift, FiMessageCircle, FiTarget } from "react-icons/fi"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { useFlat } from "@/flat/context"
import { rewardLines } from "@/flat/ui/Rewards"
import { useDismiss } from "@/flat/ui/useDismiss"
import { BASE_AP_MAX, UPGRADED_AP_MAX } from "@choke/shared/expedition-points"
import { objectiveMet, objectiveText } from "@choke/shared/expedition/difficulty"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { moveExpedition, submitEvent, submitStory } from "./api"
import { KIND_LABEL, computeFogWindow, kindOf, layoutMap, stepCountOf, titleOf } from "./layout"
import { MapStage } from "./MapStage"
import { baselineLineupOf, cardBattleStats, computeRunHp, formatMult, hpTone } from "./metrics"
import { BattleDetail, CurrentDetail, NextDetail, PastDetail } from "./NodeDetail"
import { ChatSheet, loadChat, saveChat, type ChatItem, type ChatSegment } from "./GroupChat"
import { RunChat } from "./RunChat"
import { Drawer, LootList, ObjectiveList, SquadGrid, type DrawerId } from "./RunDrawers"
import { Stars } from "./Stars"
import { errorText } from "./util"
import "./run.css"

export interface RunMenu {
  busy: boolean
  error: string | null
  onSuspend: () => void
  onSettle: () => void
  onAbandon: () => void
}

/** 远征推进主视图：顶栏 HUD + 2.5D 地块地图 + 右侧群聊行动栏（选中格详情从群聊底部弹出）+ 角落抽屉按钮 */
export function RunView({
  userId,
  view,
  onView,
  menu,
  onEnterBattle,
}: {
  userId: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  menu: RunMenu
  onEnterBattle: () => void
}) {
  const { notify } = useFlat()
  const layout = useMemo(() => layoutMap(view.map), [view.map])
  const fog = useMemo(
    () => computeFogWindow(layout, view.position, view.availableNext),
    [layout, view.availableNext, view.position],
  )

  const [selected, setSelected] = useState(view.position)
  const [drawer, setDrawer] = useState<DrawerId | null>(null)
  const [previousPosition, setPreviousPosition] = useState(view.position)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 行动栏展开 / 收成竖条 */
  const [panelOpen, setPanelOpen] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useDismiss(menuRef, menuOpen, () => setMenuOpen(false))
  const closeDrawer = useCallback(() => setDrawer(null), [])

  if (previousPosition !== view.position) {
    setPreviousPosition(view.position)
    setSelected(view.position)
    setError(null)
  }

  // 威胁 / 血量变化时让顶栏胶囊跳一下
  const [threatBump, setThreatBump] = useState(0)
  const [lastThreat, setLastThreat] = useState(view.difficulty.threat)
  if (lastThreat !== view.difficulty.threat) {
    setLastThreat(view.difficulty.threat)
    setThreatBump((value) => value + 1)
  }

  const choices = useMemo(
    () => (view.nodeDone ? view.availableNext.filter((id) => Boolean(layout.nodes[id])) : []),
    [layout, view.availableNext, view.nodeDone],
  )

  const safeSelected =
    fog.byId[selected] && fog.byId[selected]!.visibility !== "horizon" ? selected : view.position
  const selectedVisibility = fog.byId[safeSelected]?.visibility ?? "current"

  const act = async (
    job: () => Promise<ExpeditionView>,
    after?: (next: ExpeditionView, previousTier: number) => void,
  ) => {
    const previousTier = view.difficulty.tier
    setBusy(true)
    setError(null)
    try {
      const next = await job()
      onView(next)
      after?.(next, previousTier)
      if (!after && next.difficulty.tier > previousTier) notify(`威胁升到 ${next.difficulty.tier} 档`, "info")
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const moveTo = (targetId: string) => {
    if (!choices.includes(targetId) || busy) return
    void act(
      () => moveExpedition(userId, targetId),
      (next, previousTier) => {
        const node = next.map.nodes[next.position]
        if (!node) return
        const message = `抵达：${titleOf(node)}`
        notify(
          next.difficulty.tier > previousTier ? `${message} · 威胁升到 ${next.difficulty.tier} 档` : message,
          next.difficulty.tier > previousTier ? "info" : "success",
        )
      },
    )
  }

  const step = stepCountOf(layout, view.position)
  const diff = view.difficulty
  const runHp = useMemo(() => computeRunHp(view), [view])
  const tone = hpTone(runHp.pct)
  const pending = useMemo(() => rewardLines(view.pending), [view.pending])

  const objectives = useMemo(() => {
    const list = view.map.objectives ?? []
    return list.map((objective) => ({
      text: objectiveText(objective),
      met: objectiveMet(objective, { tier: diff.tier, flags: view.flags }),
    }))
  }, [diff.tier, view.flags, view.map.objectives])
  const metObjectives = objectives.filter((item) => item.met).length

  const squadCards = useMemo(() => {
    const mainIds = new Set(baselineLineupOf(view).map((entry) => entry.userCardId))
    return view.pool.map((entry) => ({
      userCardId: entry.userCardId,
      face: entry.face,
      hp: cardBattleStats(entry.face, entry.userCardId).hpContribution,
      bp: battlePower(entry.face),
      isMain: mainIds.has(entry.userCardId),
    }))
  }, [view])
  const totalPower = useMemo(() => squadCards.reduce((sum, item) => sum + item.bp, 0), [squadCards])

  const titleFor = (id: string) => {
    const placed = layout.nodes[id]
    if (!placed) return "当前位置"
    const preview = view.nodePreviews[id]
    const kind = kindOf(placed.node)
    return preview?.encounter && preview.title === KIND_LABEL[kind]
      ? preview.encounter.name
      : preview?.title ?? titleOf(placed.node)
  }

  // ---- 群聊：整局一个群，历史存在浏览器本地 ----
  const [chatLog, setChatLog] = useState<ChatSegment[]>(() => loadChat(userId, view.id))
  const history = useMemo(() => chatLog.flatMap((segment) => segment.items), [chatLog])
  const archive = (nodeId: string, items: ChatItem[]) => {
    setChatLog((current) => {
      const next = [...current.filter((segment) => segment.nodeId !== nodeId), { nodeId, items }]
      saveChat(userId, view.id, next)
      return next
    })
  }
  const members = useMemo(() => {
    const names = new Set<string>()
    for (const item of history) if (item.kind === "msg") names.add(item.speaker)
    for (const line of view.story?.lines ?? []) if ("text" in line && line.speaker) names.add(line.speaker)
    return names.size + 1
  }, [history, view.story])
  const chatActive = !view.nodeDone && Boolean(view.story ?? view.event)

  // ---- 行动栏上半：选中格详情 ----
  const placedSel = layout.nodes[safeSelected]
  const kindSel = placedSel ? kindOf(placedSel.node) : "empty"
  const previewSel = view.nodePreviews[safeSelected]
  let detail: ReactNode = null
  if (placedSel && selectedVisibility === "current") {
    if (!view.nodeDone && view.battle) {
      detail = (
        <BattleDetail
          kind={kindSel}
          title={titleFor(safeSelected)}
          battle={view.battle}
          preview={previewSel}
          diff={diff}
          busy={busy}
          onEnter={onEnterBattle}
        />
      )
    } else {
      const state = view.atEnd ? "end" : choices.length > 0 ? "pick" : "stuck"
      detail = (
        <CurrentDetail
          kind={kindSel}
          title={titleFor(safeSelected)}
          hint={previewSel?.hint}
          state={state}
          routes={choices.length}
          actions={
            state === "end" || state === "stuck" ? (
              <div className="xp-detail__actions">
                {state === "stuck" && (
                  <button type="button" className="bk-btn" disabled={menu.busy} onClick={menu.onSuspend}>
                    保存并退出
                  </button>
                )}
                <button type="button" className="bk-btn bk-btn--main" disabled={menu.busy} onClick={menu.onSettle}>
                  {state === "end" ? "通关结算" : "到此结算"}
                </button>
              </div>
            ) : undefined
          }
        />
      )
    }
  } else if (placedSel && selectedVisibility === "next") {
    detail = (
      <NextDetail
        kind={kindSel}
        title={titleFor(safeSelected)}
        preview={previewSel}
        locked={Boolean(fog.byId[safeSelected]?.locked)}
        canMove={choices.includes(safeSelected)}
        busy={busy}
        diff={diff}
        onGo={() => moveTo(safeSelected)}
        onBack={() => setSelected(view.position)}
      />
    )
  } else if (placedSel && selectedVisibility === "past") {
    detail = <PastDetail kind={kindSel} title={titleFor(safeSelected)} hint={previewSel?.hint} />
  }

  // 当前格处理完、只有一条路：自动选中那一格（只在刚处理完时做一次）
  const soloTarget = view.nodeDone && !view.atEnd && choices.length === 1 ? choices[0]! : null
  const [soloShownFor, setSoloShownFor] = useState<string | null>(null)
  if (soloTarget && soloShownFor !== `${view.position}>${soloTarget}`) {
    setSoloShownFor(`${view.position}>${soloTarget}`)
    setSelected(soloTarget)
  }

  // 行动栏收起时群里来了新消息：竖条上显示未读
  const [seenChatNode, setSeenChatNode] = useState<string | null>(null)
  const chatNodeId = chatActive ? (view.story?.nodeId ?? view.event?.nodeId ?? null) : null
  if (chatNodeId && chatNodeId !== seenChatNode && panelOpen) setSeenChatNode(chatNodeId)
  const unread = chatNodeId !== null && chatNodeId !== seenChatNode

  // 回车：选中可前往的格子时直接出发（剧情 / 事件进行时由群聊接管按键）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (chatActive || drawer || event.key !== "Enter" || busy) return
      if (event.target instanceof HTMLElement && event.target.closest("button, [role=button], input, textarea")) return
      if (choices.includes(safeSelected)) {
        event.preventDefault()
        moveTo(safeSelected)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const hpBasisTitle = runHp.fromActiveBattle
    ? `按当前战斗上阵 ${runHp.slotCount} 槽精确计算`
    : `按卡池主力前 ${runHp.slotCount} 槽精确计算`

  return (
    <section className="xp-run" aria-label={`${view.map.name} · 远征进行中`}>
      <header className="xp-run__top">
        <div className="xp-run__heading">
          <b className="xp-run__name" title={view.map.name}>
            {view.map.name}
          </b>
          <span className="xp-run__step">第 {step} 步</span>
          {view.maxStars > 0 && (
            <span className="xp-run__stars" title={`战斗星数 ${view.stars} / ${view.maxStars}`}>
              <Stars got={view.stars} total={view.maxStars} />
              <small className="bk-num">
                {view.stars}/{view.maxStars}
              </small>
            </span>
          )}
        </div>

        <div
          className="xp-threat"
          key={`threat-${threatBump}`}
          data-bump={threatBump > 0 || undefined}
          title="威胁是整局共享的：走进带「威胁 ±」的格子或选了带威胁的事件选项会改变它，档位越高敌人越硬"
          aria-label={`威胁 ${diff.tier} 档，威胁值 ${diff.threat}，敌HP ${formatMult(diff.hpMult)}，掉落 ${formatMult(diff.lootMult)}`}
        >
          <span className="xp-threat__tier">
            威胁 <strong className="bk-num">{diff.tier}</strong> 档
          </span>
          <span className="xp-threat__steps" aria-hidden>
            {Array.from({ length: diff.thresholds.length + 1 }, (_, i) => (
              <i key={i} data-on={i < diff.tier} data-current={i + 1 === diff.tier} />
            ))}
          </span>
          <small className="xp-threat__value bk-num">
            {diff.threat}/{diff.nextTierAt === null ? "MAX" : diff.nextTierAt}
          </small>
          <small className="xp-threat__mult bk-num">敌HP {formatMult(diff.hpMult)}</small>
        </div>

        <div className="xp-run__hp" title={hpBasisTitle}>
          <span className="xp-run__hp-label">HP</span>
          <div
            className="xp-meter"
            style={{ "--p": runHp.pct } as CSSProperties}
            data-tone={tone}
            role="progressbar"
            aria-label="队伍血量"
            aria-valuemin={0}
            aria-valuemax={runHp.max || 100}
            aria-valuenow={runHp.current}
          />
          <b className="bk-num">{runHp.current.toLocaleString("en-US")}</b>
        </div>

        <div className="xp-menu" ref={menuRef}>
          <button
            type="button"
            className="bk-btn bk-btn--ghost xp-menu__trigger"
            aria-label="打开远征菜单"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span>菜单</span>
            <FiChevronDown aria-hidden />
          </button>
          {menuOpen && (
            <div className="xp-menu__list" role="menu">
              <button
                type="button"
                role="menuitem"
                disabled={menu.busy}
                onClick={() => {
                  setMenuOpen(false)
                  menu.onSuspend()
                }}
              >
                保存并退出
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={menu.busy}
                onClick={() => {
                  setMenuOpen(false)
                  menu.onSettle()
                }}
              >
                {view.atEnd ? "通关结算" : "到此结算"}
              </button>
              <button
                type="button"
                role="menuitem"
                className="xp-danger"
                disabled={menu.busy}
                onClick={() => {
                  setMenuOpen(false)
                  menu.onAbandon()
                }}
              >
                放弃远征
              </button>
            </div>
          )}
        </div>
      </header>

      {(error ?? menu.error) && (
        <div className="bk-error xp-run__error" role="alert">
          {error ?? menu.error}
        </div>
      )}

      <div className="xp-run__body" data-panel={panelOpen ? "open" : "closed"}>
      <section className="xp-run__stage" aria-label="远征 2.5D 推进地图">
        <MapStage
          layout={layout}
          position={view.position}
          availableNext={view.availableNext}
          pickable={choices}
          selected={safeSelected}
          previews={view.nodePreviews}
          busy={busy}
          onSelect={setSelected}
          onClear={() => setSelected(view.position)}
          onGo={moveTo}
        />

        {/* 左下：队伍按钮（卡面缩略 + 战力） */}
        <button
          type="button"
          className="xp-dock xp-dock--squad"
          aria-expanded={drawer === "squad"}
          onClick={() => setDrawer("squad")}
        >
          <span className="xp-dock__faces" aria-hidden data-no-light>
            {squadCards.slice(0, 4).map((card) => (
              <span key={card.userCardId} className="xp-dock__face">
                <GameCardFace card={card.face} thumbnail />
              </span>
            ))}
          </span>
          <span className="xp-dock__label">
            <b>队伍 {squadCards.length}</b>
            <small className="bk-num">战力 {totalPower.toLocaleString("en-US")}</small>
          </span>
        </button>

        {/* 右下：战利品 / 目标 */}
        <div className="xp-dock-group">
          <button type="button" className="xp-dock" aria-expanded={drawer === "loot"} onClick={() => setDrawer("loot")}>
            <FiGift aria-hidden />
            <span>战利品</span>
            <b className="bk-num" data-has={pending.length > 0 || undefined}>
              {pending.length}
            </b>
          </button>
          <button
            type="button"
            className="xp-dock"
            aria-expanded={drawer === "objectives"}
            onClick={() => setDrawer("objectives")}
          >
            <FiTarget aria-hidden />
            <span>目标</span>
            <b className="bk-num">
              {objectives.length > 0 ? `${metObjectives}/${objectives.length}` : `★${view.stars}`}
            </b>
          </button>
        </div>

      </section>

      {/* 右侧行动栏：整局群聊；选中格详情作为群聊底部的弹出卡片，剧情 / 事件时换成快捷回复 */}
      <aside className="xp-panel" aria-label="行动栏">
        {panelOpen ? (
          <>
            <button type="button" className="xp-panel__fold" aria-label="收起行动栏" onClick={() => setPanelOpen(false)}>
              <FiChevronRight aria-hidden />
            </button>
            <RunChat
              title={view.map.name}
              members={members}
              history={history}
              sheet={
                !chatActive &&
                detail && (
                  <ChatSheet id={`${safeSelected}:${view.nodeDone ? 1 : 0}`}>{detail}</ChatSheet>
                )
              }
              story={chatActive ? view.story : null}
              event={chatActive ? view.event : null}
              busy={busy}
              teamMaxHp={runHp.max}
              onStory={(picked, transcript) => {
                const nodeId = view.story!.nodeId
                void act(() => submitStory(userId, picked), (next, previousTier) => {
                  archive(nodeId, transcript)
                  if (next.difficulty.tier > previousTier) notify(`威胁升到 ${next.difficulty.tier} 档`, "info")
                })
              }}
              onEvent={(choice, transcript) => {
                const nodeId = view.event!.nodeId
                void act(() => submitEvent(userId, choice), (next, previousTier) => {
                  archive(nodeId, transcript)
                  if (next.difficulty.tier > previousTier) notify(`威胁升到 ${next.difficulty.tier} 档`, "info")
                })
              }}
            />
          </>
        ) : (
          <button type="button" className="xp-panel__rail" aria-label="展开行动栏" onClick={() => setPanelOpen(true)}>
            <FiMessageCircle aria-hidden />
            {unread && <i className="xp-panel__badge">1</i>}
            <span>行动</span>
          </button>
        )}
      </aside>
      </div>

      {drawer === "squad" && (
        <Drawer
          side="bottom"
          title="出征队伍"
          onClose={closeDrawer}
          meta={
            <>
              <span>
                基准 HP <b className="bk-num">{runHp.max.toLocaleString("en-US")}</b>
              </span>
              <span>
                上场 <b className="bk-num">{view.allocation.slots}</b> 槽 · AP{" "}
                <b className="bk-num">{view.allocation.apUpgrade ? UPGRADED_AP_MAX : BASE_AP_MAX}</b>
              </span>
              <span>
                总战力 <b className="bk-num">{totalPower.toLocaleString("en-US")}</b>
              </span>
            </>
          }
        >
          <p className="bk-note">出征卡池途中不能更换；每场战斗开打前可以从中挑选上场的卡。</p>
          <SquadGrid cards={squadCards} />
        </Drawer>
      )}
      {drawer === "loot" && (
        <Drawer side="right" title="战利品" onClose={closeDrawer}>
          <LootList lines={pending} />
        </Drawer>
      )}
      {drawer === "objectives" && (
        <Drawer side="right" title="目标" onClose={closeDrawer}>
          <ObjectiveList items={objectives} />
        </Drawer>
      )}
    </section>
  )
}
