import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import { constellationShardCost } from "@choke/shared/economy"
import { shardItemId } from "@choke/shared/items"
import {
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
  RESONANCE_VALUE_BP,
  resonanceAttributeOf,
  summarizeResonance,
  type ResonanceAttribute,
  type ResonanceRecord,
} from "@choke/shared/resonance"
import type { Job } from "@choke/shared/types"

import { requireSelf } from "../../auth/guard"
import { constellationCap, isHeroCardId, type Rarity } from "../../shared/cards"
import { db } from "../../db/client"
import { EXPEDITION_LOCK_MESSAGE, anyLocked, lockedUserCardIds } from "../../expedition/locks"
import { cards, deckSlots, heroResonance, marketListings, userCards } from "../../db/schema"
import { loadItems, spendItems } from "../../items"
import { recordLedger } from "../../ledger"
import { recordQuestEvent } from "../../quest-events"
import { TxAbort, lockUser, runTx, type Tx } from "../../tx"
import { requireFeature } from "../../unlocks"
import { removeUserCard, cardColumns, paramsSchema, loadCard } from "./shared"

async function loadFuel(userId: string, excludeUserCardId: number) {
  const groups = await db
    .select({ cardId: userCards.cardId })
    .from(userCards)
    .where(eq(userCards.userId, userId))
    .groupBy(userCards.cardId)
    .having(sql`count(*) > 1`)

  const ids = groups.map((group) => group.cardId)
  if (ids.length === 0) return []

  return db
    .select(cardColumns)
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(
      and(
        eq(userCards.userId, userId),
        inArray(userCards.cardId, ids),
        ne(userCards.id, excludeUserCardId),
      ),
    )
    .orderBy(desc(cards.pp), asc(userCards.id))
    .limit(60)
}

const constellationBodySchema = z
  .object({
    materialUserCardId: z.number().int().positive().optional(),
    useShards: z.boolean().optional(),
  })
  .optional()

async function loadResonance(executor: Tx | typeof db, userId: string): Promise<ResonanceRecord[]> {
  const rows = await executor
    .select({
      sourceCardId: heroResonance.sourceCardId,
      attribute: heroResonance.attribute,
      valueBp: heroResonance.valueBp,
      slot: heroResonance.slot,
    })
    .from(heroResonance)
    .where(eq(heroResonance.userId, userId))
    .orderBy(asc(heroResonance.slot), asc(heroResonance.createdAt))
  return rows.map((row) => ({
    sourceCardId: row.sourceCardId,
    attribute: row.attribute as ResonanceAttribute,
    valueBp: row.valueBp,
    slot: row.slot,
  }))
}

export function registerFuseRoutes(app: FastifyInstance) {
  /** 本体卡吞噬共鸣记录与汇总 */
  app.get("/users/:userId/resonance", async (request, reply) => {
    const { userId: paramUserId } = z.object({ userId: z.string() }).parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return
    const records = await loadResonance(db, userId)
    return {
      ok: true,
      data: {
        records,
        summary: summarizeResonance(records),
      },
    }
  })

  /** 可作为融合材料的重复卡 */
  app.get("/users/:userId/cards/:userCardId/fuel", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const { userCardId } = params
    const target = await loadCard(userId, userCardId)
    if (!target) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "卡不在这个账号的卡册里" },
      })
    }
    return { ok: true, data: { rows: await loadFuel(userId, userCardId) } }
  })

  app.post("/users/:userId/cards/:userCardId/constellation", async (request, reply) => {
    const params = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "fuse"))) return
    const body = constellationBodySchema.parse(request.body)
    const { userCardId } = params
    const target = await loadCard(userId, userCardId)
    if (!target) {
      return reply.code(404).send({
        ok: false,
        error: { code: "not_found", message: "卡不在这个账号的卡册里" },
      })
    }

    const hero = target.cardType === "hero" || isHeroCardId(target.id)
    const cap = constellationCap(hero)
    if (target.constellation >= cap) {
      return reply.code(400).send({
        ok: false,
        error: { code: "max_constellation", message: "已经满命座" },
      })
    }

    if (hero) {
      const materialUserCardId = body?.materialUserCardId
      if (!materialUserCardId) {
        return reply.code(400).send({
          ok: false,
          error: { code: "missing_material", message: "本体卡升命座需要选择一张镜像卡作为材料" },
        })
      }
      if (materialUserCardId === userCardId) {
        return reply.code(400).send({
          ok: false,
          error: { code: "invalid_material", message: "不能吞噬自己" },
        })
      }

      const result = await runTx(reply, async (tx) => {
        await lockUser(tx, userId)

        const [freshTarget] = await tx
          .select({ id: userCards.id, constellation: userCards.constellation })
          .from(userCards)
          .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))
          .limit(1)
        if (!freshTarget) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
        if (freshTarget.constellation >= cap) {
          throw new TxAbort(400, "max_constellation", "已经满命座")
        }

        const [material] = await tx
          .select({
            id: userCards.id,
            cardId: userCards.cardId,
            cardType: cards.cardType,
            job: cards.job,
          })
          .from(userCards)
          .innerJoin(cards, eq(cards.id, userCards.cardId))
          .where(and(eq(userCards.id, materialUserCardId), eq(userCards.userId, userId)))
          .limit(1)
        if (!material) {
          throw new TxAbort(404, "material_not_found", "材料卡不在这个账号的卡册里")
        }
        if (material.cardType !== "mirror") {
          throw new TxAbort(400, "invalid_material", "本体卡命座只能吞噬镜像卡")
        }

        const existing = await loadResonance(tx, userId)
        if (existing.some((r) => r.sourceCardId === material.cardId)) {
          throw new TxAbort(409, "duplicate_source", "同一玩家的镜像卡只能提供一次共鸣")
        }

        const attr = resonanceAttributeOf(material.job as Job)
        const attrCount = existing.filter((r) => r.attribute === attr).length
        const capped = attrCount >= RESONANCE_ATTR_CAP || existing.length >= RESONANCE_TOTAL_CAP

        await removeUserCard(tx, userId, material.id)

        const nextSlot = freshTarget.constellation + 1
        const [upgraded] = await tx
          .update(userCards)
          .set({ constellation: nextSlot })
          .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId), lt(userCards.constellation, cap)))
          .returning({ constellation: userCards.constellation })
        if (!upgraded) {
          throw new TxAbort(400, "max_constellation", "已经满命座")
        }

        let addedResonance: ResonanceRecord | null = null
        if (!capped) {
          addedResonance = {
            sourceCardId: material.cardId,
            attribute: attr,
            valueBp: RESONANCE_VALUE_BP,
            slot: nextSlot,
          }
          await tx.insert(heroResonance).values({
            userId,
            sourceCardId: addedResonance.sourceCardId,
            attribute: addedResonance.attribute,
            valueBp: addedResonance.valueBp,
            slot: addedResonance.slot,
          })
        }

        await recordLedger(
          tx,
          userId,
          [{ kind: "card", ref: material.cardId, delta: -1, userCardId: material.id }],
          { source: "resonance", sourceRef: String(userCardId) },
        )
        await recordQuestEvent(tx, userId, "fuse")
        await recordQuestEvent(tx, userId, "constellation", { value: upgraded.constellation })

        const resonance = await loadResonance(tx, userId)
        return {
          consumedUserCardId: material.id,
          constellation: upgraded.constellation,
          resonance,
          summary: summarizeResonance(resonance),
          addedResonance,
          capped,
        }
      })
      if (!result) return

      return {
        ok: true,
        data: {
          card: await loadCard(userId, userCardId),
          ...result,
        },
      }
    }

    if (!hero && body?.useShards) {
      const rarity = target.rarity as Rarity
      const shardId = shardItemId(rarity)
      const cost = constellationShardCost(rarity)

      const shardResult = await runTx(reply, async (tx) => {
        await lockUser(tx, userId)
        await spendItems(tx, userId, [{ itemId: shardId, count: cost }])
        const upgraded = await tx
          .update(userCards)
          .set({ constellation: sql`${userCards.constellation} + 1` })
          .where(
            and(
              eq(userCards.id, userCardId),
              eq(userCards.userId, userId),
              lt(userCards.constellation, cap),
            ),
          )
          .returning({ id: userCards.id, constellation: userCards.constellation })
        if (upgraded.length === 0) {
          throw new TxAbort(400, "max_constellation", "已经满命座")
        }
        await recordLedger(
          tx,
          userId,
          [{ kind: "item", ref: shardId, delta: -cost }],
          { source: "fuse", sourceRef: String(userCardId) },
        )
        await recordQuestEvent(tx, userId, "fuse")
        await recordQuestEvent(tx, userId, "constellation", { value: upgraded[0]!.constellation })
        return { items: await loadItems(userId, tx) }
      })
      if (!shardResult) return

      return {
        ok: true,
        data: {
          card: await loadCard(userId, userCardId),
          items: shardResult.items,
        },
      }
    }

    const duplicates = await db
      .select({ id: userCards.id, isProtected: userCards.isProtected })
      .from(userCards)
      .where(
        and(
          eq(userCards.userId, userId),
          eq(userCards.cardId, target.id),
          ne(userCards.id, userCardId),
        ),
      )
      .orderBy(asc(userCards.level), asc(userCards.id))
    const locked = await lockedUserCardIds(db, userId)
    const preferredId = body?.materialUserCardId
    const duplicate = preferredId
      ? duplicates.find((row) => row.id === preferredId && !locked.has(row.id) && !row.isProtected)
      : duplicates.find((row) => !locked.has(row.id) && !row.isProtected)

    if (!duplicate) {
      if (duplicates.some((row) => row.isProtected && (!preferredId || row.id === preferredId))) {
        return reply.code(400).send({
          ok: false,
          error: { code: "card_protected", message: "同名卡已锁定保护，请先解锁后再用于突破" },
        })
      }
      if (duplicates.length > 0 && (!preferredId || duplicates.some((row) => row.id === preferredId))) {
        return reply.code(400).send({
          ok: false,
          error: { code: "in_expedition", message: EXPEDITION_LOCK_MESSAGE },
        })
      }
      return reply.code(400).send({
        ok: false,
        error: { code: "no_duplicate", message: "没有同名卡可以消耗" },
      })
    }

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      if (await anyLocked(tx, userId, [duplicate.id])) {
        throw new TxAbort(400, "in_expedition", EXPEDITION_LOCK_MESSAGE)
      }
      const consumed = await tx
        .delete(userCards)
        .where(and(eq(userCards.id, duplicate.id), eq(userCards.userId, userId)))
        .returning({ id: userCards.id })
      if (consumed.length === 0) {
        throw new TxAbort(400, "no_duplicate", "没有同名卡可以消耗")
      }
      await tx.delete(deckSlots).where(eq(deckSlots.userCardId, duplicate.id))
      await tx
        .update(marketListings)
        .set({ status: "cancelled" })
        .where(eq(marketListings.userCardId, duplicate.id))
      await recordLedger(
        tx,
        userId,
        [{ kind: "card", ref: target.id, delta: -1, userCardId: duplicate.id }],
        { source: "fuse", sourceRef: String(userCardId) },
      )
      const upgraded = await tx
        .update(userCards)
        .set({ constellation: sql`${userCards.constellation} + 1` })
        .where(
          and(
            eq(userCards.id, userCardId),
            eq(userCards.userId, userId),
            lt(userCards.constellation, cap),
          ),
        )
        .returning({ id: userCards.id, constellation: userCards.constellation })
      if (upgraded.length === 0) {
        throw new TxAbort(400, "max_constellation", "已经满命座")
      }
      await recordQuestEvent(tx, userId, "fuse")
      await recordQuestEvent(tx, userId, "constellation", { value: upgraded[0]!.constellation })
      return true
    })
    if (!result) return

    return {
      ok: true,
      data: {
        card: await loadCard(userId, userCardId),
        consumedUserCardId: duplicate.id,
      },
    }
  })
}
