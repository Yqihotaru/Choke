import { skillAttackStat } from "../../skills"
import { MAX_SUPPORT_SLOTS, benchedCard, calcTeamHpMax, withChipStats, type BattleCard, type BattleState, type SideSupportUnit } from "../types"
import {
  HARD_CONTROL_BASE_RATE,
  HARD_CONTROL_HARD_FACTOR,
  HARD_CONTROL_RATE_MAX,
  HARD_CONTROL_RATE_MIN,
  HARD_TO_INTERRUPT_RATE_FACTOR,
  HARD_TO_INTERRUPT_WEIGHT,
  INTERRUPT_BASE_RATE,
  INTERRUPT_HERO_FACTOR,
  INTERRUPT_RARITY_FACTOR,
  INTERRUPT_RATE_MAX,
  INTERRUPT_RATE_MIN,
  SUPPORT_PROC_RATE,
} from "../config"
import { defenseReductionOf } from "../rules"
import { FL_INTERRUPT_BONUS } from "../../mod-chips/rules"

import { roll, pickWeighted, beginAction, emit, log, hasTankAlive, cardEffectSum } from "./core"
import { effectiveApCost, canUseSkillReason } from "./legal"
import { statOf } from "./stats"
import { syncDefenseSupportSlot } from "./upkeep"
import { addOrStackStatus, applyEnemyStatusById, tryApplySkillStatus } from "./status"
import { applyDamageToEnemy, healParty, removeEnemySupports, breakEnemyChargeIfPresent } from "./damage"
import { hasMod, hasSynergy, takeTeamBattleOnce, takeTeamTurnOnce, teamHasSynergy } from "./mods"

const NON_ATTACK_SKILL_KINDS = ["heal", "buff", "guard", "taunt"] as const

export function playSkill(state: BattleState, cardIndex: number, skillId: string): string | null {
  const err = canUseSkillReason(state, cardIndex, skillId)
  if (err) return err

  const card = state.cards[cardIndex]!
  const skill = card.skills.find((item) => item.id === skillId)!
  const apCost = effectiveApCost(state, card, skill)

  beginAction(state)
  state.hasActedThisTurn = true
  state.ap -= apCost
  state.apSpentTotal += apCost
  card.acted = true
  card.thisTurnSkills.push(skill.id)

  // HD+DT：本回合首个 ≥4 AP 技能返还 1 AP（全队每回合一次）
  if (apCost >= 4 && hasSynergy(card, "hd-dt") && takeTeamTurnOnce(state, "hd-dt:ap")) {
    state.ap = Math.min(state.apMax, state.ap + 1)
    log(state, `⚡【${card.name}】极速破盾返还 1 AP`)
  }
  // HD+EZ：释放非攻击类技能，下回合全队初始 +1 层 Combo（不叠加）
  if (hasSynergy(card, "hd-ez") && (NON_ATTACK_SKILL_KINDS as readonly string[]).includes(skill.kind)) {
    if (state.modRuntime) state.modRuntime.pendingCombo = 1
  }

  if (skill.once || skill.costTag === "once") {
    card.usedOnce.push(skill.id)
  }
  if (skill.costTag === "accumulate") {
    card.accumulatedUses[skill.id] = (card.accumulatedUses[skill.id] ?? 0) + 1
  }

  // 卖血换输出技能（§6.5 扣除队伍 HP，最低保留 1 HP）
  if (skill.selfHpCostPct && state.teamHp > 1) {
    const hpCost = Math.min(state.teamHp - 1, Math.round(state.teamHpMax * skill.selfHpCostPct))
    if (hpCost > 0) {
      state.teamHp -= hpCost
      log(state, `${card.name} 献祭 ${hpCost.toLocaleString("en-US")} 队伍生命激活狂血！`)
    }
  }

  // 消耗本回合特殊触发（Boost / 必杀 / 连击 §10.1）
  const consumedTrigger = card.trigger
  card.trigger = null
  const execTimes = consumedTrigger === "double_cast" ? 2 : 1

  emit(state, {
    type: "cutin",
    actor: "card",
    cardIndex,
    title: card.name,
    subtitle: `${skill.name}${consumedTrigger === "critical_art" ? " · 必杀 3.0×" : consumedTrigger === "boost" ? " · BOOST 1.5×" : consumedTrigger === "double_cast" ? " · 二连发动" : ""}`,
    element: skill.element,
    trigger: consumedTrigger,
  })

  const attack = statOf(state, card, skillAttackStat(skill))

  for (let castIdx = 0; castIdx < execTimes; castIdx += 1) {
    if (state.phase !== "player") break

    switch (skill.kind) {
      case "damage": {
        applyDamageToEnemy(state, card, skill, consumedTrigger)
        if (state.phase !== "player") break
        if (skill.statusId) {
          tryApplySkillStatus(state, card, skill)
        }
        if (skill.clearEnemySupports) {
          removeEnemySupports(state, skill.clearEnemySupports, card.name, skill.breakTier ?? 1)
        }
        break
      }

      case "interrupt": {
        // 盲抽打断（§10.4）：攻击照常结算，打断只是额外的一次判定
        state.interruptUsedThisTurn = true
        applyDamageToEnemy(state, card, skill, consumedTrigger)
        if (state.phase !== "player") break
        const candidates = state.enemy.intents
          .map((intent, idx) => ({ intent, idx }))
          .filter((item) => !item.intent.interrupted)
        if (candidates.length === 0) {
          log(state, `${card.name} 发动打断，但敌方本回合已无剩余行动`)
          break
        }
        const picked = pickWeighted(state, "player", candidates, (item) =>
          item.intent.hardToInterrupt ? HARD_TO_INTERRUPT_WEIGHT : 1,
        )
        const rarityFactor = card.face.isHero
          ? INTERRUPT_HERO_FACTOR
          : INTERRUPT_RARITY_FACTOR[card.rarity]
        const rate = Math.min(
          1,
          Math.min(
            INTERRUPT_RATE_MAX,
            Math.max(
              INTERRUPT_RATE_MIN,
              INTERRUPT_BASE_RATE[state.enemy.tier] *
                rarityFactor *
                (picked.intent.hardToInterrupt ? HARD_TO_INTERRUPT_RATE_FACTOR : 1),
            ),
          ) +
            (hasMod(card, "FL") ? FL_INTERRUPT_BONUS : 0) +
            (card.modFx?.subs.interrupt ?? 0) +
            (card.trait === "blind_intuition" ? 0.04 : 0),
        )
        const ratePct = Math.round(rate * 100)
        if (roll(state, "player") >= rate) {
          emit(state, {
            type: "interrupt_roll",
            targetIntentIndex: picked.idx,
            intentLabel: picked.intent.label,
            success: false,
            reason: picked.intent.hardToInterrupt ? `难以打断 ${ratePct}%` : `成功率 ${ratePct}%`,
          })
          log(
            state,
            picked.intent.hardToInterrupt
              ? `🎲 ${card.name} 抽中了【${picked.intent.label}】，该招难以打断（成功率 ${ratePct}%），打断失败`
              : `🎲 ${card.name} 抽中【${picked.intent.label}】但打断判定失败（成功率 ${ratePct}%）`,
          )
          // HD+FL：赌失败也保底给目标挂 1 回合易伤
          if (hasSynergy(card, "hd-fl")) applyEnemyStatusById(state, "vulnerable", 1)
        } else {
          picked.intent.interrupted = true
          emit(state, {
            type: "interrupt_roll",
            targetIntentIndex: picked.idx,
            intentLabel: picked.intent.label,
            success: true,
          })
          log(
            state,
            `🎯 打断成功！${card.name} 抽中并取消了敌方行动【${picked.intent.label}】！`,
          )
          breakEnemyChargeIfPresent(state, card.name)
          // HD+FL：打断成功回复 1 AP（全队每回合一次）
          if (hasSynergy(card, "hd-fl") && takeTeamTurnOnce(state, "hd-fl:ap")) {
            state.ap = Math.min(state.apMax, state.ap + 1)
            log(state, `⚡【${card.name}】暗影背板回复 1 AP`)
          }
          if (card.trait === "blind_intuition") {
            card.traitNextTurnDmg = (card.traitNextTurnDmg ?? 0) + 0.05
          }
        }
        break
      }

      case "control": {
        // 硬控：眠咒 / 击晕（§11.1）
        if (state.enemy.statuses.some((s) => s.id === "vigilant")) {
          log(state, `敌方处于【警觉】免疫窗口，硬控无效！`)
          break
        }
        if (state.enemy.tier !== "normal" && state.enemy.hardControlCount >= 2) {
          log(state, `精英/BOSS 本场已被硬控满 2 次，无法再次硬控！`)
          break
        }
        const focusBonus = cardEffectSum(card, "controlBonus")
        const hasHardIntent = state.enemy.intents.some((i) => i.hardToInterrupt && !i.interrupted)
        const rate = Math.min(
          HARD_CONTROL_RATE_MAX,
          Math.max(
            HARD_CONTROL_RATE_MIN,
            (HARD_CONTROL_BASE_RATE[state.enemy.tier] + focusBonus) * (hasHardIntent ? HARD_CONTROL_HARD_FACTOR : 1),
          ),
        )
        if (roll(state, "player") <= rate) {
          const ctrlType = skill.statusId === "sleep" ? "sleep" : "stun"
          state.enemy.hardControl = ctrlType
          state.enemy.hardControlCount += 1
          if (state.enemy.tier !== "normal") {
            applyEnemyStatusById(state, "vigilant", 3)
          }
          breakEnemyChargeIfPresent(state, card.name)
          log(
            state,
            `💤 ${card.name} 施放【${skill.name}】成功！敌方本回合全部行动被封印（注意：后续攻击命中会将其打醒！）`,
          )
        } else {
          log(state, `${card.name} 施放【${skill.name}】被敌方抵抗！`)
        }
        break
      }

      case "heal": {
        if (skill.revive) {
          const downedCards = state.cards.filter((item) => item.down)
          const reviveCount = skill.revive === "all" ? downedCards.length : skill.revive
          for (const d of downedCards.slice(0, reviveCount)) {
            d.down = false
            d.downTurns = 0
            if (d.trait === "nf_survivor") {
              d.traitNextActionDmg = 0.08
            }
            emit(state, {
              type: "revive",
              cardIndex: state.cards.indexOf(d),
              cardName: d.name,
            })
            log(state, `✨ ${card.name} 救醒了倒下的【${d.name}】！`)
          }
        }
        if (skill.cleanse) {
          state.teamStatuses = state.teamStatuses.filter((s) => !s.isDebuff)
          for (const c of state.cards) {
            c.statuses = c.statuses.filter((s) => !s.isDebuff)
          }
          log(state, `✨ ${card.name} 净化了全队负面状态！`)
        }
        let healBonus = 0
        if (card.trait === "skip_song_fast" && card.traitFirstActionPending && (card.traitSkipSongUses ?? 0) < 2) {
          healBonus += 0.04
          state.combo += 1
          state.maxCombo = Math.max(state.maxCombo, state.combo)
          card.traitSkipSongUses = (card.traitSkipSongUses ?? 0) + 1
          card.traitFirstActionPending = false
        }
        if (card.trait === "fl_memorizer" && card.lastTurnSkills.includes(skill.id)) {
          healBonus += 0.05
        }
        if (card.trait === "mod_scientist" && (card.modFx?.synergies.length ?? 0) > 0) {
          healBonus += 0.05
        }
        const amount = Math.round(state.teamHpMax * (skill.healPct ?? 0) * (1 + healBonus))
        healParty(state, amount, `${card.name}「${skill.name}」`)
        break
      }

      case "guard": {
        const tankPresent = hasTankAlive(state.cards)
        const maxTier = tankPresent ? 4 : 2
        const nextTier = Math.min(maxTier, state.defenseTier + (skill.power ?? 1))
        state.defenseTier = nextTier
        syncDefenseSupportSlot(state)
        const redPct = Math.round(defenseReductionOf(nextTier, tankPresent) * 100)
        emit(state, { type: "guard", tier: nextTier, reductionPct: redPct })
        log(state, `${card.name} 追加侧面支援【防御 Lv${nextTier}】（−${redPct}%）`)
        break
      }

      case "taunt": {
        for (const c of state.cards) c.taunt = false
        card.taunt = true
        if (skill.selfStatus) addOrStackStatus(card.statuses, { ...skill.selfStatus })
        log(state, `🛡️ ${card.name} 开启嘲讽（吸引敌方单体攻击与 Down 判定，并附带荆棘反伤）`)
        break
      }

      case "buff": {
        addOrStackStatus(state.teamStatuses, {
          id: `buff_${skill.stat ?? "atk"}`,
          name: skill.name,
          stat: skill.stat ?? "atk",
          amount: skill.amount ?? 0.2,
          turns: skill.turns ?? 2,
        })
        for (const ally of state.cards) {
          if (!ally.down && ally.trait === "skin_hopper") {
            ally.traitNextActionDmg = 0.06
          }
        }
        // 专拐技能：直接为未行动队友点亮 BOOST；节拍阈值技能在 Combo 够高时多点亮几个
        const comboBoost =
          skill.comboThreshold && skill.comboBoostAllies && state.combo >= skill.comboThreshold ? skill.comboBoostAllies : 0
        const boostCount = (skill.boostAllies ?? 0) + comboBoost
        if (boostCount > 0) {
          const candidates = state.cards.filter((c, idx) => idx !== cardIndex && !c.down && !c.acted && !c.trigger)
          for (const target of candidates.slice(0, boostCount)) {
            target.trigger = "boost"
          }
          log(state, `🎵 ${card.name} 奏响专拐战歌，全队攻击提升并为队友点亮【BOOST 1.5×】！`)
        } else {
          log(state, `${card.name} 施放群体增益【${skill.name}】`)
        }
        break
      }

      case "debuff": {
        if (skill.power && skill.power > 0) {
          applyDamageToEnemy(state, card, skill, consumedTrigger)
        }
        if (skill.clearEnemySupports) {
          removeEnemySupports(state, skill.clearEnemySupports, card.name, skill.breakTier ?? 1)
        }
        if (skill.statusId && state.phase === "player") {
          tryApplySkillStatus(state, card, skill)
        }
        break
      }

      case "ap": {
        const gain = skill.amount ?? 1
        state.ap = Math.min(state.apMax, state.ap + gain)
        emit(state, { type: "ap", value: state.ap })
        log(state, `⚡ ${card.name} 发动「${skill.name}」，回复 ${gain} AP（当前 ${state.ap} AP）`)
        break
      }

      case "summon": {
        const def = skill.supportDef
        if (def) {
          const unit: SideSupportUnit = {
            id: `sup-${(state.idSeq += 1)}`,
            name: def.name,
            kind: def.kind,
            element: def.element,
            job: card.job,
            atk: attack,
            power: def.power ?? 0.5,
            hits: def.hits ?? 1,
            combo: def.combo ?? 0,
            procRate: def.procRate ?? SUPPORT_PROC_RATE,
            defenseTier: def.armorTier,
            stat: def.stat,
            amount: def.amount,
            tier: def.tier,
            turns: def.turns,
            roleText: def.roleText,
          }
          let deployed = true
          if (state.playerSupports.length < MAX_SUPPORT_SLOTS) {
            state.playerSupports.push(unit)
          } else {
            // 满 7 格：替换强度最低的非防御支援，且被替换的强度不能高于新支援
            const newTier = unit.tier ?? 1
            let repIdx = -1
            state.playerSupports.forEach((s, i) => {
              const t = s.tier ?? 1
              if (s.kind === "defense" || t > newTier) return
              if (repIdx < 0 || t < (state.playerSupports[repIdx]!.tier ?? 1)) repIdx = i
            })
            if (repIdx >= 0) {
              state.playerSupports[repIdx] = unit
            } else {
              deployed = false
              log(state, `⚠️ 右侧支援栏已满（7/7）且已有更高阶支援，【${unit.name}】未能部署`)
            }
          }
          if (deployed) {
            log(state, `✨ ${card.name} 在右侧支援栏部署了【${unit.name}】（${unit.roleText}）`)
          }
        }
        break
      }

      case "passive":
        break
    }
  }

  return null
}

/**
 * 右翼【防御】按钮：点一次消耗 1 AP 升 1 档（I → II → III → IV），
 * 同时将防御效果作为侧面支援写入右侧支援栏（占用 1 格，§6.7 & §8.1）
 */
export function raiseDefense(state: BattleState, targetTier?: number): string | null {
  if (state.phase !== "player") return "战斗已经结束"
  const tankPresent = hasTankAlive(state.cards)
  const maxTier = tankPresent ? 4 : 2
  const nextTier = targetTier ?? state.defenseTier + 1
  if (nextTier <= state.defenseTier) return "本回合防御档位不可降档"
  if (nextTier > maxTier) {
    return tankPresent
      ? "防御支援已达最高 Lv4（−90%）"
      : "队伍无坦克在场，防御支援最高只能升至 Lv2（−40%）"
  }
  // EZ+NF：全队每场首次手动防御免费升 1 档
  const freeStep = teamHasSynergy(state.cards, "ez-nf") && !state.modRuntime?.teamBattleOnce.includes("ez-nf:guard") ? 1 : 0
  const cost = Math.max(0, nextTier - state.defenseTier - freeStep)
  if (state.ap < cost) return `AP 不足（需要 ${cost} AP）`

  beginAction(state)
  state.hasActedThisTurn = true
  state.ap -= cost
  state.apSpentTotal += cost
  if (freeStep) takeTeamBattleOnce(state, "ez-nf:guard")
  state.defenseTier = nextTier
  syncDefenseSupportSlot(state)

  const redPct = Math.round(defenseReductionOf(nextTier, tankPresent) * 100)
  emit(state, { type: "guard", tier: nextTier, reductionPct: redPct })
  log(state, `🛡️ 追加侧面支援【防御 Lv${nextTier}】！本回合承受伤害 −${redPct}%`)
  return null
}

/**
 * 战中替补席换人（§7.3）：
 * - 若被替换卡处于 DOWN 状态，可随时换上替补救援
 * - 否则须在本回合尚未出牌且换人冷却为 0 时更换
 */
export function swapBattleCard(
  state: BattleState,
  activeSlotIndex: number,
  benchUid: number,
): string | null {
  if (state.phase !== "player") return "战斗已结束"
  const outCard = state.cards[activeSlotIndex]
  const benchIndex = state.bench.findIndex((b) => b.uid === benchUid)
  if (!outCard || benchIndex < 0) return "找不到对应替补卡牌"
  const inCard = state.bench[benchIndex]!
  if (inCard.down) return "该替补卡已处于 DOWN 状态"
  if (state.swapCooldown > 0) return `换人冷却中（还需 ${state.swapCooldown} 回合）`
  if (state.hasActedThisTurn && !outCard.down) {
    return "本回合已开始行动，仅允许替换处于 DOWN 状态的卡片"
  }

  beginAction(state)
  // 替补席上的卡只保留基础面板；换上场时重新套用小词条（§8.1 第 6 条）
  const incoming: BattleCard = inCard.baseStats ? { ...inCard, stats: withChipStats(inCard.baseStats, inCard.modFx) } : inCard
  // 顶替 DOWN 卡可立即行动；HD+EZ 的卡换上场后本回合仍可行动 1 次，其余常规换人本回合待机
  incoming.acted = outCard.down || hasSynergy(incoming, "hd-ez") ? false : true
  if (incoming.trait === "mindblock_retry" || incoming.trait === "skip_song_fast") {
    incoming.traitFirstActionPending = true
  }
  if (incoming.trait === "skin_hopper") {
    incoming.traitNextActionDmg = 0.06
  }
  state.cards[activeSlotIndex] = incoming
  state.bench[benchIndex] = benchedCard(outCard)
  state.swapCooldown = 1

  // 战斗中换人：队伍血量保留绝对值，血量差距不重算；超过新上限的部分截断
  state.teamHpMax = calcTeamHpMax(state.cards, state.bench)
  state.teamHp = Math.max(1, Math.min(state.teamHpMax, state.teamHp))
  syncDefenseSupportSlot(state)

  log(
    state,
    `🔄 部队换人：【${outCard.name}】退入替补席 → 【${inCard.name}】登场！`,
  )
  return null
}
