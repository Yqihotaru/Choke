import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  getTableColumns,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm"
import type { FastifyInstance, FastifyReply } from "fastify"
import { z } from "zod"

import { isHeroCardId } from "@choke/shared/progression"
import {
  summarizeResonance,
  type ResonanceAttribute,
  type ResonanceRecord,
} from "@choke/shared/resonance"
import { JOB_ORDER, SKILLS } from "@choke/shared/skills"
import { ELEMENTS } from "@choke/shared/types"

import { readSessionUser, requireSelf } from "../auth/guard"
import { CARD_TYPES } from "../card-types"
import { TRAITS_CONTENT } from "../content"
import { db } from "../db/client"
import { cards, deckSlots, heroResonance, ledgerEntries, marketListings, userCards, users } from "../db/schema"
import { equippedChipsSql } from "../mod-chips/service"
import { ensureUserCardBp } from "../card-bp"
import { loadResonanceTotalBp } from "../resonance"
import { effectiveTraitColumns } from "../traits/effective"
import { listedUserCardIds, lockedUserCardIds } from "../expedition/locks"

const RARITY_RANK = sql`CASE ${cards.rarity}
  WHEN 'C' THEN 0
  WHEN 'UC' THEN 1
  WHEN 'R' THEN 2
  WHEN 'E' THEN 3
  WHEN 'L' THEN 4
  WHEN 'Mythic' THEN 5
  WHEN 'Prismatic' THEN 6
  ELSE -1
END`

const SORTS = ["recent", "rarity", "pp", "name"] as const
/** bp（战力）存在 user_cards.bp，读取前由 ensureUserCardBp 补算 */
const USER_CARD_SORTS = ["recent", "rarity", "pp", "level", "name", "bp"] as const

/** 玩家名按字面包含查找，不把名字里的下划线当通配符。 */
function namePattern(query: string) {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`
}

/** 搜索词上限；超长输入直接截断，不再整页 400。 */
const QUERY_MAX = 64
const searchQuery = z
  .preprocess(
    (value) =>
      typeof value === "string" ? value.trim().slice(0, QUERY_MAX) : value,
    // NUL 字节 PostgreSQL 文本存不下（SQLSTATE 22021），在这里拦成 400，不让它变成 500
    z.string().refine((value) => !value.includes("\0"), "搜索词不能包含空字符")
  )
  .optional()

function badQuery(reply: FastifyReply, message: string, error: z.ZodError) {
  return reply.code(400).send({
    ok: false,
    error: { code: "bad_request", message, details: error.flatten() },
  })
}

/** 多选查询参数：逗号分隔的多个值；只写一个值的旧写法照样能用，空值等于不筛 */
function csv<T extends z.ZodTypeAny>(item: T) {
  return z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? value
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean)
          : value,
      z.array(item).max(64)
    )
    .optional()
}

/** 这张卡实例的技能里有没有这个技能（skill_refs 是 [{ skillId }]，用 jsonb 包含判断） */
function hasSkill(skillId: string) {
  return sql`${userCards.skillRefs} @> ${JSON.stringify([{ skillId }])}::jsonb`
}

interface PublicCardsPayload {
  rows: (typeof cards.$inferSelect)[]
  total: number
  limit: number
  offset: number
}
const publicCardsCache = new Map<string, PublicCardsPayload>()
const publicCountCache = new Map<string, number>()
const PUBLIC_CACHE_LIMIT = 64
let publicStats: { total: number; byRarity: Record<string, number> } | null =
  null
let publicCountries: { code: string; total: number }[] | null = null
let publicCardsRevision = 0

/** 图鉴分母（卡池按稀有度 / 国家的总数）与用户无关，进程内缓存即可。 */
interface CodexPoolStats {
  total: number
  byRarity: Record<string, number>
  countries: Record<string, number>
}
let codexPoolStats: CodexPoolStats | null = null

/** 发行数变化只失效卡行；卡定义总数、稀有度统计仍可复用。 */
export function invalidatePublicCardRows() {
  publicCardsCache.clear()
  publicCardsRevision += 1
}
export function invalidatePublicCardCache() {
  invalidatePublicCardRows()
  publicCountCache.clear()
  publicStats = null
  publicCountries = null
  codexPoolStats = null
}

async function queryPublicCards(query: {
  rarity?: string
  q?: string
  country?: string
  sort: (typeof SORTS)[number]
  limit: number
  offset: number
}) {
  const filters = [eq(cards.cardType, CARD_TYPES.pool)]
  if (query.rarity) filters.push(eq(cards.rarity, query.rarity))
  if (query.country) filters.push(eq(cards.country, query.country))
  if (query.q) filters.push(ilike(cards.name, namePattern(query.q)))
  const where = and(...filters)
  const countKey = JSON.stringify({
    rarity: query.rarity,
    q: query.q,
    country: query.country,
  })
  const cachedTotal =
    publicCountCache.get(countKey) ??
    (!query.rarity && !query.country && !query.q
      ? publicStats?.total
      : undefined)
  const orderBy =
    query.sort === "rarity"
      ? [desc(RARITY_RANK), sql`${cards.pp} desc nulls last`]
      : query.sort === "name"
        ? [asc(cards.name)]
        : [sql`${cards.pp} desc nulls last`]
  orderBy.push(asc(cards.id))
  const rowsPromise = db
    .select()
    .from(cards)
    .where(where)
    .orderBy(...orderBy)
    .limit(query.limit)
    .offset(query.offset)
  const totalPromise =
    cachedTotal == null
      ? db.select({ value: count() }).from(cards).where(where)
      : Promise.resolve([{ value: cachedTotal }])
  const [rows, totalRows] = await Promise.all([rowsPromise, totalPromise])
  const total = Number(totalRows[0]?.value ?? 0)
  if (cachedTotal == null) {
    if (publicCountCache.size >= PUBLIC_CACHE_LIMIT) {
      publicCountCache.delete(publicCountCache.keys().next().value!)
    }
    publicCountCache.set(countKey, total)
  }
  return { rows, total, limit: query.limit, offset: query.offset }
}

async function loadCodexPoolStats(): Promise<CodexPoolStats> {
  if (codexPoolStats) return codexPoolStats
  const rows = await db
    .select({ rarity: cards.rarity, country: cards.country, total: count() })
    .from(cards)
    .where(eq(cards.cardType, CARD_TYPES.pool))
    .groupBy(cards.rarity, cards.country)

  const byRarity: Record<string, number> = {}
  const countries: Record<string, number> = {}
  let total = 0
  for (const row of rows) {
    const value = Number(row.total)
    total += value
    byRarity[row.rarity] = (byRarity[row.rarity] ?? 0) + value
    if (row.country)
      countries[row.country] = (countries[row.country] ?? 0) + value
  }
  codexPoolStats = { total, byRarity, countries }
  return codexPoolStats
}

export async function cardRoutes(app: FastifyInstance) {
  app.get("/cards", async (request, reply) => {
    const parsed = z
      .object({
        rarity: z.string().optional(),
        q: searchQuery,
        country: z.string().max(8).optional(),
        sort: z.enum(SORTS).default("pp"),
        limit: z.coerce.number().int().min(1).max(200).default(48),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .safeParse(request.query)
    if (!parsed.success)
      return badQuery(reply, "卡池查询参数不合法", parsed.error)
    const query = parsed.data

    const key = JSON.stringify(query)
    let data = publicCardsCache.get(key)
    if (!data) {
      const revision = publicCardsRevision
      data = await queryPublicCards(query)
      // 发卡可能在查询期间提交，不能把发卡前的累计数重新写回缓存。
      if (revision === publicCardsRevision) {
        if (publicCardsCache.size >= PUBLIC_CACHE_LIMIT) {
          publicCardsCache.delete(publicCardsCache.keys().next().value!)
        }
        publicCardsCache.set(key, data)
      }
    }
    return { ok: true, data }
  })

  app.get("/cards/stats", async () => {
    if (publicStats) return { ok: true, data: publicStats }
    const rows = await db
      .select({ rarity: cards.rarity, value: count() })
      .from(cards)
      .where(eq(cards.cardType, CARD_TYPES.pool))
      .groupBy(cards.rarity)

    const byRarity: Record<string, number> = {}
    let total = 0
    for (const row of rows) {
      const value = Number(row.value)
      byRarity[row.rarity] = value
      total += value
    }
    publicStats = { total, byRarity }
    return { ok: true, data: publicStats }
  })

  app.get("/cards/countries", async () => {
    if (publicCountries) return { ok: true, data: publicCountries }

    const rows = await db
      .select({ code: cards.country, value: count() })
      .from(cards)
      .where(eq(cards.cardType, CARD_TYPES.pool))
      .groupBy(cards.country)

    publicCountries = rows
      .filter((row): row is { code: string; value: number } => !!row.code)
      .map((row) => ({ code: row.code, total: Number(row.value) }))
      .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code))

    return { ok: true, data: publicCountries }
  })

  app.get("/users/:userId/codex/stats", async (request, reply) => {
    const params = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return

    const [pool, ownedRows] = await Promise.all([
      loadCodexPoolStats(),
      db
        .select({
          rarity: cards.rarity,
          country: cards.country,
          owned: countDistinct(userCards.cardId),
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(
          and(eq(userCards.userId, userId), eq(cards.cardType, CARD_TYPES.pool))
        )
        .groupBy(cards.rarity, cards.country),
    ])

    const byRarity: Record<string, { total: number; owned: number }> = {}
    for (const [rarity, value] of Object.entries(pool.byRarity)) {
      byRarity[rarity] = { total: value, owned: 0 }
    }
    const countries = new Map<
      string,
      { code: string; total: number; owned: number }
    >()
    for (const [code, value] of Object.entries(pool.countries)) {
      countries.set(code, { code, total: value, owned: 0 })
    }

    let owned = 0
    for (const row of ownedRows) {
      const rowOwned = Number(row.owned)
      owned += rowOwned
      const rarity = (byRarity[row.rarity] ??= { total: 0, owned: 0 })
      rarity.owned += rowOwned
      if (row.country) {
        const country = countries.get(row.country) ?? {
          code: row.country,
          total: 0,
          owned: 0,
        }
        country.owned += rowOwned
        countries.set(row.country, country)
      }
    }

    return {
      ok: true,
      data: {
        total: pool.total,
        owned,
        byRarity,
        countries: [...countries.values()].sort(
          (a, b) => b.total - a.total || a.code.localeCompare(b.code)
        ),
      },
    }
  })

  app.get("/users/:userId/codex", async (request, reply) => {
    const params = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return

    const parsed = z
      .object({
        rarity: z.string().optional(),
        q: searchQuery,
        country: z.string().max(8).optional(),
        owned: z.enum(["all", "owned", "unseen"]).default("all"),
        sort: z.enum(SORTS).default("rarity"),
        limit: z.coerce.number().int().min(1).max(200).default(24),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .safeParse(request.query)
    if (!parsed.success)
      return badQuery(reply, "图鉴查询参数不合法", parsed.error)
    const query = parsed.data

    const ownedCards = db
      .selectDistinct({ cardId: userCards.cardId })
      .from(userCards)
      .where(eq(userCards.userId, userId))
      .as("owned_cards")

    const baseFilters = [eq(cards.cardType, CARD_TYPES.pool)]
    if (query.rarity) baseFilters.push(eq(cards.rarity, query.rarity))
    if (query.country) baseFilters.push(eq(cards.country, query.country))
    if (query.q) baseFilters.push(ilike(cards.name, namePattern(query.q)))

    const filters = [...baseFilters]
    if (query.owned === "owned") filters.push(isNotNull(ownedCards.cardId))
    if (query.owned === "unseen") filters.push(isNull(ownedCards.cardId))
    const where = and(...filters)

    const orderBy =
      query.sort === "rarity"
        ? [desc(RARITY_RANK), sql`${cards.pp} desc nulls last`]
        : query.sort === "name"
          ? [asc(cards.name)]
          : [sql`${cards.pp} desc nulls last`]
    orderBy.push(asc(cards.id))

    // ownedCards 已按卡定义去重，一次左连接就能统计筛选范围内的总数和已拥有数。
    const [rows, [{ all, ownedTotal }]] = await Promise.all([
      db
        .select({
          ...getTableColumns(cards),
          owned: sql<boolean>`(${ownedCards.cardId} is not null)`,
        })
        .from(cards)
        .leftJoin(ownedCards, eq(ownedCards.cardId, cards.id))
        .where(where)
        .orderBy(...orderBy)
        .limit(query.limit)
        .offset(query.offset),
      db
        .select({ all: count(), ownedTotal: count(ownedCards.cardId) })
        .from(cards)
        .leftJoin(ownedCards, eq(ownedCards.cardId, cards.id))
        .where(and(...baseFilters)),
    ])
    const total = query.owned === "all" ? all
      : query.owned === "owned" ? ownedTotal : all - ownedTotal

    // 技能属于实例：只给本页已收集的卡取一份实际技能，不把多张同名卡算进图鉴。
    const ownedIds = rows.filter((row) => row.owned).map((row) => row.id)
    const previews = ownedIds.length
      ? await db
          .selectDistinctOn([userCards.cardId], {
            cardId: userCards.cardId,
            skillRefs: userCards.skillRefs,
            serial: userCards.serial,
          })
          .from(userCards)
          .where(
            and(
              eq(userCards.userId, userId),
              inArray(userCards.cardId, ownedIds)
            )
          )
          .orderBy(
            asc(userCards.cardId),
            desc(userCards.obtainedAt),
            desc(userCards.id)
          )
      : []
    const previewById = new Map(
      previews.map(({ cardId, skillRefs, serial }) => [
        cardId,
        { skillRefs, serial },
      ])
    )

    return {
      ok: true,
      data: {
        rows: rows.map((row) => ({
          ...row,
          ownedPreview: previewById.get(row.id) ?? null,
        })),
        total,
        ownedTotal,
        limit: query.limit,
        offset: query.offset,
      },
    }
  })

  app.get("/cards/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params)
    const [row] = await db.select().from(cards).where(eq(cards.id, id)).limit(1)
    if (!row) {
      return reply
        .code(404)
        .send({ ok: false, error: { code: "not_found", message: "卡不存在" } })
    }
    return { ok: true, data: row }
  })

  app.get("/users/:userId/cards", async (request, reply) => {
    const params = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return

    const parsed = z
      .object({
        // 稀有度 / 国家 / 职业 / 属性可多选：逗号分隔，同一个条件里是「或」，不同条件之间是「且」
        rarity: csv(z.string().max(16)),
        q: searchQuery,
        country: csv(
          z
            .string()
            .toUpperCase()
            .regex(/^[A-Z]{2}$/)
        ),
        job: csv(z.enum(JOB_ORDER)),
        /** 带这些属性技能的卡（属性挂在技能上，不挂在卡上） */
        element: csv(z.enum(ELEMENTS)),
        /** 带这个技能的卡 */
        skill: z.string().trim().max(64).optional(),
        minLevel: z.coerce.number().int().min(1).max(200).optional(),
        minPower: z.coerce.number().int().min(1).max(1_000_000).optional(),
        trait: z.string().trim().max(64).optional(),
        isProtected: z.enum(["1", "0", "true", "false"]).optional(),
        /** 只看收藏（星标）的卡 / 只看未收藏的卡 */
        isFavorite: z.enum(["1", "0", "true", "false"]).optional(),
        inExpedition: z.enum(["1", "0", "true", "false"]).optional(),
        foil: z.enum(["1", "0", "true", "false"]).optional(),
        groupDuplicates: z.enum(["1", "0", "true", "false"]).optional(),
        /** 只看有重复的卡（同一张卡 id 名下不止一张实例），统计范围是这个用户的全部卡，不受其他筛选影响 */
        duplicatesOnly: z.enum(["1", "0", "true", "false"]).optional(),
        sort: z.enum(USER_CARD_SORTS).default("recent"),
        order: z.enum(["asc", "desc"]).optional(),
        limit: z.coerce.number().int().min(1).max(60).default(24),
        // 整本读取可合并相邻页，普通分页仍最多 60 张，单次最多 240 张。
        pages: z.coerce.number().int().min(1).max(4).default(1),
        offset: z.coerce.number().int().min(0).default(0),
        ids: z.string().optional(),
        cardType: z
          .enum([CARD_TYPES.pool, CARD_TYPES.hero, CARD_TYPES.mirror])
          .optional(),
        type: z
          .enum([CARD_TYPES.pool, CARD_TYPES.hero, CARD_TYPES.mirror])
          .optional(),
      })
      .safeParse(request.query)
    if (!parsed.success)
      return badQuery(reply, "卡册筛选参数不合法", parsed.error)
    const query = parsed.data

    const filters = [eq(userCards.userId, userId)]
    const locked = await lockedUserCardIds(db, userId)
    if (query.rarity?.length) filters.push(inArray(cards.rarity, query.rarity))
    if (query.q) {
      const term = query.q.toLowerCase()
      const qOr = [ilike(cards.name, namePattern(query.q))]
      const matchedSkillIds = Object.values(SKILLS)
        .filter(
          (skill) =>
            skill.name.toLowerCase().includes(term) ||
            skill.id.toLowerCase().includes(term)
        )
        .map((skill) => skill.id)
      for (const skillId of matchedSkillIds) {
        qOr.push(hasSkill(skillId))
      }
      const matchedTraitIds = (
        Object.entries(TRAITS_CONTENT) as [string, { name: string }][]
      )
        .filter(
          ([id, trait]) =>
            trait.name.toLowerCase().includes(term) ||
            id.toLowerCase().includes(term)
        )
        .map(([id]) => id)
      if (matchedTraitIds.length > 0) {
        qOr.push(
          inArray(
            sql<string>`coalesce(${cards.verifiedTraitId}, ${userCards.trait})`,
            matchedTraitIds
          )
        )
      }
      filters.push(or(...qOr)!)
    }
    if (query.country?.length)
      filters.push(inArray(cards.country, query.country))
    if (query.job?.length) filters.push(inArray(cards.job, query.job))
    if (query.element?.length) {
      const elements = new Set<string>(query.element)
      const ids = Object.values(SKILLS)
        .filter((skill) => elements.has(skill.element))
        .map((skill) => skill.id)
      filters.push(or(...ids.map((id) => hasSkill(id))) ?? sql`false`)
    }
    if (query.skill) filters.push(hasSkill(query.skill))
    if (query.minLevel) filters.push(gte(userCards.level, query.minLevel))
    if (query.trait) {
      filters.push(
        eq(
          sql<string>`coalesce(${cards.verifiedTraitId}, ${userCards.trait})`,
          query.trait
        )
      )
    }
    if (query.isProtected !== undefined) {
      filters.push(
        eq(
          userCards.isProtected,
          query.isProtected === "1" || query.isProtected === "true"
        )
      )
    }
    if (query.isFavorite !== undefined) {
      filters.push(
        eq(
          userCards.isFavorite,
          query.isFavorite === "1" || query.isFavorite === "true"
        )
      )
    }
    if (query.inExpedition !== undefined) {
      const wantExp =
        query.inExpedition === "1" || query.inExpedition === "true"
      if (wantExp) {
        filters.push(
          locked.size > 0
            ? inArray(userCards.id, [...locked])
            : sql`false`
        )
      } else if (locked.size > 0) {
        filters.push(
          sql`not (${inArray(userCards.id, [...locked])})`
        )
      }
    }
    if (query.cardType ?? query.type)
      filters.push(eq(cards.cardType, (query.cardType ?? query.type)!))
    if (query.foil !== undefined)
      filters.push(
        eq(userCards.foil, query.foil === "1" || query.foil === "true")
      )
    // 按实例 id 刷新桌面卡面快照；所有筛选仍限制在当前用户名下。
    if (query.ids) {
      const ids = query.ids
        .split(",")
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
        .slice(0, 60)
      filters.push(inArray(userCards.id, ids.length ? ids : [0]))
    }
    if (query.duplicatesOnly === "1" || query.duplicatesOnly === "true") {
      filters.push(
        inArray(
          userCards.cardId,
          db
            .select({ cardId: userCards.cardId })
            .from(userCards)
            .where(eq(userCards.userId, userId))
            .groupBy(userCards.cardId)
            .having(sql`count(*) > 1`)
        )
      )
    }
    if (query.minPower !== undefined) filters.push(gte(userCards.bp, query.minPower))
    const where = and(...filters)

    const dir = query.order ?? (query.sort === "name" ? "asc" : "desc")
    const isAsc = dir === "asc"
    const orderBy =
      query.sort === "bp"
        ? [
            isAsc ? asc(userCards.bp) : sql`${userCards.bp} desc nulls last`,
            isAsc
              ? sql`${cards.pp} asc nulls last`
              : sql`${cards.pp} desc nulls last`,
          ]
        : query.sort === "rarity"
        ? [
            isAsc ? asc(RARITY_RANK) : desc(RARITY_RANK),
            isAsc
              ? sql`${cards.pp} asc nulls last`
              : sql`${cards.pp} desc nulls last`,
          ]
        : query.sort === "pp"
          ? [
              isAsc
                ? sql`${cards.pp} asc nulls last`
                : sql`${cards.pp} desc nulls last`,
            ]
          : query.sort === "level"
            ? [
                isAsc ? asc(userCards.level) : desc(userCards.level),
                desc(RARITY_RANK),
              ]
            : query.sort === "name"
              ? [isAsc ? asc(cards.name) : desc(cards.name)]
              : [isAsc ? asc(userCards.obtainedAt) : desc(userCards.obtainedAt)]
    orderBy.push(isAsc ? asc(userCards.id) : desc(userCards.id))

    const limit = query.limit * query.pages
    const groupDuplicates =
      query.groupDuplicates === "1" || query.groupDuplicates === "true"

    const selectColumns = {
      ...getTableColumns(cards),
      userCardId: userCards.id,
      uuid: userCards.uuid,
      level: userCards.level,
      constellation: userCards.constellation,
      exp: userCards.exp,
      serial: userCards.serial,
      rollBp: userCards.rollBp,
      ...effectiveTraitColumns,
      subJob: userCards.subJob,
      unlockedSubJobs: userCards.unlockedSubJobs,
      skillRefs: userCards.skillRefs,
      chips: equippedChipsSql,
      foil: userCards.foil,
      foilEffect: userCards.foilEffect,
      isProtected: userCards.isProtected,
      isFavorite: userCards.isFavorite,
      obtainedAt: userCards.obtainedAt,
    }

    const fetchSelected = (extraWhere: ReturnType<typeof and>) =>
      db
        .select(selectColumns)
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(extraWhere)

    type UserCardRow = Awaited<ReturnType<typeof fetchSelected>>[number]
    let rows: UserCardRow[]
    let total: number
    let stackCountById: Map<number, number> | null = null

    if (query.sort === "bp" || query.minPower !== undefined) await ensureUserCardBp(userId)

    if (groupDuplicates) {
      // 折叠重复要看到整本卡才能分组：先只取分组和排序要用的几列，在内存里排好这一页要的 id，
      // 再按 id 取整行，卡多的账号翻一页不用把整库的技能和词条都拉回来。
      const light = await db
        .select({
          userCardId: userCards.id,
          id: cards.id,
          foil: userCards.foil,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(where)
        .orderBy(...orderBy)

      const groups: { row: (typeof light)[number]; count: number }[] = []
      const groupIndexByKey = new Map<string, number>()
      for (const item of light) {
        const key = `${item.id}:${item.foil ? 1 : 0}`
        const existingIdx = groupIndexByKey.get(key)
        if (existingIdx === undefined) {
          groupIndexByKey.set(key, groups.length)
          groups.push({ row: item, count: 1 })
        } else {
          groups[existingIdx]!.count += 1
        }
      }
      total = groups.length
      const pageGroups = groups.slice(query.offset, query.offset + limit)
      stackCountById = new Map(
        pageGroups.map((g) => [g.row.userCardId, g.count])
      )
      const pageEntries = pageGroups.map((g) => g.row)

      const pageIds = pageEntries.map((row) => row.userCardId)
      const full = pageIds.length
        ? await fetchSelected(
            and(eq(userCards.userId, userId), inArray(userCards.id, pageIds))
          )
        : []
      const fullById = new Map(full.map((row) => [row.userCardId, row]))
      rows = pageIds.flatMap((id) => {
        const row = fullById.get(id)
        return row ? [row] : []
      })
    } else {
      // 只对当前页的实例展开芯片信息。
      const page = db
        .select({ id: userCards.id })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(where)
        .orderBy(...orderBy)
        .limit(limit)
        .offset(query.offset)
      rows = await fetchSelected(inArray(userCards.id, page)).orderBy(...orderBy)
      total = query.offset + rows.length
      if (rows.length === limit || (query.offset > 0 && !rows.length)) {
        const [result] = await db
          .select({ value: count() })
          .from(userCards)
          .innerJoin(cards, eq(cards.id, userCards.cardId))
          .where(where)
        total = Number(result.value)
      }
    }

    const isHeroRow = (row: UserCardRow) =>
      row.cardType === CARD_TYPES.hero || isHeroCardId(row.id)
    const [listed, heroResonanceBp] = await Promise.all([
      listedUserCardIds(db, rows.map((row) => row.userCardId)),
      rows.some(isHeroRow) ? loadResonanceTotalBp(db, userId) : undefined,
    ])

    return {
      ok: true,
      data: {
        // 编队页要据此标出「已上架 / 出征中」，避免一键编队后才在开战时被拒
        rows: rows.map((row) => ({
          ...row,
          ...(heroResonanceBp && isHeroRow(row) ? { resonance: heroResonanceBp } : {}),
          listed: listed.has(row.userCardId),
          locked: locked.has(row.userCardId),
          ...(stackCountById
            ? { stackCount: stackCountById.get(row.userCardId) ?? 1 }
            : {}),
        })),
        total,
        limit,
        offset: query.offset,
      },
    }
  })

  /** 批量/单张设置卡牌的手动保护锁与收藏星标 */
  app.patch("/users/:userId/cards/marks", async (request, reply) => {
    const params = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return

    const body = z
      .object({
        userCardIds: z.array(z.number().int().positive()).min(1).max(200),
        isProtected: z.boolean().optional(),
        isFavorite: z.boolean().optional(),
      })
      .refine(
        (b) => b.isProtected !== undefined || b.isFavorite !== undefined,
        "至少需要指定 isProtected 或 isFavorite"
      )
      .safeParse(request.body)

    if (!body.success) {
      return badQuery(reply, "标记参数不合法", body.error)
    }

    const uniqueIds = [...new Set(body.data.userCardIds)]
    const owned = await db
      .select({ id: userCards.id })
      .from(userCards)
      .where(and(eq(userCards.userId, userId), inArray(userCards.id, uniqueIds)))

    if (owned.length !== uniqueIds.length) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "有卡不在这个账号的卡册里" },
      })
    }

    const patch: { isProtected?: boolean; isFavorite?: boolean } = {}
    if (body.data.isProtected !== undefined)
      patch.isProtected = body.data.isProtected
    if (body.data.isFavorite !== undefined)
      patch.isFavorite = body.data.isFavorite

    await db
      .update(userCards)
      .set(patch)
      .where(and(eq(userCards.userId, userId), inArray(userCards.id, uniqueIds)))

    return {
      ok: true,
      data: {
        updatedIds: uniqueIds,
        ...patch,
      },
    }
  })

  /** 公开单卡档案查询：按实例 UUID 返回完整卡面、属性、芯片、特质、共鸣与挂牌信息；若当前登录者为持有者，附带 isOwner 与个人操作态 */
  app.get("/cards/by-uuid/:uuid", async (request, reply) => {
    const parsed = z.object({ uuid: z.string().uuid() }).safeParse(request.params)
    if (!parsed.success) {
      return badQuery(reply, "卡牌编号格式不正确", parsed.error)
    }

    const [row] = await db
      .select({
        ...getTableColumns(cards),
        userCardId: userCards.id,
        uuid: userCards.uuid,
        ownerId: userCards.userId,
        ownerName: users.username,
        ownerPublicId: users.publicId,
        level: userCards.level,
        constellation: userCards.constellation,
        exp: userCards.exp,
        serial: userCards.serial,
        rollBp: userCards.rollBp,
        ...effectiveTraitColumns,
        subJob: userCards.subJob,
        unlockedSubJobs: userCards.unlockedSubJobs,
        skillRefs: userCards.skillRefs,
        skillRerollCount: userCards.skillRerollCount,
        chips: equippedChipsSql,
        foil: userCards.foil,
        foilEffect: userCards.foilEffect,
        isProtected: userCards.isProtected,
        isFavorite: userCards.isFavorite,
        obtainedAt: userCards.obtainedAt,
      })
      .from(userCards)
      .innerJoin(cards, eq(cards.id, userCards.cardId))
      .innerJoin(users, eq(users.id, userCards.userId))
      .where(eq(userCards.uuid, parsed.data.uuid))
      .limit(1)

    if (!row) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "找不到这张卡，可能已被分解或不存在" },
      })
    }

    const viewerId = readSessionUser(request)
    const isOwner = Boolean(viewerId && viewerId === row.ownerId)

    const [listing] = await db
      .select({
        id: marketListings.id,
        price: marketListings.price,
        createdAt: marketListings.createdAt,
      })
      .from(marketListings)
      .where(and(eq(marketListings.userCardId, row.userCardId), eq(marketListings.status, "active")))
      .limit(1)

    const isHero = row.cardType === CARD_TYPES.hero || isHeroCardId(row.id)
    let resonance: { records: (ResonanceRecord & { sourceCardName?: string })[]; summary: ReturnType<typeof summarizeResonance> } | null = null
    if (isHero) {
      const resRows = await db
        .select({
          sourceCardId: heroResonance.sourceCardId,
          sourceCardName: cards.name,
          attribute: heroResonance.attribute,
          valueBp: heroResonance.valueBp,
          slot: heroResonance.slot,
        })
        .from(heroResonance)
        .leftJoin(cards, eq(cards.id, heroResonance.sourceCardId))
        .where(eq(heroResonance.userId, row.ownerId))
        .orderBy(asc(heroResonance.slot), asc(heroResonance.createdAt))
      const records = resRows.map((item) => ({
        sourceCardId: item.sourceCardId,
        sourceCardName: item.sourceCardName ?? undefined,
        attribute: item.attribute as ResonanceAttribute,
        valueBp: item.valueBp,
        slot: item.slot,
      }))
      resonance = { records, summary: summarizeResonance(records) }
    }

    const [activeStats] = await db
      .select({
        activeTotal: sql<number>`count(*)::int`,
        activeHolders: sql<number>`count(distinct ${userCards.userId})::int`,
      })
      .from(userCards)
      .where(eq(userCards.cardId, row.id))

    const [everStats] = await db
      .select({
        everPulledUsers: sql<number>`count(distinct ${ledgerEntries.userId})::int`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.kind, "card"),
          eq(ledgerEntries.ref, row.id),
          sql`${ledgerEntries.delta} > 0`,
        ),
      )

    let ownerTorn: { total: number; dismantled: number; recycled: number; fused: number } | null = null
    if (isOwner) {
      const [tornRow] = await db
        .select({
          total: sql<number>`coalesce(sum(-${ledgerEntries.delta}), 0)::int`,
          dismantled: sql<number>`coalesce(sum(case when ${ledgerEntries.source} = 'dismantle' then -${ledgerEntries.delta} else 0 end), 0)::int`,
          recycled: sql<number>`coalesce(sum(case when ${ledgerEntries.source} = 'npc-recycle' then -${ledgerEntries.delta} else 0 end), 0)::int`,
          fused: sql<number>`coalesce(sum(case when ${ledgerEntries.source} = 'fuse' then -${ledgerEntries.delta} else 0 end), 0)::int`,
        })
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.userId, row.ownerId),
            eq(ledgerEntries.kind, "card"),
            eq(ledgerEntries.ref, row.id),
            sql`${ledgerEntries.delta} < 0`,
            inArray(ledgerEntries.source, ["dismantle", "npc-recycle", "fuse"]),
          ),
        )
      ownerTorn = {
        total: tornRow?.total ?? 0,
        dismantled: tornRow?.dismantled ?? 0,
        recycled: tornRow?.recycled ?? 0,
        fused: tornRow?.fused ?? 0,
      }
    }

    // 公开访问只返回卡面流转流水（kind = 'card'），不暴露他人的金币/经验池/精华消耗明细；
    // 持有者本人可额外看到自己对这张卡的养成记录（不回溯前任持有者的资源流水）。
    const historyWhere = viewerId
      ? and(
          eq(ledgerEntries.userCardId, row.userCardId),
          or(eq(ledgerEntries.kind, "card"), eq(ledgerEntries.userId, viewerId)),
        )
      : and(eq(ledgerEntries.userCardId, row.userCardId), eq(ledgerEntries.kind, "card"))

    const historyRows = await db
      .select({
        id: ledgerEntries.id,
        kind: ledgerEntries.kind,
        delta: ledgerEntries.delta,
        source: ledgerEntries.source,
        actorName: users.username,
        actorPublicId: users.publicId,
        createdAt: ledgerEntries.createdAt,
      })
      .from(ledgerEntries)
      .leftJoin(users, eq(users.id, ledgerEntries.userId))
      .where(historyWhere)
      .orderBy(desc(ledgerEntries.id))
      .limit(25)

    let locked = false
    let deckSlot: number | null = null
    if (isOwner) {
      const lockedSet = await lockedUserCardIds(db, row.ownerId)
      locked = lockedSet.has(row.userCardId)
      const [slotRow] = await db
        .select({ slot: deckSlots.slot })
        .from(deckSlots)
        .where(and(eq(deckSlots.userId, row.ownerId), eq(deckSlots.userCardId, row.userCardId)))
        .limit(1)
      deckSlot = slotRow?.slot ?? null
    }

    const { ownerId: _ownerId, ownerName, ownerPublicId, skillRerollCount, isProtected, isFavorite, ...cardData } = row

    return {
      ok: true,
      data: {
        card: {
          ...cardData,
          ...(isHero && resonance && resonance.records.length > 0
            ? { resonance: resonance.summary.totalBpByAttr }
            : {}),
          listed: Boolean(listing),
          locked,
          isProtected: isOwner ? isProtected : false,
          isFavorite: isOwner ? isFavorite : false,
          ...(isOwner ? { skillRerollCount } : {}),
        },
        isOwner,
        owner: {
          username: ownerName,
          publicId: ownerPublicId,
          ...(isOwner ? { userId: _ownerId } : {}),
        },
        listing: listing ?? null,
        deckSlot,
        resonance,
        circulation: {
          pulledTotal: row.pulled,
          activeTotal: activeStats?.activeTotal ?? 0,
          activeHolders: activeStats?.activeHolders ?? 0,
          everPulledUsers: everStats?.everPulledUsers ?? 0,
          ownerTorn,
        },
        history: historyRows,
      },
    }
  })
}
