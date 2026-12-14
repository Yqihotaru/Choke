import { and, eq, inArray, sql } from "drizzle-orm"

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
import { TxAbort, lockUser, type Tx } from "../tx"
import { PACK_SIZE, PACKS, STARTER_GUARANTEE } from "./packs"
import { RARITY_ORDER, mulberry32, rollRarity, type PoolId } from "./pools"

const rankOf = (rarity: string) => RARITY_ORDER.indexOf(rarity as (typeof RARITY_ORDER)[number])

/**
 * 新手包兜底是否要在这一包生效：调用时这包已经扣过库存，
 * 背包和桌面上都没有剩余新手包 = 这是最后一包；且之前的新手包里没出过 L 及以上。
 */
async function starterGuaranteeDue(userId: string, executor: Tx): Promise<boolean> {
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
async function idsFor(rarity: string): Promise<string[]> {
  const cached = idCache.get(rarity)
  if (cached) return cached
  // 本体卡 hero-* 与镜像卡 mirror-* 都是账号专属定义，不属于公共卡池
  const rows = await db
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
  uuid: string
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

/** 所有新实例都从这里领号；只接受事务，计数和实例写入必须一起提交或回滚。 */
export async function grantCard(
  tx: Tx,
  values: { userId: string; cardId: string; foil?: boolean; heroPrefs?: HeroPrefs },
): Promise<{
  userCardId: number
  uuid: string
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
    .returning({ id: userCards.id, uuid: userCards.uuid })
  if (!inserted) throw new Error("卡实例写入失败")
  await recordQuestEvent(tx, row.userId, "card-obtain", { rarity: counted.rarity })
  return { userCardId: inserted.id, uuid: inserted.uuid, serial: counted.pulled, rollBp, skillRefs, subJob, trait, foilEffect }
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
export async function grantHeroCard(userId: string, cardId: string, spentPack?: string, outer?: Tx, heroPrefs?: HeroPrefs) {
  const run = async (tx: Tx) => {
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

type Draw = Pick<DrawnCard, "cardId" | "rarity" | "foil" | "guaranteed">

/** 领号会写 cards.pulled。整笔事务按数据库的同一顺序加锁，实际发卡仍按抽取顺序。 */
export async function lockCardDefinitions(tx: Tx, ids: string[]) {
  const unique = [...new Set(ids)]
  if (unique.length < 2) return
  await tx.select({ id: cards.id }).from(cards).where(inArray(cards.id, unique)).orderBy(cards.id).for("no key update")
}

async function issueDraw(tx: Tx, userId: string, draw: Draw): Promise<DrawnCard> {
  const { userCardId, uuid, serial, rollBp, skillRefs, subJob, foilEffect } = await grantCard(tx, { userId, cardId: draw.cardId, foil: draw.foil })
  return { ...draw, userCardId, uuid, serial, pulled: serial, rollBp, skillRefs, subJob, foilEffect }
}

/** 单开和连开先确定整批要领号的卡。只在一包内排锁，仍可能和另一个玩家的下一包互等。 */
async function openPacks(userId: string, pool: PoolId, count: number, packCount: number, spend: PackSpend) {
  const pools = new Map<string, string[]>()
  for (const rarity of RARITY_ORDER) pools.set(rarity, await idsFor(rarity))
  const floor = rankOf(STARTER_GUARANTEE.rarity)

  const announced: ChatMessageView[] = []
  const batch = await db.transaction(async (tx) => {
    await lockUser(tx, userId)
    const plans = []
    // 本批的开包历史尚未写入，前几包若已出高稀有度，最后一包不能再触发兜底。
    let hasHigh = false
    for (let pack = 0; pack < packCount; pack += 1) {
      if (spend.kind === "token") {
        if (!(await consumePackToken(userId, spend.token, pool as PackPoolId, tx))) {
          throw new TxAbort(400, "invalid_token", "这个桌面卡包已经失效")
        }
      } else if (!(await consumePack(userId, pool as PackPoolId, tx))) {
        throw new TxAbort(400, "no_packs", "背包里没有这个卡包")
      }
      const guarantee = pool === STARTER_GUARANTEE.pool && !hasHigh && (await starterGuaranteeDue(userId, tx))
      const seed = Math.floor(Math.random() * 2 ** 32)
      const random = mulberry32(seed)
      const draws: Draw[] = []
      for (let i = 0; i < count; i += 1) {
        let rarity = rollRarity(pool, random)
        const guaranteed = guarantee && !hasHigh && i === count - 1 && rankOf(rarity) < floor
        if (guaranteed) rarity = STARTER_GUARANTEE.rarity
        if (rankOf(rarity) >= floor) hasHigh = true
        const ids = pools.get(rarity) ?? []
        if (ids.length === 0) throw new Error(`卡池里没有 ${rarity} 档的卡，先导入卡定义`)
        const cardId = ids[Math.floor(random() * ids.length)]!
        const foil = random() < PACKS[pool].foilRate
        draws.push({ cardId, rarity, foil, ...(guaranteed ? { guaranteed } : {}) })
      }

      // 镜像卡使用独立随机流，参与整批锁定，不计入主包兜底。
      const mirrorRandom = mulberry32((seed ^ 0x9e3779b9) >>> 0)
      const mirror = pool !== "bulk" && mirrorRandom() < MIRROR_RATE ? await pickMirrorCard(pool, mirrorRandom, tx) : null
      plans.push({ seed, draws, mirror })
    }

    await lockCardDefinitions(tx, plans.flatMap(({ draws, mirror }) => {
      const ids = draws.map((draw) => draw.cardId)
      if (mirror) ids.push(mirror.id)
      return ids
    }))
    const opens = []
    for (const { seed, draws, mirror } of plans) {
      const results: DrawnCard[] = []
      for (const draw of draws) results.push(await issueDraw(tx, userId, draw))
      const bonus = mirror
        ? await issueDraw(tx, userId, { cardId: mirror.id, rarity: mirror.rarity, foil: false })
        : null

      await tx.insert(packOpenings).values({
        userId,
        pool,
        count,
        seed: String(seed),
        results: results.map(card => ({ ...card, uuid: undefined })),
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
      opens.push({ seed, results, bonus })
    }
    return opens
  })
  // 播报与发卡在同一事务，整批提交后才推送。
  publishMessages(announced)
  return batch
}

export async function openPack(
  userId: string,
  pool: PoolId,
  count = PACK_SIZE,
  spend: PackSpend = { kind: "inventory" },
) {
  const [opened] = await openPacks(userId, pool, count, 1, spend)
  return opened!
}

export function openPackBatch(userId: string, pool: PoolId, packCount: number) {
  return openPacks(userId, pool, PACK_SIZE, packCount, { kind: "inventory" })
}

export function invalidateCardCache() {
  idCache.clear()
}
