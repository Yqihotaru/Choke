import { useMemo, useState, type CSSProperties } from "react"
import { FiClock, FiGift, FiInfo, FiMapPin, FiPackage, FiPlay, FiStar, FiTrash2, FiZap } from "react-icons/fi"

import { GameCardFace } from "@/card/GameCardFace"
import { RewardChips, rewardLines, rewardText } from "@/flat/ui/Rewards"
import { RefetchWhenDue, useNow } from "@/flat/ui/time"
import { mapName } from "@/i18n/maps"
import { kindLabel } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { nodeTitle } from "@/i18n/nodes"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { getMapWatermark } from "./chapterThemes"
import { kindOf, layoutMap, stepCountOf } from "@/expedition/layout"
import { baselineLineupOf, computeRunHp, formatMult, hpTone } from "@/expedition/metrics"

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
  const t = useT()
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [lootTooltipOpen, setLootTooltipOpen] = useState(false)

  const layout = useMemo(() => layoutMap(view.map), [view.map])
  const here = layout.nodes[view.position]
  const step = stepCountOf(layout, view.position)
  const hereTitle = here ? nodeTitle(here.node.title, getLocale()) ?? kindLabel(kindOf(here.node), t) : t("banner.unknownArea")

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
      aria-label={t("banner.aria")}
    >
      {/* 裁切装饰底板：Stitch 卡片底图、氛围光、节奏曲线、章节巨型水印、顶部高光细线 */}
      <div className="xp-hud-banner__bg" aria-hidden="true">
        <div className="xp-hud-banner__wallpaper" />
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

      {/* 左区：状态、章节、坐标、星数与威胁 */}
      <div className="xp-hud-banner__left">
        <div className="xp-hud-banner__status-row">
          <span className="xp-hud-banner__live" data-state={view.status}>
            <i className="xp-hud-banner__live-slash" aria-hidden="true" />
            <span>{view.status === "suspended" ? t("banner.saved") : t("banner.live")}</span>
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
                aria-label={t("banner.infoAria")}
                onFocus={() => setTooltipOpen(true)}
                onBlur={() => setTooltipOpen(false)}
                onClick={() => setTooltipOpen((v) => !v)}
              >
                <FiInfo aria-hidden />
              </button>
              {tooltipOpen && (
                <div role="tooltip" className="xp-hud-banner__tooltip">
                  {t("banner.timeoutTip")}
                </div>
              )}
            </div>
          </div>
        </div>

        <h2 className="xp-hud-banner__title" title={mapName(view.mapId, view.map.name)}>
          {mapName(view.mapId, view.map.name)}
        </h2>

        <div className="xp-hud-banner__left-stats">
          <div className="xp-hud-stat-line">
            <span className="xp-hud-stat-line__k">
              <FiMapPin className="xp-hud-cap__ico is-pink" aria-hidden />
              <span>{t("banner.progress")}</span>
            </span>
            <b className="xp-hud-stat-line__v">
              {t("banner.step", { n: step })} <small>· {hereTitle}</small>
            </b>
          </div>

          <div className="xp-hud-stat-line">
            <span className="xp-hud-stat-line__k">
              <FiStar className="xp-hud-cap__ico is-amber" aria-hidden />
              <span>{t("banner.stars")}</span>
            </span>
            <b className="xp-hud-stat-line__v bk-num">
              {view.maxStars > 0 ? `${view.stars}/${view.maxStars}` : t("banner.noStars")}
            </b>
          </div>

          <div className="xp-hud-stat-line" data-high-threat={isHighThreat ? "" : undefined}>
            <span className="xp-hud-stat-line__k">
              <FiZap className="xp-hud-cap__ico is-amber" aria-hidden />
              <span>{t("banner.threat")}</span>
            </span>
            <b className="xp-hud-stat-line__v bk-num">
              {t("line.tier", { n: diff.tier })}
              <small>
                {t("banner.threatDetail", { hp: formatMult(diff.hpMult), loot: formatMult(diff.lootMult) })}
              </small>
            </b>
          </div>
        </div>
      </div>

      {/* 中区：左侧大卡面展示 + 右侧短血条与放大版「已获取奖励」 */}
      <div className="xp-hud-banner__mid">
        <div className="xp-hud-banner__squad" title={t("banner.squadTitle", { n: runHp.slotCount })}>
          <div className="xp-hud-banner__faces" data-no-light>
            {lineup.map((entry) => (
              <div key={entry.userCardId} className="xp-hud-banner__face" title={entry.face.name}>
                <GameCardFace card={entry.face} />
              </div>
            ))}
          </div>
        </div>

        <div className="xp-hud-banner__mid-right">
          <div className="xp-hud-banner__hp-col">
            <div className="xp-hud-banner__hp-head">
              <div className="xp-hud-banner__hp-nums">
                <span>{t("banner.teamHp")}</span>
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
              aria-label={t("banner.hpAria")}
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

          <div
            className="xp-hud-cap xp-hud-cap--loot"
            onMouseEnter={() => pending.length > 0 && setLootTooltipOpen(true)}
            onMouseLeave={() => setLootTooltipOpen(false)}
          >
            <div className="xp-hud-cap__head">
              <span>
                <FiGift className="xp-hud-cap__ico is-pink" aria-hidden />
                <span>{t("banner.lootGot")}</span>
              </span>
            </div>
            {pending.length > 0 ? (
              <div className="xp-hud-cap__loot">
                <RewardChips lines={pending} />
              </div>
            ) : (
              <div className="xp-hud-cap__empty">{t("banner.noLoot")}</div>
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
          data-tutorial-id="expedition-resume"
          disabled={busy}
          onClick={onResume}
        >
          <span className="xp-hud-banner__shimmer" aria-hidden="true" />
          <FiPlay aria-hidden />
          <span>{t("banner.resume")}</span>
        </button>

        <div className="xp-hud-banner__sub-actions">
          <button type="button" className="xp-hud-banner__sub-btn" disabled={busy} onClick={onSettle}>
            <FiPackage aria-hidden />
            <span>{view.atEnd ? t("banner.settleClear") : t("run.settleEarly")}</span>
          </button>
          <button
            type="button"
            className="xp-hud-banner__sub-btn is-danger"
            disabled={busy}
            onClick={onAbandon}
          >
            <FiTrash2 aria-hidden />
            <span>{t("banner.abandon")}</span>
          </button>
        </div>
      </div>
    </section>
  )
}

function BannerClock({ view, onDue }: { view: ExpeditionView; onDue: () => void }) {
  const t = useT()
  const now = useNow(1000)
  const expiresAt = Date.parse(view.expiresAt)
  const left = expiresAt - now
  return (
    <span className="xp-hud-banner__clock">
      <RefetchWhenDue dueAt={expiresAt} refetch={onDue} />
      <FiClock aria-hidden />
      <span>{t("banner.left")}</span>
      <b className="bk-num">{left >= 1000 ? formatClockHMS(left) : t("banner.settling")}</b>
    </span>
  )
}
