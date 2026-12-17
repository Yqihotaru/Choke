import { and, eq, or } from "drizzle-orm"

import { CHAT_RECALL_WINDOW_MS, canRecallAt, type ChatChannelId, type ChatEvent } from "@choke/shared/chat"

import { blockerIdsOf } from "../blocks"
import { db } from "../db/client"
import { chatMessages, directMessages } from "../db/schema"
import { TxAbort } from "../tx"
import { chatHub } from "./hub"
import { publicIdOf } from "./reactions"
import { findPlayerByPublicId } from "./service"

/** 撤回的回包：撤回是幂等的，已经撤回过的再撤一次也是这个结果 */
export interface RecallResult {
  id: number
  recalled: true
}

const MINUTES = CHAT_RECALL_WINDOW_MS / 60_000

/**
 * 撤回前的共同检查（已在事务里锁住这条消息）：只能撤自己的；撤过的直接算成功（不再推送）；
 * 超过时限拒绝。禁言不影响撤回自己的话，所以不查禁言。
 * 返回 true 表示这一下真的撤回了，要推送。
 */
function checkRecall(userId: string, message: { senderId: string; createdAt: Date; recalledAt: Date | null }) {
  if (message.senderId !== userId) throw new TxAbort(403, "not_your_message", "只能撤回自己发的消息")
  if (message.recalledAt) return false
  if (!canRecallAt(message.createdAt)) {
    throw new TxAbort(403, "recall_expired", `发出超过 ${MINUTES} 分钟的消息不能撤回`, { windowMs: CHAT_RECALL_WINDOW_MS })
  }
  return true
}

/**
 * 撤回自己在频道里的发言。先锁住这条消息（和贴表情、管理员删除锁同一行），锁内再判断。
 * 抽卡播报是系统写的，不能撤回；被管理员删了的当不存在。
 * 推送和发言时一样：拉黑了发言人的人本来就看不到这条，不推给他们。
 */
export async function recallChannelMessage(userId: string, channel: ChatChannelId, messageId: number): Promise<RecallResult> {
  const changed = await db.transaction(async (tx) => {
    const [message] = await tx
      .select({
        senderId: chatMessages.senderId,
        kind: chatMessages.kind,
        createdAt: chatMessages.createdAt,
        deletedAt: chatMessages.deletedAt,
        recalledAt: chatMessages.recalledAt,
      })
      .from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.channel, channel)))
      .for("update")
    if (!message || message.deletedAt) throw new TxAbort(404, "message_not_found", "找不到这条消息，可能已经被删除")
    if (message.kind !== "text") throw new TxAbort(403, "not_your_message", "系统播报不能撤回")
    if (!checkRecall(userId, message)) return false
    await tx.update(chatMessages).set({ recalledAt: new Date() }).where(eq(chatMessages.id, messageId))
    return true
  })
  if (changed) {
    chatHub.broadcast({ type: "recall", scope: "channel", channel, id: messageId }, await blockerIdsOf(userId))
  }
  return { id: messageId, recalled: true }
}

/** 撤回自己发的私聊：只推给对话双方（含自己的其他标签页）。拉黑关系不影响撤回自己的话 */
export async function recallDirectMessage(userId: string, peerPublicId: number, messageId: number): Promise<RecallResult> {
  const peer = await findPlayerByPublicId(peerPublicId)
  if (!peer) throw new TxAbort(404, "not_found", "找不到这位玩家")
  const changed = await db.transaction(async (tx) => {
    const [message] = await tx
      .select({
        senderId: directMessages.senderId,
        createdAt: directMessages.createdAt,
        recalledAt: directMessages.recalledAt,
      })
      .from(directMessages)
      .where(
        and(
          eq(directMessages.id, messageId),
          or(
            and(eq(directMessages.senderId, userId), eq(directMessages.recipientId, peer.id)),
            and(eq(directMessages.senderId, peer.id), eq(directMessages.recipientId, userId)),
          ),
        ),
      )
      .for("update")
    if (!message) throw new TxAbort(404, "message_not_found", "找不到这条消息")
    if (!checkRecall(userId, message)) return false
    await tx.update(directMessages).set({ recalledAt: new Date() }).where(eq(directMessages.id, messageId))
    return true
  })
  if (changed) {
    const me = await publicIdOf(userId)
    const event: ChatEvent = { type: "recall", scope: "dm", pair: [me, peer.publicId], id: messageId }
    chatHub.sendTo(peer.id, event)
    chatHub.sendTo(userId, event)
  }
  return { id: messageId, recalled: true }
}
