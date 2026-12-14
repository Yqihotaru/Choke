import { CONSTELLATION_BONUS, RARITY_BASE, heroConstellationFactor } from "../config"
import { ARCHETYPE_COEF, skillDefFromCardSkill, type SkillDef } from "../skills"
import { statWeightsFor, type SubJob } from "../sub-jobs"
import type { CardFaceData, Element, Job, Rarity } from "../types"
import { buildModEffects, type ChipSnapshot, type ModEffects, type SubStat } from "../mod-chips/rules"
import { isTraitId, traitPowerBonus, type TraitId } from "../traits"
import type { EnemyAi, StarCondition, WeaknessWindow } from "./content"
import { BENCH_HP_WEIGHT, FIELD_WEIGHT } from "./config"
import { evaluateSkillKit, type SkillKitEvaluation } from "./skill-score"

export const MAX_SUPPORT_SLOTS = 7

export type CardTrigger = "boost" | "critical_art" | "double_cast"

export interface BattleStats {
  /** 该卡对队伍总血条的 HP 贡献值 */
  hpContribution: number
  atk: number
  def: number
  int: number
  hit: number
  crit: number
  /** 异常状态抗性（比例，0.07 = 7%）；预留给新机制，目前恒为 0，尚未接入结算 */
  statusResist: number
  /** HP 增加率（比例，0.36 = 36%）；预留给新机制，目前恒为 0，尚未接入结算 */
  hpBonus: number
  /** 增伤率（比例，0.37 = 37%）；预留给新机制，目前恒为 0，尚未接入结算 */
  damageBonus: number
}

export const STATUS_IDS = [
  "freeze",
  "shock",
  "burn",
  "poison",
  "fear",
  "charm",
  "bleed",
  "confuse",
  "curse",
  "silence",
  "armor_break",
  "stun",
  "sleep",
  "heal_block",
  "weaken",
  "slow",
  "support_ban",
  "thorns",
  "vigilant",
  "vulnerable",
  "enrage",
  "buff_atk",
  "buff_def",
  "buff_int",
] as const
export type StatusId = (typeof STATUS_IDS)[number]

export interface StatusEffect {
  id: StatusId | string
  name: string
  stat?: "atk" | "int" | "def"
  amount: number
  turns: number
  stacks?: number
  isDebuff?: boolean
}

export interface BattleCard {
  uid: number
  cardId: string
  name: string
  job: Job
  rarity: Rarity
  level: number
  constellation: number
  art?: string
  face: CardFaceData
  stats: BattleStats
  skills: SkillDef[]
  /** 本回合是否已行动（回合结束自动恢复，无跨回合 CD） */
  acted: boolean
  /** 被敌方 Down 技能击倒状态 */
  down: boolean
  /** 被击倒后自然苏醒剩余回合数（无替补时 3 回合自动清醒） */
  downTurns: number
  /** 已用过的单次技能 ID */
  usedOnce: string[]
  /** 上一回合使用过的技能 ID（用于判定疲惫 +1 AP） */
  lastTurnSkills: string[]
  /** 本回合使用过的技能 ID（回合切换时转入 lastTurnSkills） */
  thisTurnSkills: string[]
  /** 远征累积型技能已使用次数（每次 +1 AP） */
  accumulatedUses: Record<string, number>
  /** 单卡附着状态（荆棘 / 沉默 / 眩晕 / 混乱 / 魅惑 / 迟缓） */
  statuses: StatusEffect[]
  /** 本回合是否开启嘲讽 */
  taunt: boolean
  /** 本回合初掷出的特殊触发（Boost 1.5× / 必杀 3.0× / 连击 ×2） */
  trigger: CardTrigger | null
  /** 装备的 MOD 芯片效果；没有装备时不存在，战斗行为与未装备时完全一致 */
  modFx?: ModEffects
  /** 卡的原生特质 id；旧卡或无特质时不存在。效果由引擎按 id 分发（尚未接入的特质目前无效果） */
  trait?: TraitId
  /** 未装备芯片时的基础面板：替补席与换下场时用它，小词条不生效（§8.1 第 6 条） */
  baseStats?: BattleCard["stats"]
  /** HR+DT：下回合必定 Boost */
  forcedBoost?: boolean
  /** DT+SD：本回合本卡首次攻击是否已结算 */
  modFirstUsed?: boolean
  /** 特质运行状态（仅当存在对应特质时按需写入） */
  traitFirstActionPending?: boolean
  traitMindblockCheck?: boolean
  traitNextTurnDmg?: number
  traitNextActionDmg?: number
  traitSkipSongUses?: number
  traitPreemptiveThisTurn?: boolean
  traitPendingComboUsed?: boolean
}

/** 芯片效果的全队运行状态（只在有芯片的战斗里存在） */
export interface ModRuntime {
  /** 本回合已由全队结算过的 MOD 效果 */
  teamTurnOnce: string[]
  /** 本场已由全队结算过的 MOD 效果 */
  teamBattleOnce: string[]
  /** 上一回合是否触发过空转 AP 奖励（DT+SD 用） */
  idleLastTurn: boolean
  /** HD+EZ：下回合全队初始 Combo（不叠加） */
  pendingCombo: number
  /** EZ 单件：上一回合手动防御留下的小幅减伤余韵 */
  ezCarry: number
}

/** 敌方行动模板（对应战斗机制 v0.1 §12 的 8 类模板） */
export const INTENT_KINDS = [
  "attack",
  "magic",
  "buff",
  "debuff",
  "heal",
  "heavy_phys",
  "heavy_magic",
  "add_support",
  "break_support",
] as const
export type IntentKind = (typeof INTENT_KINDS)[number]

export interface EnemyIntent {
  id: string
  kind: IntentKind
  label: string
  element: Element
  power: number
  hits: number
  desc: string
  /** 是否附带 Down 威胁 */
  causesDown?: boolean
  /** 标红「难以打断」：被盲抽到的权重 0.4，打断成功率 ×0.4 */
  hardToInterrupt?: boolean
  /** 拆支援招式（break_support）的拆除强度，默认 1 */
  breakTier?: number
  /** 回血招式（heal）回复敌方最大生命的比例（0–0.5） */
  healPct?: number
  /** 召唤支援招式（add_support）引用的敌方支援 id */
  supportId?: string
  /** 是否已被打断取消 */
  interrupted?: boolean
  /** 是否为蓄力满槽释放的大招 */
  isChargedUltimate?: boolean
  /** 附加的负面状态 ID */
  statusId?: StatusId
}

/** 侧面支援栏单位（敌方在左侧 7 格，我方在右侧 7 格） */
export const SUPPORT_KINDS = ["attack", "defense", "armor", "aura", "thorns", "charge", "shell"] as const

export interface SideSupportUnit {
  id: string
  name: string
  kind: (typeof SUPPORT_KINDS)[number]
  element: Element
  job?: Job
  atk?: number
  power?: number
  hits?: number
  /** 攻击型支援每段命中给 Combo 加几层（默认 0） */
  combo?: number
  /** 攻击型支援发动率（默认 0.60） */
  procRate?: number
  /** 防御/装甲档位 1~4 */
  defenseTier?: number
  stat?: "atk" | "int" | "def"
  amount?: number
  stacks?: number
  maxStacks?: number
  /** 硬壳支援：单段伤害低于此值只算 100；不能被拆除，也不受禁援影响 */
  threshold?: number
  /** 支援强度 1~3（默认 1）：拆除来源的 breakTier ≥ 强度才拆得动 */
  tier?: number
  /** 剩余持续回合数：从生成回合的下一回合起算，每个敌方回合结束 -1，归零即褪除（防御为 1） */
  turns?: number
  /** 永久标签（敌方特质：硬壳、荆棘、常驻装甲、蓄力）：不参与回合倒计时 */
  permanent?: boolean
  /** 被【支援排除】封印的剩余回合数 */
  bannedTurns?: number
  /** 本回合刚触发过动画高亮 */
  triggered?: boolean
  roleText: string
}

export const ENEMY_TIERS = ["normal", "elite", "boss"] as const
export type EnemyTier = (typeof ENEMY_TIERS)[number]

/** 敌人特性：引擎据此套用规则（如灵体受物理 +20%），不再按敌人 id 判断 */
export const ENEMY_TRAITS = ["spirit"] as const
export type EnemyTrait = (typeof ENEMY_TRAITS)[number]

export interface Enemy {
  id: string
  name: string
  title: string
  tier: EnemyTier
  element: Element
  weaknesses: Element[]
  /** 隐藏弱点：一直生效；打中后进入 BattleState.hiddenFound，界面才显示 */
  hiddenWeaknesses: Element[]
  /** 窗口弱点规则；放在状态里，重放不依赖外部内容 */
  weaknessWindows: WeaknessWindow[]
  /** 本回合露出的窗口弱点；回合开始时算一次，整回合固定 */
  exposed: Element[]
  /** 弱点护盾当前格数 / 最大格数（0 表示无盾或已破盾） */
  shield?: number
  shieldMax?: number
  traits: EnemyTrait[]
  hp: number
  hpMax: number
  atk: number
  int: number
  def: number
  /** 被打断蓄力后是否进入狂暴（而非脆弱） */
  enrageOnInterrupt?: boolean
  /** 招式表 + 行为脚本；放在状态里，战斗自带全部规则，重放不依赖外部内容 */
  ai: EnemyAi
  /** 动态召唤招式引用的支援模板 */
  supportCatalog?: Record<string, SideSupportUnit>
  intents: EnemyIntent[]
  statuses: StatusEffect[]
  /** 硬控状态：sleep / stun（受到任何命中立即打醒解除！） */
  hardControl: "sleep" | "stun" | null
  /** 本场已被硬控次数（精英/BOSS 上限 2 次） */
  hardControlCount: number
  buff: number
}

export type BattlePhase = "player" | "won" | "lost"

export interface StarResult {
  condition: StarCondition
  met: boolean
}

export interface BattleStarRating {
  stars: StarResult[]
  count: number
}

/** 结构化战斗事件，前端时间轴序列器用它驱动战斗演出与音效 */
export type BattleEvent =
  | {
      type: "cutin"
      actor: "card" | "support" | "preemptive" | "enemy"
      cardIndex?: number
      supportId?: string
      title: string
      subtitle: string
      element: Element
      trigger?: CardTrigger | null
    }
  | {
      type: "damage"
      target: "enemy" | "party"
      amount: number
      cardIndex?: number
      element: Element
      crit?: boolean
      isWeak?: boolean
      blocked?: boolean
      combo?: number
      source?: string
      /** 这一击结算后队伍总血量的快照，用于让血条跟着演出逐段下降 */
      hpAfter?: number
      /** 这一击结算后敌方血量的快照 */
      enemyHpAfter?: number
    }
  | {
      type: "heal"
      amount: number
      source?: string
      hpAfter?: number
    }
  | {
      type: "miss"
      cardIndex?: number
      actorName: string
    }
  | {
      type: "down"
      cardIndex: number
      cardName: string
    }
  | {
      type: "revive"
      cardIndex: number
      cardName: string
    }
  | {
      type: "guard"
      tier: number
      reductionPct: number
    }
  | {
      type: "interrupt_roll"
      targetIntentIndex: number
      intentLabel: string
      success: boolean
      reason?: string
    }
  | {
      type: "wake_up"
      enemyName: string
    }
  | {
      type: "laser"
      targetSlots: number[]
      guardedSlot?: number
    }
  | {
      type: "ap"
      value: number
    }
  | {
      type: "turn"
      owner: "player" | "enemy"
      round: number
    }
  | {
      type: "weakness_found"
      element: Element
    }
  | {
      type: "shield_break"
      vulnerableTurns: number
    }
  | {
      type: "won" | "lost"
    }

/** 两条独立随机流：我方行动（命中、暴击、触发、支援…）和敌方行动（选目标、击倒判定…） */
export type RngStream = "player" | "enemy"

export interface BattleState {
  /** content/encounters/ 里的遭遇 id */
  encounterId: string
  /** 这场遭遇的三星条件 */
  starConditions: StarCondition[]
  /** 这场战斗的种子；同样的种子 + 同样的操作 = 同样的结果 */
  seed: string
  /** 各随机流的当前状态（uint32） */
  rng: Record<RngStream, number>
  /** 战斗内动态生成对象（召唤物等）的自增 id */
  idSeq: number
  turn: number
  phase: BattlePhase
  ap: number
  apMax: number
  combo: number
  maxCombo: number
  apSpentTotal: number
  downCount: number
  /** 本回合主动防御档位 0–4 */
  defenseTier: number
  /** 本回合是否已尝试过打断（每回合限 1 次） */
  interruptUsedThisTurn: boolean
  /** 本回合是否已在本回合行动过（一旦行动过，本回合不可再主动换人） */
  hasActedThisTurn: boolean
  /** 换人冷却回合数 */
  swapCooldown: number
  /** 芯片的全队运行状态；没有装备芯片的战斗不创建，快照与以前完全一致 */
  modRuntime?: ModRuntime
  /** 银 S 收藏家等特质留给下回合的全队初始 Combo */
  traitPendingCombo?: number
  /** 队伍总血条（= 场上主队卡片 HP 贡献之和） */
  teamHp: number
  teamHpMax: number
  /** 本场已经靠治疗回过的 HP 总量（治疗技能、生生不息、吸血都算） */
  healed: number
  /** 治疗软上限（HP）：回过这么多血后，之后每次治疗效率减半；null = 不衰减（永动机 BOSS） */
  healSoftCap: number | null
  /** 我方队伍级状态（冻结/触电/燃烧/中毒/流血/恐惧/诅咒/破防/治疗阻断/衰弱） */
  teamStatuses: StatusEffect[]
  /** 场上 7 张主队卡 */
  cards: BattleCard[]
  /** 替补席备战卡 */
  bench: BattleCard[]
  /** 左侧：敌方侧面支援栏（上限 7 格） */
  enemySupports: SideSupportUnit[]
  /** 右侧：我方侧面支援栏（上限 7 格，含防御占 1 格） */
  playerSupports: SideSupportUnit[]
  enemy: Enemy
  /** 本场已被打中而揭开的隐藏弱点；服务端复算后据此写入图鉴 */
  hiddenFound: Element[]
  log: string[]
  selectedCard: number | null
  events: BattleEvent[]
  actionSeq: number
}

/** 等级成长倍率：1~40 级每级 +0.06，40~60 级每级 +0.08，60~80 级每级 +0.12（80 级 = 7.34） */
export function levelFactorFor(level: number): number {
  const lv = Math.max(level, 1)
  const seg1 = Math.min(lv - 1, 39)
  const seg2 = Math.min(Math.max(lv - 40, 0), 20)
  const seg3 = Math.max(lv - 60, 0)
  return 1 + 0.06 * seg1 + 0.08 * seg2 + 0.12 * seg3
}

/** 卡面基础强度（BP 的来源）；四维属性和战力都由它推出 */
export function basePower(face: CardFaceData): number {
  const roll = (face.rollBp ?? 1000) / 1000
  const levelFactor = levelFactorFor(face.level)
  const starFactor = face.isHero
    ? heroConstellationFactor(face.rarity, face.constellation)
    : 1 + CONSTELLATION_BONUS[face.rarity] * face.constellation
  return RARITY_BASE[face.rarity] * levelFactor * starFactor * roll
}

/** 各职业在 BP 汇总时的四维有效权重（总和为 1.00） */
export const JOB_BP_WEIGHTS: Record<Job, { hp: number; atk: number; def: number; int: number }> = {
  warrior: { hp: 0.25, atk: 0.45, def: 0.2, int: 0.1 },
  mage: { hp: 0.2, atk: 0.1, def: 0.2, int: 0.5 },
  tank: { hp: 0.45, atk: 0.05, def: 0.4, int: 0.1 },
  support: { hp: 0.3, atk: 0.05, def: 0.25, int: 0.4 },
}

const BASE_CRIT_HIT_EXPECTATION = 0.95 * (1 + 0.05 * 0.5)

function jobBpDivisor(job: Job, subJob?: SubJob | string | null): number {
  const sw = statWeightsFor(job, subJob)
  const bw = JOB_BP_WEIGHTS[job]
  return ARCHETYPE_COEF[job] * (sw.hp * bw.hp + sw.atk * bw.atk + sw.def * bw.def + sw.int * bw.int)
}

function resolveFaceSubs(face: CardFaceData): Partial<Record<SubStat, number>> {
  if (face.chipSubs) return face.chipSubs
  if (face.chipPower && face.chipPower > 0) {
    return { atk: face.chipPower, int: face.chipPower, def: face.chipPower, hp: face.chipPower }
  }
  return {}
}

/** 按小词条汇总对象更新四维与暴击率（前后端展示与战斗共用） */
export function applyChipSubsToStats(base: BattleStats, subs: Partial<Record<SubStat, number>>): BattleStats {
  const stats = { ...base }
  stats.atk = Math.round(stats.atk * (1 + (subs.atk ?? 0)))
  stats.int = Math.round(stats.int * (1 + (subs.int ?? 0)))
  stats.def = Math.round(stats.def * (1 + (subs.def ?? 0)))
  stats.hpContribution = Math.round(stats.hpContribution * (1 + (subs.hp ?? 0)))
  stats.crit = Number((stats.crit + (subs.crit ?? 0) * 100).toFixed(2))
  return stats
}

export interface BattlePowerBreakdown {
  /** 有效面板分（稀有度、等级、命座、个体、职业权重、共鸣ATK/DEF、芯片四维） */
  effectiveStat: number
  /** 暴击命中与附加词条综合期望系数 */
  utilityFactor: number
  /** 暴击与命中期望子项（归一化，白板 = 1.00） */
  critHitFactor: number
  /** 穿透、回合维护、打断期望子项（白板 = 1.00） */
  extraUtilityFactor: number
  /** 技能组自动评估结果 */
  skillKit: SkillKitEvaluation
  /** 特质加成系数 */
  traitFactor: number
  /** 最终单卡战力（BP） */
  total: number
  /** 终值四维、命中与暴击 */
  finalStats: BattleStats
  /** 暴击伤害倍率（如 1.50） */
  critDmg: number
  subs: Partial<Record<SubStat, number>>
}

/**
 * 拆解并计算单张卡的战力（BP）：
 * 先由稀有度/等级/命座/个体/共鸣/芯片推出最终战斗属性，再按职业有效权重汇总，
 * 乘上暴击命中期望、功能词条期望、技能组自动评估与特质系数。
 */
export function battlePowerBreakdown(face: CardFaceData): BattlePowerBreakdown {
  const job: Job = face.job ?? "warrior"
  const skills = (face.skills ?? []).map((skill) => skillDefFromCardSkill(skill))
  const baseStats = statsFor({ ...face, job }, skills)
  const subs = resolveFaceSubs(face)
  const finalStats = applyChipSubsToStats(baseStats, subs)

  const w = JOB_BP_WEIGHTS[job]
  const weightedSum =
    finalStats.hpContribution * w.hp +
    finalStats.atk * w.atk +
    finalStats.def * w.def +
    finalStats.int * w.int
  const effectiveStat = weightedSum / jobBpDivisor(job, face.subJob)

  const mods = face.mods ?? []
  const critDmg = 1.5 + (mods.includes("HR") ? 0.15 : 0) + (subs.critDmg ?? 0)
  const critHitRaw = (finalStats.hit / 100) * (1 + (finalStats.crit / 100) * (critDmg - 1))
  const critHitNorm = critHitRaw / BASE_CRIT_HIT_EXPECTATION
  const critScale = job === "tank" || job === "support" ? 0.35 : 1.0
  const critHitFactor = 1 + critScale * (critHitNorm - 1)

  const upkeepBonus = (mods.includes("HD") ? 0.05 : 0) + (subs.upkeep ?? 0)
  const extraUtilityFactor =
    1 + (subs.pen ?? 0) * 0.5 + upkeepBonus * 0.6 + (subs.interrupt ?? 0) * 0.4
  const utilityFactor = critHitFactor * extraUtilityFactor

  const skillKit = evaluateSkillKit(job, skills, finalStats)
  const traitFactor = 1 + traitPowerBonus(face.trait)
  const total = Math.round(effectiveStat * utilityFactor * skillKit.score * traitFactor)

  return {
    effectiveStat,
    utilityFactor,
    critHitFactor,
    extraUtilityFactor,
    skillKit,
    traitFactor,
    total,
    finalStats,
    critDmg,
    subs,
  }
}

/**
 * 单张卡的战力（BP）：由最终生效的职业有效四维、暴击命中与词条期望、技能组评估与特质共同决定。
 * 只看这一张卡自己的数值，不随队友是否 DOWN 而变。
 */
export function battlePowerOf(face: CardFaceData): number {
  return battlePowerBreakdown(face).total
}

export function statsFor(face: CardFaceData, skills: SkillDef[]): BattleStats {
  const base = basePower(face)
  const scaled = base * ARCHETYPE_COEF[face.job]
  const w = statWeightsFor(face.job, face.subJob)
  const resAtk = (face.resonance?.ATK ?? 0) / 10000
  const resDef = (face.resonance?.DEF ?? 0) / 10000
  const resSpd = (face.resonance?.SPD ?? 0) / 10000
  const resCrit = (face.resonance?.CRIT ?? 0) / 10000
  return {
    hpContribution: Math.round(scaled * w.hp),
    atk: Math.round(scaled * w.atk * (1 + resAtk)),
    def: Math.round(scaled * w.def * (1 + resDef)),
    int: Math.round(scaled * w.int),
    hit: Number((95 + (skills.some((skill) => skill.passive && skill.swift) ? 5 : 0) + resSpd * 100).toFixed(2)),
    crit: Number((5 + resCrit * 100).toFixed(2)),
    statusResist: 0,
    hpBonus: 0,
    damageBonus: 0,
  }
}

/** 小词条只作微调：面板类乘在属性上，暴击率按百分数（5 = 5%）加 */
export function withChipStats(base: BattleCard["stats"], modFx: ModEffects | undefined): BattleCard["stats"] {
  if (!modFx) return { ...base }
  return applyChipSubsToStats(base, modFx.subs)
}

/** 替补席上的卡只保留基础面板：小词条和联合效果都不生效 */
export function benchedCard(card: BattleCard): BattleCard {
  if (!card.baseStats) return card
  return { ...card, stats: { ...card.baseStats } }
}

export function createBattleCard(
  face: CardFaceData,
  uid: number,
  cardId: string,
  chips: readonly ChipSnapshot[] = [],
): BattleCard {
  // 战斗技能直接来自卡面自己的 skills 字段（名字、属性、AP、被动与否完全一致）。
  // 不做任何兜底补技能：卡面上没印的技能，战斗里就不存在。
  const skills: SkillDef[] = face.skills.map((skill) => skillDefFromCardSkill(skill))
  const initialStatuses: StatusEffect[] = []
  for (const skill of skills) {
    if (skill.passive && skill.openingStatus) initialStatuses.push({ ...skill.openingStatus })
  }
  const modFx = buildModEffects(chips) ?? undefined
  const base = statsFor(face, skills)
  return {
    uid,
    cardId,
    name: face.name,
    job: face.job,
    rarity: face.rarity,
    level: face.level,
    constellation: face.constellation,
    art: face.art,
    face,
    stats: withChipStats(base, modFx),
    ...(modFx ? { baseStats: { ...base } } : {}),
    skills,
    acted: false,
    down: false,
    downTurns: 0,
    usedOnce: [],
    lastTurnSkills: [],
    thisTurnSkills: [],
    accumulatedUses: {},
    statuses: initialStatuses,
    taunt: false,
    trigger: null,
    ...(modFx ? { modFx } : {}),
    ...(isTraitId(face.trait) ? { trait: face.trait } : {}),
  }
}

export function calcTeamHpMax(cards: BattleCard[], bench: BattleCard[] = []): number {
  const field = cards.reduce((sum, card) => sum + card.stats.hpContribution, 0)
  const reserve = bench.reduce((sum, card) => sum + card.stats.hpContribution, 0)
  return Math.max(1, Math.round(field * FIELD_WEIGHT + reserve * BENCH_HP_WEIGHT))
}
