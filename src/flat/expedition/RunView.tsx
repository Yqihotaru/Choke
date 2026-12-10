import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { FiChevronDown, FiGift, FiMessageCircle, FiTarget } from "react-icons/fi"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { useFlat } from "@/flat/context"
import { rewardLines } from "@/flat/ui/Rewards"
import { useDismiss } from "@/flat/ui/useDismiss"
import { ApiError } from "@/desk/session/api"
import { mapName } from "@/i18n/maps"
import { kindLabel } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { nodeTitle } from "@/i18n/nodes"
import { localizeStory } from "@/i18n/stories"
import { BASE_AP_MAX, UPGRADED_AP_MAX } from "@choke/shared/expedition-points"
import { objectiveMet, objectiveText } from "@choke/shared/expedition/difficulty"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { fetchCurrentExpedition, moveExpedition, submitEvent, submitStory } from "./api"
import { KIND_LABEL, computeFogWindow, kindOf, layoutMap, stepCountOf } from "./layout"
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
  const t = useT()
  const locale = getLocale()
  const layout = useMemo(() => layoutMap(view.map), [view.map])
  const fog = useMemo(
    () => computeFogWindow(layout, view.position, view.flags),
    [layout, view.flags, view.position],
  )

  /** 详情浮窗对应的格子；null = 浮窗关着。脚下有没打的战斗时自动打开 */
  const [selected, setSelected] = useState<string | null>(() => (!view.nodeDone && view.battle ? view.position : null))
  const [drawer, setDrawer] = useState<DrawerId | null>(null)
  const [previousPosition, setPreviousPosition] = useState(view.position)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 平时手动打开群聊记录（剧情 / 事件时群聊窗口自动弹出，不受它控制） */
  const [historyOpen, setHistoryOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useDismiss(menuRef, menuOpen, () => setMenuOpen(false))
  const closeDrawer = useCallback(() => setDrawer(null), [])

  if (previousPosition !== view.position) {
    setPreviousPosition(view.position)
    setSelected(!view.nodeDone && view.battle ? view.position : null)
    setHistoryOpen(false)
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
    selected !== null && fog.byId[selected] && fog.byId[selected]!.visibility !== "horizon" ? selected : null
  const selectedVisibility = safeSelected !== null ? (fog.byId[safeSelected]?.visibility ?? "current") : null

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
      if (!after && next.difficulty.tier > previousTier) notify(t("run.threatUp", { tier: next.difficulty.tier }), "info")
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
        const message = t("run.arrived", { title: nodeTitle(node.title, getLocale()) ?? kindLabel(kindOf(node), t) })
        notify(
          next.difficulty.tier > previousTier
            ? t("run.arrivedThreat", { message, tier: next.difficulty.tier })
            : message,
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
    if (!placed) return t("run.here")
    const preview = view.nodePreviews[id]
    const kind = kindOf(placed.node)
    return preview?.encounter && preview.title === KIND_LABEL[kind]
      ? preview.encounter.name
      : nodeTitle(preview?.title ?? placed.node.title, getLocale()) ?? kindLabel(kind, t)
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

  // ---- 剧情 / 事件提交：失败提示显示在手机里；响应丢了（服务端其实已经收下）时靠重新同步补档 ----
  /** 提交失败、还没确认服务端有没有收下的那段群聊记录 */
  const unsynced = useRef<ChatSegment | null>(null)
  const syncing = useRef(false)
  const pullLatest = async () => {
    const next = await fetchCurrentExpedition(userId)
    if (!next) throw new Error(t("chat.runEnded"))
    const lost = unsynced.current
    unsynced.current = null
    // 那一格已经处理完：说明上次提交其实成功了，把当时的记录补进历史
    if (lost && next.id === view.id) {
      const stillOpen =
        !next.nodeDone && next.position === lost.nodeId && (next.story ?? next.event)?.nodeId === lost.nodeId
      if (!stillOpen) archive(lost.nodeId, lost.items)
    }
    onView(next)
  }
  const submitChat = async (nodeId: string, transcript: ChatItem[], job: () => Promise<ExpeditionView>) => {
    if (syncing.current) return
    syncing.current = true
    const previousTier = view.difficulty.tier
    setBusy(true)
    setError(null)
    try {
      try {
        const next = await job()
        unsynced.current = null
        onView(next)
        archive(nodeId, transcript)
        if (next.difficulty.tier > previousTier) notify(t("run.threatUp", { tier: next.difficulty.tier }), "info")
      } catch (reason) {
        unsynced.current = { nodeId, items: transcript }
        // 服务端说这格已经没有要处理的了：多半是上次提交成功但响应丢了，直接拉最新状态
        if (reason instanceof ApiError && (reason.code === "no_story" || reason.code === "no_event")) await pullLatest()
        else throw reason
      }
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      syncing.current = false
      setBusy(false)
    }
  }
  const resync = async () => {
    if (syncing.current) return
    syncing.current = true
    setBusy(true)
    setError(null)
    try {
      await pullLatest()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      syncing.current = false
      setBusy(false)
    }
  }
  const localStory = useMemo(() => {
    if (!view.story) return null
    const node = view.map.nodes[view.story.nodeId]
    return localizeStory(view.story, node?.type === "story" ? node.story : undefined, getLocale())
  }, [view.story, view.map])

  // ---- 行动栏上半：选中格详情 ----
  const placedSel = safeSelected !== null ? layout.nodes[safeSelected] : undefined
  const kindSel = placedSel ? kindOf(placedSel.node) : "empty"
  const previewSel = safeSelected !== null ? view.nodePreviews[safeSelected] : undefined
  let detail: ReactNode = null
  if (placedSel && safeSelected !== null && selectedVisibility === "current") {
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
                    {t("run.saveQuit")}
                  </button>
                )}
                <button type="button" className="bk-btn bk-btn--main" disabled={menu.busy} onClick={menu.onSettle}>
                  {state === "end" ? t("run.settleEnd") : t("run.settleEarly")}
                </button>
              </div>
            ) : undefined
          }
        />
      )
    }
  } else if (placedSel && safeSelected !== null && selectedVisibility === "next") {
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
  } else if (placedSel && safeSelected !== null && selectedVisibility === "past") {
    detail = <PastDetail kind={kindSel} title={titleFor(safeSelected)} hint={previewSel?.hint} />
  }

  // 当前格处理完、只有一条路：自动选中那一格（只在刚处理完时做一次）
  const soloTarget = view.nodeDone && !view.atEnd && choices.length === 1 ? choices[0]! : null
  const [soloShownFor, setSoloShownFor] = useState<string | null>(null)
  if (soloTarget && soloShownFor !== `${view.position}>${soloTarget}`) {
    setSoloShownFor(`${view.position}>${soloTarget}`)
    setSelected(soloTarget)
  }

  const chatOpen = chatActive || historyOpen

  // 回车：选中可前往的格子、或只有一条路时直接出发；Esc：关掉详情浮窗（剧情 / 事件进行时由群聊接管按键）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (chatOpen || drawer || busy) return
      if (event.target instanceof HTMLElement && event.target.closest("button, [role=button], input, textarea")) return
      if (event.key === "Escape" && safeSelected !== null) {
        setSelected(null)
        return
      }
      if (event.key !== "Enter") return
      const target =
        safeSelected !== null && choices.includes(safeSelected) ? safeSelected : choices.length === 1 ? choices[0]! : null
      if (target) {
        event.preventDefault()
        moveTo(target)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const hpBasisTitle = runHp.fromActiveBattle
    ? t("run.hpBasisFight", { n: runHp.slotCount })
    : t("run.hpBasisPool", { n: runHp.slotCount })

  // 群聊记录窗口：Esc 关闭（剧情 / 事件进行中必须回答，不能关）
  useEffect(() => {
    if (!historyOpen || chatActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [historyOpen, chatActive])

  return (
    <section className="xp-run" aria-label={t("run.inProgress", { name: mapName(view.mapId, view.map.name) })}>
      {/* 手机弹出时地图背景整个 inert：Tab 进不去、点不到、读屏不读；手机 portal 在 .xp-run 之外不受影响 */}
      <header className="xp-run__top" inert={chatOpen}>
        <div className="xp-run__heading">
          <b className="xp-run__name" title={mapName(view.mapId, view.map.name)}>
            {mapName(view.mapId, view.map.name)}
          </b>
          <span className="xp-run__step">{t("run.step", { n: step })}</span>
          {view.maxStars > 0 && (
            <span className="xp-run__stars" title={t("run.starsTitle", { got: view.stars, max: view.maxStars })}>
              <Stars got={view.stars} total={view.maxStars} />
              {view.maxStars <= 6 && (
                <small className="bk-num">
                  {view.stars}/{view.maxStars}
                </small>
              )}
            </span>
          )}
        </div>

        <div
          className="xp-threat"
          key={`threat-${threatBump}`}
          data-bump={threatBump > 0 || undefined}
          title={t("run.threatTip")}
          aria-label={t("run.threatAria", { tier: diff.tier, threat: diff.threat, hp: formatMult(diff.hpMult), loot: formatMult(diff.lootMult) })}
        >
          <span className="xp-threat__tier">
            {t("run.threatLabel")} <strong className="bk-num">{diff.tier}</strong> {t("run.tierUnit")}
          </span>
          <span className="xp-threat__steps" aria-hidden>
            {Array.from({ length: diff.thresholds.length + 1 }, (_, i) => (
              <i key={i} data-on={i < diff.tier} data-current={i + 1 === diff.tier} />
            ))}
          </span>
          <small className="xp-threat__value bk-num">
            {diff.threat}/{diff.nextTierAt === null ? "MAX" : diff.nextTierAt}
          </small>
          <small className="xp-threat__mult bk-num">{t("run.enemyHp", { v: formatMult(diff.hpMult) })}</small>
        </div>

        <div className="xp-run__hp" title={hpBasisTitle}>
          <span className="xp-run__hp-label">HP</span>
          <div
            className="xp-meter"
            style={{ "--p": runHp.pct } as CSSProperties}
            data-tone={tone}
            role="progressbar"
            aria-label={t("run.teamHp")}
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
            aria-label={t("run.menuAria")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span>{t("run.menu")}</span>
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
                {t("run.saveQuit")}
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
                {view.atEnd ? t("run.settleEnd") : t("run.settleEarly")}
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
                {t("run.abandon")}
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

      <div className="xp-run__body" inert={chatOpen}>
      <section className="xp-run__stage" aria-label={t("run.mapAria")}>
        <MapStage
          layout={layout}
          position={view.position}
          flags={view.flags}
          pickable={choices}
          selected={safeSelected}
          previews={view.nodePreviews}
          busy={busy}
          onSelect={setSelected}
          onClear={() => setSelected(null)}
          onGo={moveTo}
          popover={chatOpen ? null : detail}
          popoverKey={`${safeSelected}:${view.nodeDone ? 1 : 0}`}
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
            <b>{t("run.squad", { n: squadCards.length })}</b>
            <small className="bk-num">{t("run.power", { n: totalPower.toLocaleString("en-US") })}</small>
          </span>
        </button>

        {/* 右下：战利品 / 目标 */}
        <div className="xp-dock-group">
          <button type="button" className="xp-dock" aria-haspopup="dialog" onClick={() => setHistoryOpen(true)}>
            <FiMessageCircle aria-hidden />
            <span>{t("run.chatBtn")}</span>
          </button>
          <button type="button" className="xp-dock" aria-expanded={drawer === "loot"} onClick={() => setDrawer("loot")}>
            <FiGift aria-hidden />
            <span>{t("run.loot")}</span>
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
            <span>{t("run.goals")}</span>
            <b className="bk-num">
              {objectives.length > 0 ? `${metObjectives}/${objectives.length}` : `★${view.stars}`}
            </b>
          </button>
        </div>

        {/* 窄屏：选中格详情是贴底的卡片（宽屏用地图上的浮窗） */}
        {!chatOpen && detail && (
          <ChatSheet id={`${safeSelected}:${view.nodeDone ? 1 : 0}`} onClose={() => setSelected(null)}>
            {detail}
          </ChatSheet>
        )}
      </section>
      </div>

      {/* 群聊窗口：剧情 / 事件时自动弹出，回答完自动关；平时从「群聊」按钮打开看记录。
          挂到外壳根上，才能盖住顶栏；四周留出压暗的地图，像弹出一部小手机 */}
      {chatOpen &&
        createPortal(
        <div className="xp-chat-modal" role="dialog" aria-modal="true" aria-label={t("run.chatAria", { name: mapName(view.mapId, view.map.name) })}>
          <div className="xp-chat-modal__scrim" onClick={chatActive ? undefined : () => setHistoryOpen(false)} aria-hidden />
          <div className="xp-phone">
            <div className="xp-phone__screen">
              <div className="xp-phone__status" aria-hidden>
                <b>{new Date().toLocaleTimeString(locale === "en" ? "en-US" : "zh-CN", { hour: "2-digit", minute: "2-digit" })}</b>
                <i className="xp-phone__island" />
                <span className="xp-phone__signal">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span className="xp-phone__battery">
                  <i />
                </span>
              </div>
            <RunChat
              runId={view.id}
              title={mapName(view.mapId, view.map.name)}
              members={members}
              history={history}
              onClose={chatActive ? undefined : () => setHistoryOpen(false)}
              story={chatActive ? localStory : null}
              event={chatActive ? view.event : null}
              busy={busy}
              teamMaxHp={runHp.max}
              error={chatActive ? error : null}
              onResync={chatActive ? () => void resync() : undefined}
              onStory={(picked, transcript) => {
                void submitChat(view.story!.nodeId, transcript, () => submitStory(userId, picked))
              }}
              onEvent={(choice, transcript) => {
                void submitChat(view.event!.nodeId, transcript, () => submitEvent(userId, choice))
              }}
            />
              <i className="xp-phone__home" aria-hidden />
            </div>
          </div>
        </div>,
        document.querySelector(".flat-app") ?? document.body,
      )}

      {drawer === "squad" && (
        <Drawer
          side="bottom"
          title={t("run.squadTitle")}
          onClose={closeDrawer}
          meta={
            <>
              <span>
                {t("run.baseHp")} <b className="bk-num">{runHp.max.toLocaleString("en-US")}</b>
              </span>
              <span>
                {t("run.slotsLabel")} <b className="bk-num">{view.allocation.slots}</b> {t("run.slotUnit")} · AP{" "}
                <b className="bk-num">{view.allocation.apUpgrade ? UPGRADED_AP_MAX : BASE_AP_MAX}</b>
              </span>
              <span>
                {t("run.totalPower")} <b className="bk-num">{totalPower.toLocaleString("en-US")}</b>
              </span>
            </>
          }
        >
          <p className="bk-note">{t("run.squadNote")}</p>
          <SquadGrid cards={squadCards} />
        </Drawer>
      )}
      {drawer === "loot" && (
        <Drawer side="right" title={t("run.loot")} onClose={closeDrawer}>
          <LootList lines={pending} />
        </Drawer>
      )}
      {drawer === "objectives" && (
        <Drawer side="right" title={t("run.goals")} onClose={closeDrawer}>
          <ObjectiveList items={objectives} />
        </Drawer>
      )}
    </section>
  )
}
