import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"

import { BATTLE_STAT_SCALE } from "@choke/shared/battle/config"
import {
  JOB_BP_WEIGHTS,
  battlePowerBreakdown,
  statsFor,
  withChipStats,
} from "@choke/shared/battle/types"
import { RARITY_BASE } from "@choke/shared/config"
import { MOD_SYSTEM_ENABLED } from "@choke/shared/feature-flags"
import { buildModEffects, subStatTotals, type ChipSnapshot } from "@choke/shared/mod-chips/rules"
import { ARCHETYPE_COEF, skillDefFromCardSkill } from "@choke/shared/skills"
import type { CardFaceData } from "@choke/shared/types"

import { bpColor } from "@/card/data"
import { HoverTip } from "@/components/HoverTip"

import "./card-stats-bars.css"
import { useT, translate } from "@/i18n/messages"
import { getLocale } from "@/i18n/locale"

interface Props {
  face: CardFaceData
  chips?: readonly ChipSnapshot[]
  /** 紧凑模式（用于桌面侧栏窄弹窗）；false 时宽屏左右两栏 */
  compact?: boolean
  /** 标题旁附加内容（如卡册详情页的 BP 标签） */
  titleExtra?: ReactNode
  /** 在右上角显示卡面风格的 BP 战力值（扁平卡面详情页用） */
  showBp?: boolean
}

export const STAT_ROWS = [
  { key: "hpContribution", get label() {
    return translate(getLocale(), "desk.cards.statHealth")
  }, short: "HP", bpKey: "hp", color: "#4fa86a" },
  { key: "atk", get label() {
    return translate(getLocale(), "desk.cards.statAttack")
  }, short: "ATK", bpKey: "atk", color: "#d4574a" },
  { key: "def", get label() {
    return translate(getLocale(), "desk.cards.statDefense")
  }, short: "DEF", bpKey: "def", color: "#5e7a8c" },
  { key: "int", get label() {
    return translate(getLocale(), "desk.cards.statIntelligence")
  }, short: "INT", bpKey: "int", color: "#8a5bc0" },
] as const

export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString("en-US"),
  duration = 280,
}: {
  value: number
  format?: (n: number) => string
  duration?: number
}) {
  const reducedMotion =
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  const [display, setDisplay] = useState(0)
  const currentRef = useRef(0)

  useEffect(() => {
    if (reducedMotion) {
      currentRef.current = value
      return
    }
    const from = currentRef.current
    if (from === value) return
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = from + (value - from) * eased
      currentRef.current = next
      setDisplay(next)
      if (t < 1) {
        raf = requestAnimationFrame(tick)
      } else {
        currentRef.current = value
        setDisplay(value)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration, reducedMotion])

  return <>{format(reducedMotion ? value : display)}</>
}

export type StatKey = (typeof STAT_ROWS)[number]["key"]

/** 四维与 BP 拆解的整套计算：详情页、桌面侧栏和扁平统一详情共用这一份公式 */
export function computeStatCalc(face: CardFaceData, chipsProp: readonly ChipSnapshot[] = []) {
  const chips = MOD_SYSTEM_ENABLED ? chipsProp : []
  const skillDefs = face.skills.map((s) => skillDefFromCardSkill(s))
  const levelOnlyStats = statsFor({ ...face, constellation: 0, resonance: null }, skillDefs)
  const constellationStats = statsFor({ ...face, resonance: null }, skillDefs)
  const baseStats = statsFor(face, skillDefs)
  const modFx = buildModEffects(chips) ?? undefined
  const resolvedFace: CardFaceData =
    chips.length > 0 && !face.chipSubs
      ? { ...face, mods: chips.map((c) => c.kind), chipSubs: subStatTotals(chips) }
      : face
  const breakdown = battlePowerBreakdown(resolvedFace)
  const finalStats = chips.length > 0 ? withChipStats(baseStats, modFx) : breakdown.finalStats
  // 全服统一参照标尺（约等于 Prismatic Lv80 6命 主属性上限），用平方根缩放兼顾 Lv1 与满级的可读性
  const globalRef = RARITY_BASE.Prismatic * 7.32 * 1.96 * 1.85
  return { levelOnlyStats, constellationStats, baseStats, finalStats, breakdown, globalRef }
}

export type StatCalc = ReturnType<typeof computeStatCalc>

/** 单项属性：各来源的数值与条长占比（等级基底 / 命座 / 共鸣 / 芯片） */
export function statRowMetrics(calc: StatCalc, key: StatKey) {
  const rawLvl = calc.levelOnlyStats[key]
  const rawCon = calc.constellationStats[key]
  const rawBase = calc.baseStats[key]
  const rawFinal = calc.finalStats[key]

  const lvlBaseVal = Math.min(rawFinal, rawLvl)
  const conDelta = Math.max(0, Math.min(rawFinal, rawCon) - lvlBaseVal)
  const resDelta = Math.max(0, Math.min(rawFinal, rawBase) - lvlBaseVal - conDelta)
  const chipDelta = Math.max(0, rawFinal - rawBase)

  const totalPct = rawFinal > 0 ? Math.min(100, Math.sqrt(rawFinal / calc.globalRef) * 100) : 0
  const lvlPct = rawFinal > 0 ? totalPct * (lvlBaseVal / rawFinal) : 0
  const conPct = rawFinal > 0 ? totalPct * (conDelta / rawFinal) : 0
  const resPct = rawFinal > 0 ? totalPct * (resDelta / rawFinal) : 0
  const chipPct = rawFinal > 0 ? totalPct * (chipDelta / rawFinal) : 0
  const totalBonusPct =
    lvlBaseVal > 0 && rawFinal > lvlBaseVal ? Math.round(((rawFinal - lvlBaseVal) / lvlBaseVal) * 100) : 0

  return {
    rawFinal,
    lvlBaseVal,
    conDelta,
    resDelta,
    chipDelta,
    lvlPct,
    conPct,
    resPct,
    chipPct,
    totalBonusPct,
  }
}

export function useCardStatsCalc(face: CardFaceData, chipsProp: readonly ChipSnapshot[] = []) {
  return useMemo(() => computeStatCalc(face, chipsProp), [face, chipsProp])
}

export function CardStatBarsList({
  face,
  calc,
  mult = 1,
}: {
  face: CardFaceData
  calc: ReturnType<typeof useCardStatsCalc>
  mult?: number
}) {
  const t = useT()
  const bpWeights = JOB_BP_WEIGHTS[face.job]
  const maxBpWeight = Math.max(bpWeights.hp, bpWeights.atk, bpWeights.def, bpWeights.int)

  return (
    <div className="card-stats-bars__list">
      {STAT_ROWS.map((row) => {
        const {
          rawFinal, lvlBaseVal, conDelta, resDelta, chipDelta,
          lvlPct, conPct, resPct, chipPct, totalBonusPct,
        } = statRowMetrics(calc, row.key)
        const isPrimary = bpWeights[row.bpKey] === maxBpWeight
        const hoverTitle = [
          t("desk.cards.levelBase", { toLocaleString: Math.round(lvlBaseVal * mult).toLocaleString("en-US") }),
          conDelta > 0 ? t("desk.cards.conBonus", { toLocaleString: Math.round(conDelta * mult).toLocaleString("en-US") }) : "",
          resDelta > 0 ? t("desk.cards.resBonus", { toLocaleString: Math.round(resDelta * mult).toLocaleString("en-US") }) : "",
          chipDelta > 0 ? t("desk.cards.chipBonus", { toLocaleString: Math.round(chipDelta * mult).toLocaleString("en-US") }) : "",
        ]
          .filter(Boolean)
          .join(" · ")

        return (
          <HoverTip key={row.key} block tip={hoverTitle}>
            <div
              className={`card-stats-bars__row${isPrimary ? " is-primary" : ""}`}
              style={isPrimary ? ({ "--stat-color": row.color } as CSSProperties) : undefined}
            >
              <span className="card-stats-bars__label">
                <b>{row.short}</b>
                <small>{row.label}</small>
              </span>
              <div className="card-stats-bars__track" aria-hidden>
                <div
                  className="card-stats-bars__seg card-stats-bars__seg--base"
                  style={{ width: `${lvlPct}%`, background: row.color }}
                />
                {conDelta > 0 && (
                  <div
                    className="card-stats-bars__seg card-stats-bars__seg--con"
                    style={{ width: `${conPct}%` }}
                  />
                )}
                {resDelta > 0 && (
                  <div
                    className="card-stats-bars__seg card-stats-bars__seg--res"
                    style={{ width: `${resPct}%` }}
                  />
                )}
                {chipDelta > 0 && (
                  <div
                    className="card-stats-bars__seg card-stats-bars__seg--chip"
                    style={{ width: `${chipPct}%` }}
                  />
                )}
              </div>
              <span className="card-stats-bars__val">
                <b>
                  <AnimatedNumber value={Math.round(rawFinal * mult)} />
                </b>
                <small>
                  {totalBonusPct > 0 ? (
                    <>
                      +<AnimatedNumber value={totalBonusPct} format={(n) => String(Math.round(n))} />%
                    </>
                  ) : (
                    ""
                  )}
                </small>
              </span>
            </div>
          </HoverTip>
        )
      })}
    </div>
  )
}

export function CardStatsBars({ face, chips: chipsProp = [], compact = true, titleExtra, showBp = false }: Props) {
  const t = useT()
  const [battleScale, setBattleScale] = useState(false)
  // 构成拆解默认收起，点击顶部「构成 ▾」按需展开
  const [showFormula, setShowFormula] = useState(false)

  const calc = useCardStatsCalc(face, chipsProp)

  const mult = battleScale ? BATTLE_STAT_SCALE : 1
  const bd = calc.breakdown

  // 个体值颜色：≥102.5%（含本体 105%）金，≥101% 绿，<99% 灰
  const rollRaw = face.isHero ? 1050 : (face.rollBp ?? 1000)
  const rollPct = (rollRaw / 10).toFixed(1)
  const rollTone = rollRaw >= 1025 ? "is-gold" : rollRaw >= 1010 ? "is-good" : rollRaw < 990 ? "is-dim" : ""

  const hitVal = calc.finalStats.hit
  const critVal = Number(calc.finalStats.crit.toFixed(1))
  const critDmgVal = Math.round(bd.critDmg * 100)

  const hasHdMod = MOD_SYSTEM_ENABLED && (face.mods ?? []).includes("HD")
  const penPct = Number(((bd.subs.pen ?? 0) * 100).toFixed(1))
  const upkeepPct = Number((((hasHdMod ? 0.05 : 0) + (bd.subs.upkeep ?? 0)) * 100).toFixed(1))
  const interruptPct = Number(((bd.subs.interrupt ?? 0) * 100).toFixed(1))
  const extraParts = [
    penPct > 0 ? t("desk.cards.penBonus", { penPct }) : "",
    upkeepPct > 0 ? t("desk.cards.upkeepBonus", { upkeepPct }) : "",
    interruptPct > 0 ? t("desk.cards.interruptBonus", { interruptPct }) : "",
  ].filter(Boolean)

  const skillScore = bd.skillKit.score
  const skillHints: string[] = []
  if (bd.skillKit.summary.hasMismatch) skillHints.push(t("desk.cards.hintMismatch"))
  if (bd.skillKit.summary.hasClunkyAp) skillHints.push(t("desk.cards.hintClunkyAp"))
  const hasSkillWarn = skillScore < 0.98 || skillHints.length > 0

  const formulaBtn = (
    <HoverTip
      side="bottom"
      align="end"
      tip={
        hasSkillWarn
          ? t("desk.cards.skillLowTitle", { toFixed: skillScore.toFixed(2), length: skillHints.length ? `：${skillHints.join("、")}` : "" })
          : t("desk.cards.formulaToggleTitle")
      }
    >
      <button
        type="button"
        className={`card-stats-bars__formula-toggle${showFormula ? " is-open" : ""}${hasSkillWarn ? " is-warn" : ""}`}
        onClick={() => setShowFormula((v) => !v)}
        aria-expanded={showFormula}
      >
        {t("desk.cards.breakdownToggle", { showFormula: showFormula ? "▴" : "▾" })}
      </button>
    </HoverTip>
  )

  const utilityParts = [
    bd.critHitFactor > 1.005 ? t("desk.cards.partCritHit") : "",
    penPct > 0 ? t("desk.cards.partPierce") : "",
    upkeepPct > 0 ? t("desk.cards.partUpkeep") : "",
    interruptPct > 0 ? t("desk.cards.partInterrupt") : "",
  ].filter(Boolean)
  const utilityDesc = utilityParts.length > 0 ? t("desk.cards.utilityUsed", { join: utilityParts.join("/") }) : t("desk.cards.utilityNone")
  const skillDesc = skillHints.length > 0 ? skillHints.join("、") : skillScore >= 1.06 ? t("desk.cards.setupGreat") : t("desk.cards.setupBalanced")

  const formulaPopover = showFormula && (
    <div className="card-stats-bars__popover">
      {compact ? (
        <>
          <span>
            {t("desk.cards.effectiveStat")} <b>{Math.round(bd.effectiveStat).toLocaleString("en-US")}</b>
          </span>
          <span>{t("desk.cards.timesAffix")} <b>{bd.utilityFactor.toFixed(2)}</b></span>
          <span>
            {t("desk.cards.timesSkill")} <b className={skillScore < 0.98 ? "is-warn" : skillScore >= 1.08 ? "is-good" : ""}>{skillScore.toFixed(2)}</b>
          </span>
          {bd.traitFactor > 1 && <span>{t("desk.cards.timesTrait")} <b>{bd.traitFactor.toFixed(2)}</b></span>}
          <span>= BP <b>{bd.total.toLocaleString("en-US")}</b></span>
          <span className="card-stats-bars__popover-sep">·</span>
          <span>{t("desk.cards.jobCoef", { v: ARCHETYPE_COEF[face.job] })}</span>
          {skillHints.length > 0 && (
            <span className="is-warn">· {skillHints.join("、")}</span>
          )}
        </>
      ) : (
        <div className="card-stats-bars__formula-cards">
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">{t("desk.cards.effectiveStat")}</span>
            <b className="card-stats-bars__fcard-v">{Math.round(bd.effectiveStat).toLocaleString("en-US")}</b>
            <small className="card-stats-bars__fcard-s">{t("desk.cards.statsJobWeight", { v: ARCHETYPE_COEF[face.job] })}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">{t("desk.cards.affixUtility")}</span>
            <b className="card-stats-bars__fcard-v">×{bd.utilityFactor.toFixed(2)}</b>
            <small className="card-stats-bars__fcard-s">{utilityDesc}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">{t("desk.cards.skillRating")}</span>
            <b className={`card-stats-bars__fcard-v${skillScore < 0.98 ? " is-warn" : skillScore >= 1.08 ? " is-good" : ""}`}>
              ×{skillScore.toFixed(2)}
            </b>
            <small className={`card-stats-bars__fcard-s${skillHints.length > 0 ? " is-warn" : ""}`}>{skillDesc}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">{t("desk.cards.traitBonus")}</span>
            <b className="card-stats-bars__fcard-v">×{bd.traitFactor.toFixed(2)}</b>
            <small className="card-stats-bars__fcard-s">{bd.traitFactor > 1 ? t("desk.cards.active") : t("desk.cards.noExtraBonus")}</small>
          </div>
        </div>
      )}
    </div>
  )

  const segmentedControl = (
    <div className="card-stats-bars__segmented" role="group" aria-label={t("desk.cards.multiplierAria")}>
      <button
        type="button"
        className={`card-stats-bars__seg-btn${!battleScale ? " is-active" : ""}`}
        onClick={() => setBattleScale(false)}
      >
        {t("desk.cards.rawX1")}
      </button>
      <button
        type="button"
        className={`card-stats-bars__seg-btn${battleScale ? " is-active" : ""}`}
        onClick={() => setBattleScale(true)}
      >
        {t("desk.cards.battleX5")}
      </button>
    </div>
  )

  return (
    <div className={`card-stats-bars${compact ? " is-compact" : " is-detailed"}`}>
      {/* 1. 顶部一行：详版左侧「战斗属性」、右侧「BP + 构成 ▾」；紧凑版沿用原布局 */}
      <div className="card-stats-bars__head">
        <div className="card-stats-bars__title-wrap">
          <span className="card-stats-bars__title">
            {t("desk.cards.battleStats")}
            {compact && titleExtra}
          </span>
          {compact && formulaBtn}
        </div>
        {compact ? (
          segmentedControl
        ) : (
          <div className="card-stats-bars__head-right">
            {showBp ? (
              <span
                className="card-stats-bars__bp"
                style={{ "--bp": bpColor(bd.total) } as CSSProperties}
              >
                <i>BP</i>
                <b>
                  <AnimatedNumber value={bd.total} />
                </b>
              </span>
            ) : (
              titleExtra
            )}
            {formulaBtn}
            {formulaPopover}
          </div>
        )}
      </div>

      {/* 紧凑版按需展开的 BP 构成明细 */}
      {compact && formulaPopover}

      {/* 2 & 3. 主体两栏：左 4 根分段条 + 右极简参数列表 */}
      <div className="card-stats-bars__body">
        <div className="card-stats-bars__bars-col">
          <CardStatBarsList face={face} calc={calc} mult={mult} />
          {!compact && <div className="card-stats-bars__scale-row">{segmentedControl}</div>}
        </div>

        <dl className="card-stats-bars__kv">
          <div>
            <dt>{t("desk.cards.individualValue")}</dt>
            <dd className={rollTone}>
              <AnimatedNumber value={Number(rollPct)} format={(n) => n.toFixed(1)} />%
            </dd>
          </div>
          <div>
            <dt>{t("desk.cards.hit")}</dt>
            <dd className={hitVal > 95 ? "is-good" : ""}>
              <AnimatedNumber value={hitVal} format={(n) => String(Number(n.toFixed(1)))} />%
            </dd>
          </div>
          <div>
            <dt>{t("desk.cards.crit")}</dt>
            <dd className={critVal > 5 ? "is-good" : ""}>
              <AnimatedNumber value={critVal} format={(n) => String(Number(n.toFixed(1)))} />%
            </dd>
          </div>
          <div>
            <dt>{t("desk.cards.critDamage")}</dt>
            <dd className={critDmgVal > 150 ? "is-good" : ""}>
              <AnimatedNumber value={critDmgVal} format={(n) => String(Math.round(n))} />%
            </dd>
          </div>
          <div>
            <dt>{t("desk.cards.extraBoost")}</dt>
            <dd className={extraParts.length > 0 ? "is-good" : "is-dim"}>
              {extraParts.length > 0 ? extraParts.join(" · ") : t("desk.cards.none")}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
