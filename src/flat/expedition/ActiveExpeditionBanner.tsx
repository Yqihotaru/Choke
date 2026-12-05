import { useMemo, useState, type CSSProperties } from "react"
import { FiClock, FiGift, FiInfo, FiMapPin, FiPackage, FiPlay, FiStar, FiTrash2, FiZap } from "react-icons/fi"

import { GameCardFace } from "@/card/GameCardFace"
import { RewardChips, rewardLines, rewardText } from "@/flat/ui/Rewards"
import { RefetchWhenDue, useNow } from "@/flat/ui/time"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { getMapWatermark } from "./chapterThemes"
import { layoutMap, stepCountOf, titleOf } from "./layout"
import { baselineLineupOf, computeRunHp, formatMult, hpTone } from "./metrics"

function formatClockHMS(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

interface ActiveExpeditionBannerProps {
  view: ExpeditionView
  busy: boolean
  onResume: () => void
  onSettle: () => void
  onAbandon: () => void
  onDue: () => void
}

/** 进行中的远征三栏战术 HUD 横幅：左（状态与坐标）、中（小队/分段血条/3 枚数据胶囊）、右（主次操作） */
export function ActiveExpeditionBanner({
  view,
  busy,
  onResume,
  onSettle,
  onAbandon,
  onDue,
}: ActiveExpeditionBannerProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [lootTooltipOpen, setLootTooltipOpen] = useState(false)

  const layout = useMemo(() => layoutMap(view.map), [view.map])
  const here = layout.nodes[view.position]
  const step = stepCountOf(layout, view.position)
  const hereTitle = here ? titleOf(here.node) : "未知区域"

  const runHp = useMemo(() => computeRunHp(view), [view])
  const lineup = useMemo(() => baselineLineupOf(view), [view])
  const pending = useMemo(() => rewardLines(view.pending), [view.pending])
  const diff = view.difficulty
  const isHighThreat = diff.tier >= 3
  const isLowHp = runHp.pct <= 50
  const watermark = getMapWatermark(view.mapId)

  return (
    <section
      className="xp-hud-banner"
      data-high-threat={isHighThreat ? "" : undefined}
      aria-label="进行中的远征"
    >
      {/* 裁切装饰底板：氛围光、节奏曲线、章节巨型水印、顶部高光细线 */}
      <div className="xp-hud-banner__bg" aria-hidden="true">
        <div className="xp-hud-banner__glow" />
        <svg className="xp-hud-banner__lines" viewBox="0 0 420 150" fill="none" preserveAspectRatio="none">
          <path
            d="M0 112 Q 90 68, 190 95 T 380 48"
            stroke={isHighThreat ? "#fb923c" : "#fbbf24"}
            strokeOpacity="0.4"
            strokeWidth="1.5"
          />
          <circle
            cx="32"
            cy="75"
            r="58"
            stroke={isHighThreat ? "#f43f5e" : "#fbbf24"}
            strokeOpacity="0.2"
            strokeWidth="1"
          />
        </svg>
        {watermark && <span className="xp-hud-banner__watermark">{watermark}</span>}
        <div className="xp-hud-banner__rim" />
      </div>

      {/* 左区：状态与当前坐标 */}
      <div className="xp-hud-banner__left">
        <div className="xp-hud-banner__status-row">
          <span className="xp-hud-banner__live" data-state={view.status}>
            <i className="xp-hud-banner__live-slash" aria-hidden="true" />
            <span>{view.status === "suspended" ? "已保存退出" : "进行中"}</span>
          </span>

          <div className="xp-hud-banner__clock-wrap">
            <BannerClock view={view} onDue={onDue} />
            <div
              className="xp-hud-banner__tip-anchor"
              onMouseEnter={() => setTooltipOpen(true)}
              onMouseLeave={() => setTooltipOpen(false)}
            >
              <button
                type="button"
                className="xp-hud-banner__info-btn"
                aria-label="超时结算规则说明"
                onFocus={() => setTooltipOpen(true)}
                onBlur={() => setTooltipOpen(false)}
                onClick={() => setTooltipOpen((v) => !v)}
              >
                <FiInfo aria-hidden />
              </button>
              {tooltipOpen && (
                <div role="tooltip" className="xp-hud-banner__tooltip">
                  超时未结算将自动结算，已攒奖励通过邮箱发放
                </div>
              )}
            </div>
          </div>
        </div>

        <h2 className="xp-hud-banner__title" title={view.map.name}>
          {view.map.name}
        </h2>

        <div className="xp-hud-banner__coord">
          <span className="xp-hud-banner__coord-pill">
            <FiMapPin className="xp-hud-banner__pin" aria-hidden />
            <span className="xp-hud-banner__coord-dim">已行进</span>
            <b>第 {step} 步</b>
            <span className="xp-hud-banner__coord-sep">·</span>
            <span className="xp-hud-banner__coord-loc" title={hereTitle}>
              {hereTitle}
            </span>
          </span>
        </div>
      </div>

      {/* 中区：小队缩略 + 分段血条 + 3 枚数据胶囊 */}
      <div className="xp-hud-banner__mid">
        <div className="xp-hud-banner__hp-row">
          <div className="xp-hud-banner__squad" title={`当前出战 ${runHp.slotCount} 槽小队`}>
            <div className="xp-hud-banner__faces" data-no-light>
              {lineup.map((entry) => (
                <div key={entry.userCardId} className="xp-hud-banner__face" title={entry.face.name}>
                  <GameCardFace card={entry.face} thumbnail />
                </div>
              ))}
            </div>
            <span className="xp-hud-banner__slots bk-num">{runHp.slotCount} 槽</span>
          </div>

          <div className="xp-hud-banner__hp-col">
            <div className="xp-hud-banner__hp-head">
              <div className="xp-hud-banner__hp-nums">
                <span>队伍 HP</span>
                <b className="bk-num">
                  {runHp.current.toLocaleString("en-US")}
                  <small> / {runHp.max.toLocaleString("en-US")}</small>
                </b>
              </div>
              <span className="xp-hud-banner__hp-pct bk-num" data-low={isLowHp ? "" : undefined}>
                {runHp.pct}%
              </span>
            </div>

            <div
              className="xp-hud-banner__meter"
              style={{ "--p": runHp.pct } as CSSProperties}
              data-tone={hpTone(runHp.pct)}
              role="progressbar"
              aria-label="队伍剩余血量"
              aria-valuemin={0}
              aria-valuemax={runHp.max || 100}
              aria-valuenow={runHp.current}
            >
              <div className="xp-hud-banner__meter-fill" />
              <div className="xp-hud-banner__meter-grid" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        </div>

        <div className="xp-hud-banner__capsules">
          <div className="xp-hud-cap xp-hud-cap--plain">
            <div className="xp-hud-cap__head">
              <span>
                <FiStar className="xp-hud-cap__ico is-amber" aria-hidden />
                <span>已得星数</span>
              </span>
            </div>
            <div className="xp-hud-cap__val bk-num">
              {view.maxStars > 0 ? (
                <>
                  <b>{view.stars}</b>
                  <small>/ {view.maxStars}</small>
                </>
              ) : (
                <small>无星级</small>
              )}
            </div>
          </div>

          <div className="xp-hud-cap xp-hud-cap--plain" data-high-threat={isHighThreat ? "" : undefined}>
            <div className="xp-hud-cap__head">
              <span>
                <FiZap className="xp-hud-cap__ico is-amber" aria-hidden />
                <span>威胁等级</span>
              </span>
              <b className="xp-hud-cap__tier bk-num">
                {diff.tier} 档
                <small>
                  ({diff.threat}/{diff.nextTierAt ?? "MAX"})
                </small>
              </b>
            </div>
            <div className="xp-hud-cap__sub bk-num">
              敌HP {formatMult(diff.hpMult)} · 掉落 {formatMult(diff.lootMult)}
            </div>
          </div>

          <div
            className="xp-hud-cap xp-hud-cap--loot"
            onMouseEnter={() => pending.length > 0 && setLootTooltipOpen(true)}
            onMouseLeave={() => setLootTooltipOpen(false)}
          >
            <div className="xp-hud-cap__head">
              <span>
                <FiGift className="xp-hud-cap__ico is-pink" aria-hidden />
                <span>已获取奖励</span>
              </span>
            </div>
            {pending.length > 0 ? (
              <div className="xp-hud-cap__loot">
                <RewardChips lines={pending} />
              </div>
            ) : (
              <div className="xp-hud-cap__empty">暂未获得战利品</div>
            )}
            {lootTooltipOpen && pending.length > 0 && (
              <div role="tooltip" className="xp-hud-banner__tooltip is-right">
                {rewardText(pending)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 右区：主次操作按钮 */}
      <div className="xp-hud-banner__right">
        <button
          type="button"
          className="xp-hud-banner__cta"
          disabled={busy}
          onClick={onResume}
        >
          <span className="xp-hud-banner__shimmer" aria-hidden="true" />
          <FiPlay aria-hidden />
          <span>继续远征</span>
        </button>

        <div className="xp-hud-banner__sub-actions">
          <button type="button" className="xp-hud-banner__sub-btn" disabled={busy} onClick={onSettle}>
            <FiPackage aria-hidden />
            <span>{view.atEnd ? "通关结算" : "到此结算"}</span>
          </button>
          <button
            type="button"
            className="xp-hud-banner__sub-btn is-danger"
            disabled={busy}
            onClick={onAbandon}
          >
            <FiTrash2 aria-hidden />
            <span>放弃</span>
          </button>
        </div>
      </div>
    </section>
  )
}

function BannerClock({ view, onDue }: { view: ExpeditionView; onDue: () => void }) {
  const now = useNow(1000)
  const expiresAt = Date.parse(view.expiresAt)
  const left = expiresAt - now
  return (
    <span className="xp-hud-banner__clock">
      <RefetchWhenDue dueAt={expiresAt} refetch={onDue} />
      <FiClock aria-hidden />
      <span>剩余</span>
      <b className="bk-num">{left >= 1000 ? formatClockHMS(left) : "结算中"}</b>
    </span>
  )
}
