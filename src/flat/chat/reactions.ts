/**
 * 消息表情状态的合并规则。服务端给每条消息的表情状态一个版本（贴 / 撤真的改了数据就 +1），
 * 历史记录、贴表情回包、推送都带完整快照和版本；这里只收比手上更新的那份，
 * 推送晚到、回包乱序、历史快照比实时更新旧，都不会把新状态盖回去。
 *
 * 乐观更新不直接改消息：消息里只放服务端确认过的快照，还没回来的操作另外记着、显示时叠上去。
 * 请求失败就把那一笔去掉，显示自然回到最新确认的状态，不用再猜该退回到哪一版。
 */
import type { ChatReaction, ChatReactionEvent } from "@choke/shared/chat"
import { setReaction } from "./faces"

export interface Reactable {
  id: number
  reactions: ChatReaction[]
  reactionVersion: number
}

/**
 * 收一份服务端快照，版本比手上新才换。
 * 自己贴表情的回包 mine 是准的，同版本也收（sameVersion）；推送和历史同版本说明内容一样，不必换。
 */
export function adoptSnapshot<T extends Reactable>(
  message: T,
  version: number,
  reactions: ChatReaction[],
  sameVersion = false
): T {
  if (
    version < message.reactionVersion ||
    (version === message.reactionVersion && !sameVersion)
  )
    return message
  return { ...message, reactions, reactionVersion: version }
}

/**
 * 收一条贴表情推送。推送的汇总不分看的人、不带 mine：
 * 操作者是自己（别的标签页）就按 on 改这一项，其余各项的 mine 沿用手上的。
 */
export function applyReactionEvent<T extends Reactable>(
  message: T,
  event: ChatReactionEvent,
  meId: number | null
): T {
  if (event.id !== message.id || event.version <= message.reactionVersion)
    return message
  const mine = new Map(message.reactions.map((r) => [r.emoji, r.mine]))
  const self = meId !== null && event.by === meId
  return adoptSnapshot(
    message,
    event.version,
    event.reactions.map((r) => ({
      ...r,
      mine:
        self && r.emoji === event.emoji ? event.on : (mine.get(r.emoji) ?? false),
    }))
  )
}

/** 同一条消息的两份（比如重读的历史和手上的）：取 next，但表情状态留版本较新的那份 */
export function newerReactions<T extends Reactable>(
  old: T | undefined,
  next: T
): T {
  if (!old || old.reactionVersion <= next.reactionVersion) return next
  return {
    ...next,
    reactions: old.reactions,
    reactionVersion: old.reactionVersion,
  }
}

/** 把加载历史期间收到的推送补到刚读回来的消息上（按版本取舍，重复补也没关系） */
export function replayReactionEvents<T extends Reactable>(
  message: T,
  events: readonly ChatReactionEvent[],
  meId: number | null
): T {
  return events.reduce(
    (current, event) => applyReactionEvent(current, event, meId),
    message
  )
}

/** 一笔还没回来的贴 / 撤；seq 用来认出是哪一次点击，晚回来的旧请求不会清掉新的 */
export interface PendingReaction {
  on: boolean
  seq: number
}

/** 消息 id → 表情 → 还没回来的那一笔 */
export type PendingReactions = ReadonlyMap<
  number,
  ReadonlyMap<string, PendingReaction>
>

export function addPending(
  all: PendingReactions,
  id: number,
  emoji: string,
  op: PendingReaction
): PendingReactions {
  const next = new Map(all)
  next.set(id, new Map(all.get(id)).set(emoji, op))
  return next
}

/** 请求回来了（成功或失败）：只去掉这一次点击留下的那一笔 */
export function dropPending(
  all: PendingReactions,
  id: number,
  emoji: string,
  seq: number
): PendingReactions {
  if (all.get(id)?.get(emoji)?.seq !== seq) return all
  const next = new Map(all)
  const ops = new Map(all.get(id))
  ops.delete(emoji)
  if (ops.size) next.set(id, ops)
  else next.delete(id)
  return next
}

/** 显示用：在确认过的汇总上叠上还没回来的操作（已经和服务端一致的不重复算） */
export function withPending(
  reactions: ChatReaction[],
  ops: ReadonlyMap<string, PendingReaction> | undefined
): ChatReaction[] {
  if (!ops) return reactions
  let list = reactions
  for (const [emoji, { on }] of ops) {
    const current = list.find((r) => r.emoji === emoji)
    if (!!current?.mine === on) continue
    list = setReaction(list, emoji, (current?.count ?? 0) + (on ? 1 : -1), on)
  }
  return list
}
