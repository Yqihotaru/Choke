import { hashSeed, nextRandom } from "./rng"
import { RARITIES, type CardSkill, type CardSkillRef, type Job, type Rarity } from "./types"
import { SKILLS } from "./skill-data"
import type { SkillDef } from "./skill-data/types"

export { SKILLS }
export type { SkillKind, SkillCostTag, ExecuteCondition, SupportSpawnDef, SelfStatusDef, NumericEffectKey, SkillEffect, SkillDef } from "./skill-data/types"

/** 大职业四维权重（四维合计 4.00） */
export const JOB_STAT_WEIGHTS: Record<Job, { hp: number; atk: number; def: number; int: number }> = {
  tank: { hp: 1.35, atk: 0.75, def: 1.3, int: 0.6 },
  warrior: { hp: 0.95, atk: 1.3, def: 0.85, int: 0.9 },
  mage: { hp: 0.85, atk: 0.65, def: 0.8, int: 1.7 },
  support: { hp: 1.0, atk: 0.55, def: 0.9, int: 1.55 },
}

export const ARCHETYPE_COEF: Record<Job, number> = {
  tank: 0.9,
  warrior: 1.1,
  mage: 1.05,
  support: 0.95,
}

export function hashOf(seed: string): number {
  let h = 0
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return h
}

/** 两个槽的卡里，主动 / 被动配比的权重（百分数，合计 100）；2/0 占多数，被动偏少 */
export const TWO_SLOT_PLANS: Record<"common" | "legendary", { actives: number; weight: number }[]> = {
  // C / UC / R / E：2/0 占 60%，1/1 占 30%，0/2 占 10%
  common: [
    { actives: 2, weight: 60 },
    { actives: 1, weight: 30 },
    { actives: 0, weight: 10 },
  ],
  // L：2/0 占 55%，1/1 占 35%，0/2 占 10%
  legendary: [
    { actives: 2, weight: 55 },
    { actives: 1, weight: 35 },
    { actives: 0, weight: 10 },
  ],
}

/** 种子字符串 → 随机流；只给预览、本地原型卡用，真正发牌用服务端的 Math.random */
export function seededRandom(seed: string): () => number {
  let state = hashSeed(seed)
  return () => {
    const [next, value] = nextRandom(state)
    state = next
    return value
  }
}

/** 前两个槽按配比抽 2/0、1/1、0/2（L 及以上用 L 的配比） */
export function rollActiveCount(rarity: Rarity, random: () => number): number {
  const plans = RARITIES.indexOf(rarity) >= RARITIES.indexOf("L") ? TWO_SLOT_PLANS.legendary : TWO_SLOT_PLANS.common
  let roll = random() * 100
  for (const plan of plans) {
    if (roll < plan.weight) return plan.actives
    roll -= plan.weight
  }
  return plans[plans.length - 1]!.actives
}

/** 这个技能能不能发给这个稀有度的卡 */
export function skillDealtTo(skill: SkillDef, rarity: Rarity): boolean {
  const at = RARITIES.indexOf(rarity)
  return at >= RARITIES.indexOf(skill.minRarity ?? "C") && at <= RARITIES.indexOf(skill.maxRarity ?? "Prismatic")
}

/** 单卡重洗技能时的合法候选池：同职业 + 品质范围匹配 + 排除卡上当前已拥有的技能 */
export function rerollSkillPool(job: Job, rarity: Rarity, currentRefs: readonly CardSkillRef[]): SkillDef[] {
  const owned = new Set(currentRefs.map((ref) => ref.skillId))
  return Object.values(SKILLS).filter((skill) => skill.job === job && skillDealtTo(skill, rarity) && !owned.has(skill.id))
}

/**
 * 给一张新卡发技能：每张卡各掷各的，同名卡的技能互不相同，发出去就固定。
 * 只在"本大职业 + 技能的稀有度范围包含这张卡"的池子里抽，同一张卡内不重复：
 * - C / UC / R / E：2 个槽，2/0 占 60%，1/1 占 30%，0/2 占 10%
 * - L：2 个槽，2/0 占 55%，1/1 占 35%，0/2 占 10%
 * - Mythic / Prismatic / 本体卡：3 个槽，前两槽按 L 的配比，第 3 槽主动 / 被动各 50%
 * 绝不额外硬塞第 4、第 5 个技能。
 */
export function rollSkillRefs(job: Job, rarity: Rarity, random: () => number, wantThree = false): CardSkillRef[] {
  const threeSlots = wantThree || rarity === "Mythic" || rarity === "Prismatic"
  const pool = Object.values(SKILLS).filter((skill) => skill.job === job && skillDealtTo(skill, rarity))
  const actives = pool.filter((skill) => !skill.passive)
  const passives = pool.filter((skill) => skill.passive)
  const firstTwoActives = rollActiveCount(rarity, random)
  const activeWanted = threeSlots ? firstTwoActives + (random() < 0.5 ? 1 : 0) : firstTwoActives
  const slotCount = threeSlots ? 3 : 2
  const activeCount = Math.min(actives.length, Math.max(activeWanted, slotCount - passives.length))
  const passiveCount = Math.min(passives.length, slotCount - activeCount)
  const drawFrom = (source: SkillDef[], count: number): SkillDef[] => {
    const left = [...source]
    const picked: SkillDef[] = []
    for (let i = 0; i < count; i += 1) {
      picked.push(left.splice(Math.floor(random() * left.length), 1)[0]!)
    }
    return picked
  }
  return [...drawFrom(actives, activeCount), ...drawFrom(passives, passiveCount)].map((def) => ({ skillId: def.id }))
}

/** 本体卡问卷的第二问：打法风格，由技能数据推出，不是单独的分类 */
export const HERO_STYLES = ["attack", "defend", "support", "control"] as const
export type HeroStyle = (typeof HERO_STYLES)[number]

/** 本体卡问卷的第三问：主动 / 被动倾向 */
export const HERO_MODES = ["active", "passive", "balanced"] as const
export type HeroMode = (typeof HERO_MODES)[number]

function styleFits(skill: SkillDef, style: HeroStyle): boolean {
  switch (style) {
    case "attack":
      return skill.kind === "damage"
    case "defend":
      return skill.kind === "guard" || skill.kind === "heal" || skill.kind === "taunt"
    case "support":
      return skill.kind === "buff" || ((skill.target === "ally" || skill.target === "team") && (skill.kind === "heal" || skill.kind === "guard"))
    case "control":
      return skill.kind === "control" || skill.kind === "interrupt" || skill.kind === "debuff" || skill.shieldBreak != null || !!skill.shieldBreakAny
  }
}

/**
 * 本体卡发技能：大职业 + 风格 + 主动/被动倾向，凑满 3 个不重复。
 * 被动数量先按倾向定（主动 0 个、均衡 1 个、被动 2 个）；其余槽优先抽同时符合风格的主动技能，不够再从全部主动里补，最后才用被动补位。
 * 本体卡按 Prismatic 算技能池（和发卡路径一致）。
 */
export function rollHeroSkillRefs(job: Job, style: HeroStyle, mode: HeroMode, random: () => number): CardSkillRef[] {
  const pool = Object.values(SKILLS).filter((skill) => skill.job === job && skillDealtTo(skill, "Prismatic"))
  const actives = pool.filter((skill) => !skill.passive)
  const passives = pool.filter((skill) => skill.passive)
  const passiveWanted = mode === "passive" ? 2 : mode === "balanced" ? 1 : 0
  const takeOne = (source: SkillDef[], picked: SkillDef[]) => {
    const left = source.filter((skill) => !picked.includes(skill))
    if (left.length > 0) picked.push(left[Math.floor(random() * left.length)]!)
  }
  const picked: SkillDef[] = []
  while (picked.length < Math.min(passiveWanted, passives.length)) takeOne(passives, picked)
  const activeRank = [actives.filter((skill) => styleFits(skill, style)), actives]
  for (const source of activeRank) {
    while (picked.length < 3 && source.some((skill) => !picked.includes(skill))) takeOne(source, picked)
  }
  while (picked.length < 3 && passives.some((skill) => !picked.includes(skill))) takeOne(passives, picked)
  return picked.map((def) => ({ skillId: def.id }))
}


export function skillById(id: string): SkillDef | undefined {
  return SKILLS[id]
}

/** 认不出的技能 id 直接报错，不做任何兜底 */
export function requireSkill(id: string): SkillDef {
  const def = SKILLS[id]
  if (!def) throw new Error(`未知技能 id：${id}`)
  return def
}

/** 这个技能的伤害吃 ATK 还是 INT（敌人的减伤另按属性算） */
export function skillAttackStat(skill: Pick<SkillDef, "job" | "element" | "scaleStat">): "atk" | "int" {
  if (skill.scaleStat) return skill.scaleStat
  if (skill.job === "warrior" || skill.job === "tank") return "atk"
  return skill.element === "physical" ? "atk" : "int"
}

/** 技能定义 → 卡面上显示的技能（带 id，费用和属性一律取注册表） */
export function cardSkillOf(def: SkillDef): CardSkill {
  return {
    id: def.id,
    name: def.name,
    element: def.element,
    ap: def.passive ? 0 : def.ap,
    passive: def.passive || undefined,
  }
}

/** 把技能引用还原成卡面技能；有认不出的 id 就报错 */
export function cardSkillsFromRefs(refs: CardSkillRef[]): CardSkill[] {
  return refs.map((ref) => cardSkillOf(requireSkill(ref.skillId)))
}

/** 卡面技能 → 战斗内可执行的技能定义（只认 id） */
export function skillDefFromCardSkill(skill: CardSkill): SkillDef {
  return requireSkill(skill.id)
}

export const JOB_ORDER: Job[] = ["tank", "warrior", "mage", "support"]

/** 预览 / 本地原型卡用：按种子固定地发一份技能；玩家的卡由服务端发牌时存在卡实例上 */
export function skillsFor(job: Job, rarity: Rarity, wantThree: boolean, seed: string): CardSkill[] {
  return cardSkillsFromRefs(rollSkillRefs(job, rarity, seededRandom(`${seed}|skills`), wantThree))
}
