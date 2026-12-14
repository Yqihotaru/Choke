import { and, desc, eq, gt, gte, inArray, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import {
  MARKET_LISTING_TTL_MS,
  MARKET_MAX_PRICE,
  marketListingFees,
  marketTradeTax,
} from "@choke/shared/economy"
import { CHIP_MAX_LEVEL, chipDismantleMaterial, chipUpgradeCost, loadoutError, MOD_SLOT_COUNT, type ChipStars, type SubStat } from "@choke/shared/mod-chips/rules"
import { chipView, type ModChipListingView, type ModChipView } from "@choke/shared/mod-chips/view"
import type { Mod } from "@choke/shared/types"

import { requireSelf, requireSession } from "../auth/guard"
import { db } from "../db/client"
import { modChipListings, userCardModSlots, userCards, userModChips, users } from "../db/schema"
import { anyLocked, EXPEDITION_LOCK_MESSAGE, listedUserCardIds } from "../expedition/locks"
import { recordLedger } from "../ledger"
import { TxAbort, lockUser, runTx, type Tx } from "../tx"
import { requireFeature } from "../unlocks"

type Exec = typeof db | Tx

const userParams = z.object({ userId: z.string() })
const chipParams = z.object({ userId: z.string(), chipId: z.coerce.number().int().positive() })
const listingParams = z.object({ userId: z.string(), listingId: z.coerce.number().int().positive() })
const cardSlotsParams = z.object({ userId: z.string(), userCardId: z.coerce.number().int().positive() })

/** 查芯片的完整视图：装在哪张卡的哪个槽、是否挂在市场上 */
async function loadChipViews(exec: Exec, userId: string, chipId?: number | number[]): Promise<ModChipView[]> {
  const rows = await exec
    .select({
      chip: userModChips,
      userCardId: userCardModSlots.userCardId,
      slot: userCardModSlots.slot,
      listingId: modChipListings.id,
    })
    .from(userModChips)
    .leftJoin(userCardModSlots, eq(userCardModSlots.chipId, userModChips.id))
    .leftJoin(
      modChipListings,
      and(eq(modChipListings.chipId, userModChips.id), eq(modChipListings.status, "active")),
    )
    .where(
      chipId === undefined
        ? eq(userModChips.userId, userId)
        : and(
            eq(userModChips.userId, userId),
            Array.isArray(chipId) ? inArray(userModChips.id, chipId) : eq(userModChips.id, chipId),
          ),
    )
    .orderBy(desc(userModChips.id))
  return rows.map((row) =>
    chipView({
      id: row.chip.id,
      kind: row.chip.kind as Mod,
      stars: row.chip.stars as ChipStars,
      level: row.chip.level,
      bound: row.chip.bound,
      subs: row.chip.subs as { stat: SubStat; init: number }[],
      equipped: row.userCardId === null || row.slot === null ? null : { userCardId: row.userCardId, slot: row.slot },
      listingId: row.listingId,
    }),
  )
}

async function loadOneChip(exec: Exec, userId: string, chipId: number): Promise<ModChipView> {
  const [view] = await loadChipViews(exec, userId, chipId)
  if (!view) throw new TxAbort(404, "not_found", "这颗芯片不在你的背包里")
  return view
}

function listingRowsWhere(now: number) {
  return and(eq(modChipListings.status, "active"), gt(modChipListings.createdAt, new Date(now - MARKET_LISTING_TTL_MS)))
}

export async function modChipRoutes(app: FastifyInstance) {
  app.get("/users/:userId/mod-chips", async (request, reply) => {
    const params = userParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const [wallet] = await db.select({ material: users.modMaterial }).from(users).where(eq(users.id, userId)).limit(1)
    return { ok: true, data: { material: wallet?.material ?? 0, chips: await loadChipViews(db, userId) } }
  })

  app.post("/users/:userId/mod-chips/:chipId/upgrade", async (request, reply) => {
    const params = chipParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const chip = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const current = await loadOneChip(tx, userId, params.chipId)
      if (current.listed) throw new TxAbort(400, "chip_listed", "挂在市场上的芯片先下架再升级")
      if (current.level >= CHIP_MAX_LEVEL[current.stars]) throw new TxAbort(400, "max_level", "已经满级")
      const cost = chipUpgradeCost(current.level + 1)
      const [wallet] = await tx
        .update(users)
        .set({
          coins: sql`${users.coins} - ${cost.coins}`,
          modMaterial: sql`${users.modMaterial} - ${cost.material}`,
        })
        .where(and(eq(users.id, userId), gte(users.coins, cost.coins), gte(users.modMaterial, cost.material)))
        .returning({ id: users.id })
      if (!wallet) {
        throw new TxAbort(400, "not_enough", `金币或升级素材不足：需要 ${cost.coins} 金币、${cost.material} 素材`)
      }
      await recordLedger(tx, userId, [{ kind: "coins", delta: -cost.coins }], {
        source: "mod-chip-upgrade",
        sourceRef: String(current.id),
      })
      // 升级只拉满既有小词条数值；强化到 Lv1 即绑定
      await tx
        .update(userModChips)
        .set({ level: current.level + 1, bound: true })
        .where(eq(userModChips.id, current.id))
      return loadOneChip(tx, userId, current.id)
    })
    if (!chip) return
    return { ok: true, data: chip }
  })

  app.post("/users/:userId/mod-chips/:chipId/dismantle", async (request, reply) => {
    const params = chipParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const current = await loadOneChip(tx, userId, params.chipId)
      if (current.equipped) throw new TxAbort(400, "chip_equipped", "先从卡上卸下再分解")
      if (current.listed) throw new TxAbort(400, "chip_listed", "挂在市场上的芯片先下架再分解")
      const material = chipDismantleMaterial(current.level)
      await tx.delete(userModChips).where(eq(userModChips.id, current.id))
      await tx.update(users).set({ modMaterial: sql`${users.modMaterial} + ${material}` }).where(eq(users.id, userId))
      return { id: current.id, material }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  /** 整张卡的 3 个槽位一次写入：芯片必须在背包里、没挂单、没装在别的卡上，并且组合合法 */
  app.put("/users/:userId/user-cards/:userCardId/mod-slots", async (request, reply) => {
    const params = cardSlotsParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    const body = z
      .object({ slots: z.array(z.number().int().positive().nullable()).length(MOD_SLOT_COUNT) })
      .safeParse(request.body)
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_request", message: "槽位格式不对" } })
    }
    const wanted = body.data.slots
    const chipIds = wanted.filter((id): id is number => id !== null)
    const data = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [owned] = await tx
        .select({ id: userCards.id })
        .from(userCards)
        .where(and(eq(userCards.id, params.userCardId), eq(userCards.userId, userId)))
        .limit(1)
      if (!owned) throw new TxAbort(404, "not_found", "卡不在这个账号的卡册里")
      if (await anyLocked(tx, userId, [params.userCardId])) throw new TxAbort(400, "in_expedition", EXPEDITION_LOCK_MESSAGE)
      if ((await listedUserCardIds(tx, [params.userCardId])).size > 0) {
        throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能改芯片，先下架或撤回")
      }
      if (new Set(chipIds).size !== chipIds.length) throw new TxAbort(400, "duplicate_chip", "同一颗芯片不能放进两个槽")

      const chips = chipIds.length
        ? await loadChipViews(tx, userId, chipIds)
        : []
      const byId = new Map(chips.map((chip) => [chip.id, chip]))
      for (const id of chipIds) {
        const chip = byId.get(id)
        if (!chip) throw new TxAbort(400, "bad_chip", "有芯片不在你的背包里")
        if (chip.listed) throw new TxAbort(400, "chip_listed", `${chip.kind} 芯片正在市场上挂着，先下架`)
        const onOther = chip.equipped && chip.equipped.userCardId !== params.userCardId
        if (onOther) throw new TxAbort(400, "chip_in_use", `${chip.kind} 芯片已经装在别的卡上`)
      }

      const kinds = chipIds.map((id) => byId.get(id)!.kind)
      const conflict = loadoutError(kinds)
      if (conflict) throw new TxAbort(400, "mod_conflict", conflict)

      await tx.delete(userCardModSlots).where(eq(userCardModSlots.userCardId, params.userCardId))
      const rows = wanted.flatMap((chipId, slot) => (chipId === null ? [] : [{ userCardId: params.userCardId, slot, chipId }]))
      if (rows.length > 0) await tx.insert(userCardModSlots).values(rows)
      return { userCardId: params.userCardId, mods: kinds }
    })
    if (!data) return
    return { ok: true, data }
  })

  app.post("/users/:userId/mod-chips/:chipId/list", async (request, reply) => {
    const params = chipParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const body = z.object({ price: z.int().min(1).max(MARKET_MAX_PRICE) }).safeParse(request.body)
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: { code: "bad_price", message: `价格需在 1 ~ ${MARKET_MAX_PRICE} 金币之间` } })
    }
    const price = body.data.price
    const data = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const current = await loadOneChip(tx, userId, params.chipId)
      if (current.equipped) throw new TxAbort(400, "chip_equipped", "先从卡上卸下再挂单")
      if (current.bound) throw new TxAbort(400, "chip_bound", "已经强化过的芯片绑定，不能交易")
      if (current.listed) throw new TxAbort(400, "chip_listed", "这颗芯片已经在市场上了")
      const { listTax, deposit, upfrontTotal } = marketListingFees(price)
      if (upfrontTotal > 0) {
        const [wallet] = await tx
          .update(users)
          .set({ coins: sql`${users.coins} - ${upfrontTotal}` })
          .where(and(eq(users.id, userId), gte(users.coins, upfrontTotal)))
          .returning({ id: users.id })
        if (!wallet) throw new TxAbort(400, "not_enough", `上架税与押金不足：需要 ${upfrontTotal} 金币（税 ${listTax} + 押金 ${deposit}）`)
        await recordLedger(tx, userId, [{ kind: "coins", delta: -upfrontTotal }], {
          source: "mod-chip-list",
          sourceRef: String(current.id),
        })
      }
      const [listing] = await tx
        .insert(modChipListings)
        .values({ sellerId: userId, chipId: current.id, price, deposit })
        .returning({ id: modChipListings.id })
      return { id: listing!.id, chipId: current.id, price, deposit }
    })
    if (!data) return
    return { ok: true, data }
  })

  app.delete("/users/:userId/mod-chips/listings/:listingId", async (request, reply) => {
    const params = listingParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const data = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const [listing] = await tx
        .update(modChipListings)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(modChipListings.id, params.listingId),
            eq(modChipListings.sellerId, userId),
            eq(modChipListings.status, "active"),
          ),
        )
        .returning({ id: modChipListings.id, deposit: modChipListings.deposit })
      if (!listing) throw new TxAbort(404, "not_found", "这条上架已经不存在")
      if (listing.deposit > 0) {
        await tx.update(users).set({ coins: sql`${users.coins} + ${listing.deposit}` }).where(eq(users.id, userId))
        await recordLedger(tx, userId, [{ kind: "coins", delta: listing.deposit }], {
          source: "mod-chip-deposit-refund",
          sourceRef: String(listing.id),
        })
      }
      return { id: listing.id, depositRefunded: listing.deposit }
    })
    if (!data) return
    return { ok: true, data }
  })

  app.get("/mod-chips/listings", async (request, reply) => {
    if (!requireSession(request, reply)) return
    const rows = await db
      .select({
        listing: modChipListings,
        chip: userModChips,
      })
      .from(modChipListings)
      .innerJoin(userModChips, eq(userModChips.id, modChipListings.chipId))
      .where(listingRowsWhere(Date.now()))
      .orderBy(desc(modChipListings.id))
      .limit(80)
    const data: ModChipListingView[] = rows.map((row) => ({
      id: row.listing.id,
      sellerId: row.listing.sellerId,
      price: row.listing.price,
      deposit: row.listing.deposit,
      createdAt: row.listing.createdAt.toISOString(),
      chip: chipView({
        id: row.chip.id,
        kind: row.chip.kind as Mod,
        stars: row.chip.stars as ChipStars,
        level: row.chip.level,
        bound: row.chip.bound,
        subs: row.chip.subs as { stat: SubStat; init: number }[],
        equipped: null,
        listingId: row.listing.id,
      }),
    }))
    return { ok: true, data }
  })

  app.post("/users/:userId/mod-chips/listings/:listingId/buy", async (request, reply) => {
    const params = listingParams.parse(request.params)
    const userId = requireSelf(request, reply, params.userId)
    if (!userId) return
    if (!(await requireFeature(reply, userId, "market"))) return
    const result = await runTx(reply, async (tx) => {
      // 先按账户顺序加锁，再以 active 为条件抢占，和撤单、封存保持相同锁序。
      const [listing] = await tx
        .select()
        .from(modChipListings)
        .where(eq(modChipListings.id, params.listingId))
        .limit(1)
      if (listing?.status === "expired") {
        throw new TxAbort(400, "listing_expired", "这条上架已超过 7 天，已自动取消")
      }
      if (listing?.status !== "active") throw new TxAbort(404, "not_found", "这条上架已经不存在")
      if (listing.sellerId === userId) throw new TxAbort(400, "own_listing", "不能买自己的芯片")
      // 按 userId 字典序加锁，避免互买时死锁
      for (const lockId of [userId, listing.sellerId].sort()) await lockUser(tx, lockId)
      // 等账户锁期间可能已成交、撤单或过期。只有从 active 改成功的事务才能结算。
      const expired = Date.now() - listing.createdAt.getTime() > MARKET_LISTING_TTL_MS
      const [claimed] = await tx
        .update(modChipListings)
        .set({ status: expired ? "expired" : "sold" })
        .where(and(eq(modChipListings.id, listing.id), eq(modChipListings.status, "active")))
        .returning({ id: modChipListings.id })
      if (!claimed) {
        // 等锁时可能已由另一位买家触发过期退款；重复请求仍返回原来的过期提示。
        if (expired) {
          const [current] = await tx.select({ status: modChipListings.status })
            .from(modChipListings).where(eq(modChipListings.id, listing.id))
          if (current?.status === "expired") return { expired: true as const }
        }
        throw new TxAbort(404, "not_found", "这条上架已经不存在")
      }
      if (expired) {
        // 过期：在同一事务里取消并退押金，返回哨兵让事务提交后再报错
        if (listing.deposit > 0) {
          await tx.update(users).set({ coins: sql`${users.coins} + ${listing.deposit}` }).where(eq(users.id, listing.sellerId))
          await recordLedger(tx, listing.sellerId, [{ kind: "coins", delta: listing.deposit }], {
            source: "mod-chip-deposit-refund",
            sourceRef: String(listing.id),
          })
        }
        return { expired: true as const }
      }

      const [buyerWallet] = await tx
        .update(users)
        .set({ coins: sql`${users.coins} - ${listing.price}` })
        .where(and(eq(users.id, userId), gte(users.coins, listing.price)))
        .returning({ id: users.id })
      if (!buyerWallet) throw new TxAbort(400, "not_enough_coins", `金币不足：需要 ${listing.price}`)
      await recordLedger(tx, userId, [{ kind: "coins", delta: -listing.price }], {
        source: "mod-chip-buy",
        sourceRef: String(listing.id),
      })

      const tax = marketTradeTax(listing.price)
      const payout = listing.price - tax + listing.deposit
      await tx.update(users).set({ coins: sql`${users.coins} + ${payout}` }).where(eq(users.id, listing.sellerId))
      await recordLedger(tx, listing.sellerId, [{ kind: "coins", delta: payout }], {
        source: "mod-chip-sell",
        sourceRef: String(listing.id),
      })

      const [moved] = await tx
        .update(userModChips)
        .set({ userId })
        .where(and(eq(userModChips.id, listing.chipId), eq(userModChips.userId, listing.sellerId)))
        .returning({ id: userModChips.id })
      if (!moved) throw new TxAbort(409, "chip_moved", "卖家已经不再持有这颗芯片")
      return { id: listing.id, chipId: listing.chipId, price: listing.price, tax }
    })
    if (!result) return
    if ("expired" in result) {
      return reply.code(400).send({ ok: false, error: { code: "listing_expired", message: "这条上架已超过 7 天，已自动取消" } })
    }
    return { ok: true, data: result }
  })
}
