import { and, desc, eq, gte, inArray, sql } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import { z } from "zod"

import {
  CROPS,
  DAILY_WHIP_LIMIT,
  DAILY_STEAL_LIMIT,
  MAX_PLOTS,
  MAX_WORKERS,
  PLOT_UNLOCK_COSTS,
  SIGNATURE_MAX_LENGTH,
  WHIP_BOOST_RATIO,
  WHIP_QUOTES,
  calcGuardRate,
  calcWorkerBonus,
  computeHarvestReward,
  effectiveDurationMs,
  evaluatePlot,
  isCropId,
  totalWorkerBonuses,
  type CropId,
  type GuardSnapshot,
  type PlantationLogKind,
  type PlantationLogView,
  type PlantationView,
  type PlotSnapshot,
  type WorkerSnapshot,
} from "@choke/shared/plantation"
import { periodKey } from "@choke/shared/reset"
import type { Rarity } from "@choke/shared/types"

import { requireAdmin } from "../auth/admin"
import { requireSelf } from "../auth/guard"
import { addExpPool } from "../card-exp"
import {
  cards,
  plantationLogs,
  plantationPlots,
  plantationStates,
  userCardModSlots,
  userCards,
  userModChips,
  userPacks,
  users,
  type PlantationWorkerRow,
} from "../db/schema"
import { recordLedger } from "../ledger"
import { TxAbort, lockUser, runTx, type Tx } from "../tx"

const paramsSchema = z.object({ userId: z.string() })
const slotBodySchema = z.object({ slot: z.number().int().min(0).max(MAX_PLOTS - 1) })
const plantBodySchema = z.object({
  slot: z.number().int().min(0).max(MAX_PLOTS - 1),
  cropId: z.string(),
})
const signatureBodySchema = z.object({ signature: z.string().trim().max(SIGNATURE_MAX_LENGTH) })

const workersBodySchema = z.object({
  cardIds: z.array(z.number().int()).max(MAX_WORKERS),
  /** 不传表示不动看门狗；传 null 表示撤下 */
  guardCardId: z.number().int().nullable().optional(),
})

export interface Gain {
  coins: number
  expPool: number
  normalPacks: number
  displayPp: number
}

export interface Context {
  state: typeof plantationStates.$inferSelect
  workers: WorkerSnapshot[]
  guard: GuardSnapshot | null
  speedBonus: number
  yieldBonus: number
}

export async function ensureState(tx: Tx, userId: string) {
  await tx.insert(plantationStates).values({ userId }).onConflictDoNothing()
  const [row] = await tx.select().from(plantationStates).where(eq(plantationStates.userId, userId)).limit(1)
  return row!
}

/** 同时锁两位用户，按 id 排序，避免两个串门事务互相等待 */
export async function lockPair(tx: Tx, a: string, b: string) {
  const [first, second] = a < b ? [a, b] : [b, a]
  await lockUser(tx, first)
  if (second !== first) await lockUser(tx, second)
}

/** 读打工席与看门狗：卡牌被分解或卖掉的自动清空，并把干净的结果写回 */
export async function loadContext(tx: Tx, userId: string): Promise<Context> {
  const state = await ensureState(tx, userId)
  const rows = state.workers
  const guardId = state.guardUserCardId
  const ids = [...rows.map((row) => row.userCardId), ...(guardId !== null ? [guardId] : [])]

  const owned = ids.length
    ? await tx
        .select({
          id: userCards.id,
          cardId: userCards.cardId,
          level: userCards.level,
          name: cards.name,
          rarity: cards.rarity,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.userId, userId), inArray(userCards.id, ids)))
    : []
  const byId = new Map(owned.map((row) => [row.id, row]))
  const kept = rows.filter((row) => byId.has(row.userCardId))
  const guardKept = guardId !== null && byId.has(guardId) ? guardId : null

  const chipIds = [...kept.map((row) => row.userCardId), ...(guardKept !== null ? [guardKept] : [])]
  const chipRows = chipIds.length
    ? await tx
        .select({ userCardId: userCardModSlots.userCardId, kind: userModChips.kind })
        .from(userCardModSlots)
        .innerJoin(userModChips, eq(userModChips.id, userCardModSlots.chipId))
        .where(inArray(userCardModSlots.userCardId, chipIds))
    : []
  const modsByCard = new Map<number, string[]>()
  for (const chip of chipRows) {
    const list = modsByCard.get(chip.userCardId) ?? []
    list.push(chip.kind)
    modsByCard.set(chip.userCardId, list)
  }

  if (kept.length !== rows.length || guardKept !== guardId) {
    await tx
      .update(plantationStates)
      .set({ workers: kept, guardUserCardId: guardKept, updatedAt: new Date() })
      .where(eq(plantationStates.userId, userId))
  }

  const workers: WorkerSnapshot[] = kept.map((row) => {
    const card = byId.get(row.userCardId)!
    const mods = modsByCard.get(row.userCardId) ?? []
    const bonus = calcWorkerBonus(card.rarity as Rarity, mods)
    return {
      slot: row.slot,
      userCardId: row.userCardId,
      cardId: card.cardId,
      name: card.name,
      rarity: card.rarity as Rarity,
      level: card.level,
      mods,
      ...bonus,
    }
  })
  const guard: GuardSnapshot | null = (() => {
    if (guardKept === null) return null
    const card = byId.get(guardKept)!
    const mods = modsByCard.get(guardKept) ?? []
    return {
      userCardId: guardKept,
      cardId: card.cardId,
      name: card.name,
      rarity: card.rarity as Rarity,
      level: card.level,
      mods,
      interceptRate: calcGuardRate(card.rarity as Rarity, mods),
    }
  })()
  const total = totalWorkerBonuses(workers)
  return { state, workers, guard, speedBonus: total.speedBonus, yieldBonus: total.yieldBonus }
}

export async function loadPlotRows(tx: Tx, userId: string) {
  return tx.select().from(plantationPlots).where(eq(plantationPlots.userId, userId))
}

/** 把地块行换算成前端快照；朋友视角也用它，只是 whipRemaining 之类由调用方补 */
export function snapshotPlots(
  rows: Awaited<ReturnType<typeof loadPlotRows>>,
  unlockedPlots: number,
  speedBonus: number,
  now: number,
): PlotSnapshot[] {
  const bySlot = new Map(rows.map((row) => [row.slot, row]))
  return Array.from({ length: MAX_PLOTS }, (_, slot) => {
    const row = bySlot.get(slot)
    return evaluatePlot(
      slot,
      slot < unlockedPlots,
      row
        ? {
            cropId: row.cropId as CropId,
            plantedAt: row.plantedAt,
            boostMs: row.boostMs,
            stolenPercent: row.stolenPercent,
            stolenBy: row.stolenBy,
          }
        : null,
      speedBonus,
      now,
    )
  })
}

export async function buildView(tx: Tx, userId: string, ctx: Context, now: number): Promise<PlantationView> {
  const day = periodKey("daily", now)
  const whipUsed = ctx.state.whipDay === day ? ctx.state.whipUsed : 0
  const stealUsed = ctx.state.stealDay === day ? ctx.state.stealUsed : 0
  const plots = snapshotPlots(await loadPlotRows(tx, userId), ctx.state.unlockedPlots, ctx.speedBonus, now)
  const logRows = await tx
    .select()
    .from(plantationLogs)
    .where(eq(plantationLogs.userId, userId))
    .orderBy(desc(plantationLogs.id))
    .limit(20)
  const logs: PlantationLogView[] = logRows.map((row) => ({
    id: row.id,
    kind: row.kind as PlantationLogKind,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  }))
  return {
    unlockedPlots: ctx.state.unlockedPlots,
    maxPlots: MAX_PLOTS,
    whipUsed,
    whipLimit: DAILY_WHIP_LIMIT,
    whipRemaining: Math.max(0, DAILY_WHIP_LIMIT - whipUsed),
    whipDay: day,
    stealUsed,
    stealLimit: DAILY_STEAL_LIMIT,
    stealRemaining: Math.max(0, DAILY_STEAL_LIMIT - stealUsed),
    swollenUntil: ctx.state.swollenUntil,
    signature: ctx.state.signature,
    speedBonus: ctx.speedBonus,
    yieldBonus: ctx.yieldBonus,
    plots,
    workers: ctx.workers,
    guard: ctx.guard,
    logs,
  }
}

export async function readWallet(tx: Tx, userId: string) {
  const [row] = await tx.select({ coins: users.coins, expPool: users.expPool }).from(users).where(eq(users.id, userId)).limit(1)
  if (!row) throw new TxAbort(404, "not_found", "用户不存在")
  return row
}

/** 扣金币：余额不足回滚；成功后记流水，返回扣后余额 */
async function spendCoins(tx: Tx, userId: string, cost: number, source: string, sourceRef: string): Promise<number> {
  const [wallet] = await tx
    .update(users)
    .set({ coins: sql`${users.coins} - ${cost}` })
    .where(and(eq(users.id, userId), gte(users.coins, cost)))
    .returning({ coins: users.coins })
  if (!wallet) {
    const current = await readWallet(tx, userId)
    throw new TxAbort(400, "not_enough_coins", `金币不足：${current.coins} / ${cost}`, {
      need: cost,
      coins: current.coins,
    })
  }
  await recordLedger(tx, userId, [{ kind: "coins", delta: -cost }], { source, sourceRef })
  return wallet.coins
}

/** 发放收益（收获与偷菜共用）：金币、经验池、普通卡包，并记一条流水 */
export async function grantGain(tx: Tx, userId: string, gain: Gain, source: string, sourceRef: string) {
  if (gain.coins > 0) {
    await tx
      .update(users)
      .set({ coins: sql`${users.coins} + ${gain.coins}` })
      .where(eq(users.id, userId))
  }
  await addExpPool(tx, userId, gain.expPool, { source, sourceRef })
  if (gain.normalPacks > 0) {
    await tx
      .insert(userPacks)
      .values({ userId, pool: "normal", count: gain.normalPacks })
      .onConflictDoUpdate({
        target: [userPacks.userId, userPacks.pool],
        set: { count: sql`${userPacks.count} + ${gain.normalPacks}` },
      })
  }
  await recordLedger(
    tx,
    userId,
    [
      { kind: "coins", delta: gain.coins },
      { kind: "pack", ref: "normal", delta: gain.normalPacks },
    ],
    { source, sourceRef },
  )
}

export async function addLog(tx: Tx, userId: string, kind: PlantationLogKind, message: string) {
  await tx.insert(plantationLogs).values({ userId, kind, message })
}

function sumGain(gains: Gain[]): Gain {
  return gains.reduce(
    (acc, g) => ({
      coins: acc.coins + g.coins,
      expPool: acc.expPool + g.expPool,
      normalPacks: acc.normalPacks + g.normalPacks,
      displayPp: acc.displayPp + g.displayPp,
    }),
    { coins: 0, expPool: 0, normalPacks: 0, displayPp: 0 },
  )
}

function gainText(gain: Gain): string {
  return `+${gain.coins} 金币 / +${gain.expPool} 经验池${gain.normalPacks ? ` / +${gain.normalPacks} 普通卡包` : ""}`
}

/** 抽一鞭子：扣 actor 的当日次数，推进 owner 的地块（owner 可以是自己或好友），调用方需先锁住两人 */
export async function applyWhip(tx: Tx, actorId: string, ownerId: string, slot: number, now: number) {
  const day = periodKey("daily", now)
  const actor = await loadContext(tx, actorId)
  const used = actor.state.whipDay === day ? actor.state.whipUsed : 0
  if (used >= DAILY_WHIP_LIMIT) throw new TxAbort(400, "whip_limit_reached", "今天的鞭子已经抽完了")

  const owner = ownerId === actorId ? actor : await loadContext(tx, ownerId)
  const [row] = await tx
    .select()
    .from(plantationPlots)
    .where(and(eq(plantationPlots.userId, ownerId), eq(plantationPlots.slot, slot)))
    .limit(1)
  if (!row) throw new TxAbort(400, "no_crop", "这块田还没有作物")
  const cropId = row.cropId as CropId
  const snap = evaluatePlot(slot, true, { cropId, plantedAt: row.plantedAt, boostMs: row.boostMs }, owner.speedBonus, now)
  if (snap.ready) throw new TxAbort(400, "already_ready", "作物已经成熟，不需要再抽了")

  const addMs = Math.floor(effectiveDurationMs(cropId, owner.speedBonus) * WHIP_BOOST_RATIO)
  await tx
    .update(plantationPlots)
    .set({ boostMs: row.boostMs + addMs })
    .where(and(eq(plantationPlots.userId, ownerId), eq(plantationPlots.slot, slot)))
  await tx
    .update(plantationStates)
    .set({ whipDay: day, whipUsed: used + 1, updatedAt: new Date() })
    .where(eq(plantationStates.userId, actorId))

  const quote = WHIP_QUOTES[Math.floor(Math.random() * WHIP_QUOTES.length)]!
  if (ownerId === actorId) {
    await addLog(tx, actorId, "whip", `第 ${slot + 1} 块田：${quote}`)
  } else {
    const [ownerRow] = await tx.select({ username: users.username }).from(users).where(eq(users.id, ownerId)).limit(1)
    await addLog(tx, actorId, "whip", `顺路帮 ${ownerRow?.username ?? "邻居"} 的第 ${slot + 1} 块田抽了一鞭子：${quote}`)
  }
  return { quote, boostedMs: addMs }
}

export async function plantationRoutes(app: FastifyInstance) {
  app.addHook("preHandler", async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return reply
  })
  app.get("/users/:userId/plantation", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const ctx = await loadContext(tx, userId)
      const view = await buildView(tx, userId, ctx, now)
      const wallet = await readWallet(tx, userId)
      return { ...view, coins: wallet.coins, expPool: wallet.expPool }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/unlock-plot", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const state = await ensureState(tx, userId)
      const nextSlot = state.unlockedPlots
      if (nextSlot >= MAX_PLOTS) throw new TxAbort(400, "all_unlocked", "所有农田都已开垦")
      const cost = PLOT_UNLOCK_COSTS[nextSlot] ?? 0
      const coins = await spendCoins(tx, userId, cost, "plantation-unlock", `slot:${nextSlot}`)
      await tx
        .update(plantationStates)
        .set({ unlockedPlots: nextSlot + 1, updatedAt: new Date() })
        .where(eq(plantationStates.userId, userId))
      await addLog(tx, userId, "unlock", `开垦了第 ${nextSlot + 1} 块田（花费 ${cost} 金币）`)
      const ctx = await loadContext(tx, userId)
      return { plantation: await buildView(tx, userId, ctx, now), coins }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/plant", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = plantBodySchema.parse(request.body)
    if (!isCropId(body.cropId)) {
      return reply.code(400).send({ ok: false, error: { code: "unknown_crop", message: `未知作物：${body.cropId}` } })
    }
    const cropId = body.cropId
    const now = Date.now()

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const state = await ensureState(tx, userId)
      if (body.slot >= state.unlockedPlots) throw new TxAbort(400, "plot_locked", "这块田还没开垦")
      const [existing] = await tx
        .select({ slot: plantationPlots.slot })
        .from(plantationPlots)
        .where(and(eq(plantationPlots.userId, userId), eq(plantationPlots.slot, body.slot)))
        .limit(1)
      if (existing) throw new TxAbort(400, "plot_occupied", "这块田已经种了作物")

      const crop = CROPS[cropId]
      let coins: number | undefined
      if (crop.seedCost > 0) {
        coins = await spendCoins(tx, userId, crop.seedCost, "plantation-seed", `${cropId}:slot${body.slot}`)
      }
      await tx.insert(plantationPlots).values({ userId, slot: body.slot, cropId, plantedAt: now, boostMs: 0 })
      await addLog(tx, userId, "plant", `在第 ${body.slot + 1} 块田种下了 ${crop.name}`)

      const ctx = await loadContext(tx, userId)
      const wallet = coins === undefined ? await readWallet(tx, userId) : { coins }
      return { plantation: await buildView(tx, userId, ctx, now), coins: wallet.coins }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/whip", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = slotBodySchema.parse(request.body)
    const now = Date.now()

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const { quote, boostedMs } = await applyWhip(tx, userId, userId, body.slot, now)
      const nextCtx = await loadContext(tx, userId)
      return {
        plantation: await buildView(tx, userId, nextCtx, now),
        quote,
        boostedMs,
      }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/harvest", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = slotBodySchema.parse(request.body)
    const now = Date.now()

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const ctx = await loadContext(tx, userId)
      const [row] = await tx
        .select()
        .from(plantationPlots)
        .where(and(eq(plantationPlots.userId, userId), eq(plantationPlots.slot, body.slot)))
        .limit(1)
      if (!row) throw new TxAbort(400, "no_crop", "这块田还没有作物")
      const cropId = row.cropId as CropId
      const snap = evaluatePlot(
        body.slot,
        true,
        { cropId, plantedAt: row.plantedAt, boostMs: row.boostMs },
        ctx.speedBonus,
        now,
      )
      if (!snap.ready) throw new TxAbort(400, "not_ready", "作物还没有成熟")

      const gained = computeHarvestReward(cropId, ctx.yieldBonus, row.stolenPercent)
      await tx
        .delete(plantationPlots)
        .where(and(eq(plantationPlots.userId, userId), eq(plantationPlots.slot, body.slot)))
      await grantGain(tx, userId, gained, "plantation-harvest", `slot:${body.slot}`)
      await addLog(tx, userId, "harvest", `收获第 ${body.slot + 1} 块田的 ${CROPS[cropId].name}：${gainText(gained)}`)

      const wallet = await readWallet(tx, userId)
      const nextCtx = await loadContext(tx, userId)
      return {
        plantation: await buildView(tx, userId, nextCtx, now),
        gained,
        coins: wallet.coins,
        expPool: wallet.expPool,
      }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.post("/users/:userId/plantation/harvest-all", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const now = Date.now()

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const ctx = await loadContext(tx, userId)
      const readyRows = (await loadPlotRows(tx, userId)).filter((row) =>
        evaluatePlot(row.slot, true, { cropId: row.cropId as CropId, plantedAt: row.plantedAt, boostMs: row.boostMs }, ctx.speedBonus, now).ready,
      )
      if (readyRows.length === 0) throw new TxAbort(400, "nothing_to_harvest", "没有成熟的作物")

      const slots = readyRows.map((row) => row.slot)
      const gained = sumGain(
        readyRows.map((row) => computeHarvestReward(row.cropId as CropId, ctx.yieldBonus, row.stolenPercent)),
      )
      await tx
        .delete(plantationPlots)
        .where(and(eq(plantationPlots.userId, userId), inArray(plantationPlots.slot, slots)))
      await grantGain(tx, userId, gained, "plantation-harvest", `all:${slots.join(",")}`)
      await addLog(tx, userId, "harvest", `一键收获 ${readyRows.length} 块田：${gainText(gained)}`)

      const wallet = await readWallet(tx, userId)
      const nextCtx = await loadContext(tx, userId)
      return {
        plantation: await buildView(tx, userId, nextCtx, now),
        gained,
        harvestedCount: readyRows.length,
        coins: wallet.coins,
        expPool: wallet.expPool,
      }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.put("/users/:userId/plantation/signature", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = signatureBodySchema.parse(request.body)
    const now = Date.now()
    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      await ensureState(tx, userId)
      await tx
        .update(plantationStates)
        .set({ signature: body.signature, updatedAt: new Date() })
        .where(eq(plantationStates.userId, userId))
      const ctx = await loadContext(tx, userId)
      return { plantation: await buildView(tx, userId, ctx, now) }
    })
    if (!result) return
    return { ok: true, data: result }
  })

  app.put("/users/:userId/plantation/workers", async (request, reply) => {
    const { userId: paramUserId } = paramsSchema.parse(request.params)
    const userId = requireSelf(request, reply, paramUserId)
    if (!userId) return

    const body = workersBodySchema.parse(request.body)
    const cardIds = [...new Set(body.cardIds)]
    const now = Date.now()

    const result = await runTx(reply, async (tx) => {
      await lockUser(tx, userId)
      const state = await ensureState(tx, userId)
      const guardTouched = body.guardCardId !== undefined
      const guardId = body.guardCardId ?? null
      // 同一张卡只能占一个位置：后放进来的挤掉另一边
      const finalWorkers = guardId !== null ? cardIds.filter((id) => id !== guardId) : cardIds
      const finalGuard = guardTouched
        ? guardId
        : state.guardUserCardId !== null && finalWorkers.includes(state.guardUserCardId)
          ? null
          : state.guardUserCardId

      const toCheck = [...new Set([...finalWorkers, ...(finalGuard !== null ? [finalGuard] : [])])]
      if (toCheck.length > 0) {
        const owned = await tx
          .select({ id: userCards.id })
          .from(userCards)
          .where(and(eq(userCards.userId, userId), inArray(userCards.id, toCheck)))
        if (owned.length !== toCheck.length) throw new TxAbort(404, "card_not_found", "有卡牌不存在或不属于你")
      }

      const workers: PlantationWorkerRow[] = finalWorkers.map((userCardId, slot) => ({ slot, userCardId }))
      await tx
        .update(plantationStates)
        .set({ workers, guardUserCardId: finalGuard, updatedAt: new Date() })
        .where(eq(plantationStates.userId, userId))

      const ctx = await loadContext(tx, userId)
      const names = ctx.workers.map((w) => w.name).join("、")
      await addLog(tx, userId, "workers", `打工席调整：${names || "已清空"}`)
      if (guardTouched) {
        await addLog(tx, userId, "guard", ctx.guard ? `看门狗换成了 ${ctx.guard.name}` : "看门狗已撤下")
      }
      return { plantation: await buildView(tx, userId, ctx, now) }
    })
    if (!result) return
    return { ok: true, data: result }
  })
}
