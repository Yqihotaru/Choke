import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import {
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiLock,
  FiShield,
  FiStar,
  FiTarget,
} from "react-icons/fi"

import { playSfx } from "@/audio/sfx"
import { localizeLockReason, mapName, mapSummary } from "@/i18n/maps"
import { useT, type MessageKey } from "@/i18n/messages"
import {
  TRIANGLE_AMBIENT,
  TRIANGLE_OPACITY,
  TRIANGLE_SIZE,
  usePercent,
  useTriangleCount,
} from "@/quality"
import type { MapKind } from "@choke/shared/expedition/content"

import type { MapListing } from "@/expedition/api"
import { ChapterBackdropSvg } from "@/expedition/ChapterBackdropSvg"
import { getChapterVisual } from "@/expedition/chapterThemes"
import { PrepPreview, markPrepArrival } from "./Prepare"
import { isNarrow } from "@/flat/ui/narrow"
import { DifficultyTip } from "@/expedition/Stars"
import { endsWithinHour, remainingText } from "./util"

/** 序章地图：新手引导第 8 步要点亮它和它的「出征准备」 */
const PROLOGUE_MAP_ID = "story-prologue"

export const KIND_KEY: Record<MapKind, MessageKey> = {
  main: "exp.kind.main",
  daily: "exp.kind.daily",
  weekly: "exp.kind.weekly",
  season: "exp.kind.season",
}

const LAUNCH_TRIANGLES = [
  { x: 4, y: 78, size: 54, opacity: 0.085, delay: 0, dur: 1180, tossX: -68, tossY: 34, flyX: -48, flyY: -660, pink: false },
  { x: 14, y: 88, size: 78, opacity: 0.065, delay: 40, dur: 1320, tossX: -44, tossY: 46, flyX: -28, flyY: -760, pink: true },
  { x: 24, y: 72, size: 32, opacity: 0.11, delay: 80, dur: 1080, tossX: -28, tossY: 28, flyX: -16, flyY: -600, pink: false },
  { x: 35, y: 92, size: 64, opacity: 0.075, delay: 25, dur: 1260, tossX: -16, tossY: 48, flyX: -8, flyY: -720, pink: false },
  { x: 48, y: 84, size: 86, opacity: 0.06, delay: 60, dur: 1360, tossX: 8, tossY: 42, flyX: 4, flyY: -790, pink: true },
  { x: 58, y: 94, size: 42, opacity: 0.1, delay: 110, dur: 1120, tossX: 20, tossY: 50, flyX: 12, flyY: -630, pink: false },
  { x: 70, y: 80, size: 72, opacity: 0.07, delay: 20, dur: 1240, tossX: 38, tossY: 38, flyX: 24, flyY: -740, pink: false },
  { x: 82, y: 90, size: 48, opacity: 0.095, delay: 75, dur: 1160, tossX: 54, tossY: 44, flyX: 36, flyY: -680, pink: true },
  { x: 92, y: 76, size: 82, opacity: 0.062, delay: 50, dur: 1340, tossX: 74, tossY: 34, flyX: 52, flyY: -770, pink: false },
  { x: 6, y: 46, size: 36, opacity: 0.105, delay: 130, dur: 1100, tossX: -76, tossY: 22, flyX: -54, flyY: -590, pink: false },
  { x: 28, y: 30, size: 60, opacity: 0.08, delay: 95, dur: 1200, tossX: -24, tossY: 18, flyX: -14, flyY: -640, pink: true },
  { x: 50, y: 22, size: 46, opacity: 0.095, delay: 145, dur: 1120, tossX: 4, tossY: 16, flyX: 0, flyY: -610, pink: false },
  { x: 74, y: 28, size: 68, opacity: 0.072, delay: 90, dur: 1220, tossX: 30, tossY: 20, flyX: 20, flyY: -660, pink: false },
  { x: 94, y: 44, size: 38, opacity: 0.105, delay: 120, dur: 1110, tossX: 72, tossY: 24, flyX: 50, flyY: -600, pink: true },
  { x: 18, y: 12, size: 52, opacity: 0.088, delay: 160, dur: 1140, tossX: -36, tossY: 14, flyX: -24, flyY: -580, pink: false },
  { x: 64, y: 10, size: 58, opacity: 0.082, delay: 135, dur: 1180, tossX: 28, tossY: 14, flyX: 18, flyY: -600, pink: false },
] as const

function isAmbientSlot(idx: number, percent: number) {
  return Math.floor(((idx + 1) * percent) / 100) > Math.floor((idx * percent) / 100)
}

interface LaunchRect {
  left: number
  top: number
  width: number
  height: number
}

interface LaunchAnim {
  map: MapListing
  visual: ReturnType<typeof getChapterVisual>
  rect: LaunchRect
  /** 飞卡的落点 */
  to: LaunchRect
  stage: "burst" | "flip"
}

/** 准备页右栏独占一列的宽度，和 prepare.css 一致；更窄时右栏排在卡册下面，没有对应的落点 */
const hasPrepSide = () => window.matchMedia("(min-width: 1200px)").matches

/**
 * 飞卡落点：在主区里临时搭一个准备页的空骨架，用它自己的样式量出右栏的位置，量完就拆（同一帧内，不会画出来）。
 * 没有右栏可对时（900–1199px）用原来的固定落点
 */
function measureLanding(): LaunchRect {
  const main = hasPrepSide() ? document.querySelector(".flat-main") : null
  if (main) {
    const probe = document.createElement("div")
    probe.className = "fl-page xp-prep xp-launch-probe"
    probe.innerHTML = '<div class="xp-prep__board"><div></div><div class="xp-prep__brief"></div></div>'
    main.append(probe)
    const box = probe.querySelector(".xp-prep__brief")?.getBoundingClientRect()
    probe.remove()
    if (box && box.width > 0 && box.height > 0) {
      return { left: box.left, top: box.top, width: box.width, height: box.height }
    }
  }
  const width = Math.min(490, Math.max(350, window.innerWidth * 0.31))
  return { left: window.innerWidth - width - 24, top: 78, width, height: Math.max(360, window.innerHeight - 98) }
}

/** 手机竖排切换章节的补间参数：时长落在 200–320ms，缓动是 ease-out 一类 */
const FLIP_MS = 300
const FLIP_EASE = "cubic-bezier(0.22, 1, 0.36, 1)"
/** 与 expedition.css 里 .xp-acc__item 的圆角一致，clip-path 裁切时要带上 */
const ITEM_RADIUS = 16

/** 手机竖排某一次稳定布局的快照：每个条目的位置和高度 */
interface FlipSnap {
  ids: string
  width: number
  selectedId: string
  boxes: { top: number; height: number }[]
}

/** offsetTop / offsetHeight 不含 transform、不受页面滚动影响，入场动画还没播完时也量得准 */
function measureBoxes(track: HTMLElement) {
  return Array.from(track.children, (node) => {
    const el = node as HTMLElement
    return { top: el.offsetTop, height: el.offsetHeight }
  })
}

interface ChapterAccordionProps {
  maps: MapListing[]
  phase?: "idle" | "exiting"
  selectedId: string
  now: number
  blocked: boolean
  busy: boolean
  primaryId: string | null
  onSelect: (map: MapListing) => void
  onPick: (map: MapListing) => void
  onLockedAttempt?: (map: MapListing) => void
}

/**
 * 远征章节手风琴展示台：
 * - 桌面端横向展开/收起（左/右方向键或点击竖条切换）
 * - 移动端自动切换为纵向手风琴：切换时先一次性排成最终布局，再用 transform + clip-path 补间（FLIP），
 *   整个过程不逐帧改高度，见下面的 useLayoutEffect 和 expedition.css
 * - 不在条带内部使用 backdrop-blur，过渡属性仅限定 flex-grow/边框/阴影，保证 60fps
 */
export function ChapterAccordion({
  maps,
  phase = "idle",
  selectedId,
  now,
  blocked,
  busy,
  primaryId,
  onSelect,
  onPick,
  onLockedAttempt,
}: ChapterAccordionProps) {
  const t = useT()
  const triangleCount = useTriangleCount()
  const sizePercent = usePercent(TRIANGLE_SIZE)
  const opacityPercent = usePercent(TRIANGLE_OPACITY)
  const ambientPercent = usePercent(TRIANGLE_AMBIENT)
  const triScale = ((triangleCount >= 28 ? 1.35 : triangleCount >= 16 ? 1.15 : 1) * sizePercent) / 100
  const launchTriangles =
    triangleCount <= 0
      ? []
      : LAUNCH_TRIANGLES.slice(0, Math.min(LAUNCH_TRIANGLES.length, Math.max(8, triangleCount)))
  const scrollerRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLDivElement>(null)
  const launchTimerRef = useRef<number | null>(null)
  const flipTimerRef = useRef<number | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const listSnapRef = useRef<FlipSnap | null>(null)
  const listFlipRef = useRef<{ cancel: () => void } | null>(null)
  const [launch, setLaunch] = useState<LaunchAnim | null>(null)
  /** 手机：不翻面，大厅照准备页「返回」的样子滑出去，再进准备页 */
  const [leaving, setLeaving] = useState(false)
  const selectedIndex = Math.max(0, maps.findIndex((m) => m.id === selectedId))
  const selectedMap = maps[selectedIndex] ?? maps[0]

  useEffect(() => {
    return () => {
      if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current)
      if (launchTimerRef.current !== null) window.clearTimeout(launchTimerRef.current)
    }
  }, [])

  const triggerLaunch = (map: MapListing, idx: number) => {
    if (launchTimerRef.current !== null || launch || leaving || blocked || busy || !map.startable) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced || !selectedRef.current) {
      playSfx("click")
      onPick(map)
      return
    }
    // 手机准备页是一栏，没有右侧大卡可落，不做翻面：和准备页点「返回」对称，
    // 大厅标题往上、章节往下滑出（时长同准备页退场），再进准备页，由准备页各块滑入接上
    if (isNarrow()) {
      playSfx("click")
      setLeaving(true)
      launchTimerRef.current = window.setTimeout(() => {
        launchTimerRef.current = null
        setLeaving(false)
        onPick(map)
      }, 620)
      return
    }
    const rect = selectedRef.current.getBoundingClientRect()
    const visual = getChapterVisual(map, idx)
    playSfx("click")
    setLaunch({
      map,
      visual,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      to: measureLanding(),
      stage: "burst",
    })
    flipTimerRef.current = window.setTimeout(() => {
      flipTimerRef.current = null
      setLaunch((cur) => (cur ? { ...cur, stage: "flip" } : null))
    }, 380)
    launchTimerRef.current = window.setTimeout(() => {
      launchTimerRef.current = null
      setLaunch(null)
      if (hasPrepSide()) markPrepArrival(map.id)
      onPick(map)
    }, 1040)
  }

  const stepChapter = (delta: number) => {
    if (maps.length <= 1) return
    const nextIdx = (selectedIndex + delta + maps.length) % maps.length
    playSfx("select")
    onSelect(maps[nextIdx])
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (maps.length <= 1) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return
      }
      if (document.querySelector(".fl-dialog-backdrop")) return
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        const nextIdx = (selectedIndex - 1 + maps.length) % maps.length
        playSfx("select")
        onSelect(maps[nextIdx])
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        const nextIdx = (selectedIndex + 1) % maps.length
        playSfx("select")
        onSelect(maps[nextIdx])
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [maps, selectedIndex, onSelect])

  /**
   * 手机竖排（≤899px）切换章节：FLIP，全程不逐帧改 height / padding。
   * 1. React 提交后 DOM 已是最终布局（新选中展开、旧选中收起），先量一次最终位置，并把选中项滚进视野；
   * 2. 临时让「旧选中」保持展开、「新选中」已展开（data-flip），两项同时撑开，再量一次；
   * 3. 每个条目用 transform 平移，两个变化的条目再用 clip-path 裁出当前可见高度，从旧位置补间到新位置；
   * 4. 补间结束撤掉临时属性，回到最终布局——此时画面与补间最后一帧一致。
   * 帧内只有合成（transform）和一个裁切属性的更新，没有布局。电脑横向手风琴不走这里。
   */
  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track || !track.closest(".flat-main") || !window.matchMedia?.("(max-width: 899px)").matches) {
      listSnapRef.current = null
      return
    }
    const prev = listSnapRef.current
    // 补间进行中的普通重渲染（比如倒计时刷新）：保留快照，别把临时布局量进去
    if (listFlipRef.current && prev && prev.selectedId === selectedId) return
    // 补间没播完又点了别的章节：直接收尾回到最终布局，再从那里开始新的补间
    listFlipRef.current?.cancel()

    const snap: FlipSnap = {
      ids: maps.map((m) => m.id).join("|"),
      width: track.clientWidth,
      selectedId,
      boxes: measureBoxes(track),
    }
    listSnapRef.current = snap
    // 首次渲染、选中项没变、列表或宽度变了（旋转屏幕等）：没有可比的旧位置
    if (!prev || prev.selectedId === selectedId || prev.ids !== snap.ids || prev.width !== snap.width) return

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    // 在最终布局上算滚动目标，此时还没有任何 transform；平滑滚动和补间同时进行
    selectedRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" })
    if (reduced || typeof track.animate !== "function") return

    const from = maps.findIndex((m) => m.id === prev.selectedId)
    const to = maps.findIndex((m) => m.id === selectedId)
    if (from < 0 || to < 0) return
    const items = Array.from(track.children) as HTMLElement[]
    items[from].setAttribute("data-flip", "from")
    items[to].setAttribute("data-flip", "to")
    track.setAttribute("data-flipping", "")
    // 临时布局：两项都是展开高度。这是动画开始前唯一的一次额外布局
    const open = measureBoxes(track)

    // 只裁底边，圆角和条目一致；阴影在补间期间由 CSS 暂时去掉（会被裁掉，且大阴影逐帧重绘很贵），结束后淡入
    const clip = (visible: number, full: number) =>
      `inset(0 0 ${Math.max(0, full - visible)}px 0 round ${ITEM_RADIUS}px)`
    const anims = items.map((item, i) => {
      const start = prev.boxes[i]
      const end = snap.boxes[i]
      const full = open[i]
      const first: Keyframe = { transform: `translateY(${start.top - full.top}px)` }
      const last: Keyframe = { transform: `translateY(${end.top - full.top}px)` }
      if (i === from || i === to) {
        first.clipPath = clip(start.height, full.height)
        last.clipPath = clip(end.height, full.height)
      }
      return item.animate([first, last], { duration: FLIP_MS, easing: FLIP_EASE, fill: "both" })
    })

    const handle: { cancel: () => void } = {
      cancel: () => {
        for (const a of anims) a.cancel()
        for (const item of items) item.removeAttribute("data-flip")
        track.removeAttribute("data-flipping")
        if (listFlipRef.current === handle) listFlipRef.current = null
      },
    }
    listFlipRef.current = handle
    // finished 的回调在同一帧、样式计算之前执行，撤临时布局不会闪一帧
    void Promise.all(anims.map((a) => a.finished)).then(
      () => {
        if (listFlipRef.current === handle) handle.cancel()
      },
      () => {},
    )
  })

  useEffect(() => () => listFlipRef.current?.cancel(), [])

  useEffect(() => {
    const scroller = scrollerRef.current
    const el = selectedRef.current
    if (!scroller || !el) return
    // 手机竖排的滚动由上面的 useLayoutEffect 负责
    if (scroller.scrollWidth <= scroller.clientWidth) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const align = () => {
      el.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        inline: "center",
        block: "nearest",
      })
    }
    align()
    if (reduced) return
    const timer = window.setTimeout(align, 220)
    return () => window.clearTimeout(timer)
  }, [selectedId])

  if (!selectedMap) return null

  return (
    <div
      className="xp-acc-wrap"
      data-launching={launch ? "" : undefined}
      data-leaving={leaving || undefined}
      data-launch-stage={launch?.stage}
    >
      <div className="xp-acc-stage" data-kind-phase={phase}>
        {/* 左侧大切换箭头 */}
        {maps.length > 1 && (
          <button
            type="button"
            className="xp-acc-side-btn is-prev"
            aria-label={t("exp.acc.prev")}
            onClick={() => stepChapter(-1)}
          >
            <FiChevronLeft />
          </button>
        )}

        <div
          className="xp-acc"
        ref={scrollerRef}
        role="listbox"
        aria-label={t("exp.acc.list")}
        onWheel={(e) => {
          const el = scrollerRef.current
          if (!el || el.scrollWidth <= el.clientWidth) return
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
            e.preventDefault()
            el.scrollLeft += e.deltaY
          }
        }}
      >
        <div className="xp-acc__track" ref={trackRef}>
        {maps.map((map, idx) => {
          const visual = getChapterVisual(map, idx)
          const isSelected = map.id === selectedMap.id
          const isLocked = !map.startable
          const isCleared = map.clears > 0
          const periodic = (map.kind === "daily" || map.kind === "weekly") && !map.id.startsWith("placeholder-")
          const isPrimary = !blocked && (map.id === primaryId || (isSelected && map.startable && primaryId !== null))
          const isLaunchingThis = launch?.map.id === map.id
          const edgeOrder = Math.min(idx, Math.max(0, maps.length - 1 - idx))

          return (
            <div
              key={map.id}
              ref={isSelected ? selectedRef : undefined}
              role="option"
              aria-selected={isSelected}
              tabIndex={0}
              data-selected={isSelected ? "" : undefined}
              data-launching={isLaunchingThis ? "" : undefined}
              data-locked={isLocked ? "" : undefined}
              data-kind={map.kind}
              data-tutorial-id={map.id === PROLOGUE_MAP_ID ? "expedition-prologue" : undefined}
              style={
                {
                  "--idx": idx,
                  "--edge-order": edgeOrder,
                  "--xp-strip-accent": visual.accentHex,
                  "--xp-strip-soft": visual.accentSoft,
                  "--xp-strip-border": visual.accentBorder,
                } as CSSProperties
              }
              className="xp-acc__item"
              onClick={() => {
                if (launch) return
                if (!isSelected) {
                  playSfx("select")
                  onSelect(map)
                }
              }}
              onKeyDown={(e) => {
                if (launch) return
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  if (!isSelected) {
                    playSfx("select")
                    onSelect(map)
                  } else if (!isLocked && !blocked && !busy) {
                    triggerLaunch(map, idx)
                  } else if (isLocked) {
                    playSfx("deny")
                    onLockedAttempt?.(map)
                  }
                }
              }}
            >
              {/* 顶部微光与边框高光 */}
              <div className="xp-acc__glow" aria-hidden="true" />
              <div className="xp-acc__rim" aria-hidden="true" />

              {/* 纯矢量背景纹理 */}
              <div className="xp-acc__backdrop" aria-hidden="true">
                <ChapterBackdropSvg variant={visual.waveformVariant} accentHex={visual.accentHex} />
              </div>

              {/* 巨型半透明水印 */}
              <div
                className={`xp-acc__watermark ${visual.watermark.length >= 5 ? "is-long" : ""}`}
                aria-hidden="true"
              >
                {visual.watermark}
              </div>

              {/* 遮罩层保证文字对比度 */}
              <div className="xp-acc__scrim" aria-hidden="true" />

              {/* ==================== 收起态竖条 ==================== */}
              <div className="xp-acc__collapsed">
                <div className="xp-acc__collapsed-top">
                  {isLocked ? (
                    <span className="xp-acc__lock-badge" aria-label={t("exp.acc.locked")}>
                      <FiLock />
                    </span>
                  ) : (
                    <span className="xp-acc__code bk-num">{visual.code}</span>
                  )}
                  {isLocked && <span className="xp-acc__code is-locked bk-num">{visual.code}</span>}
                </div>

                <div className="xp-acc__collapsed-mid">
                  <span className="xp-acc__vtitle">{visual.shortTitle}</span>
                </div>

                <div className="xp-acc__collapsed-bot">
                  {isCleared ? (
                    <span className="xp-acc__pill is-clear">
                      <FiCheckCircle />
                      <span>{t("exp.acc.cleared")}</span>
                    </span>
                  ) : !isLocked ? (
                    <span className="xp-acc__pill is-playable">
                      <span className="xp-acc__pulse" aria-hidden="true" />
                      <span>{t("exp.acc.playable")}</span>
                    </span>
                  ) : (
                    <span className="xp-acc__pill is-locked">{t("exp.acc.locked")}</span>
                  )}
                </div>
              </div>

              {/* ==================== 展开态主展示卡 ==================== */}
              <div className="xp-acc__expanded">
                {/* 顶部信息条：左上斜杠标识，右上无框进度清单 */}
                <div className="xp-acc__head">
                  <div className="xp-acc__eyebrow">
                    <i className="xp-acc__slash" aria-hidden="true" />
                    <span className="xp-acc__eyebrow-kind">{t(KIND_KEY[map.kind])}</span>
                    <span className="xp-acc__eyebrow-code bk-num">{visual.code}</span>
                  </div>

                  <div className="xp-acc__meta-list">
                    {map.id.startsWith("placeholder-") ? (
                      <div className="xp-acc__meta-row">
                        <span className="xp-acc__meta-k">{t("exp.acc.status")}</span>
                        <b className="xp-acc__meta-v">{t("exp.acc.wip")}</b>
                      </div>
                    ) : (
                      <>
                        <div className="xp-acc__meta-row" data-clear={isCleared || undefined}>
                          <span className="xp-acc__meta-k">{t("exp.acc.clearStatus")}</span>
                          <b className="xp-acc__meta-v">
                            {isCleared ? (
                              <>
                                {t("exp.acc.clearedTimes")} <small className="bk-num">{t("exp.acc.times", { n: map.clears })}</small>
                              </>
                            ) : (
                              t("exp.acc.notCleared")
                            )}
                          </b>
                        </div>
                        {map.maxStars > 0 && (
                          <div className="xp-acc__meta-row">
                            <span className="xp-acc__meta-k">
                              <FiStar className="is-amber" aria-hidden />
                              <span>{t("exp.acc.stars")}</span>
                            </span>
                            <b className="xp-acc__meta-v bk-num">
                              {map.bestStars} / {map.maxStars}
                            </b>
                          </div>
                        )}
                        {map.objectiveCount > 0 && (
                          <div className="xp-acc__meta-row">
                            <span className="xp-acc__meta-k">
                              <FiTarget className="is-pink" aria-hidden />
                              <span>{t("exp.acc.objectives")}</span>
                            </span>
                            <b className="xp-acc__meta-v bk-num">
                              {map.bestObjectives} / {map.objectiveCount}
                            </b>
                          </div>
                        )}
                        {periodic && (
                          <div
                            className="xp-acc__meta-row"
                            data-soon={endsWithinHour(map.endsAt, now) ? "" : undefined}
                          >
                            <span className="xp-acc__meta-k">
                              <FiClock aria-hidden />
                              <span>{t("exp.acc.remain")}</span>
                            </span>
                            <b className="xp-acc__meta-v bk-num">{remainingText(map.endsAt, now)}</b>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* 下半区核心内容 */}
                <div className="xp-acc__body">
                  <div className="xp-acc__title-group">
                    <h2 className="xp-acc__title">{mapName(map.id, map.name)}</h2>
                    {map.summary && <p className="xp-acc__summary">{mapSummary(map.id, map.summary)}</p>}
                  </div>

                  {/* 底部操作行 */}
                  <div className="xp-acc__foot">
                    {!map.id.startsWith("placeholder-") && (
                      <div className="xp-acc__specs">
                        <div className="xp-acc__spec">
                          <span>{t("exp.acc.fights")}</span>
                          <b className="bk-num">{t("exp.acc.fightsCount", { n: map.fights })}</b>
                        </div>
                        <div className="xp-acc__spec">
                          <span>{t("exp.acc.difficulty")}</span>
                          <b>
                            <DifficultyTip tier={visual.difficultyTier} tip={t(visual.difficultyTip)} />
                          </b>
                        </div>
                        <div className="xp-acc__spec">
                          <span>{t("exp.acc.squad")}</span>
                          <b>{t(visual.squadTip, visual.squadVars)}</b>
                        </div>
                      </div>
                    )}

                    {isLocked ? (
                      <button
                        type="button"
                        className="bk-btn xp-acc__cta is-locked"
                        onClick={(e) => {
                          e.stopPropagation()
                          playSfx("deny")
                          onLockedAttempt?.(map)
                        }}
                      >
                        <FiLock />
                        <span>{localizeLockReason(map.lockedReason ?? "") || t("exp.acc.locked")}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`bk-btn xp-acc__cta ${isPrimary ? "bk-btn--main" : ""}`}
                        data-launching={isLaunchingThis ? "" : undefined}
                        data-tutorial-id={map.id === PROLOGUE_MAP_ID ? "expedition-prologue-go" : undefined}
                        disabled={blocked || busy || Boolean(launch)}
                        title={blocked ? t("exp.acc.blocked") : undefined}
                        onClick={(e) => {
                          e.stopPropagation()
                          triggerLaunch(map, idx)
                        }}
                      >
                        <FiShield />
                        <span>{t("exp.prep")}</span>
                        <FiChevronRight />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
        </div>
      </div>

        {/* 右侧大切换箭头 */}
        {maps.length > 1 && (
          <button
            type="button"
            className="xp-acc-side-btn is-next"
            aria-label={t("exp.acc.next")}
            onClick={() => stepChapter(1)}
          >
            <FiChevronRight />
          </button>
        )}
      </div>

      {/* 点击「出征准备」后的粒子爆起 + 3D 翻面，落在准备页右栏的位置上 */}
      {launch &&
        createPortal(
          <div className="xp-launch-overlay" aria-hidden="true" inert>
            <div
              className="xp-launch-particles"
              style={
                {
                  left: `${launch.rect.left}px`,
                  top: `${launch.rect.top}px`,
                  width: `${launch.rect.width}px`,
                  height: `${launch.rect.height}px`,
                } as CSSProperties
              }
            >
              {launchTriangles.map((tri, i) => (
                <svg
                  key={i}
                  className={`xp-launch-tri${tri.pink ? " is-pink" : ""}${isAmbientSlot(i, ambientPercent) ? " is-ambient" : ""}`}
                  viewBox="0 0 100 100"
                  fill="none"
                  style={
                    {
                      left: `${tri.x}%`,
                      top: `${tri.y}%`,
                      width: `${Math.round(tri.size * triScale)}px`,
                      height: `${Math.round(tri.size * triScale)}px`,
                      "--tri-delay": `${tri.delay}ms`,
                      "--tri-dur": `${tri.dur}ms`,
                      "--tri-toss-x": `${tri.tossX}px`,
                      "--tri-toss-y": `${tri.tossY}px`,
                      "--tri-fly-x": `${tri.flyX}px`,
                      "--tri-fly-y": `${tri.flyY}px`,
                    } as CSSProperties
                  }
                >
                  <polygon
                    points="50,6 96,90 4,90"
                    fill="currentColor"
                    fillOpacity={Math.min(0.9, (tri.opacity * opacityPercent) / 100)}
                  />
                </svg>
              ))}
            </div>

            {/* 粒子阶段就先挂好（透明、不动），翻面开始时两面都已经排完版 */}
            {(() => {
              const { left: toL, top: toT, width: toW, height: toH } = launch.to
              const dx = launch.rect.left + launch.rect.width / 2 - (toL + toW / 2)
              const dy = launch.rect.top + launch.rect.height / 2 - (toT + toH / 2)
              const sx = launch.rect.width / toW
              const sy = launch.rect.height / toH
              return (
                <div
                  className="xp-launch-flyer"
                  data-waiting={launch.stage === "burst" || undefined}
                  style={
                    {
                      "--to-l": `${toL}px`,
                      "--to-t": `${toT}px`,
                      "--to-w": `${toW}px`,
                      "--to-h": `${toH}px`,
                      "--fly-dx": `${dx}px`,
                      "--fly-dy": `${dy}px`,
                      "--fly-sx": `${sx}`,
                      "--fly-sy": `${sy}`,
                      "--xp-launch-accent": launch.visual.accentHex,
                      "--xp-launch-soft": launch.visual.accentSoft,
                      "--xp-launch-border": launch.visual.accentBorder,
                    } as CSSProperties
                  }
                >
                  <div className="xp-launch-flyer__card">
                    <div className="xp-launch-flyer__face xp-launch-flyer__front">
                      <div className="xp-launch-flyer__eyebrow">
                        <i />
                        <span>{t(KIND_KEY[launch.map.kind])}</span>
                        <b className="bk-num">{launch.visual.code}</b>
                      </div>
                      <div className="xp-launch-flyer__title">{mapName(launch.map.id, launch.map.name)}</div>
                      {launch.map.summary && <p className="xp-launch-flyer__sum">{mapSummary(launch.map.id, launch.map.summary)}</p>}
                      <span className="xp-launch-flyer__wm">{launch.visual.watermark}</span>
                    </div>
                    <PrepPreview map={launch.map} />
                  </div>
                </div>
              )
            })()}
          </div>,
          document.body,
        )}
    </div>
  )
}
