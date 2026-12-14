import { and, eq, isNull } from "drizzle-orm"

import type { ChatChannelId } from "@choke/shared/chat"

import { db } from "../db/client"
import { chatMessages, chatMutes, users } from "../db/schema"
import { TxAbort } from "../tx"
import { chatHub } from "./hub"

/** 软删除一条频道消息并通知在线玩家撤掉；私聊不在管理范围内 */
export async function deleteChannelMessage(adminId: string, id: number) {
  const [row] = await db
    .update(chatMessages)
    .set({ deletedAt: new Date(), deletedBy: adminId })
    .where(and(eq(chatMessages.id, id), isNull(chatMessages.deletedAt)))
    .returning({ id: chatMessages.id, channel: chatMessages.channel })
  if (!row) throw new TxAbort(404, "message_not_found", "找不到这条消息，或者已经删除了")
  chatHub.broadcast({ type: "message_deleted", channel: row.channel as ChatChannelId, id: row.id })
  return row
}

/** 禁言：覆盖之前的禁言。不能禁言自己和管理员 */
export async function muteUser(adminId: string, targetId: string, minutes: number, reason: string) {
  const [target] = await db
    .select({ id: users.id, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1)
  if (!target) throw new TxAbort(404, "user_not_found", "找不到这位玩家")
  if (target.id === adminId) throw new TxAbort(400, "self_mute", "不能禁言自己")
  if (target.isAdmin) throw new TxAbort(403, "forbidden", "不能禁言管理员")

  const until = new Date(Date.now() + minutes * 60_000)
  await db
    .insert(chatMutes)
    .values({ userId: target.id, mutedUntil: until, reason, mutedBy: adminId })
    .onConflictDoUpdate({
      target: chatMutes.userId,
      set: { mutedUntil: until, reason, mutedBy: adminId, createdAt: new Date() },
    })
  chatHub.sendTo(target.id, { type: "muted", until: until.toISOString() })
  return until
}
