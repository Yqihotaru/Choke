import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm"

import {
  CHAT_CHANNELS,
  CHAT_CHANNEL_IDS,
  CHAT_MAX_LENGTH,
  CHAT_MAX_MENTIONS,
  CHAT_RATE,
  chatLength,
  extractMentionNames,
  normalizeChatBody,
  type ChatCardSnapshot,
  type ChatChannelId,
  type ChatMessageView,
  type DirectMessageView,
} from "@choke/shared/chat"
import { applyChatFlair } from "@choke/shared/chat-flair"
import type { Job, Rarity } from "@choke/shared/types"

import { blockStateBetween, blockerIdsOf, visibleToViewer } from "../blocks"
import { ensureUserCardBp } from "../card-bp"
import { db } from "../db/client"
import {
  cards,
  chatMessages,
  chatMutes,
  chatReadCursors,
  directMessages,
  userBlocks,
  userCards,
  users,
} from "../db/schema"
import { TxAbort } from "../tx"
import { chatHub } from "./hub"
import { toDirectViews, toMessageViews } from "./views"

// ───────────── 限流 ─────────────

const sendLog = new Map<string, number[]>()

/** 占一个发言名额：相邻两条要隔开，一个窗口内条数有上限；超了抛 429。频道和私聊共用一个额度 */
export function takeSendSlot(userId: string, now = Date.now()) {
  const recent = (sendLog.get(userId) ?? []).filter((at) => now - at < CHAT_RATE.windowMs)
  const last = recent[recent.length - 1]
  if (last !== undefined && now - last < CHAT_RATE.minIntervalMs) {
    throw new TxAbort(429, "rate_limited", "发言太快了，稍等一下")
  }
  if (recent.length >= CHAT_RATE.burst) {
    const wait = Math.max(1, Math.ceil((recent[0]! + CHAT_RATE.windowMs - now) / 1000))
    throw new TxAbort(429, "rate_limited", `发言太频繁，请 ${wait} 秒后再试`, { retryAfter: wait })
  }
  recent.push(now)
  sendLog.set(userId, recent)
  if (sendLog.size > 5000) {
    for (const [id, times] of sendLog) {
      if (times.every((at) => now - at >= CHAT_RATE.windowMs)) sendLog.delete(id)
    }
  }
}

/** 测试用：清空限流记录 */
export function resetSendLimits() {
  sendLog.clear()
}

// ───────────── 校验 ─────────────

/** 清理并校验正文；带卡片时允许正文为空 */
export function prepareBody(raw: string, hasCard: boolean): string {
  const text = normalizeChatBody(raw)
  if (!text && !hasCard) throw new TxAbort(400, "empty_message", "消息不能为空")
  if (chatLength(text) > CHAT_MAX_LENGTH) {
    throw new TxAbort(400, "message_too_long", `消息最多 ${CHAT_MAX_LENGTH} 个字`, { max: CHAT_MAX_LENGTH })
  }
  return text
}

export async function assertNotMuted(userId: string, now = new Date()) {
  const [row] = await db
    .select({ until: chatMutes.mutedUntil, reason: chatMutes.reason })
    .from(chatMutes)
    .where(and(eq(chatMutes.userId, userId), gt(chatMutes.mutedUntil, now)))
    .limit(1)
  if (!row) return
  throw new TxAbort(403, "muted", "你被禁言了，暂时不能发言", { until: row.until.toISOString(), reason: row.reason })
}

async function loadSender(userId: string) {
  const [row] = await db
    .select({ id: users.id, osuId: users.osuId, sealedAt: users.sealedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row || row.sealedAt) throw new TxAbort(404, "not_found", "用户不存在")
  return row
}

/** 找玩家：按公开编号，封存的账号当不存在 */
export async function findPlayerByPublicId(publicId: number) {
  const [row] = await db
    .select({ id: users.id, publicId: users.publicId, username: users.username, osuId: users.osuId })
    .from(users)
    .where(and(eq(users.publicId, publicId), isNull(users.sealedAt)))
    .limit(1)
  return row ?? null
}

/** 名字对应的玩家 id（用户名唯一，不分大小写）。拉黑了发言者的人不会被提及，最多 CHAT_MAX_MENTIONS 个 */
async function resolveMentions(names: string[], selfId: string): Promise<string[]> {
  if (names.length === 0) return []
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        isNull(users.sealedAt),
        ne(users.id, selfId),
        sql`${users.id} not in (select ${userBlocks.blockerId} from ${userBlocks} where ${userBlocks.blockedId} = ${selfId})`,
        inArray(
          sql`lower(${users.username})`,
          names.map((name) => name.toLowerCase()),
        ),
      ),
    )
    .limit(CHAT_MAX_MENTIONS)
  return rows.map((row) => row.id)
}

/**
 * 分享卡片：存下此刻的样子。卡面详情页本来就对任何人开放，所以不要求是自己名下的卡，
 * 这样别人发来的卡片链接也能被粘贴转发；只要这张卡存在。
 */
export async function snapshotCard(uuid: string): Promise<ChatCardSnapshot> {
  const [owner] = await db.select({ userId: userCards.userId }).from(userCards).where(eq(userCards.uuid, uuid)).limit(1)
  if (!owner) throw new TxAbort(404, "card_not_found", "找不到这张卡，链接可能已经失效")
  await ensureUserCardBp(owner.userId)
  const [row] = await db
    .select({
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
      bp: userCards.bp,
      skillRefs: userCards.skillRefs,
      art: cards.art,
    })
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(eq(userCards.uuid, uuid))
    .limit(1)
  if (!row) throw new TxAbort(404, "card_not_found", "找不到这张卡，链接可能已经失效")
  return { ...row, rarity: row.rarity as Rarity, job: row.job as Job }
}

// ───────────── 发言 ─────────────

export interface SendInput {
  body: string
  cardUuid?: string | undefined
}

export async function sendChannelMessage(
  userId: string,
  channel: ChatChannelId,
  input: SendInput,
): Promise<ChatMessageView> {
  if (!CHAT_CHANNELS[channel].writable) throw new TxAbort(403, "channel_readonly", "这个频道只读，不能发言")
  const text = prepareBody(input.body, Boolean(input.cardUuid))
  await assertNotMuted(userId)
  takeSendSlot(userId)

  const sender = await loadSender(userId)
  const card = input.cardUuid ? await snapshotCard(input.cardUuid) : null
  const mentions = await resolveMentions(extractMentionNames(text), userId)

  const [row] = await db
    .insert(chatMessages)
    .values({ channel, senderId: userId, kind: "text", body: applyChatFlair(sender.osuId, text), card, mentions })
    .returning()

  const [view] = await toMessageViews([row!], db)
  // 拉黑了发言者的人收不到
  chatHub.broadcast({ type: "message", message: view! }, await blockerIdsOf(userId))
  return view!
}

export async function sendDirectMessage(
  userId: string,
  peerPublicId: number,
  input: SendInput,
): Promise<DirectMessageView> {
  const peer = await findPlayerByPublicId(peerPublicId)
  if (!peer) throw new TxAbort(404, "not_found", "找不到这位玩家")
  if (peer.id === userId) throw new TxAbort(400, "self_message", "不能给自己发私信")
  const blocks = await blockStateBetween(userId, peer.id)
  if (blocks.byThem) throw new TxAbort(403, "blocked", "对方不接受你的私信")
  if (blocks.byMe) throw new TxAbort(403, "you_blocked", "你已拉黑对方，取消拉黑后才能发私信")
  const text = prepareBody(input.body, Boolean(input.cardUuid))
  await assertNotMuted(userId)
  takeSendSlot(userId)

  const sender = await loadSender(userId)
  const card = input.cardUuid ? await snapshotCard(input.cardUuid) : null

  const [row] = await db
    .insert(directMessages)
    .values({ senderId: userId, recipientId: peer.id, body: applyChatFlair(sender.osuId, text), card })
    .returning()

  const [view] = await toDirectViews([row!], db)
  chatHub.sendTo(peer.id, { type: "dm", message: view! })
  // 发件人的其他标签页也要看到
  chatHub.sendTo(userId, { type: "dm", message: view! })
  return view!
}

// ───────────── 已读与未读 ─────────────

export async function advanceCursor(userId: string, scope: string, lastReadId: number) {
  await db
    .insert(chatReadCursors)
    .values({ userId, scope, lastReadId })
    .onConflictDoUpdate({
      target: [chatReadCursors.userId, chatReadCursors.scope],
      set: { lastReadId: sql`greatest(${chatReadCursors.lastReadId}, excluded.last_read_id)` },
    })
}

/** 标记频道已读；超过频道里最新一条的编号按最新一条算，提前把还没发生的消息标成已读 */
export async function markChannelRead(userId: string, channel: ChatChannelId, lastId: number) {
  const [latest] = await db
    .select({ id: sql<number>`coalesce(max(${chatMessages.id}), 0)::int` })
    .from(chatMessages)
    .where(eq(chatMessages.channel, channel))
  await advanceCursor(userId, `channel:${channel}`, Math.min(lastId, latest?.id ?? 0))
}

export async function markDirectRead(userId: string, peerId: string, lastId: number) {
  const [latest] = await db
    .select({ id: sql<number>`coalesce(max(${directMessages.id}), 0)::int` })
    .from(directMessages)
    .where(and(eq(directMessages.senderId, peerId), eq(directMessages.recipientId, userId)))
  await advanceCursor(userId, `dm:${peerId}`, Math.min(lastId, latest?.id ?? 0))
}

export interface ChannelSummary {
  id: ChatChannelId
  label: string
  writable: boolean
  unread: number
  /** 其中 @ 到我的条数 */
  mentions: number
  lastMessageId: number
}

/** 各频道的未读数。第一次看某个频道时把游标放到“现在”，不把历史记录全算成未读 */
export async function channelSummaries(userId: string): Promise<ChannelSummary[]> {
  const scopes = CHAT_CHANNEL_IDS.map((channel) => `channel:${channel}`)
  const existing = await db
    .select({ scope: chatReadCursors.scope, lastReadId: chatReadCursors.lastReadId })
    .from(chatReadCursors)
    .where(and(eq(chatReadCursors.userId, userId), inArray(chatReadCursors.scope, scopes)))
  const cursors = new Map(existing.map((row) => [row.scope, row.lastReadId]))

  const result: ChannelSummary[] = []
  for (const channel of CHAT_CHANNEL_IDS) {
    const scope = `channel:${channel}`
    const [latest] = await db
      .select({ id: sql<number>`coalesce(max(${chatMessages.id}), 0)::int` })
      .from(chatMessages)
      .where(eq(chatMessages.channel, channel))
    const lastMessageId = latest?.id ?? 0

    let cursor = cursors.get(scope)
    if (cursor === undefined) {
      cursor = lastMessageId
      await db.insert(chatReadCursors).values({ userId, scope, lastReadId: cursor }).onConflictDoNothing()
    }

    const [counts] = await db
      .select({
        unread: sql<number>`count(*)::int`,
        mentions: sql<number>`(count(*) filter (where ${chatMessages.mentions} @> ${JSON.stringify([userId])}::jsonb))::int`,
      })
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.channel, channel),
          gt(chatMessages.id, cursor),
          isNull(chatMessages.deletedAt),
          ne(chatMessages.senderId, userId),
          visibleToViewer(userId),
        ),
      )
    const def = CHAT_CHANNELS[channel]
    result.push({
      id: channel,
      label: def.label,
      writable: def.writable,
      unread: counts?.unread ?? 0,
      mentions: counts?.mentions ?? 0,
      lastMessageId,
    })
  }
  return result
}

/** 每个对话里别人发给我、还没读的条数，key 是对方用户 id */
export async function dmUnreadByPeer(userId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ peerId: directMessages.senderId, unread: sql<number>`count(*)::int` })
    .from(directMessages)
    .leftJoin(
      chatReadCursors,
      and(
        eq(chatReadCursors.userId, userId),
        eq(chatReadCursors.scope, sql`'dm:' || ${directMessages.senderId}`),
      ),
    )
    .where(
      and(
        eq(directMessages.recipientId, userId),
        gt(directMessages.id, sql`coalesce(${chatReadCursors.lastReadId}, 0)`),
        // 拉黑之前对方发来还没读的，不再算未读
        sql`${directMessages.senderId} not in (select ${userBlocks.blockedId} from ${userBlocks} where ${userBlocks.blockerId} = ${userId})`,
      ),
    )
    .groupBy(directMessages.senderId)
  return new Map(rows.map((row) => [row.peerId, row.unread]))
}

/** 我和某人的对话，按时间从新到旧，最多 limit + 1 条（多一条用来判断还有没有更早的） */
export async function loadDirectThread(userId: string, peerId: string, before: number | undefined, limit: number) {
  return db
    .select()
    .from(directMessages)
    .where(
      and(
        or(
          and(eq(directMessages.senderId, userId), eq(directMessages.recipientId, peerId)),
          and(eq(directMessages.senderId, peerId), eq(directMessages.recipientId, userId)),
        ),
        before === undefined ? undefined : sql`${directMessages.id} < ${before}`,
      ),
    )
    .orderBy(desc(directMessages.id))
    .limit(limit + 1)
}
