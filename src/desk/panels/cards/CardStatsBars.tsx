import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"

import { BATTLE_STAT_SCALE } from "@choke/shared/battle/config"
import {
  JOB_BP_WEIGHTS,
  battlePowerBreakdown,
  statsFor,
  withChipStats,
} from "@choke/shared/battle/types"
import { RARITY_BASE } from "@choke/shared/config"
import { buildModEffects, subStatTotals, type ChipSnapshot } from "@choke/shared/mod-chips/rules"
import { ARCHETYPE_COEF, skillDefFromCardSkill } from "@choke/shared/skills"
import type { CardFaceData } from "@choke/shared/types"

import { bpColor } from "@/card/data"

import "./card-stats-bars.css"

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

const STAT_ROWS = [
  { key: "hpContribution", label: "生命", short: "HP", bpKey: "hp", color: "#4fa86a" },
  { key: "atk", label: "攻击", short: "ATK", bpKey: "atk", color: "#d4574a" },
  { key: "def", label: "防御", short: "DEF", bpKey: "def", color: "#5e7a8c" },
  { key: "int", label: "智力", short: "INT", bpKey: "int", color: "#8a5bc0" },
] as const

function AnimatedNumber({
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

export function CardStatsBars({ face, chips = [], compact = true, titleExtra, showBp = false }: Props) {
  const [battleScale, setBattleScale] = useState(false)
  // 构成拆解默认收起，点击顶部「构成 ▾」按需展开
  const [showFormula, setShowFormula] = useState(false)

  const calc = useMemo(() => {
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
  }, [face, chips])

  const mult = battleScale ? BATTLE_STAT_SCALE : 1
  const bd = calc.breakdown
  const bpWeights = JOB_BP_WEIGHTS[face.job]
  const maxBpWeight = Math.max(bpWeights.hp, bpWeights.atk, bpWeights.def, bpWeights.int)

  // 个体值颜色：≥102.5%（含本体 105%）金，≥101% 绿，<99% 灰
  const rollRaw = face.isHero ? 1050 : (face.rollBp ?? 1000)
  const rollPct = (rollRaw / 10).toFixed(1)
  const rollTone = rollRaw >= 1025 ? "is-gold" : rollRaw >= 1010 ? "is-good" : rollRaw < 990 ? "is-dim" : ""

  const hitVal = calc.finalStats.hit
  const critVal = Number(calc.finalStats.crit.toFixed(1))
  const critDmgVal = Math.round(bd.critDmg * 100)

  const hasHdMod = (face.mods ?? []).includes("HD")
  const penPct = Number(((bd.subs.pen ?? 0) * 100).toFixed(1))
  const upkeepPct = Number((((hasHdMod ? 0.05 : 0) + (bd.subs.upkeep ?? 0)) * 100).toFixed(1))
  const interruptPct = Number(((bd.subs.interrupt ?? 0) * 100).toFixed(1))
  const extraParts = [
    penPct > 0 ? `穿透 +${penPct}%` : "",
    upkeepPct > 0 ? `维护 +${upkeepPct}%` : "",
    interruptPct > 0 ? `打断 +${interruptPct}%` : "",
  ].filter(Boolean)

  const skillScore = bd.skillKit.score
  const skillHints: string[] = []
  if (bd.skillKit.summary.hasMismatch) skillHints.push("含跨属性伤害技")
  if (bd.skillKit.summary.hasClunkyAp) skillHints.push("主动技均 ≥2 AP")
  const hasSkillWarn = skillScore < 0.98 || skillHints.length > 0

  const formulaBtn = (
    <button
      type="button"
      className={`card-stats-bars__formula-toggle${showFormula ? " is-open" : ""}${hasSkillWarn ? " is-warn" : ""}`}
      onClick={() => setShowFormula((v) => !v)}
      aria-expanded={showFormula}
      title={
        hasSkillWarn
          ? `技能评估偏低（×${skillScore.toFixed(2)}）${skillHints.length ? `：${skillHints.join("、")}` : ""}，点击查看构成`
          : "展开或收起 BP 四段计算构成"
      }
    >
      构成 {showFormula ? "▴" : "▾"}
    </button>
  )

  const utilityParts = [
    bd.critHitFactor > 1.005 ? "暴击/命中" : "",
    penPct > 0 ? "穿透" : "",
    upkeepPct > 0 ? "维护" : "",
    interruptPct > 0 ? "打断" : "",
  ].filter(Boolean)
  const utilityDesc = utilityParts.length > 0 ? `已吃${utilityParts.join("/")}` : "未吃暴击/穿透/维护"
  const skillDesc = skillHints.length > 0 ? skillHints.join("、") : skillScore >= 1.06 ? "配置优秀" : "配置均衡"

  const formulaPopover = showFormula && (
    <div className="card-stats-bars__popover">
      {compact ? (
        <>
          <span>
            有效面板 <b>{Math.round(bd.effectiveStat).toLocaleString("en-US")}</b>
          </span>
          <span>× 词条 <b>{bd.utilityFactor.toFixed(2)}</b></span>
          <span>
            × 技能 <b className={skillScore < 0.98 ? "is-warn" : skillScore >= 1.08 ? "is-good" : ""}>{skillScore.toFixed(2)}</b>
          </span>
          {bd.traitFactor > 1 && <span>× 特质 <b>{bd.traitFactor.toFixed(2)}</b></span>}
          <span>= BP <b>{bd.total.toLocaleString("en-US")}</b></span>
          <span className="card-stats-bars__popover-sep">·</span>
          <span>职业系数 ×{ARCHETYPE_COEF[face.job]}</span>
          {skillHints.length > 0 && (
            <span className="is-warn">· {skillHints.join("、")}</span>
          )}
        </>
      ) : (
        <div className="card-stats-bars__formula-cards">
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">有效面板</span>
            <b className="card-stats-bars__fcard-v">{Math.round(bd.effectiveStat).toLocaleString("en-US")}</b>
            <small className="card-stats-bars__fcard-s">四维与职业加权 ×{ARCHETYPE_COEF[face.job]}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">词条效用</span>
            <b className="card-stats-bars__fcard-v">×{bd.utilityFactor.toFixed(2)}</b>
            <small className="card-stats-bars__fcard-s">{utilityDesc}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">技能评估</span>
            <b className={`card-stats-bars__fcard-v${skillScore < 0.98 ? " is-warn" : skillScore >= 1.08 ? " is-good" : ""}`}>
              ×{skillScore.toFixed(2)}
            </b>
            <small className={`card-stats-bars__fcard-s${skillHints.length > 0 ? " is-warn" : ""}`}>{skillDesc}</small>
          </div>
          <span className="card-stats-bars__fop" aria-hidden>×</span>
          <div className="card-stats-bars__fcard">
            <span className="card-stats-bars__fcard-k">特质加成</span>
            <b className="card-stats-bars__fcard-v">×{bd.traitFactor.toFixed(2)}</b>
            <small className="card-stats-bars__fcard-s">{bd.traitFactor > 1 ? "已生效" : "无额外加成"}</small>
          </div>
        </div>
      )}
    </div>
  )

  const segmentedControl = (
    <div className="card-stats-bars__segmented" role="group" aria-label="面板倍率切换">
      <button
        type="button"
        className={`card-stats-bars__seg-btn${!battleScale ? " is-active" : ""}`}
        onClick={() => setBattleScale(false)}
      >
        原始 ×1
      </button>
      <button
        type="button"
        className={`card-stats-bars__seg-btn${battleScale ? " is-active" : ""}`}
        onClick={() => setBattleScale(true)}
      >
        实战 ×5
      </button>
    </div>
  )

  return (
    <div className={`card-stats-bars${compact ? " is-compact" : " is-detailed"}`}>
      {/* 1. 顶部一行：详版左侧「战斗属性」、右侧「BP + 构成 ▾」；紧凑版沿用原布局 */}
      <div className="card-stats-bars__head">
        <div className="card-stats-bars__title-wrap">
          <span className="card-stats-bars__title">
            战斗属性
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
          <div className="card-stats-bars__list">
            {STAT_ROWS.map((row) => {
              const rawLvl = calc.levelOnlyStats[row.key]
              const rawCon = calc.constellationStats[row.key]
              const rawBase = calc.baseStats[row.key]
              const rawFinal = calc.finalStats[row.key]

              const lvlBaseVal = Math.min(rawFinal, rawLvl)
              const conDelta = Math.max(0, Math.min(rawFinal, rawCon) - lvlBaseVal)
              const resDelta = Math.max(0, Math.min(rawFinal, rawBase) - lvlBaseVal - conDelta)
              const chipDelta = Math.max(0, rawFinal - rawBase)

              const totalPct = rawFinal > 0 ? Math.min(100, Math.sqrt(rawFinal / calc.globalRef) * 100) : 0
              const lvlPct = rawFinal > 0 ? totalPct * (lvlBaseVal / rawFinal) : 0
              const conPct = rawFinal > 0 ? totalPct * (conDelta / rawFinal) : 0
              const resPct = rawFinal > 0 ? totalPct * (resDelta / rawFinal) : 0
              const chipPct = rawFinal > 0 ? totalPct * (chipDelta / rawFinal) : 0

              const isPrimary = bpWeights[row.bpKey] === maxBpWeight
              const totalBonusPct =
                lvlBaseVal > 0 && rawFinal > lvlBaseVal
                  ? Math.round(((rawFinal - lvlBaseVal) / lvlBaseVal) * 100)
                  : 0
              const hoverTitle = [
                `等级基底 ${Math.round(lvlBaseVal * mult).toLocaleString("en-US")}`,
                conDelta > 0 ? `命座 +${Math.round(conDelta * mult).toLocaleString("en-US")}` : "",
                resDelta > 0 ? `共鸣 +${Math.round(resDelta * mult).toLocaleString("en-US")}` : "",
                chipDelta > 0 ? `芯片 +${Math.round(chipDelta * mult).toLocaleString("en-US")}` : "",
              ]
                .filter(Boolean)
                .join(" · ")

              return (
                <div
                  className={`card-stats-bars__row${isPrimary ? " is-primary" : ""}`}
                  key={row.key}
                  style={isPrimary ? ({ "--stat-color": row.color } as CSSProperties) : undefined}
                  title={hoverTitle}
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
              )
            })}
          </div>
          {!compact && <div className="card-stats-bars__scale-row">{segmentedControl}</div>}
        </div>

        <dl className="card-stats-bars__kv">
          <div>
            <dt>个体值</dt>
            <dd className={rollTone}>
              <AnimatedNumber value={Number(rollPct)} format={(n) => n.toFixed(1)} />%
            </dd>
          </div>
          <div>
            <dt>命中</dt>
            <dd className={hitVal > 95 ? "is-good" : ""}>
              <AnimatedNumber value={hitVal} format={(n) => String(Number(n.toFixed(1)))} />%
            </dd>
          </div>
          <div>
            <dt>暴击</dt>
            <dd className={critVal > 5 ? "is-good" : ""}>
              <AnimatedNumber value={critVal} format={(n) => String(Number(n.toFixed(1)))} />%
            </dd>
          </div>
          <div>
            <dt>暴击伤害</dt>
            <dd className={critDmgVal > 150 ? "is-good" : ""}>
              <AnimatedNumber value={critDmgVal} format={(n) => String(Math.round(n))} />%
            </dd>
          </div>
          <div>
            <dt>额外增幅</dt>
            <dd className={extraParts.length > 0 ? "is-good" : "is-dim"}>
              {extraParts.length > 0 ? extraParts.join(" · ") : "无"}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
