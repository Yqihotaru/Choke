import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"
import { useFlat } from "@/flat/context"
import { localizeLockReason } from "@/i18n/maps"
import { useT, type MessageKey } from "@/i18n/messages"
import { useNow } from "@/flat/ui/time"
import type { MapKind } from "@choke/shared/expedition/content"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { ActiveExpeditionBanner } from "./ActiveExpeditionBanner"
import { getChapterVisual, type ChapterVisual } from "./chapterThemes"
import type { MapListing } from "@/expedition/api"
import { ChapterAccordion, KIND_KEY } from "./ChapterAccordion"
import { Stars } from "./Stars"

export { Stars }

const KIND_ORDER: MapKind[] = ["main", "daily", "weekly", "season"]

const MAIN_PLACEHOLDERS: readonly MapListing[] = [
  {
    id: "placeholder-ch3",
    kind: "main",
    name: "第 3 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch4",
    kind: "main",
    name: "第 4 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch5",
    kind: "main",
    name: "第 5 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch6",
    kind: "main",
    name: "第 6 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
]

const DAILY_PLACEHOLDERS: readonly MapListing[] = [
  {
    id: "placeholder-d2",
    kind: "daily",
    name: "日常轮换 · 敬请期待",
    summary: "更多主题日常图正在制作中，后续将按日轮换开放。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-d3",
    kind: "daily",
    name: "日常轮换 · 敬请期待",
    summary: "更多主题日常图正在制作中，后续将按日轮换开放。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-d4",
    kind: "daily",
    name: "日常轮换 · 敬请期待",
    summary: "更多主题日常图正在制作中，后续将按日轮换开放。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
]

const WEEKLY_PLACEHOLDERS: readonly MapListing[] = [
  {
    id: "placeholder-w2",
    kind: "weekly",
    name: "周常挑战 · 敬请期待",
    summary: "更多高难周常巡回关卡正在制作中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-w3",
    kind: "weekly",
    name: "周常挑战 · 敬请期待",
    summary: "更多高难周常巡回关卡正在制作中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-w4",
    kind: "weekly",
    name: "周常挑战 · 敬请期待",
    summary: "更多高难周常巡回关卡正在制作中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
]

const PLACEHOLDERS_BY_KIND: Partial<Record<MapKind, readonly MapListing[]>> = {
  main: MAIN_PLACEHOLDERS,
  daily: DAILY_PLACEHOLDERS,
  weekly: WEEKLY_PLACEHOLDERS,
}

/** 页签条目在某一次布局里的位置与尺寸（left 取视口坐标，top 相对页签条自身） */
interface TabBox {
  left: number
  top: number
  width: number
  height: number
}

/** 占位卡的名称、简介、锁定原因在渲染时按语言取，不在模块顶层调用 t() */
function localizePlaceholder(m: MapListing, t: (key: MessageKey, vars?: Record<string, string | number>) => string): MapListing {
  const chapter = /^placeholder-ch(\d+)$/.exec(m.id)
  if (chapter) {
    return {
      ...m,
      name: t("exp.ph.chapter", { n: chapter[1] }),
      summary: t("exp.ph.mainSummary"),
      lockedReason: t("exp.ph.wip"),
    }
  }
  if (m.kind === "daily") {
    return { ...m, name: t("exp.ph.daily"), summary: t("exp.ph.dailySummary"), lockedReason: t("exp.ph.wip") }
  }
  return { ...m, name: t("exp.ph.weekly"), summary: t("exp.ph.weeklySummary"), lockedReason: t("exp.ph.wip") }
}

interface LobbyProps {
  userId: string
  /** null = 还在读 */
  maps: MapListing[] | null
  mapsError: string | null
  onRetry: () => void
  /** 没结束的那一次（active / suspended） */
  current: ExpeditionView | null
  busy: boolean
  onResume: () => void
  onSettle: () => void
  /** 页面负责弹确认 */
  onAbandon: () => void
  onPick: (map: MapListing) => void
  onAmbientChange?: (visual: ChapterVisual | null, phase: "idle" | "exiting") => void
}

/** 选图大厅：顶部标题+经验池提示+分段切换；进行中横幅展示精确 HP 与已行进步数（不剧透总步数）；2 列宽卡网格 */
export function Lobby({
  maps,
  mapsError,
  onRetry,
  current,
  busy,
  onResume,
  onSettle,
  onAbandon,
  onPick,
  onAmbientChange,
}: LobbyProps) {
  const { notify } = useFlat()
  const t = useT()
  const now = useNow(30_000)
  const [kind, setKind] = useState<MapKind>("main")
  const [renderedKind, setRenderedKind] = useState<MapKind>("main")
  const [kindPhase, setKindPhase] = useState<"idle" | "exiting">("idle")
  const [tabSwitched, setTabSwitched] = useState(false)
  const [selectedByKind, setSelectedByKind] = useState<Partial<Record<MapKind, string>>>({})

  const kinds = KIND_ORDER.filter((k) => maps?.some((m) => m.kind === k))
  const active = kinds.includes(kind) ? kind : kinds[0]
  const shownKind = kinds.includes(renderedKind) ? renderedKind : active

  useEffect(() => {
    if (!active || active === renderedKind) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      const t = window.setTimeout(() => {
        setRenderedKind(active)
        setKindPhase("idle")
      }, 0)
      return () => window.clearTimeout(t)
    }
    const start = window.setTimeout(() => setKindPhase("exiting"), 0)
    const swap = window.setTimeout(() => {
      setTabSwitched(true)
      setRenderedKind(active)
      setKindPhase("idle")
    }, 220)
    return () => {
      window.clearTimeout(start)
      window.clearTimeout(swap)
    }
  }, [active, renderedKind])

  // 页签切换：字号和内边距直接变成最终值，再用 transform 从旧的位置和大小补间过来（FLIP）。
  // 以前是逐帧过渡 font-size / padding，每帧都要重排、重画文字，是切页签掉帧的主因之一。
  const tabsRef = useRef<HTMLDivElement>(null)
  const tabBoxesRef = useRef<{ key: string; width: number; boxes: TabBox[] } | null>(null)
  const kindsKey = kinds.join("|")
  useLayoutEffect(() => {
    const root = tabsRef.current
    if (!root) {
      tabBoxesRef.current = null
      return
    }
    const items = Array.from(root.querySelectorAll<HTMLElement>(".xp-tabs__item"))
    // 上一次的补间没播完就先撤掉，才能量到最终布局
    for (const el of items) el.getAnimations?.().forEach((a) => a.cancel())
    const rootTop = root.getBoundingClientRect().top
    const boxes = items.map((el): TabBox => {
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top - rootTop, width: r.width, height: r.height }
    })
    const prev = tabBoxesRef.current
    tabBoxesRef.current = { key: kindsKey, width: window.innerWidth, boxes }
    // 首次渲染、页签集合变了、窗口宽度变了：没有可比的旧位置，不补间
    if (!prev || prev.key !== kindsKey || prev.width !== window.innerWidth) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    if (typeof root.animate !== "function") return
    items.forEach((el, i) => {
      const p = prev.boxes[i]
      const n = boxes[i]
      if (!p || !n || n.width === 0 || n.height === 0) return
      // transform-origin 取默认的中心，所以平移量按中心点差算
      const dx = p.left + p.width / 2 - (n.left + n.width / 2)
      const dy = p.top + p.height / 2 - (n.top + n.height / 2)
      const sx = p.width / n.width
      const sy = p.height / n.height
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return
      el.animate(
        [{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: "none" }],
        { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      )
    })
  }, [active, kindsKey])

  const realShown = maps && shownKind ? maps.filter((m) => m.kind === shownKind) : []
  const extra = shownKind ? (PLACEHOLDERS_BY_KIND[shownKind] ?? []).map((m) => localizePlaceholder(m, t)) : []
  const shown = realShown.length > 0 ? [...realShown, ...extra] : realShown
  const savedSelected = shownKind ? selectedByKind[shownKind] : undefined
  // 默认优先选中第一张「可出征且未首通」的地图，其次第一张可出征的地图
  const selectedId =
    shown.length === 0
      ? ""
      : savedSelected && shown.some((m) => m.id === savedSelected)
        ? savedSelected
        : (shown.find((m) => m.startable && m.clears === 0)?.id ??
          shown.find((m) => m.startable)?.id ??
          shown[0].id)

  const selectedIndex = Math.max(0, shown.findIndex((m) => m.id === selectedId))
  const selectedMap = shown[selectedIndex] ?? shown[0]
  const activeVisual = selectedMap ? getChapterVisual(selectedMap, selectedIndex) : null

  useEffect(() => {
    onAmbientChange?.(activeVisual, kindPhase)
  }, [activeVisual, kindPhase, onAmbientChange])

  // 这一屏唯一的粉色主按钮：有横幅时在横幅上；没有横幅时给第一张能开始的图
  const primaryId = current ? null : (shown.find((m) => m.startable)?.id ?? null)

  return (
    <div
      className="fl-page xp-lobby"
      data-has-banner={current ? "" : undefined}
      data-tab-switched={tabSwitched ? "" : undefined}
      style={
        activeVisual
          ? ({
              "--xp-acc-ambient-1": activeVisual.ambientPrimary,
              "--xp-acc-ambient-2": activeVisual.ambientSecondary,
              "--xp-acc-accent": activeVisual.accentHex,
            } as CSSProperties)
          : undefined
      }
    >
      <h1 className="sr-only">{t("exp.lobby.title")}</h1>
      {active !== undefined && maps && (
        <header className="xp-lobby__head">
          <div className="xp-tabs" ref={tabsRef} role="group" aria-label={t("exp.lobby.tabs")}>
            {kinds.map((k, idx) => (
              <span key={k} className="xp-tabs__item">
                {idx > 0 && <i className="xp-tabs__sep" aria-hidden="true" />}
                <button
                  type="button"
                  className="xp-tabs__btn"
                  data-tutorial-id={`expedition-tab-${k}`}
                  aria-pressed={k === active}
                  onClick={() => {
                    if (k !== active) {
                      playSfx("tab")
                      setKind(k)
                    }
                  }}
                >
                  <span>{t(KIND_KEY[k])}</span>
                  <small className="bk-num">{maps.filter((m) => m.kind === k).length}</small>
                </button>
              </span>
            ))}
          </div>
        </header>
      )}

      {current && (
        <ActiveExpeditionBanner
          view={current}
          busy={busy}
          onResume={onResume}
          onSettle={onSettle}
          onAbandon={onAbandon}
          onDue={onRetry}
        />
      )}

      {maps === null ? (
        mapsError !== null ? (
          <div className="bk-empty" role="alert">
            <span className="bk-error">{mapsError}</span>
            <button type="button" className="bk-btn" onClick={onRetry}>
              {t("exp.lobby.retry")}
            </button>
          </div>
        ) : (
          <div className="xp-lobby__loading" role="status" aria-label={t("exp.lobby.loadingAria")}>
            <span className="bk-note">{t("exp.lobby.loading")}</span>
          </div>
        )
      ) : active === undefined ? (
        <div className="bk-empty">{t("exp.lobby.empty")}</div>
      ) : (
        <ChapterAccordion
          key={shownKind}
          maps={shown}
          phase={kindPhase}
          selectedId={selectedId}
          now={now}
          blocked={current !== null}
          busy={busy}
          primaryId={primaryId}
          onSelect={(map) =>
            setSelectedByKind((prev) => ({
              ...prev,
              [map.kind]: map.id,
            }))
          }
          onPick={onPick}
          onLockedAttempt={(map) => {
            notify(localizeLockReason(map.lockedReason ?? "") || t("exp.lobby.prereq"), "error")
          }}
        />
      )}
    </div>
  )
}
