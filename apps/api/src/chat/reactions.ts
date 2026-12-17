import { and, eq, or, sql } from "drizzle-orm"

import {
  CHAT_REACTION_MAX_KINDS,
  CHAT_REACTION_MAX_PER_USER,
  CHAT_REACTION_RATE,
  type ChatChannelId,
  type ChatEvent,
  type ChatReaction,
  type ChatReactionCount,
  type ChatReactionScope,
} from "@choke/shared/chat"
import { reactionKeyOf } from "@choke/shared/chat-faces"

import { blockStateBetween, blockerIdsOf } from "../blocks"
import { db } from "../db/client"
import { chatMessages, chatReactions, chatReactionVersions, directMessages, users } from "../db/schema"
import { TxAbort, type Tx } from "../tx"
import { chatHub } from "./hub"
import { assertNotMuted, findPlayerByPublicId, rowsOf } from "./service"

// ───────────── 节流 ─────────────

const reactLog = new Map<string, number[]>()

/** 占一个贴表情的名额（贴和撤都算），和发言限流分开记；超了抛 429 */
export function takeReactSlot(userId: string, now = Date.now()) {
  const recent = (reactLog.get(userId) ?? []).filter((at) => now - at < CHAT_REACTION_RATE.windowMs)
  if (recent.length >= CHAT_REACTION_RATE.burst) {
    const wait = Math.max(1, Math.ceil((recent[0]! + CHAT_REACTION_RATE.windowMs - now) / 1000))
    throw new TxAbort(429, "rate_limited", `操作太频繁，请 ${wait} 秒后再试`, { retryAfter: wait })
  }
  recent.push(now)
  reactLog.set(userId, recent)
  if (reactLog.size > 5000) {
    for (const [id, times] of reactLog) {
      if (times.every((at) => now - at >= CHAT_REACTION_RATE.windowMs)) reactLog.delete(id)
    }
  }
}

/** 测试用：清空节流记录 */
export function resetReactLimits() {
  reactLog.clear()
}

// ───────────── 读 ─────────────

/** 一条消息的表情快照：版本和完整汇总（mine 按看的人算） */
export interface ReactionSnapshot {
  version: number
  reactions: ChatReaction[]
}

const EMPTY: ReactionSnapshot = { version: 0, reactions: [] }

/**
 * 一批消息的表情快照，key 是消息 id；mine 按 viewerId 算，没传就都是 false。
 * 每条消息里按第一次有人贴的先后排，后来的人再贴不会让顺序跳动。
 *
 * 版本和汇总必须是同一时刻的：放在一条 SQL 里读（同一条语句只看一个快照），
 * 不然先读到旧版本、再读到新汇总，客户端会把新数据当旧版本处理。
 * 从版本表出发：贴过表情的消息一定有版本行（贴 / 撤都在同一事务里改它），全撤光的也留着版本行，
 * 这样“已经没人贴了”也带着最新版本，不会被更早的快照盖回去。
 */
export async function loadReactions(
  scope: ChatReactionScope,
  messageIds: number[],
  viewerId: string | null,
  exec: Pick<typeof db, "execute"> = db,
): Promise<Map<number, ReactionSnapshot>> {
  const map = new Map<number, ReactionSnapshot>()
  const ids = [...new Set(messageIds)]
  if (ids.length === 0) return map
  const result = await exec.execute(sql`
    select v.message_id, v.version, r.emoji, r.count, r.mine
    from ${chatReactionVersions} v
    left join lateral (
      select c.emoji, count(*)::int as count, coalesce(bool_or(c.user_id = ${viewerId ?? ""}), false) as mine,
             min(c.created_at) as first_at
      from ${chatReactions} c
      where c.scope = v.scope and c.message_id = v.message_id
      group by c.emoji
    ) r on true
    where v.scope = ${scope}
      and v.message_id in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})
    order by v.message_id, r.first_at, r.emoji
  `)
  const rows = rowsOf<{
    message_id: number | string
    version: number | string
    emoji: string | null
    count: number | null
    mine: boolean | null
  }>(result)
  for (const row of rows) {
    const id = Number(row.message_id)
    const snapshot = map.get(id) ?? { version: Number(row.version), reactions: [] }
    if (row.emoji !== null) {
      snapshot.reactions.push({ emoji: row.emoji, count: Number(row.count), mine: Boolean(row.mine) })
    }
    map.set(id, snapshot)
  }
  return map
}

/** 给一页消息视图填上表情汇总和版本；撤回了的消息已有的表情不再显示（版本照给，免得旧快照盖回来） */
export async function withReactions<
  T extends { id: number; reactions: ChatReaction[]; reactionVersion: number; recalled: boolean },
>(
  scope: ChatReactionScope,
  views: T[],
  viewerId: string,
): Promise<T[]> {
  const map = await loadReactions(
    scope,
    views.map((view) => view.id),
    viewerId,
  )
  return views.map((view) => {
    const snapshot = map.get(view.id) ?? EMPTY
    return { ...view, reactions: view.recalled ? [] : snapshot.reactions, reactionVersion: snapshot.version }
  })
}

// ───────────── 写 ─────────────

export interface ReactInput {
  emoji: string
  on: boolean
}

export interface ReactResult {
  id: number
  /** 这条消息贴完之后的表情版本，和推送里的 version 是同一个 */
  version: number
  /** 这条消息贴完之后的完整表情汇总（mine 按操作者算），客户端拿它校正乐观更新 */
  reactions: ChatReaction[]
}

interface Applied extends ReactionSnapshot {
  changed: boolean
}

/**
 * 贴上或撤掉一个表情，调用方必须已经在同一事务里锁住了这条消息（SELECT … FOR UPDATE），
 * 所以这里“先数再写”不会和别的贴 / 撤交错，两种上限不会被并发请求挤破。
 * 重复贴、重复撤都不报错，也不改版本、不推送。
 * 两种上限都只在“新贴一种”时检查：已经贴过的、撤销的不受限制。
 */
async function applyReaction(
  tx: Tx,
  userId: string,
  scope: ChatReactionScope,
  messageId: number,
  { emoji, on }: ReactInput,
): Promise<Applied> {
  const where = and(eq(chatReactions.scope, scope), eq(chatReactions.messageId, messageId))
  let changed: boolean
  if (on) {
    const existing = await tx
      .select({ userId: chatReactions.userId, emoji: chatReactions.emoji })
      .from(chatReactions)
      .where(where)
    const already = existing.some((row) => row.userId === userId && row.emoji === emoji)
    if (!already) {
      const mineKinds = existing.filter((row) => row.userId === userId).length
      if (mineKinds >= CHAT_REACTION_MAX_PER_USER) {
        throw new TxAbort(400, "reaction_limit", `每条消息最多贴 ${CHAT_REACTION_MAX_PER_USER} 种表情`, {
          max: CHAT_REACTION_MAX_PER_USER,
        })
      }
      const kinds = new Set(existing.map((row) => row.emoji))
      if (!kinds.has(emoji) && kinds.size >= CHAT_REACTION_MAX_KINDS) {
        throw new TxAbort(400, "reaction_limit", `这条消息的表情已经满 ${CHAT_REACTION_MAX_KINDS} 种了`, {
          max: CHAT_REACTION_MAX_KINDS,
        })
      }
    }
    const inserted = already
      ? []
      : await tx
          .insert(chatReactions)
          .values({ scope, messageId, userId, emoji })
          .onConflictDoNothing()
          .returning({ emoji: chatReactions.emoji })
    changed = inserted.length > 0
  } else {
    const removed = await tx
      .delete(chatReactions)
      .where(and(where, eq(chatReactions.userId, userId), eq(chatReactions.emoji, emoji)))
      .returning({ emoji: chatReactions.emoji })
    changed = removed.length > 0
  }
  if (changed) {
    await tx
      .insert(chatReactionVersions)
      .values({ scope, messageId, version: 1 })
      .onConflictDoUpdate({
        target: [chatReactionVersions.scope, chatReactionVersions.messageId],
        set: { version: sql`${chatReactionVersions.version} + 1` },
      })
  }
  // 还在锁里读快照：版本和汇总一定对得上，也一定是这一下改完之后的样子
  const snapshot = (await loadReactions(scope, [messageId], userId, tx)).get(messageId) ?? EMPTY
  return { changed, ...snapshot }
}

/** 推送用：去掉只对操作者成立的 mine */
const countsOf = (reactions: ChatReaction[]): ChatReactionCount[] =>
  reactions.map(({ emoji, count }) => ({ emoji, count }))

/** 认得的表情返回规范编号（㊗️ 和 ㊗ 都成 ㊗），入库、比较、推送都用它；不认识就拒 */
function assertReactionKey(emoji: string): string {
  const key = reactionKeyOf(emoji)
  if (key === null) throw new TxAbort(400, "invalid_emoji", "不认识这个表情")
  return key
}

/** 撤回了的消息不能再贴表情（撤回也锁同一行，所以和贴表情一定一先一后） */
function assertNotRecalled(message: { recalledAt: Date | null }) {
  if (message.recalledAt) throw new TxAbort(409, "message_recalled", "这条消息已经撤回了")
}

/** 消息核对完之后的共同检查：没被禁言、没超节流 */
async function precheck(tx: Tx, userId: string) {
  await assertNotMuted(userId, new Date(), tx)
  takeReactSlot(userId)
}

export async function publicIdOf(userId: string): Promise<number> {
  const [row] = await db.select({ publicId: users.publicId }).from(users).where(eq(users.id, userId)).limit(1)
  if (!row) throw new TxAbort(404, "not_found", "用户不存在")
  return row.publicId
}

/**
 * 给频道消息贴 / 撤表情。#pulls 只读但也能贴；和发言人有拉黑关系的不能贴。
 * 整个过程在一个事务里：先锁住这条消息，锁内再看它是否已被删除、数上限、写入、改版本。
 * 管理员软删除（chat/moderation.ts 的 UPDATE）会锁同一行，所以删除和贴表情一定一先一后：
 * 先删的，这里锁到之后就看到 deleted_at；先贴的，删除要等这里提交。
 * 推送只发给看得见这条消息和操作者的人，和历史记录的可见规则一致：
 * 拉黑了操作者的人收不到（不暴露被拉黑者的动作），拉黑了玩家发言人的人本来就看不到那条发言。
 */
export async function reactChannelMessage(
  userId: string,
  channel: ChatChannelId,
  messageId: number,
  input: ReactInput,
): Promise<ReactResult> {
  input = { ...input, emoji: assertReactionKey(input.emoji) }
  const { message, applied } = await db.transaction(async (tx) => {
    const [message] = await tx
      .select({
        senderId: chatMessages.senderId,
        kind: chatMessages.kind,
        deletedAt: chatMessages.deletedAt,
        recalledAt: chatMessages.recalledAt,
      })
      .from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.channel, channel)))
      .for("update")
    if (!message || message.deletedAt) {
      throw new TxAbort(404, "message_not_found", "找不到这条消息，可能已经被删除")
    }
    assertNotRecalled(message)
    if (message.senderId !== userId) {
      const blocks = await blockStateBetween(userId, message.senderId, tx)
      if (blocks.byMe || blocks.byThem) throw new TxAbort(403, "blocked", "你和对方有拉黑关系，不能贴表情")
    }
    await precheck(tx, userId)
    return { message, applied: await applyReaction(tx, userId, "channel", messageId, input) }
  })

  if (applied.changed) {
    const hidden = await blockerIdsOf(userId)
    if (message.kind === "text" && message.senderId !== userId) {
      for (const id of await blockerIdsOf(message.senderId)) hidden.add(id)
    }
    chatHub.broadcast(
      {
        type: "reaction",
        scope: "channel",
        channel,
        id: messageId,
        version: applied.version,
        reactions: countsOf(applied.reactions),
        emoji: input.emoji,
        by: await publicIdOf(userId),
        on: input.on,
      },
      hidden,
    )
  }
  return { id: messageId, version: applied.version, reactions: applied.reactions }
}

/**
 * 给私聊消息贴 / 撤表情：只有对话双方能贴，不是这两个人之间的消息一律当不存在。
 * 和频道一样在事务里锁住这条消息再数上限、写入、改版本。
 */
export async function reactDirectMessage(
  userId: string,
  peerPublicId: number,
  messageId: number,
  input: ReactInput,
): Promise<ReactResult> {
  input = { ...input, emoji: assertReactionKey(input.emoji) }
  const peer = await findPlayerByPublicId(peerPublicId)
  if (!peer) throw new TxAbort(404, "not_found", "找不到这位玩家")
  const applied = await db.transaction(async (tx) => {
    const [message] = await tx
      .select({ id: directMessages.id, recalledAt: directMessages.recalledAt })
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
    assertNotRecalled(message)
    const blocks = await blockStateBetween(userId, peer.id, tx)
    if (blocks.byMe || blocks.byThem) throw new TxAbort(403, "blocked", "你和对方有拉黑关系，不能贴表情")
    await precheck(tx, userId)
    return applyReaction(tx, userId, "dm", messageId, input)
  })

  if (applied.changed) {
    const me = await publicIdOf(userId)
    const event: ChatEvent = {
      type: "reaction",
      scope: "dm",
      pair: [me, peer.publicId],
      id: messageId,
      version: applied.version,
      reactions: countsOf(applied.reactions),
      emoji: input.emoji,
      by: me,
      on: input.on,
    }
    chatHub.sendTo(peer.id, event)
    // 自己的其他标签页也要看到
    chatHub.sendTo(userId, event)
  }
  return { id: messageId, version: applied.version, reactions: applied.reactions }
}
