import { eq, inArray } from "drizzle-orm"

import { isPullFeedRarity, type ChatCardSnapshot, type ChatMessageView } from "@choke/shared/chat"
import type { Job, Rarity } from "@choke/shared/types"

import { cards, chatMessages, userCards } from "../db/schema"
import type { Tx } from "../tx"
import { chatHub } from "./hub"
import { toMessageViews } from "./views"

/**
 * 开包出了高稀有度卡：在开包事务里把播报写进 #pulls（包回滚，播报就跟着回滚）。
 * 写播报不该让开包失败，所以放在保存点里，出错只记日志。
 * 返回写入的消息视图；要等外层事务提交以后再用 publishMessages 推给在线玩家。
 */
export async function recordPullMessages(
  tx: Tx,
  userId: string,
  drawn: { userCardId: number; rarity: string }[],
): Promise<ChatMessageView[]> {
  const hits = drawn.filter((card) => isPullFeedRarity(card.rarity))
  if (hits.length === 0) return []
  try {
    return await tx.transaction(async (sp) => {
      const rows = await sp
        .select({
          id: userCards.id,
          uuid: userCards.uuid,
          cardId: userCards.cardId,
          name: cards.name,
          rarity: cards.rarity,
          job: cards.job,
          serial: userCards.serial,
          level: userCards.level,
          constellation: userCards.constellation,
          foil: userCards.foil,
          foilEffect: userCards.foilEffect,
          skillRefs: userCards.skillRefs,
          art: cards.art,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(
          inArray(
            userCards.id,
            hits.map((card) => card.userCardId),
          ),
        )
      const byId = new Map(rows.map((row) => [row.id, row]))
      const values = hits.flatMap((hit) => {
        const row = byId.get(hit.userCardId)
        if (!row) return []
        const snapshot: ChatCardSnapshot = {
          uuid: row.uuid,
          cardId: row.cardId,
          name: row.name,
          rarity: row.rarity as Rarity,
          job: row.job as Job,
          serial: row.serial,
          level: row.level,
          constellation: row.constellation,
          foil: row.foil,
          foilEffect: row.foilEffect,
          // 刚抽到，战力还没算；前端按稀有度、等级自己算或先不显示
          bp: null,
          skillRefs: row.skillRefs,
          art: row.art,
        }
        return [{ channel: "pulls", senderId: userId, kind: "pull", body: "", card: snapshot, mentions: [] }]
      })
      if (values.length === 0) return []
      const inserted = await sp.insert(chatMessages).values(values).returning()
      return toMessageViews(inserted, sp)
    })
  } catch (error) {
    console.warn("[chat] 抽卡播报写入失败，已跳过", error)
    return []
  }
}

/** 外层事务提交之后调用：把播报推给所有在线玩家 */
export function publishMessages(views: ChatMessageView[]) {
  for (const message of views) chatHub.broadcast({ type: "message", message })
}
