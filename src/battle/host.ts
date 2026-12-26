import type { ButtonHTMLAttributes, ReactNode } from "react"
import { canUseSkillReason } from "@choke/shared/battle/engine"
import type { BattleState } from "@choke/shared/battle/types"
import type { BattleResultProps, ExpeditionActions } from "./result/BattleResult"

/**
 * 战斗舞台被别的流程（比如远征）嵌进去时，由宿主接管的几件事。
 * 舞台本身不知道宿主是谁：不传就是原来的独立战斗页（回桌面、再来一场）。
 */
export interface BattleHostHooks {
  /** 左上角"桌面"按钮的文字和点击行为 */
  exitLabel: string
  onExit: () => void
  /** 顶栏的"重开"按钮；远征里战斗存档在服务端，不能重开。缺省显示 */
  canRestart?: boolean
  /** 战斗中持续同步状态（远征里上传失败时显示在舞台顶部的横幅）；不传不显示 */
  syncNote?: ReactNode
}

/** 结算层要的数据。分出胜负后宿主才算、才传，战斗进行中一直不传 */
export interface BattleOutcome extends Pick<BattleResultProps, "tally" | "skin" | "reward" | "sync" | "busy" | "error"> {
  /** 不传是独立战斗页：再来一场 / 返回 */
  actions?: ExpeditionActions
}

export interface BattleExit {
  href: string
  label: string
}

export const DESK_BATTLE_EXIT: BattleExit = { href: "/home", label: "桌面" }

/**
 * 哪些远征地图按教学战斗处理：序章全程打开顶部战术提示，
 * 并关闭自动结束回合，逼玩家自己点一次「结束回合」。
 */
export function expeditionIsTutorial(mapId: string): boolean {
  return mapId === "story-prologue"
}

/** 教学战里要描边的控件：结束回合、防御、更换人员、有弱点属性的技能、倒下的卡位 */
export type TutorialFocus = "end-turn" | "defend" | "swap" | "weak-skill" | "down-slot"

/** 教学战提示：一条短句（14 字以内）+ 要描边的控件 */
export interface TutorialBattleHint {
  text: string
  focus: readonly TutorialFocus[]
}

/**
 * 教学战实时提示，随战局自动切换。短句只放在战斗显示层这里，不写进 script.json。
 * 触发条件和原来的长句提示一一对应，只是改成短句 + 描边。
 */
export function tutorialBattleHint(battle: BattleState): TutorialBattleHint | null {
  if (battle.phase !== "player") return null
  if (battle.ap === 0) {
    return { text: "AP 用完了，点结束回合", focus: ["end-turn"] }
  }
  const downSlot = battle.cards.findIndex((card) => card.down)
  const benchReady = battle.bench.some((card) => !card.down)
  if (downSlot >= 0 && benchReady) {
    // 倒下的卡位要先打开「更换人员」才能点，所以一起描边
    return { text: "有人倒下，换替补上场", focus: ["swap", "down-slot"] }
  }
  const hpRatio = battle.teamHp / Math.max(1, battle.teamHpMax)
  if (hpRatio < 0.35) {
    return { text: "血量很低，先治疗或防御", focus: ["defend"] }
  }
  const hasIncomingAttack = battle.enemy.intents.some(
    (intent) =>
      intent.kind === "attack" ||
      intent.kind === "magic" ||
      intent.kind === "heavy_phys" ||
      intent.kind === "heavy_magic",
  )
  if (hasIncomingAttack && battle.defenseTier === 0 && battle.turn >= 1 && battle.combo >= 1) {
    return { text: "红色意图是攻击，点防御", focus: ["defend"] }
  }
  if ((battle.enemy.shield ?? 0) > 0 && battle.hiddenFound.length === 0) {
    return { text: "用弱点属性技能削盾", focus: ["weak-skill"] }
  }
  if (battle.combo === 0) {
    return { text: "先点卡牌上的技能出招", focus: [] }
  }
  return { text: "打弱点破盾，留 1AP 防御", focus: ["weak-skill"] }
}

/**
 * 这张卡的第 skillIndex 个技能该不该描边：打得出去、不是被动、属性是敌人的弱点。
 * 只看公开弱点和本回合露出的弱点（和技能悬浮里的倍率预测一致），不泄露没揭开的隐藏弱点。
 */
export function isWeakSkillGlow(battle: BattleState, cardIndex: number, skillIndex: number): boolean {
  const card = battle.cards[cardIndex]
  const skill = card?.skills[skillIndex]
  if (!card || !skill || card.down || card.acted || skill.passive) return false
  const weak = [...battle.enemy.weaknesses, ...battle.enemy.exposed]
  return weak.includes(skill.element) && !canUseSkillReason(battle, cardIndex, skill.id)
}

/** 给某张卡的技能按钮加描边标记；不描边时原样返回。 */
export function withSkillGlow(
  battle: BattleState,
  cardIndex: number,
  actions: readonly ButtonHTMLAttributes<HTMLButtonElement>[] | undefined,
  on: boolean,
): readonly ButtonHTMLAttributes<HTMLButtonElement>[] | undefined {
  if (!on || !actions) return actions
  return actions.map((action, i) =>
    isWeakSkillGlow(battle, cardIndex, i) ? Object.assign({}, action, { "data-tutor-glow": "true" }) : action,
  )
}
