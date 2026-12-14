import { useEffect, useRef, useState, type CSSProperties } from "react"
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
import { ChapterBackdropSvg } from "./ChapterBackdropSvg"
import { getChapterVisual } from "./chapterThemes"
import { DifficultyTip } from "./Stars"
import { endsWithinHour, remainingText } from "./util"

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

interface LaunchAnim {
  map: MapListing
  visual: ReturnType<typeof getChapterVisual>
  rect: { left: number; top: number; width: number; height: number }
  stage: "burst" | "flip"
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
 * - 移动端自动切换为纵向手风琴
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
  const [launch, setLaunch] = useState<LaunchAnim | null>(null)
  const selectedIndex = Math.max(0, maps.findIndex((m) => m.id === selectedId))
  const selectedMap = maps[selectedIndex] ?? maps[0]

  useEffect(() => {
    return () => {
      if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current)
      if (launchTimerRef.current !== null) window.clearTimeout(launchTimerRef.current)
    }
  }, [])

  const triggerLaunch = (map: MapListing, idx: number) => {
    if (launch || blocked || busy || !map.startable) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced || !selectedRef.current) {
      playSfx("click")
      onPick(map)
      return
    }
    const rect = selectedRef.current.getBoundingClientRect()
    const visual = getChapterVisual(map, idx)
    playSfx("click")
    setLaunch({
      map,
      visual,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      stage: "burst",
    })
    flipTimerRef.current = window.setTimeout(() => {
      setLaunch((cur) => (cur ? { ...cur, stage: "flip" } : null))
    }, 380)
    launchTimerRef.current = window.setTimeout(() => {
      setLaunch(null)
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

  useEffect(() => {
    const scroller = scrollerRef.current
    const el = selectedRef.current
    if (!scroller || !el) return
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
        <div className="xp-acc__track">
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
                    <div className="xp-acc__specs">
                      {map.id.startsWith("placeholder-") ? (
                        <div className="xp-acc__spec">
                          <span>{t("exp.acc.status")}</span>
                          <b>{t("exp.acc.comingLater")}</b>
                        </div>
                      ) : (
                        <>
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
                        </>
                      )}
                    </div>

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

      {/* 点击「出征准备」后的粒子爆起 + 3D 翻面拉伸落地左栏 */}
      {launch &&
        createPortal(
          <div className="xp-launch-overlay" aria-hidden="true">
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

            {launch.stage === "flip" && (() => {
              const toW = Math.min(490, Math.max(350, window.innerWidth * 0.31))
              const toH = Math.max(360, window.innerHeight - 98)
              const toL = window.innerWidth - toW - 24
              const toT = 78
              const dx = launch.rect.left + launch.rect.width / 2 - (toL + toW / 2)
              const dy = launch.rect.top + launch.rect.height / 2 - (toT + toH / 2)
              const sx = launch.rect.width / toW
              const sy = launch.rect.height / toH
              return (
                <div
                  className="xp-launch-flyer"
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
                    <div className="xp-launch-flyer__face xp-launch-flyer__back">
                      <div className="xp-launch-flyer__eyebrow">
                        <i />
                        <span>{t("exp.prep")}</span>
                        <b className="bk-num">{launch.visual.code}</b>
                      </div>
                      <div className="xp-launch-flyer__title">{mapName(launch.map.id, launch.map.name)}</div>
                      {launch.map.summary && <p className="xp-launch-flyer__sum">{mapSummary(launch.map.id, launch.map.summary)}</p>}
                      <span className="xp-launch-flyer__wm">{launch.visual.watermark}</span>
                    </div>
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
