import { useMemo, useState } from "react"

import { BATTLE_STAT_SCALE } from "@choke/shared/battle/config"
import { basePower, battlePowerOf, statsFor, withChipStats } from "@choke/shared/battle/types"
import { CONSTELLATION_BONUS, RARITY_BASE, heroConstellationFactor } from "@choke/shared/config"
import { buildModEffects, type ChipSnapshot } from "@choke/shared/mod-chips/rules"
import { ARCHETYPE_COEF, JOB_STAT_WEIGHTS, skillDefFromCardSkill } from "@choke/shared/skills"
import type { CardFaceData } from "@choke/shared/types"

import "./card-stats-bars.css"

interface Props {
  face: CardFaceData
  chips?: readonly ChipSnapshot[]
  /** 紧凑模式（用于右侧弹窗）；false 时默认展开公式拆解 */
  compact?: boolean
}

const STAT_ROWS = [
  { key: "hpContribution", label: "生命", short: "HP", color: "#4fa86a" },
  { key: "atk", label: "攻击", short: "ATK", color: "#d4574a" },
  { key: "def", label: "防御", short: "DEF", color: "#5e7a8c" },
  { key: "int", label: "智力", short: "INT", color: "#8a5bc0" },
] as const

export function CardStatsBars({ face, chips = [], compact = true }: Props) {
  const [battleScale, setBattleScale] = useState(false)
  const [showFormula, setShowFormula] = useState(!compact)

  const calc = useMemo(() => {
    const skillDefs = face.skills.map((s) => skillDefFromCardSkill(s))
    const baseStats = statsFor(face, skillDefs)
    const modFx = buildModEffects(chips) ?? undefined
    const finalStats = withChipStats(baseStats, modFx)
    const base = basePower(face)
    const bp = battlePowerOf(face)
    // 法师 INT 最高权重 1.70 × 1.05 ≈ 1.785，取 1.85 × 1.2 作为视觉满条基准
    const maxRef = Math.max(1, base * 1.85 * 1.2)
    return { baseStats, finalStats, base, bp, maxRef }
  }, [face, chips])

  const mult = battleScale ? BATTLE_STAT_SCALE : 1
  const rollPct = ((face.rollBp ?? 1000) / 10).toFixed(1)
  const levelFactor = 1 + 0.08 * (Math.max(face.level, 1) - 1)
  const starFactor = face.isHero
    ? heroConstellationFactor(face.rarity, face.constellation)
    : 1 + CONSTELLATION_BONUS[face.rarity] * face.constellation
  const chipPct = ((face.chipPower ?? 0) * 100).toFixed(1)

  return (
    <div className={`card-stats-bars${compact ? " is-compact" : ""}`}>
      <div className="card-stats-bars__head">
        <span className="card-stats-bars__title">战斗属性</span>
        <div className="card-stats-bars__actions">
          <button
            type="button"
            className={`card-stats-bars__pill${battleScale ? " is-active" : ""}`}
            onClick={() => setBattleScale((v) => !v)}
            title="切换卡面原始面板与上场实战面板（×5 尺度）"
          >
            {battleScale ? "实战 ×5" : "原始面板"}
          </button>
          {compact && (
            <button
              type="button"
              className={`card-stats-bars__pill${showFormula ? " is-active" : ""}`}
              onClick={() => setShowFormula((v) => !v)}
            >
              {showFormula ? "收起构成" : "战力构成"}
            </button>
          )}
        </div>
      </div>

      <div className="card-stats-bars__list">
        {STAT_ROWS.map((row) => {
          const rawBase = calc.baseStats[row.key]
          const rawFinal = calc.finalStats[row.key]
          const bonus = rawFinal - rawBase
          const basePct = Math.min(100, (rawBase / calc.maxRef) * 100)
          const bonusPct = Math.min(100 - basePct, (Math.max(0, bonus) / calc.maxRef) * 100)

          return (
            <div className="card-stats-bars__row" key={row.key}>
              <span className="card-stats-bars__label">
                <b>{row.short}</b>
                <small>{row.label}</small>
              </span>
              <div className="card-stats-bars__track" aria-hidden>
                <div
                  className="card-stats-bars__fill"
                  style={{ width: `${basePct}%`, background: row.color }}
                />
                {bonus > 0 && (
                  <div
                    className="card-stats-bars__bonus"
                    style={{ left: `${basePct}%`, width: `${bonusPct}%` }}
                  />
                )}
              </div>
              <span className="card-stats-bars__val">
                <b>{Math.round(rawFinal * mult).toLocaleString("en-US")}</b>
                {bonus > 0 && <small>+{Math.round(bonus * mult)}</small>}
              </span>
            </div>
          )
        })}
      </div>

      <div className="card-stats-bars__meta">
        <span>
          命中 <b>{calc.finalStats.hit}%</b>
        </span>
        <span>
          暴击 <b>{Number(calc.finalStats.crit.toFixed(1))}%</b>
        </span>
        <span>
          个体值 <b>{rollPct}%</b>
        </span>
        <span>
          职业系数 <b>×{ARCHETYPE_COEF[face.job]}</b>
        </span>
      </div>

      {showFormula && (
        <div className="card-stats-bars__formula">
          <span>基础 {RARITY_BASE[face.rarity]}</span>
          <span>× 等级 ×{levelFactor.toFixed(2)}</span>
          <span>× 命座 ×{starFactor.toFixed(2)}</span>
          <span>× 个体 {((face.rollBp ?? 1000) / 1000).toFixed(3)}</span>
          {(face.chipPower ?? 0) > 0 && <span>× 胚子 +{chipPct}%</span>}
          <span>= BP {calc.bp.toLocaleString("en-US")}</span>
          <span style={{ flexBasis: "100%" }}>
            四维权重：HP {JOB_STAT_WEIGHTS[face.job].hp} · ATK {JOB_STAT_WEIGHTS[face.job].atk} · DEF {JOB_STAT_WEIGHTS[face.job].def} · INT {JOB_STAT_WEIGHTS[face.job].int}
          </span>
        </div>
      )}
    </div>
  )
}
