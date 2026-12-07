import { useEffect, useRef, type CSSProperties } from "react"
import {
  FiAward,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiLock,
  FiShield,
  FiTarget,
  FiUsers,
  FiZap,
} from "react-icons/fi"

import { playSfx } from "@/audio/sfx"
import type { MapListing } from "@/flat/expedition/api"
import { ChapterBackdropSvg } from "@/flat/expedition/ChapterBackdropSvg"
import type { MapKind } from "@choke/shared/expedition/content"

import { getChapterVisual } from "./chapterThemes"
import { Stars } from "./Stars"
import { endsWithinHour, remainingText } from "./util"

const KIND_LABEL: Record<MapKind, string> = {
  main: "主线",
  daily: "日常",
  weekly: "周常",
  season: "赛季",
}

interface ChapterAccordionProps {
  maps: MapListing[]
  selectedId: string
  now: number
  blocked: boolean
  busy: boolean
  primaryId: string | null
  onSelect: (map: MapListing) => void
  onPick: (map: MapListing) => void
  onLockedAttempt?: (map: MapListing) => void
  compact?: boolean
}

/**
 * 远征章节手风琴展示台：
 * - 桌面端横向展开/收起（左/右方向键或点击竖条切换）
 * - 移动端自动切换为纵向手风琴
 * - 不在条带内部使用 backdrop-blur，过渡属性仅限定 flex-grow/边框/阴影，保证 60fps
 */
export function ChapterAccordion({
  maps,
  selectedId,
  now,
  blocked,
  busy,
  primaryId,
  onSelect,
  onPick,
  onLockedAttempt,
  compact = false,
}: ChapterAccordionProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLDivElement>(null)
  const selectedIndex = Math.max(
    0,
    maps.findIndex((m) => m.id === selectedId)
  )
  const selectedMap = maps[selectedIndex] ?? maps[0]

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
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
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
    // 扁平大厅接整页快捷键；浮动大厅只接本窗口的方向键，不抢桌面物件或卡册焦点。
    const host = compact
      ? scrollerRef.current?.closest<HTMLElement>(".hud-window")
      : null
    if (host) {
      host.addEventListener("keydown", onKeyDown)
      return () => host.removeEventListener("keydown", onKeyDown)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [maps, selectedIndex, onSelect, compact])

  useEffect(() => {
    const scroller = scrollerRef.current
    const el = selectedRef.current
    if (!scroller || !el || scroller.scrollWidth <= scroller.clientWidth) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const align = () =>
      el.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        inline: "center",
        block: "nearest",
      })
    align()
    if (reduced) return
    const timer = window.setTimeout(align, 220)
    return () => window.clearTimeout(timer)
  }, [selectedId])

  if (!selectedMap) return null

  const activeVisual = getChapterVisual(selectedMap, selectedIndex)

  return (
    <div
      className="xp-acc-wrap"
      style={
        {
          "--xp-acc-ambient-1": activeVisual.ambientPrimary,
          "--xp-acc-ambient-2": activeVisual.ambientSecondary,
          "--xp-acc-accent": activeVisual.accentHex,
        } as CSSProperties
      }
    >
      {/* 轻量级径向渐变氛围层（无 GPU blur 滤镜开销） */}
      {!compact && <div className="xp-acc-ambient" aria-hidden="true" />}

      <div className="xp-acc-stage">
        {maps.length > 1 && (
          <button type="button" className="xp-acc-side-btn is-prev" aria-label="上一章节" onClick={() => stepChapter(-1)}><FiChevronLeft /></button>
        )}

        <div
          className="xp-acc"
          ref={scrollerRef}
          role="listbox"
          aria-label="远征章节列表"
          onWheel={compact ? undefined : (e) => {
            const el = scrollerRef.current
            if (!el || el.scrollWidth <= el.clientWidth) return
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
              e.preventDefault()
              el.scrollLeft += e.deltaY
            }
          }}
        >
          <div
            className="xp-acc__track"
            style={compact ? ({ "--xd-spines": maps.length - 1 } as CSSProperties) : undefined}
          >
            {maps.map((map, idx) => {
              const visual = getChapterVisual(map, idx)
              const isSelected = map.id === selectedMap.id
              const isLocked = !map.startable
              const isCleared = map.clears > 0
              const periodic = map.kind === "daily" || map.kind === "weekly"
              const isPrimary =
                !blocked &&
                (map.id === primaryId ||
                  (isSelected && map.startable && primaryId !== null))

              return (
                <div
                  key={map.id}
                  ref={isSelected ? selectedRef : undefined}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={0}
                  data-selected={isSelected ? "" : undefined}
                  data-locked={isLocked ? "" : undefined}
                  data-kind={map.kind}
                  style={
                    {
                      "--xp-strip-accent": visual.accentHex,
                      "--xp-strip-soft": visual.accentSoft,
                      "--xp-strip-border": visual.accentBorder,
                    } as CSSProperties
                  }
                  className="xp-acc__item"
                  onClick={() => {
                    if (!isSelected) {
                      playSfx("select")
                      onSelect(map)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      if (!isSelected) {
                        playSfx("select")
                        onSelect(map)
                      } else if (!isLocked && !blocked && !busy) {
                        playSfx("click")
                        onPick(map)
                      } else if (isLocked) {
                        playSfx("deny")
                        onLockedAttempt?.(map)
                      }
                    }
                  }}
                >
                      <div className="xp-acc__glow" aria-hidden="true" />
                      <div className="xp-acc__rim" aria-hidden="true" />
                      <div className="xp-acc__backdrop" aria-hidden="true">
                        <ChapterBackdropSvg
                          variant={visual.waveformVariant}
                          accentHex={visual.accentHex}
                        />
                      </div>
                      <div
                        className={`xp-acc__watermark ${visual.watermark.length >= 5 ? "is-long" : ""}`}
                        aria-hidden
                      >
                        {visual.watermark}
                      </div>
                      <div className="xp-acc__scrim" aria-hidden="true" />

                    <div className="xp-acc__collapsed" aria-hidden={compact && isSelected ? true : undefined}>
                      <div className="xp-acc__collapsed-top">
                        {isLocked ? (
                          <span
                            className="xp-acc__lock-badge"
                            aria-label="未解锁"
                          >
                            <FiLock />
                          </span>
                        ) : (
                          <span className="xp-acc__code bk-num">
                            {visual.code}
                          </span>
                        )}
                        {isLocked && (
                          <span className="xp-acc__code is-locked bk-num">
                            {visual.code}
                          </span>
                        )}
                      </div>
                      <div className="xp-acc__collapsed-mid">
                        <span className="xp-acc__vtitle">
                          {visual.shortTitle}
                        </span>
                      </div>
                      <div className="xp-acc__collapsed-bot">
                        {isCleared ? (
                          <span className="xp-acc__pill is-clear">
                            <FiCheckCircle />
                            已首通
                          </span>
                        ) : !isLocked ? (
                          <span className="xp-acc__pill is-playable">
                            <span className="xp-acc__pulse" aria-hidden="true" />
                            可挑战
                          </span>
                        ) : (
                          <span className="xp-acc__pill is-locked">未解锁</span>
                        )}
                      </div>
                    </div>

                  {/* ==================== 展开态主展示卡 ==================== */}
                    <div className="xp-acc__expanded" inert={compact && !isSelected}>
                      {/* 顶部信息条 */}
                      <div className="xp-acc__head">
                        <div className="xp-acc__tags">
                          <span className="xp-acc__tag xp-acc__tag--kind">
                            [{KIND_LABEL[map.kind]}]
                          </span>
                          <span className="xp-acc__tag xp-acc__tag--code bk-num">
                            {visual.code}
                          </span>
                          {map.maxStars > 0 && (
                            <span className="xp-acc__tag xp-acc__tag--stars">
                              <Stars got={map.bestStars} total={map.maxStars} />
                            </span>
                          )}
                          {isCleared ? (
                            <span className="xp-acc__tag xp-acc__tag--clear">
                              <FiCheckCircle />
                              <span>已首通 · 共 {map.clears} 次</span>
                            </span>
                          ) : (
                            <span className="xp-acc__tag xp-acc__tag--first">
                              首通奖励待领取
                            </span>
                          )}
                          {periodic && (
                            <span
                              className="xp-acc__tag xp-acc__tag--reset"
                              data-soon={
                                endsWithinHour(map.endsAt, now) ? "" : undefined
                              }
                            >
                              <FiClock />
                              <span>
                                本期还剩 {remainingText(map.endsAt, now)}
                              </span>
                            </span>
                          )}
                        </div>

                        {map.objectiveCount > 0 && (
                          <div
                            className="xp-acc__obj bk-num"
                            title="通关目标完成进度"
                          >
                            <FiTarget />
                            <span>目标</span>
                            <b>
                              {map.bestObjectives}/{map.objectiveCount}
                            </b>
                          </div>
                        )}
                      </div>

                      {/* 下半区核心内容 */}
                      <div className="xp-acc__body">
                        <div className="xp-acc__title-group">
                          <h2 className="xp-acc__title">{map.name}</h2>
                          {map.summary && (
                            <p className="xp-acc__summary">{map.summary}</p>
                          )}
                        </div>

                        {/* 数据胶囊行 */}
                        <div className="xp-acc__capsules">
                          <div className="xp-acc__cap">
                            <FiUsers className="xp-acc__cap-ico is-cyan" />
                            <span className="xp-acc__cap-k">队伍</span>
                            <b className="bk-num">
                              {map.deckSize}人 · {map.maxSlots}上场
                            </b>
                          </div>
                          <div className="xp-acc__cap">
                            <FiShield className="xp-acc__cap-ico is-rose" />
                            <span className="xp-acc__cap-k">战斗</span>
                            <b className="bk-num">{map.fights}场</b>
                          </div>
                          <div className="xp-acc__cap">
                            <FiAward className="xp-acc__cap-ico is-amber" />
                            <span className="xp-acc__cap-k">通关</span>
                            <b className="bk-num">{map.clears}次</b>
                          </div>
                          <div className="xp-acc__cap is-free">
                            <FiZap className="xp-acc__cap-ico is-emerald" />
                            <span>无体力消耗</span>
                          </div>
                        </div>

                        {/* 底部操作行 */}
                        <div className="xp-acc__foot">
                          <div className="xp-acc__foot-info">
                            {isLocked ? (
                              <span className="xp-acc__lock-msg">
                                <FiLock />
                                <span>
                                  {map.lockedReason ?? "暂时不能出征"}
                                </span>
                              </span>
                            ) : blocked ? (
                              <span className="xp-acc__lock-msg">
                                已有进行中的远征，请先继续或结算后再开启新远征
                              </span>
                            ) : (
                              <span className="xp-acc__ready-hint">
                                点击「出征准备」配置卡组与远征点数分配
                              </span>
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
                              <span>{map.lockedReason ?? "尚未解锁"}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`bk-btn xp-acc__cta ${isPrimary ? "bk-btn--main" : ""}`}
                              disabled={blocked || busy}
                              title={blocked ? "先处理进行中的远征" : undefined}
                              onClick={(e) => {
                                e.stopPropagation()
                                playSfx("click")
                                onPick(map)
                              }}
                            >
                              <FiShield />
                              <span>出征准备</span>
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
        {maps.length > 1 && (
          <button type="button" className="xp-acc-side-btn is-next" aria-label="下一章节" onClick={() => stepChapter(1)}><FiChevronRight /></button>
        )}
      </div>
      {compact && (
        <div className="xp-acc-foot">
          <span>
            {selectedIndex + 1} / {maps.length} · 使用左右方向键切换章节
          </span>
        </div>
      )}
    </div>
  )
}
