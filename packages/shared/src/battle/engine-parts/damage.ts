import { skillAttackStat, type SkillDef } from "../../skills"
import type { Element } from "../../types"
import { ELEMENT_LABEL } from "../../types"
import type { BattleCard, BattleState, CardTrigger, Enemy } from "../types"
import {
  BATTLE_STAT_SCALE,
  DEFENSE_REDUCTION_TANK,
  EXECUTE_LOW_HP_RATIO,
  LOW_HP_THRESHOLD,
  SHIELD_BREAK_VULNERABLE_TURNS,
  DEBUFF_SCALE_MAX_KINDS,
} from "../config"
import { comboMultiplier, elementMultiplier, mitigation } from "../rules"

import { roll, random, emit, log, passivesOf, teamEffectSum } from "./core"
import { statOf, playerResist, effectiveEnemyDefenseTier, applyShell, enemyDefence } from "./stats"
import { applyEnemyStatusById, checkEnemyWakeUp } from "./status"

/** 此刻实际生效的弱点：公开 + 隐藏 + 本回合露出的窗口 */
export function activeWeaknesses(enemy: Enemy): Element[] {
  return [...enemy.weaknesses, ...enemy.hiddenWeaknesses, ...enemy.exposed]
}

/** 打中隐藏弱点属性：第一次记入 hiddenFound 并通知界面；只看属性是否在隐藏列表里，不看倍率 */
export function noteWeaknessHit(state: BattleState, element: Element) {
  if (!state.enemy.hiddenWeaknesses.includes(element) || state.hiddenFound.includes(element)) return
  state.hiddenFound.push(element)
  emit(state, { type: "weakness_found", element })
  log(state, `发现隐藏弱点：${ELEMENT_LABEL[element]}属性！`)
}

export function applyDamageToEnemy(
  state: BattleState,
  card: BattleCard,
  skill: SkillDef,
  triggerUsed: CardTrigger | null,
) {
  const element = skill.element
  const magic = element !== "physical"
  const attack = statOf(state, card, skillAttackStat(skill))
  const rawEnemyDef = enemyDefence(state, magic)
  const effectiveDef = skill.piercePct ? Math.round(rawEnemyDef * (1 - skill.piercePct)) : rawEnemyDef
  const enemyArmorTier = effectiveEnemyDefenseTier(state)
  const enemyArmorRed = DEFENSE_REDUCTION_TANK[Math.min(enemyArmorTier, DEFENSE_REDUCTION_TANK.length - 1)] ?? 0

  const hits = skill.hits ?? 1
  const skillPower = skill.power ?? 1
  const triggerMult =
    triggerUsed === "critical_art" ? 3.0 : triggerUsed === "boost" ? 1.5 : 1.0

  // 元素易伤状态加成（冻结冰+20%，触电雷+30%，燃烧火+20%，脆弱全伤+30%）
  let statusVuln = 1.0
  if (element === "ice" && state.enemy.statuses.some((s) => s.id === "freeze")) statusVuln += 0.2
  if (element === "thunder" && state.enemy.statuses.some((s) => s.id === "shock")) statusVuln += 0.3
  if (element === "fire" && state.enemy.statuses.some((s) => s.id === "burn")) statusVuln += 0.2
  if (state.enemy.statuses.some((s) => s.id === "vulnerable")) statusVuln += 0.3

  // 斩杀加成：只认技能自己声明的条件（脆弱 / 低血），不再看任意负面状态
  let execMult = 1.0
  if (skill.executeBonus && skill.executeWhen) {
    const met = skill.executeWhen.some((cond) =>
      cond === "vulnerable"
        ? state.enemy.statuses.some((s) => s.id === "vulnerable")
        : state.enemy.hp / state.enemy.hpMax < EXECUTE_LOW_HP_RATIO,
    )
    if (met) execMult += skill.executeBonus
  }

  // 异常计数增伤：目标身上每种不同的负面状态 +debuffScale（最多计 3 种），独立乘区；脆弱已有自己的 +30%，不重复计
  const debuffKinds = new Set(state.enemy.statuses.filter((s) => s.isDebuff && s.id !== "vulnerable").map((s) => s.id)).size
  const debuffMult = skill.debuffScale ? 1 + skill.debuffScale * Math.min(debuffKinds, DEBUFF_SCALE_MAX_KINDS) : 1
  // 节拍阈值：以"开始施放时"的 Combo 为准，多段技能不会被自己打出的 Combo 抬到阈值
  const comboMult =
    skill.comboThreshold && skill.comboDamageBonus && state.combo >= skill.comboThreshold ? 1 + skill.comboDamageBonus : 1

  let total = 0
  let hitCount = 0
  let thornsReflectedCount = 0
  const enemyThorns = state.enemySupports.find((s) => s.kind === "thorns" && !s.bannedTurns)

  for (let i = 0; i < hits; i += 1) {
    const confusePenalty = card.statuses.some((s) => s.id === "confuse") ? 20 : 0
    const hitChance = card.stats.hit - confusePenalty
    if (roll(state, "player") * 100 > hitChance) {
      state.combo = Math.floor(state.combo / 2)
      emit(state, {
        type: "miss",
        cardIndex: state.cards.indexOf(card),
        actorName: card.name,
      })
      log(state, `${card.name} 未命中！Combo 腰斩至 ${state.combo}`)
      continue
    }

    // 命中敌方时：若敌方处于硬控（眠咒/击晕），立刻打醒！（§11.1 硬控打醒冲突）
    checkEnemyWakeUp(state)

    state.combo += 1
    state.maxCombo = Math.max(state.maxCombo, state.combo)

    const bonusCrit =
      (state.enemy.statuses.some((s) => s.id === "vulnerable")
        ? passivesOf(card).reduce((sum, s) => sum + (s.critVsVulnerable ?? 0), 0)
        : 0) +
      (element !== "physical" && state.teamHp / state.teamHpMax < LOW_HP_THRESHOLD
        ? passivesOf(card).reduce((sum, s) => sum + (s.spellCrit ?? 0), 0)
        : 0)
    const crit = roll(state, "player") * 100 < card.stats.crit + bonusCrit
    const weak = activeWeaknesses(state.enemy)
    const elMult = elementMultiplier(element, state.enemy.element, state.enemy.traits, weak)
    const isWeak = elMult >= 1.2 || weak.includes(element)

    let damage = Math.round(
      attack *
        skillPower *
        triggerMult *
        execMult *
        debuffMult *
        comboMult *
        statusVuln *
        comboMultiplier(state.combo) *
        elMult *
        (1 - mitigation(effectiveDef)) *
        (1 - enemyArmorRed) *
        random(state, "player", 0.95, 1.05) *
        (crit ? 1.5 : 1),
    )

    damage = applyShell(state, damage)

    hitCount += 1
    total += damage
    state.enemy.hp = Math.max(0, state.enemy.hp - damage)
    emit(state, {
      type: "damage",
      target: "enemy",
      amount: damage,
      cardIndex: state.cards.indexOf(card),
      element,
      crit,
      isWeak,
      combo: state.combo,
      source: card.name,
      enemyHpAfter: state.enemy.hp,
    })
    log(
      state,
      `${card.name}「${skill.name}」${crit ? "暴击 " : ""}${damage.toLocaleString("en-US")}（Combo ${state.combo}）`,
    )
    noteWeaknessHit(state, element)

    // 敌方侧面支援【荆棘栅栏】逐段固定反伤（每行动最多反 3 段，按攻击卡 INT 减伤 §11.1）
    if (enemyThorns && thornsReflectedCount < 3 && state.teamHp > 0) {
      thornsReflectedCount += 1
      const cardInt = playerResist(state, card, true)
      const thornDmg = Math.max(25 * BATTLE_STAT_SCALE, Math.round((enemyThorns.atk ?? 250 * BATTLE_STAT_SCALE) * (1 - mitigation(cardInt))))
      state.teamHp = Math.max(0, state.teamHp - thornDmg)
      emit(state, {
        type: "damage",
        target: "party",
        amount: thornDmg,
        cardIndex: state.cards.indexOf(card),
        element: "wood",
        source: enemyThorns.name,
        hpAfter: state.teamHp,
      })
      log(state, `敌方【${enemyThorns.name}】反弹 ${thornDmg} 魔法伤害！`)
      if (state.teamHp <= 0) {
        state.phase = "lost"
        emit(state, { type: "lost" })
        log(state, "队伍生命归零，讨伐失败")
        return
      }
    }

    if (state.enemy.hp <= 0) break
  }

  const lifesteal = passivesOf(card).reduce((sum, s) => sum + (s.lifesteal ?? 0), 0)
  if (total > 0 && lifesteal > 0) {
    healParty(state, Math.round(total * lifesteal), `${card.name} 吸血`)
  }

  // 弱点破防（Break）：技能实际命中且命中弱点（或带 shieldBreakAny）时削减护盾；归零施加脆弱（不返 AP、不抢打断）
  if (hitCount > 0 && state.enemy.hp > 0 && (state.enemy.shield ?? 0) > 0) {
    const weakHit = activeWeaknesses(state.enemy).includes(element)
    if (weakHit || skill.shieldBreakAny) {
      const breakAmt = skill.shieldBreak ?? 1
      if (breakAmt > 0) {
        state.enemy.shield = Math.max(0, (state.enemy.shield ?? 0) - breakAmt)
        if (state.enemy.shield === 0) {
          applyEnemyStatusById(state, "vulnerable", SHIELD_BREAK_VULNERABLE_TURNS)
          emit(state, { type: "shield_break", vulnerableTurns: SHIELD_BREAK_VULNERABLE_TURNS })
          log(state, `💥 击破 ${state.enemy.name} 的弱点护盾！施加 ${SHIELD_BREAK_VULNERABLE_TURNS} 回合【脆弱】！`)
        }
      }
    }
  }

  if (state.enemy.hp <= 0) {
    state.phase = "won"
    emit(state, { type: "won" })
    log(state, `讨伐成功！击败了 ${state.enemy.name}！`)
  }
}

export function healParty(state: BattleState, rawAmount: number, label = "治疗") {
  if (state.teamHp <= 0) return
  const healBonus = teamEffectSum(state.cards, "healBonus")
  const healBlock = state.teamStatuses.some((s) => s.id === "heal_block") ? 0.5 : 1.0
  const amount = Math.round(rawAmount * (1 + healBonus) * healBlock * healEfficiency(state))
  const before = state.teamHp
  state.teamHp = Math.min(state.teamHpMax, state.teamHp + amount)
  const actual = state.teamHp - before
  state.healed += actual
  if (actual > 0) {
    emit(state, { type: "heal", amount: actual, source: label, hpAfter: state.teamHp })
    log(state, `${label} 为队伍恢复 ${actual.toLocaleString("en-US")} HP`)
  }
}

/** 治疗软上限：本场已经回过的血越多，之后每次治疗越弱。回过软上限那么多时效率减半；null = 不衰减 */
export function healEfficiency(state: Pick<BattleState, "healed" | "healSoftCap">): number {
  if (state.healSoftCap === null) return 1
  return 1 / (1 + state.healed / Math.max(1, state.healSoftCap))
}

/** 拆毁敌方左侧强度不超过 breakTier 的侧面支援 */
export function removeEnemySupports(state: BattleState, count: number, actorName: string, breakTier: number) {
  let removed = 0
  let tooStrong = 0
  for (let i = state.enemySupports.length - 1; i >= 0 && removed < count; i -= 1) {
    if (state.enemySupports[i]!.kind === "shell") continue
    if ((state.enemySupports[i]!.tier ?? 1) > breakTier) {
      tooStrong += 1
      continue
    }
    const [del] = state.enemySupports.splice(i, 1)
    removed += 1
    log(state, `${actorName} 拆毁了敌方侧面支援【${del!.name}】！`)
  }
  if (removed === 0 && tooStrong > 0) {
    log(state, `${actorName} 的拆除强度只有 ${breakTier}，拆不动敌方强度更高的支援`)
  }
}

/** 打断敌方侧面蓄力槽（转化为脆弱或狂暴 §6.9） */
export function breakEnemyChargeIfPresent(state: BattleState, actorName: string) {
  const chargeUnit = state.enemySupports.find((s) => s.kind === "charge")
  if (chargeUnit && (chargeUnit.stacks ?? 0) > 0) {
    chargeUnit.stacks = 0
    chargeUnit.roleText = "蓄力已打断 (0/" + (chargeUnit.maxStacks ?? 3) + ")"
    if (state.enemy.enrageOnInterrupt) {
      applyEnemyStatusById(state, "enrage", 99)
      log(state, `⚡ ${actorName} 打断了蓄力！${state.enemy.name} 进入【狂暴】（ATK+40% / DEF-30%）！`)
    } else {
      applyEnemyStatusById(state, "vulnerable", 2)
      log(state, `⚡ ${actorName} 打断了蓄力！${state.enemy.name} 进入 2 回合【脆弱】（受到伤害 +30%）！`)
    }
  }
}
