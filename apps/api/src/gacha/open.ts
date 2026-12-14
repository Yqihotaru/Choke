import { and, eq, sql } from "drizzle-orm"

import { HERO_ROLL_BP } from "@choke/shared/config"
import { rollHeroSkillRefs, rollSkillRefs, type HeroMode, type HeroStyle } from "@choke/shared/skills"
import { rollSubJob, type SubJob } from "@choke/shared/sub-jobs"
import type { CardSkillRef, Job, Rarity } from "@choke/shared/types"
import type { ChatMessageView } from "@choke/shared/chat"
import { rollHoloEffect } from "@choke/shared/holo"
import { rollTraitId } from "@choke/shared/traits"

import { CARD_TYPES, isHeroId } from "../card-types"
import { db } from "../db/client"
import { cards, packOpenings, packTokens, userCards, userPacks } from "../db/schema"
import { publishMessages, recordPullMessages } from "../chat/pull-feed"
import { MIRROR_RATE, pickMirrorCard } from "../mirror"
import { recordLedger } from "../ledger"
import { recordQuestEvent } from "../quest-events"
import { consumePack, consumePackToken, type PackPoolId } from "../packs/inventory"
import { TxAbort, lockUser } from "../tx"
import { PACK_SIZE, PACKS, STARTER_GUARANTEE } from "./packs"
import { RARITY_ORDER, mulberry32, rollRarity, type PoolId } from "./pools"

const rankOf = (rarity: string) => RARITY_ORDER.indexOf(rarity as (typeof RARITY_ORDER)[number])

/**
 * 新手包兜底是否要在这一包生效：调用时这包已经扣过库存，
 * 背包和桌面上都没有剩余新手包 = 这是最后一包；且之前的新手包里没出过 L 及以上。
 */
async function starterGuaranteeDue(userId: string, executor: Transaction): Promise<boolean> {
  const pool = STARTER_GUARANTEE.pool
  const [left] = await executor
    .select({ count: userPacks.count })
    .from(userPacks)
    .where(and(eq(userPacks.userId, userId), eq(userPacks.pool, pool)))
  if ((left?.count ?? 0) > 0) return false
  const onDesk = await executor
    .select({ id: packTokens.id })
    .from(packTokens)
    .where(and(eq(packTokens.userId, userId), eq(packTokens.pool, pool)))
    .limit(1)
  if (onDesk.length > 0) return false
  const opened = await executor
    .select({ results: packOpenings.results })
    .from(packOpenings)
    .where(and(eq(packOpenings.userId, userId), eq(packOpenings.pool, pool)))
  const floor = rankOf(STARTER_GUARANTEE.rarity)
  return !opened.some((row) =>
    (row.results as { rarity: string }[]).some((card) => rankOf(card.rarity) >= floor),
  )
}

const idCache = new Map<string, string[]>()
/** 调用方在事务里时传事务进来：单连接（PGlite）下不能在事务里再等事务外的连接 */
async function idsFor(rarity: string, reader: Pick<typeof db, "select"> = db): Promise<string[]> {
  const cached = idCache.get(rarity)
  if (cached) return cached
  // 本体卡 hero-* 与镜像卡 mirror-* 都是账号专属定义，不属于公共卡池
  const rows = await reader
    .select({ id: cards.id })
    .from(cards)
    .where(and(eq(cards.rarity, rarity), eq(cards.cardType, CARD_TYPES.pool)))
  const ids = rows.map((row) => row.id)
  idCache.set(rarity, ids)
  return ids
}

export interface DrawnCard {
  cardId: string
  rarity: string
  /** 新手包兜底改出的那一张 */
  guaranteed?: boolean
  /** user_cards 实例 id，用于把这张卡直接拖进卡组 */
  userCardId: number
  /** 闪卡实例属性 */
  foil: boolean
  /** 闪卡的全息特效 id；非闪卡为 null */
  foilEffect: string | null
  /** 实例序号 / 发出这一张时的累计发行数 */
  serial: number
  pulled: number
  /** 个体值，千分比 970–1030 */
  rollBp: number
  /** 这一张自己掷出的技能 id */
  skillRefs: CardSkillRef[]
  /** 这一张卡的子职业 */
  subJob: SubJob
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** 所有新实例都从这里领号；只接受事务，计数和实例写入必须一起提交或回滚。 */
export async function grantCard(
  tx: Transaction,
  values: { userId: string; cardId: string; foil?: boolean; heroPrefs?: HeroPrefs },
): Promise<{
  userCardId: number
  serial: number
  rollBp: number
  skillRefs: CardSkillRef[]
  subJob: SubJob
  trait: string
  foilEffect: string | null
}> {
  const { heroPrefs, ...row } = values
  const [counted] = await tx
    .update(cards)
    .set({ pulled: sql`${cards.pulled} + 1`, ...(heroPrefs ? { job: heroPrefs.job } : {}) })
    .where(eq(cards.id, row.cardId))
    .returning({ pulled: cards.pulled, job: cards.job, rarity: cards.rarity })
  if (!counted) throw new Error(`卡不存在：${row.cardId}`)
  // 个体值：本体卡固定 105%（1050），普通卡 970–1030（±3%）随机
  const rollBp = isHeroId(row.cardId) ? HERO_ROLL_BP : 970 + Math.floor(Math.random() * 61)
  // 特质：从词条库里掷一个，掷出来就固定在这个实例上，之后不能重洗
  const trait = rollTraitId(Math.random)
  // 子职业：从所属大职业下均匀掷一个，并记入该卡已解锁列表
  const subJob = rollSubJob(counted.job as Job, Math.random)
  const unlockedSubJobs = [subJob]
  // 闪卡再掷一种全息特效，同样固定在实例上
  const foilEffect = row.foil ? rollHoloEffect(Math.random) : null
  // 技能同样每张卡各掷各的，同名卡互不相同；掷出来就固定在这个实例上
  // 本体卡走问卷选的大职业 + 风格 + 倾向；其他卡按稀有度
  const skillRarity = isHeroId(row.cardId) ? "Prismatic" : (counted.rarity as Rarity)
  const skillRefs = heroPrefs
    ? rollHeroSkillRefs(heroPrefs.job, heroPrefs.style, heroPrefs.mode, Math.random)
    : rollSkillRefs(counted.job as Job, skillRarity, Math.random)
  const [inserted] = await tx
    .insert(userCards)
    .values({ ...row, serial: counted.pulled, rollBp, skillRefs, subJob, unlockedSubJobs, trait, foilEffect })
    .returning({ id: userCards.id })
  if (!inserted) throw new Error("卡实例写入失败")
  await recordQuestEvent(tx, row.userId, "card-obtain", { rarity: counted.rarity })
  return { userCardId: inserted.id, serial: counted.pulled, rollBp, skillRefs, subJob, trait, foilEffect }
}

/** 本体卡问卷的答案：大职业、打法风格、主动/被动倾向 */
export interface HeroPrefs {
  job: Job
  style: HeroStyle
  mode: HeroMode
}

/**
 * 发本体卡并写流水；领取神秘卡包换来的那次，把扣掉的卡包也记进去。
 * 传入 tx 就在调用方的事务里做（扣神秘包和发卡必须一起提交），不传则自己开事务。
 */
export async function grantHeroCard(userId: string, cardId: string, spentPack?: string, outer?: Transaction, heroPrefs?: HeroPrefs) {
  const run = async (tx: Transaction) => {
    const granted = await grantCard(tx, { userId, cardId, heroPrefs })
    await recordLedger(
      tx,
      userId,
      [
        ...(spentPack ? [{ kind: "pack" as const, ref: spentPack, delta: -1 }] : []),
        { kind: "card", ref: cardId, delta: 1, userCardId: granted.userCardId },
      ],
      { source: "hero-claim" },
    )
    return granted
  }
  return outer ? run(outer) : db.transaction(run)
}

/** 这一包从哪扣：背包库存，或者桌面上拿出来的那个卡包（token） */
export type PackSpend = { kind: "inventory" } | { kind: "token"; token: string }

/**
 * 开一包。整套动作在一个事务里：锁玩家 → 扣这一包 → 判断保底 → 发卡 → 记流水。
 * 任何一步失败都整体回滚，包不会丢；同一个玩家同时开包会排队，保底不会触发两次。
 * 不传 outer 就自己开事务；传了就用调用方的（调用方要自己先 lockUser）。
 * 出了 Mythic 及以上会在同一个事务里写进 #pulls 频道。自己开事务时提交后立刻推给在线玩家；
 * 传了 outer 时播报放进 sink，调用方在外层事务提交后用 publishMessages(sink) 发布。
 */
export async function openPack(
  userId: string,
  pool: PoolId,
  count = PACK_SIZE,
  spend: PackSpend = { kind: "inventory" },
  outer?: Transaction,
  sink?: ChatMessageView[],
) {
  const announced: ChatMessageView[] = []
  const seed = Math.floor(Math.random() * 2 ** 32)
  const random = mulberry32(seed)
  // 镜像卡用独立随机流，避免改变主卡包序列。
  const mirrorRandom = mulberry32((seed ^ 0x9e3779b9) >>> 0)

  // 先把各档 id 取到内存，事务里只做写入，避免长事务里反复扫 cards
  const pools = new Map<string, string[]>()
  for (const rarity of RARITY_ORDER) {
    pools.set(rarity, await idsFor(rarity, outer))
  }

  // 额外第 6 张：不占配额、不动保底；补给卡包（bulk）不出镜像卡。
  const mirrorCandidate =
    pool !== "bulk" && mirrorRandom() < MIRROR_RATE ? await pickMirrorCard(pool, mirrorRandom, outer) : null

  const floor = rankOf(STARTER_GUARANTEE.rarity)

  const run = async (tx: Transaction) => {
    if (!outer) await lockUser(tx, userId)
    if (spend.kind === "token") {
      if (!(await consumePackToken(userId, spend.token, pool as PackPoolId, tx))) {
        throw new TxAbort(400, "invalid_token", "这个桌面卡包已经失效")
      }
    } else if (!(await consumePack(userId, pool as PackPoolId, tx))) {
      throw new TxAbort(400, "no_packs", "背包里没有这个卡包")
    }
    // 扣完这一包之后再判断，并且已经锁了玩家：不会有另一个请求同时认为自己是最后一包
    const guarantee = pool === STARTER_GUARANTEE.pool && (await starterGuaranteeDue(userId, tx))
    const results: DrawnCard[] = []

    for (let i = 0; i < count; i += 1) {
      let rarity = rollRarity(pool, random)
      let guaranteed = false
      if (
        guarantee &&
        i === count - 1 &&
        rankOf(rarity) < floor &&
        !results.some((card) => rankOf(card.rarity) >= floor)
      ) {
        rarity = STARTER_GUARANTEE.rarity
        guaranteed = true
      }

      const ids = pools.get(rarity) ?? []
      if (ids.length === 0) {
        throw new Error(`卡池里没有 ${rarity} 档的卡，先导入卡定义`)
      }
      const cardId = ids[Math.floor(random() * ids.length)]!
      const foil = random() < PACKS[pool].foilRate

      const { userCardId, serial, rollBp, skillRefs, subJob, foilEffect } = await grantCard(tx, { userId, cardId, foil })
      results.push({
        cardId,
        rarity,
        userCardId,
        foil,
        foilEffect,
        serial,
        pulled: serial,
        rollBp,
        skillRefs,
        subJob,
        ...(guaranteed ? { guaranteed } : {}),
      })
    }

    // 镜像卡作为 bonus 单独返回，前端演完 5 张后再弹第 6 张。
    let bonus: DrawnCard | null = null
    if (mirrorCandidate) {
      const granted = await grantCard(tx, {
        userId,
        cardId: mirrorCandidate.id,
        foil: false,
      })
      bonus = {
        cardId: mirrorCandidate.id,
        rarity: mirrorCandidate.rarity,
        userCardId: granted.userCardId,
        foil: false,
        foilEffect: null,
        serial: granted.serial,
        pulled: granted.serial,
        rollBp: granted.rollBp,
        skillRefs: granted.skillRefs,
        subJob: granted.subJob,
      }
    }

    await tx.insert(packOpenings).values({
      userId,
      pool,
      count,
      seed: String(seed),
      results,
      pityBefore: 0,
      pityAfter: 0,
    })
    await recordLedger(
      tx,
      userId,
      [
        { kind: "pack", ref: pool, delta: -1 },
        ...[...results, ...(bonus ? [bonus] : [])].map((card) => ({
          kind: "card" as const,
          ref: card.cardId,
          delta: 1,
          userCardId: card.userCardId,
        })),
      ],
      { source: "pack-open", sourceRef: pool },
    )
    await recordQuestEvent(tx, userId, "pack-open")
    announced.push(...(await recordPullMessages(tx, userId, [...results, ...(bonus ? [bonus] : [])])))

    return {
      seed,
      results,
      bonus,
    }
  }

  if (outer) {
    const result = await run(outer)
    sink?.push(...announced)
    return result
  }
  const result = await db.transaction(run)
  publishMessages(announced)
  return result
}

export function invalidateCardCache() {
  idCache.clear()
}

/** 连开多包：一个事务里逐包走 openPack，任何一包失败整批回滚，包不会丢。 */
export async function openPackBatch(userId: string, pool: PoolId, packCount: number) {
  const announced: ChatMessageView[] = []
  const opens = await db.transaction(async (tx) => {
    await lockUser(tx, userId)
    const opens: Awaited<ReturnType<typeof openPack>>[] = []
    for (let i = 0; i < packCount; i += 1) {
      opens.push(await openPack(userId, pool, PACK_SIZE, { kind: "inventory" }, tx, announced))
    }
    return opens
  })
  publishMessages(announced)
  return opens
}
