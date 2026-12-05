import type { Element, Job, Rarity } from "../types"

export type SkillKind =
  | "damage"
  | "heal"
  | "guard"
  | "taunt"
  | "buff"
  | "debuff"
  | "control"
  | "interrupt"
  | "ap"
  | "summon"
  | "passive"

/**
 * 技能费用标签（卡牌数值与战斗机制 v0.1 §6.5）。
 * 疲惫是所有主动技能的通用机制（这张卡上回合用过该技能，本回合 +1 AP，不叠层），不再是标签：
 * - normal: 常态固定费用
 * - accumulate: 远征累积（每用 1 次，本场/远征永久 +1 AP）
 * - once: 单次（整场战斗限用 1 次）
 */
export type SkillCostTag = "normal" | "accumulate" | "once"

export type ExecuteCondition = "vulnerable" | "lowHp"

export interface SupportSpawnDef {
  kind: "attack" | "armor" | "aura" | "thorns"
  name: string
  element: Element
  power?: number
  hits?: number
  /** 每段命中给 Combo 加几层（默认 0） */
  combo?: number
  procRate?: number
  armorTier?: number
  stat?: "atk" | "int" | "def"
  amount?: number
  /** 支援强度 1~3（默认 1） */
  tier?: number
  /** 持续回合数：从生成回合的下一回合起算，敌方回合结束 -1，归零褪除 */
  turns: number
  roleText: string
}

export interface SelfStatusDef {
  id: string
  name: string
  amount: number
  turns: number
}

/** 被动效果：只有卡上带着这个技能才生效，卡被 Down 则失效 */
export type NumericEffectKey =
  | "regenPct"
  | "controlBonus"
  | "supportProcBonus"
  | "apRegenBonus"
  | "healBonus"
  | "triggerBonus"
  | "supportShield"
  | "teamDamageReduce"

export interface SkillEffect {
  name: string
  description: string
}

export interface SkillDef {
  id: string
  name: string
  /** 技能所属大职业（技能池按它划分） */
  job: Job
  element: Element
  ap: number
  kind: SkillKind
  costTag?: SkillCostTag
  power?: number
  hits?: number
  /** 伤害吃哪个面板：不写则按职业默认（战士、坦克吃 ATK；法师、辅助看属性，物理吃 ATK 其余吃 INT）。只管"用谁的攻击力"，敌人那边的减伤仍按属性算 */
  scaleStat?: "atk" | "int"
  /** 专职削盾格数：不写时弱点命中默认削 1 格；写 2/3 可做破盾流派技能 */
  shieldBreak?: number
  /** 无视弱点强行削盾（破盾流派专用） */
  shieldBreakAny?: boolean
  /** 治疗量：占队伍最大生命的比例（不随卡牌等级变）；只用于 heal 技能 */
  healPct?: number
  target?: "enemy" | "self" | "ally" | "team"
  stat?: "atk" | "int" | "def"
  amount?: number
  turns?: number
  once?: boolean
  passive?: boolean
  /** 附加异常状态 ID（对应 §11.1 状态表） */
  statusId?:
    | "freeze"
    | "shock"
    | "burn"
    | "poison"
    | "fear"
    | "charm"
    | "bleed"
    | "confuse"
    | "curse"
    | "silence"
    | "armor_break"
    | "stun"
    | "sleep"
    | "heal_block"
    | "weaken"
    | "slow"
    | "support_ban"
    | "thorns"
  /** 状态附带几率（0–1，基础值，会再乘敌人档位修正）；伤害/减益技能带状态时必写，硬控另有判定 */
  statusChance?: number
  selfHpCostPct?: number
  /** 穿甲：无视目标部分 DEF/减伤比例 */
  piercePct?: number
  /** 斩杀加成：满足 executeWhen 任一条件时额外倍率 */
  executeBonus?: number
  /** 斩杀触发条件（满足任一即触发）：vulnerable = 目标脆弱；lowHp = 目标当前血量低于 40% */
  executeWhen?: ExecuteCondition[]
  /** 清除敌方侧面支援数量 */
  clearEnemySupports?: number
  /** 拆除强度 1~3：只拆得动强度不超过它的敌方支援；写了 clearEnemySupports 必须写 */
  breakTier?: number
  supportDef?: SupportSpawnDef
  /** Named effects rendered separately from the skill description. */
  effects?: SkillEffect[]
  /** 手写文案（覆盖）；留空则由 describeSkill 按字段自动生成 */
  desc?: string
  /** 最低发放稀有度，默认 C；发牌只在 [minRarity, maxRarity] 范围内的稀有度里抽到它 */
  minRarity?: Rarity
  /** 最高发放稀有度，默认 Prismatic（不设上限） */
  maxRarity?: Rarity

  /* ---- 被动效果声明 ---- */
  /** 开局给自己上的状态 */
  openingStatus?: SelfStatusDef
  /** 自身 DEF 倍率 */
  defMul?: number
  /** 队伍血量低于 30% 时自身 ATK/INT 倍率 */
  lowHpMul?: number
  /** 造成伤害的吸血比例 */
  lifesteal?: number
  /** 队伍低血时法术暴击率加成（百分点） */
  spellCrit?: number
  /** 迅捷：命中 +5，可抢攻 */
  swift?: boolean
  /** 抢攻率相对标准值的倍率（不写 = 1）；下位技能用它削弱迅捷 */
  swiftRate?: number
  /** 对脆弱目标暴击率加成（百分点） */
  critVsVulnerable?: number
  /** 每回合队伍回复最大生命比例 */
  regenPct?: number
  /** 硬控成功率加成 */
  controlBonus?: number
  /** 攻击型支援发动率加成 */
  supportProcBonus?: number
  /** 每回合 AP 恢复加成 */
  apRegenBonus?: number
  /** 治疗量加成 */
  healBonus?: number
  /** Boost / 必杀 / 连击概率加成 */
  triggerBonus?: number
  /** 敌方拆我方支援时，每个目标免拆概率 */
  supportShield?: number
  /** 全队受到的伤害额外减免比例（多张叠加，合计封顶 10%） */
  teamDamageReduce?: number

  /* ---- 主动技能效果字段 ---- */
  /** 异常计数增伤：目标每有 1 种负面状态，伤害 +此比例（最多计 3 种） */
  debuffScale?: number
  /** 节拍阈值：施放时 Combo 达到这个数，才触发下面的 combo 强化项 */
  comboThreshold?: number
  /** 达到阈值时伤害加成（只用于伤害技能） */
  comboDamageBonus?: number
  /** 达到阈值时额外为 N 张未行动队友点亮 BOOST（只用于 buff 技能） */
  comboBoostAllies?: number
  /** 第 N 回合起才能用 */
  unlockTurn?: number
  /** 净化全队负面状态 */
  cleanse?: boolean
  /** 为 N 张未行动队友点亮 BOOST */
  boostAllies?: number
  /** 救醒倒下的队友："all" 或指定张数 */
  revive?: "all" | number
  /** 对自己施加的状态 */
  selfStatus?: SelfStatusDef
}
