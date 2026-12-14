import { JOB_STAT_WEIGHTS } from "./skills"
import type { Job, Rarity } from "./types"

export const SUB_JOB_IDS = [
  "bulwark",
  "warden",
  "berserker",
  "paladin",
  "breaker",
  "ranger",
  "assassin",
  "warlock",
  "life",
  "binder",
  "summoner",
  "dancer",
  "healer",
  "bard",
] as const

export type SubJob = (typeof SUB_JOB_IDS)[number]

export interface SubJobDef {
  id: SubJob
  job: Job
  name: string
  desc: string
  /** 四维分配权重（每组之和恒为 4.00） */
  weights: { hp: number; atk: number; def: number; int: number }
}

export const SUB_JOBS: Record<SubJob, SubJobDef> = {
  bulwark: {
    id: "bulwark",
    job: "tank",
    name: "壁垒",
    desc: "极致血量与物防，纯正前排承伤",
    weights: { hp: 1.5, atk: 0.55, def: 1.4, int: 0.55 },
  },
  warden: {
    id: "warden",
    job: "tank",
    name: "哨卫",
    desc: "保留一定物攻与魔抗的均衡前排",
    weights: { hp: 1.25, atk: 0.9, def: 1.15, int: 0.7 },
  },
  berserker: {
    id: "berserker",
    job: "warrior",
    name: "狂战士",
    desc: "全战士最高物攻，舍弃生存换极致物理爆发",
    weights: { hp: 0.85, atk: 1.55, def: 0.75, int: 0.85 },
  },
  paladin: {
    id: "paladin",
    job: "warrior",
    name: "圣骑士",
    desc: "高血高防兼顾物攻的战坦，抗物理压制",
    weights: { hp: 1.15, atk: 1.05, def: 1.1, int: 0.7 },
  },
  breaker: {
    id: "breaker",
    job: "warrior",
    name: "破盾手",
    desc: "物攻与双防均衡的稳健输出",
    weights: { hp: 0.95, atk: 1.3, def: 0.95, int: 0.8 },
  },
  ranger: {
    id: "ranger",
    job: "warrior",
    name: "游侠",
    desc: "物魔双修，适合带元素技能的战士",
    weights: { hp: 0.85, atk: 1.3, def: 0.75, int: 1.1 },
  },
  assassin: {
    id: "assassin",
    job: "warrior",
    name: "刺客",
    desc: "最脆但物攻与智力双高，纯输出刺客",
    weights: { hp: 0.75, atk: 1.5, def: 0.7, int: 1.05 },
  },
  warlock: {
    id: "warlock",
    job: "mage",
    name: "术士",
    desc: "全游戏最高智力，极致法系炮台",
    weights: { hp: 0.75, atk: 0.55, def: 0.75, int: 1.95 },
  },
  life: {
    id: "life",
    job: "mage",
    name: "生命法",
    desc: "高血量撑起团队血线的生存向法师",
    weights: { hp: 1.15, atk: 0.55, def: 0.85, int: 1.45 },
  },
  binder: {
    id: "binder",
    job: "mage",
    name: "咒术师",
    desc: "物防最高的稳健法师，不易被物理突脸",
    weights: { hp: 0.85, atk: 0.7, def: 0.95, int: 1.5 },
  },
  summoner: {
    id: "summoner",
    job: "mage",
    name: "召唤师",
    desc: "高智力且血防不俗的均衡法师",
    weights: { hp: 0.95, atk: 0.65, def: 0.85, int: 1.55 },
  },
  dancer: {
    id: "dancer",
    job: "support",
    name: "舞者",
    desc: "物攻与智力更高的进攻向辅助",
    weights: { hp: 0.9, atk: 0.75, def: 0.85, int: 1.5 },
  },
  healer: {
    id: "healer",
    job: "support",
    name: "牧师",
    desc: "高血高防的站场型辅助，身板最硬",
    weights: { hp: 1.2, atk: 0.45, def: 0.95, int: 1.4 },
  },
  bard: {
    id: "bard",
    job: "support",
    name: "吟游诗人",
    desc: "全辅助最高智力，元素技能与魔抗最突出",
    weights: { hp: 0.95, atk: 0.55, def: 0.9, int: 1.6 },
  },
}

const SUB_JOBS_BY_JOB: Record<Job, readonly SubJobDef[]> = {
  tank: [SUB_JOBS.bulwark, SUB_JOBS.warden],
  warrior: [SUB_JOBS.berserker, SUB_JOBS.paladin, SUB_JOBS.breaker, SUB_JOBS.ranger, SUB_JOBS.assassin],
  mage: [SUB_JOBS.warlock, SUB_JOBS.life, SUB_JOBS.binder, SUB_JOBS.summoner],
  support: [SUB_JOBS.dancer, SUB_JOBS.healer, SUB_JOBS.bard],
}

export function isSubJob(value: unknown): value is SubJob {
  return typeof value === "string" && value in SUB_JOBS
}

export function subJobsFor(job: Job): readonly SubJobDef[] {
  return SUB_JOBS_BY_JOB[job]
}

export function isSubJobOf(subJob: unknown, job: Job): subJob is SubJob {
  return isSubJob(subJob) && SUB_JOBS[subJob].job === job
}

export function defaultSubJobFor(job: Job): SubJob {
  return SUB_JOBS_BY_JOB[job][0]!.id
}

export function rollSubJob(job: Job, random: () => number): SubJob {
  const pool = SUB_JOBS_BY_JOB[job]
  return pool[Math.floor(random() * pool.length)]!.id
}

/** 获取生效的四维权重：合法子职业走子职业模板，缺省回退到大职业默认权重 */
export function statWeightsFor(job: Job, subJob?: SubJob | string | null): { hp: number; atk: number; def: number; int: number } {
  if (isSubJobOf(subJob, job)) return SUB_JOBS[subJob].weights
  return JOB_STAT_WEIGHTS[job]
}

const SUB_JOB_UNLOCK_COINS: Record<Rarity, number> = {
  C: 100,
  UC: 100,
  R: 150,
  E: 250,
  L: 350,
  Mythic: 500,
  Prismatic: 600,
}

/** 单卡解锁同职业另一个子职业的金币消耗 */
export function subJobUnlockCost(rarity: Rarity): { coins: number } {
  return { coins: SUB_JOB_UNLOCK_COINS[rarity] }
}
