import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm"

import {
  CHAT_CHANNELS,
  CHAT_CHANNEL_IDS,
  CHAT_MAX_LENGTH,
  CHAT_MAX_MENTIONS,
  CHAT_RATE,
  chatLength,
  extractMentionNames,
  hasVisibleText,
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

/** 清理并校验正文；带卡片时允许正文为空。只有不可见字符的正文当空的（带卡片时存成空串） */
export function prepareBody(raw: string, hasCard: boolean): string {
  const cleaned = normalizeChatBody(raw)
  const text = hasVisibleText(cleaned) ? cleaned : ""
  if (!text && !hasCard) throw new TxAbort(400, "empty_message", "消息不能为空")
  if (chatLength(text) > CHAT_MAX_LENGTH) {
    throw new TxAbort(400, "message_too_long", `消息最多 ${CHAT_MAX_LENGTH} 个字`, { max: CHAT_MAX_LENGTH })
  }
  return text
}

export async function assertNotMuted(userId: string, now = new Date(), exec: Pick<typeof db, "select"> = db) {
  const [row] = await exec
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
  /** 引用回复的消息 id：频道只能引用同频道的，私聊只能引用同一对话里的 */
  replyTo?: number | undefined
}

/**
 * 频道里要回复的那条：必须在同一频道、没被删除、自己看得见（没拉黑发言人），撤回了的不能回复。
 * 抽卡播报只在只读的 #pulls 里，那里不能发言，所以播报引用不了。
 */
async function channelReplyTarget(userId: string, channel: ChatChannelId, replyTo: number | undefined) {
  if (replyTo === undefined) return null
  const [target] = await db
    .select({
      senderId: chatMessages.senderId,
      kind: chatMessages.kind,
      deletedAt: chatMessages.deletedAt,
      recalledAt: chatMessages.recalledAt,
    })
    .from(chatMessages)
    .where(and(eq(chatMessages.id, replyTo), eq(chatMessages.channel, channel), visibleToViewer(userId)))
    .limit(1)
  if (!target || target.deletedAt) {
    throw new TxAbort(404, "reply_not_found", "要回复的消息不存在，或者不在这个频道里")
  }
  if (target.recalledAt) throw new TxAbort(409, "reply_recalled", "要回复的消息已经撤回了")
  return target
}

/** 私聊里要回复的那条：必须是这两个人之间的消息，撤回了的不能回复 */
async function directReplyTarget(userId: string, peerId: string, replyTo: number | undefined) {
  if (replyTo === undefined) return
  const [target] = await db
    .select({ recalledAt: directMessages.recalledAt })
    .from(directMessages)
    .where(
      and(
        eq(directMessages.id, replyTo),
        or(
          and(eq(directMessages.senderId, userId), eq(directMessages.recipientId, peerId)),
          and(eq(directMessages.senderId, peerId), eq(directMessages.recipientId, userId)),
        ),
      ),
    )
    .limit(1)
  if (!target) throw new TxAbort(404, "reply_not_found", "要回复的消息不在这段对话里")
  if (target.recalledAt) throw new TxAbort(409, "reply_recalled", "要回复的消息已经撤回了")
}

export async function sendChannelMessage(
  userId: string,
  channel: ChatChannelId,
  input: SendInput,
): Promise<ChatMessageView> {
  if (!CHAT_CHANNELS[channel].writable) throw new TxAbort(403, "channel_readonly", "这个频道只读，不能发言")
  const text = prepareBody(input.body, Boolean(input.cardUuid))
  await assertNotMuted(userId)
  const target = await channelReplyTarget(userId, channel, input.replyTo)
  takeSendSlot(userId)

  const sender = await loadSender(userId)
  const card = input.cardUuid ? await snapshotCard(input.cardUuid) : null
  let mentions = await resolveMentions(extractMentionNames(text), userId)
  // 回复别人的消息算 @ 了原发言人（复用提及的未读和提醒）；回复自己不提醒，原发言人拉黑了我也不提醒
  if (
    target &&
    target.senderId !== userId &&
    !mentions.includes(target.senderId) &&
    !(await blockStateBetween(userId, target.senderId)).byThem
  ) {
    mentions = [target.senderId, ...mentions].slice(0, CHAT_MAX_MENTIONS)
  }

  const [row] = await db
    .insert(chatMessages)
    .values({
      channel,
      senderId: userId,
      kind: "text",
      body: applyChatFlair(sender.osuId, text),
      card,
      mentions,
      replyToId: input.replyTo ?? null,
    })
    .returning()

  const [view] = await toMessageViews([row!], db)
  const message = view!
  const [exclude, hideQuoteFor] = await Promise.all([
    blockerIdsOf(userId),
    target?.kind === "text" && message.replyTo ? blockerIdsOf(target.senderId) : null,
  ])
  if (message.replyTo && hideQuoteFor?.size) {
    const hidden: ChatMessageView = {
      ...message,
      replyTo: { ...message.replyTo, state: "hidden", preview: "" },
    }
    chatHub.broadcast({ type: "message", message }, new Set([...exclude, ...hideQuoteFor]))
    chatHub.broadcast({ type: "message", message: hidden }, exclude, hideQuoteFor)
    return hideQuoteFor.has(userId) ? hidden : message
  }
  chatHub.broadcast({ type: "message", message }, exclude)
  return message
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
  await directReplyTarget(userId, peer.id, input.replyTo)
  takeSendSlot(userId)

  const sender = await loadSender(userId)
  const card = input.cardUuid ? await snapshotCard(input.cardUuid) : null

  // 收件人对这个发件人的已读游标：没有就建一行 0，未读数靠游标逐个对话数（见 dmUnreadByPeer）。
  // 放在写消息之前，即使后面失败，多出来的只是一行没有消息的游标，不影响未读数
  await db
    .insert(chatReadCursors)
    .values({ userId: peer.id, scope: `dm:${userId}`, lastReadId: 0 })
    .onConflictDoNothing()
  const [row] = await db
    .insert(directMessages)
    .values({
      senderId: userId,
      recipientId: peer.id,
      body: applyChatFlair(sender.osuId, text),
      card,
      replyToId: input.replyTo ?? null,
    })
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

/** 角标的未读数最多数到这么多：前端超过 99 就显示 99+，再往后数没有意义，却会让积压很多的人每次都扫一大片 */
export const UNREAD_COUNT_CAP = 100

/** db.execute 在 postgres-js 里直接返回行数组，在 PGlite 里是 { rows } */
export const rowsOf = <T>(result: unknown): T[] =>
  (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[]

/**
 * 各频道的未读数，一条 SQL 取完（含最新消息编号、游标）。
 * 未读和 @ 只数最新的 UNREAD_COUNT_CAP 条，所以 mentions 只反映这些里有没有 @ 到我。
 * 第一次看某个频道时把游标放到“现在”，不把历史记录全算成未读。
 */
export async function channelSummaries(userId: string): Promise<ChannelSummary[]> {
  const channels = sql.join(
    CHAT_CHANNEL_IDS.map((channel) => sql`(${channel}::text)`),
    sql`, `,
  )
  const result = await db.execute(sql`
    select ch.channel as channel,
           (select coalesce(max(${chatMessages.id}), 0) from ${chatMessages}
             where ${chatMessages.channel} = ch.channel)::int as last_id,
           cur.last_read_id::int as cursor,
           coalesce(c.unread, 0)::int as unread,
           coalesce(c.mentions, 0)::int as mentions
    from (values ${channels}) as ch(channel)
    left join ${chatReadCursors} cur
      on cur.user_id = ${userId} and cur.scope = 'channel:' || ch.channel
    left join lateral (
      select count(*) as unread,
             count(*) filter (where t.mentions @> ${JSON.stringify([userId])}::jsonb) as mentions
      from (
        select ${chatMessages.mentions} as mentions from ${chatMessages}
        where ${chatMessages.channel} = ch.channel
          and cur.last_read_id is not null
          and ${chatMessages.id} > cur.last_read_id
          and ${chatMessages.deletedAt} is null
          and ${chatMessages.recalledAt} is null
          and ${chatMessages.senderId} <> ${userId}
          and ${visibleToViewer(userId)}
        order by ${chatMessages.id} desc
        limit ${UNREAD_COUNT_CAP}
      ) t
    ) c on true
  `)
  const byChannel = new Map(
    rowsOf<{ channel: string; last_id: number; cursor: number | null; unread: number; mentions: number }>(result).map((row) => [
      row.channel,
      row,
    ]),
  )

  return Promise.all(
    CHAT_CHANNEL_IDS.map(async (channel) => {
      const row = byChannel.get(channel)
      const lastMessageId = row?.last_id ?? 0
      if (row && row.cursor === null) {
        await db
          .insert(chatReadCursors)
          .values({ userId, scope: `channel:${channel}`, lastReadId: lastMessageId })
          .onConflictDoNothing()
      }
      const def = CHAT_CHANNELS[channel]
      return {
        id: channel,
        label: def.label,
        writable: def.writable,
        unread: row?.unread ?? 0,
        mentions: row?.mentions ?? 0,
        lastMessageId,
      }
    }),
  )
}

/**
 * 每个对话里别人发给我、还没读的条数（每个对话最多数到 UNREAD_COUNT_CAP），key 是对方用户 id。
 * 按已读游标逐个对话往后数，读过的历史不碰，所以私聊攒了几万条的玩家也不慢。
 * 前提：收件人对每个发件人都有一行游标（发私聊时建，存量由迁移 0041 回填），没读过的游标是 0。
 */
export async function dmUnreadByPeer(userId: string): Promise<Map<string, number>> {
  const result = await db.execute(sql`
    select substr(${chatReadCursors.scope}, 4) as peer_id, c.n::int as n
    from ${chatReadCursors}
    cross join lateral (
      select count(*) as n from (
        select 1 from ${directMessages}
        where ${directMessages.recipientId} = ${userId}
          and ${directMessages.senderId} = substr(${chatReadCursors.scope}, 4)
          and ${directMessages.id} > ${chatReadCursors.lastReadId}
          and ${directMessages.recalledAt} is null
        limit ${UNREAD_COUNT_CAP}
      ) t
    ) c
    where ${chatReadCursors.userId} = ${userId}
      and ${chatReadCursors.scope} like 'dm:%'
      and c.n > 0
      -- 拉黑之前对方发来还没读的，不再算未读
      and substr(${chatReadCursors.scope}, 4) not in (
        select ${userBlocks.blockedId} from ${userBlocks} where ${userBlocks.blockerId} = ${userId}
      )
  `)
  return new Map(rowsOf<{ peer_id: string; n: number }>(result).map((row) => [row.peer_id, row.n]))
}

/** 私聊未读总数（角标用，最多数到 UNREAD_COUNT_CAP） */
export async function dmUnreadTotal(userId: string): Promise<number> {
  let total = 0
  for (const n of (await dmUnreadByPeer(userId)).values()) total += n
  return Math.min(total, UNREAD_COUNT_CAP)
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
