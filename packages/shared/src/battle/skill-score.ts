import { skillAttackStat, type SkillDef } from "../skills"
import type { Job } from "../types"

export interface SkillKitEvaluation {
  /** 技能组评估系数（钳位在 [0.88, 1.22]，标准卡均值约 1.00） */
  score: number
  /** 拆分指标，供详情页或调试展示 */
  summary: {
    activeCount: number
    passiveCount: number
    hasMismatch: boolean
    hasClunkyAp: boolean
  }
}

export const SKILL_KIT_MIN = 0.88
export const SKILL_KIT_MAX = 1.22

const STANDARD_ACTIVE_REF = 1.05
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** 校验技能主攻属性与卡面实际终值（atk / int）的匹配折算系数 */
function statMatchFactor(job: Job, skill: SkillDef, stats: { atk: number; int: number }): { factor: number; mismatched: boolean } {
  const useStat = skillAttackStat(skill)
  if ((job === "mage" || job === "support") && useStat === "atk") {
    const ratio = stats.atk / Math.max(1, stats.int)
    return { factor: clamp(ratio, 0.45, 1), mismatched: ratio < 0.85 }
  }
  if ((job === "warrior" || job === "tank") && useStat === "int") {
    const ratio = stats.int / Math.max(1, stats.atk)
    return { factor: clamp(ratio, 0.45, 1), mismatched: ratio < 0.85 }
  }
  return { factor: 1, mismatched: false }
}

/** 对单个主动技能自动评估实用效率（以标准 1 AP 技能约 1.05 为基准） */
function scoreActiveSkill(
  job: Job,
  skill: SkillDef,
  stats: { atk: number; int: number },
): { value: number; mismatched: boolean } {
  const effAp = Math.max(skill.ap, 0.7)
  let raw = 0
  let mismatched = false

  switch (skill.kind) {
    case "damage":
    case "interrupt": {
      const hits = skill.hits ?? 1
      const power = skill.power ?? 1
      // 多段实时叠 Combo 并可联动多段触发，效率高于同等总倍率单段
      const hitMult = 1 + 0.04 * (hits - 1)
      let extra = 0
      if (skill.piercePct) extra += skill.piercePct * 0.6
      if (skill.executeBonus) extra += skill.executeBonus * (skill.executeWhen?.length === 2 ? 0.55 : 0.4)
      if (skill.debuffScale) extra += skill.debuffScale * 1.4
      if (skill.comboDamageBonus) extra += skill.comboDamageBonus * 0.5
      if (skill.shieldBreakAny) extra += 0.45 * (skill.shieldBreak ?? 1)
      else if ((skill.shieldBreak ?? 1) > 1) extra += 0.25 * ((skill.shieldBreak ?? 1) - 1)
      if (skill.clearEnemySupports) extra += 0.25 * skill.clearEnemySupports * (0.7 + 0.15 * (skill.breakTier ?? 1))
      if (skill.statusId) extra += 0.25 * (skill.statusChance ?? 0.6)
      if (skill.kind === "interrupt") extra += 0.45

      const match = statMatchFactor(job, skill, stats)
      mismatched = match.mismatched
      raw = ((power * hits * hitMult + extra) * match.factor) / effAp
      break
    }

    case "heal": {
      let healVal = (skill.healPct ?? 0.05) * 14
      if (skill.cleanse) healVal += 0.45
      if (skill.revive) healVal += skill.revive === "all" ? 0.8 : 0.45 * skill.revive
      raw = healVal / effAp
      break
    }

    case "buff": {
      let buffVal = (skill.amount ?? 0) * ((skill.turns ?? 2) * 0.8 + 1) * 1.8
      if (skill.boostAllies) buffVal += skill.boostAllies * 0.65
      if (skill.comboBoostAllies) buffVal += skill.comboBoostAllies * 0.35
      raw = buffVal / effAp
      break
    }

    case "guard": {
      raw = (0.7 + (skill.power ?? 1) * 0.55) / effAp
      break
    }

    case "taunt": {
      raw = (0.85 + (skill.selfStatus ? 0.35 : 0)) / effAp
      break
    }

    case "ap": {
      raw = ((skill.amount ?? 1) * 0.95) / effAp
      break
    }

    case "summon": {
      const sup = skill.supportDef
      if (!sup) {
        raw = 0.8 / effAp
        break
      }
      const turns = Math.min(sup.turns, 4)
      let supVal = 0.7
      if (sup.kind === "attack") {
        supVal = (sup.power ?? 0.5) * (sup.hits ?? 1) * (sup.procRate ?? 0.6) * turns * 0.65 + (sup.combo ?? 0) * 0.25
      } else if (sup.kind === "armor") {
        supVal = (sup.armorTier ?? 1) * turns * 0.32
      } else if (sup.kind === "aura") {
        supVal = (sup.amount ?? 0.15) * turns * 2.2
      } else if (sup.kind === "thorns") {
        supVal = 0.9
      }
      raw = supVal / effAp
      break
    }

    case "control":
    case "debuff": {
      let val = 0
      if ((skill.power ?? 0) > 0) {
        const hits = skill.hits ?? 1
        const match = statMatchFactor(job, skill, stats)
        mismatched = match.mismatched
        val += (skill.power ?? 0) * hits * (1 + 0.04 * (hits - 1)) * match.factor
      }
      if (skill.kind === "control") val += 1.35
      else val += 1.05 * (skill.statusChance ?? 0.85)
      if (skill.clearEnemySupports) val += 0.25 * skill.clearEnemySupports
      raw = val / effAp
      break
    }
  }

  // 限制条件与消耗折扣
  if (skill.once || skill.costTag === "once") raw *= 0.78
  else if (skill.costTag === "accumulate") raw *= 0.88
  if (skill.unlockTurn && skill.unlockTurn > 1) raw *= Math.max(0.75, 1 - 0.06 * (skill.unlockTurn - 1))
  if (skill.selfHpCostPct) raw *= Math.max(0.85, 1 - skill.selfHpCostPct * 0.6)

  return { value: raw, mismatched }
}

/** 对单个被动技能自动评估常驻价值（注：swift 的 +5% 命中已在第二层计算，这里只计先手抢攻价值） */
function scorePassiveSkill(job: Job, skill: SkillDef): number {
  let val = 0
  // 全队光环（7 人共享，高权重）
  if (skill.apRegenBonus) val += skill.apRegenBonus * 0.75
  if (skill.triggerBonus) val += skill.triggerBonus * 4.5
  if (skill.teamDamageReduce) val += skill.teamDamageReduce * 6.0
  if (skill.regenPct) val += skill.regenPct * 22
  if (skill.healBonus) val += skill.healBonus * 1.4
  if (skill.supportProcBonus) val += skill.supportProcBonus * 2.0
  if (skill.controlBonus) val += skill.controlBonus * 1.6
  if (skill.supportShield) val += skill.supportShield * 0.8

  // 单体收益（中权重）
  if (skill.defMul && skill.defMul > 1) val += (skill.defMul - 1) * (job === "tank" ? 3.5 : 2.0)
  if (skill.lowHpMul && skill.lowHpMul > 1) val += (skill.lowHpMul - 1) * 1.8
  if (skill.lifesteal) val += skill.lifesteal * 3.0
  if (skill.spellCrit) val += skill.spellCrit * 0.015
  if (skill.critVsVulnerable) val += skill.critVsVulnerable * 0.018
  if (skill.openingStatus) val += 0.45

  // 防 swift 双重计分：只计先手抢攻额外价值
  if (skill.swift) val += 0.35 * (skill.swiftRate ?? 1)

  return val
}

/**
 * 纯规则自动评估卡上技能组强度：
 * - 区分主动与被动：主动按强弱加权（0.65×最强 + 0.35×其余均值），被动独立叠加；
 * - 校验主属性匹配、全高费卡手、输出职业无伤害技能。
 */
export function evaluateSkillKit(
  job: Job,
  skills: readonly SkillDef[],
  stats: { atk: number; int: number },
): SkillKitEvaluation {
  if (skills.length === 0) {
    return {
      score: 1,
      summary: { activeCount: 0, passiveCount: 0, hasMismatch: false, hasClunkyAp: false },
    }
  }

  const actives = skills.filter((s) => !s.passive)
  const passives = skills.filter((s) => s.passive)

  let hasMismatch = false
  const activeScores = actives.map((s) => {
    const res = scoreActiveSkill(job, s, stats)
    if (res.mismatched) hasMismatch = true
    return res.value
  })
  activeScores.sort((a, b) => b - a)

  let activeScore = 0.75
  if (activeScores.length === 1) {
    activeScore = activeScores[0]!
  } else if (activeScores.length > 1) {
    const rest = activeScores.slice(1)
    const restAvg = rest.reduce((sum, v) => sum + v, 0) / rest.length
    activeScore = 0.65 * activeScores[0]! + 0.35 * restAvg
  }

  const passiveBonus = passives.reduce((sum, s) => sum + scorePassiveSkill(job, s), 0) * 0.14
  let kitScore = 1 + (activeScore - STANDARD_ACTIVE_REF) * 0.12 + passiveBonus

  const hasClunkyAp = actives.length > 0 && actives.every((s) => s.ap >= 2)
  if (hasClunkyAp) kitScore -= 0.03

  const isDpsJob = job === "warrior" || job === "mage"
  const hasDamageSkill = actives.some((s) => s.kind === "damage" || s.kind === "interrupt")
  if (isDpsJob && !hasDamageSkill) kitScore -= 0.06

  return {
    score: Math.round(clamp(kitScore, SKILL_KIT_MIN, SKILL_KIT_MAX) * 10000) / 10000,
    summary: {
      activeCount: actives.length,
      passiveCount: passives.length,
      hasMismatch,
      hasClunkyAp,
    },
  }
}
