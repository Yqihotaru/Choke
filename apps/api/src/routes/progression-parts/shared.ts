import { and, eq, getTableColumns } from "drizzle-orm"
import { z } from "zod"

import { db } from "../../db/client"
import { EXPEDITION_LOCK_MESSAGE, anyLocked, listedUserCardIds } from "../../expedition/locks"
import { cards, deckSlots, userCardModSlots, userCards } from "../../db/schema"
import { equippedChipsSql } from "../../mod-chips/service"
import { effectiveTraitColumns } from "../../traits/effective"
import { TxAbort, type Tx } from "../../tx"

/** 从卡册里移走一张卡：拦截出征中与在售挂单；清掉布阵；删 0 行直接抛 409 冲突 */
export async function removeUserCard(tx: Tx, userId: string, userCardId: number) {
  if (await anyLocked(tx, userId, [userCardId])) {
    throw new TxAbort(400, "in_expedition", EXPEDITION_LOCK_MESSAGE)
  }
  if ((await listedUserCardIds(tx, [userCardId])).size > 0) {
    throw new TxAbort(400, "card_listed", "挂在市场或私下交易里的卡不能消耗或分解")
  }
  const [protectedRow] = await tx
    .select({ isProtected: userCards.isProtected })
    .from(userCards)
    .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))
    .limit(1)
  if (protectedRow?.isProtected) {
    throw new TxAbort(400, "card_protected", "已锁定的卡不能消耗或分解，请先解锁")
  }
  const removed = await tx
    .delete(userCards)
    .where(and(eq(userCards.id, userCardId), eq(userCards.userId, userId)))
    .returning({ id: userCards.id })
  if (removed.length === 0) {
    throw new TxAbort(409, "conflict", "卡牌状态刚刚变化了，请刷新后重试")
  }
  await tx.delete(deckSlots).where(eq(deckSlots.userCardId, userCardId))
  // 卡被消耗时身上的芯片自动卸下，回到背包（芯片本身不随卡销毁）
  await tx.delete(userCardModSlots).where(eq(userCardModSlots.userCardId, userCardId))
  return true
}

export const cardColumns = {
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
  skillRerollCount: userCards.skillRerollCount,
  foil: userCards.foil,
  foilEffect: userCards.foilEffect,
  isProtected: userCards.isProtected,
  isFavorite: userCards.isFavorite,
  obtainedAt: userCards.obtainedAt,
}

export const paramsSchema = z.object({
  userId: z.string(),
  userCardId: z.coerce.number().int().positive(),
})

export async function loadCard(userId: string, userCardId: number, exec: Tx | typeof db = db) {
  const [row] = await exec
    .select(cardColumns)
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(and(eq(userCards.userId, userId), eq(userCards.id, userCardId)))
    .limit(1)
  return row ?? null
}
