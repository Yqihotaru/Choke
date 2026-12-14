import { useCallback, useEffect, useRef, useState } from "react"
import { LuArrowLeft, LuBan, LuFlag } from "react-icons/lu"

import type { DirectMessageView } from "@choke/shared/chat"

import {
  fetchConversations,
  fetchDirectThread,
  markDirectRead,
  sendDirectMessage,
  unblockPlayer,
  type DmConversation,
} from "./api"
import {
  Avatar,
  Composer,
  EmptyNote,
  MessageRow,
  errText,
  formatTime,
  useMessageScroll,
  type ChatCtx,
} from "./parts"
import { refreshChatBadge } from "./unread-store"

/** 私聊：没有打开对话时是最近的会话列表，打开后是和这个人的对话 */
export function DmView({
  peerId,
  setPeerId,
  ctx,
}: {
  peerId: number | null
  setPeerId: (publicId: number | null) => void
  ctx: ChatCtx
}) {
  return peerId === null ? (
    <DmList ctx={ctx} onOpen={setPeerId} />
  ) : (
    <DmThread key={peerId} peerId={peerId} ctx={ctx} onBack={() => setPeerId(null)} />
  )
}

function DmList({ ctx, onOpen }: { ctx: ChatCtx; onOpen: (publicId: number) => void }) {
  const [rows, setRows] = useState<DmConversation[] | null>(null)
  const notifyRef = useRef(ctx.notify)
  useEffect(() => {
    notifyRef.current = ctx.notify
  })

  const load = useCallback(
    (signal?: AbortSignal) =>
      fetchConversations(signal).then(
        (data) => setRows(data.conversations),
        (error) => {
          if (!signal?.aborted) notifyRef.current(errText(error), "error")
        },
      ),
    [],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  useEffect(
    () =>
      ctx.bus.subscribe((event) => {
        if (event.type === "dm" || event.type === "reconnect") void load()
      }),
    [ctx.bus, load],
  )

  if (rows === null) return <div className="chat-scroll"><EmptyNote>正在加载…</EmptyNote></div>
  if (rows.length === 0) {
    return (
      <div className="chat-scroll">
        <EmptyNote>还没有私聊。在「玩家」里找到想聊的人，点右边的消息按钮就能开始。</EmptyNote>
      </div>
    )
  }
  return (
    <div className="chat-scroll chat-scroll--list">
      {rows.map((row) => {
        const mine = ctx.meId !== null && row.last.from.publicId === ctx.meId
        return (
          <button key={row.peer.publicId} type="button" className="chat-row" onClick={() => onOpen(row.peer.publicId)}>
            <span className="chat-row__avatar">
              <Avatar name={row.peer.username} osuId={row.peer.osuId} />
              {row.peer.online && <i className="chat-dot" aria-label="在线" />}
            </span>
            <span className="chat-row__main">
              <span className="chat-row__name">
                {row.peer.username}
                {row.blocked && <small className="chat-tag chat-tag--bad">已拉黑</small>}
              </span>
              <span className="chat-row__sub">
                {mine ? "我：" : ""}
                {row.last.body || "[卡牌]"}
              </span>
            </span>
            <span className="chat-row__side">
              <time dateTime={row.last.createdAt}>{formatTime(row.last.createdAt)}</time>
              {row.unread > 0 && <b className="arc-seg__badge arc-seg__badge--alert">{row.unread > 99 ? "99+" : row.unread}</b>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function DmThread({ peerId, ctx, onBack }: { peerId: number; ctx: ChatCtx; onBack: () => void }) {
  const [peer, setPeer] = useState<{ publicId: number; username: string; osuId: number | null } | null>(null)
  const [blockedByMe, setBlockedByMe] = useState(false)
  const [messages, setMessages] = useState<DirectMessageView[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const [loadingOlder, setLoadingOlder] = useState(false)
  const lastId = messages.at(-1)?.id
  const [listRef, onListScroll, stickToBottom] = useMessageScroll(lastId)
  const notifyRef = useRef(ctx.notify)
  useEffect(() => {
    notifyRef.current = ctx.notify
  })

  const append = useCallback((message: DirectMessageView) => {
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
  }, [])

  const loadLatest = useCallback(
    (signal?: AbortSignal) =>
      fetchDirectThread(peerId, undefined, signal).then((data) => {
        setPeer(data.peer)
        setBlockedByMe(data.blockedByMe)
        setMessages(data.messages)
        setHasMore(data.hasMore)
        setState("ready")
      }),
    [peerId],
  )

  useEffect(() => {
    const controller = new AbortController()
    loadLatest(controller.signal).catch((error) => {
      if (!controller.signal.aborted) {
        setState("error")
        notifyRef.current(errText(error), "error")
      }
    })
    return () => controller.abort()
  }, [loadLatest])

  useEffect(
    () =>
      ctx.bus.subscribe((event) => {
        if (event.type === "dm") {
          const { from, to } = event.message
          if (from.publicId === peerId || to.publicId === peerId) append(event.message)
        } else if (event.type === "reconnect") void loadLatest().catch(() => undefined)
      }),
    [ctx.bus, peerId, append, loadLatest],
  )

  useEffect(() => {
    if (!lastId) return
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return
      markDirectRead(peerId, lastId)
        .then(() => refreshChatBadge())
        .catch(() => undefined)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [lastId, peerId])

  const loadOlder = async () => {
    const first = messages[0]
    if (!first || loadingOlder) return
    setLoadingOlder(true)
    try {
      const data = await fetchDirectThread(peerId, first.id)
      setMessages((prev) => [...data.messages.filter((m) => !prev.some((p) => p.id === m.id)), ...prev])
      setHasMore(data.hasMore)
    } catch (error) {
      ctx.notify(errText(error), "error")
    } finally {
      setLoadingOlder(false)
    }
  }

  const send = async (body: string, cardUuid?: string) => {
    try {
      const { message } = await sendDirectMessage(peerId, body, cardUuid)
      stickToBottom()
      append(message)
    } catch (error) {
      ctx.notify(errText(error), "error")
      throw error
    }
  }

  const toggleBlock = async () => {
    if (!peer) return
    try {
      if (blockedByMe) {
        await unblockPlayer(peer.publicId)
        setBlockedByMe(false)
        ctx.notify(`已取消拉黑 ${peer.username}`, "success")
      } else if (await ctx.block(peer)) {
        setBlockedByMe(true)
      }
    } catch (error) {
      ctx.notify(errText(error), "error")
    }
  }

  const lock = blockedByMe ? "你已拉黑对方，取消拉黑后才能私聊。" : ctx.sendLock

  return (
    <>
      <div className="chat-thread-head">
        <button type="button" className="arc-btn arc-btn--ghost arc-btn--sm" onClick={onBack}>
          <LuArrowLeft aria-hidden />
          会话
        </button>
        <span className="chat-thread-head__who">
          {peer && <Avatar name={peer.username} osuId={peer.osuId} />}
          <b>{peer?.username ?? "…"}</b>
        </span>
        <span className="chat-thread-head__tools">
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            disabled={!peer}
            onClick={() => void toggleBlock()}
          >
            <LuBan aria-hidden />
            {blockedByMe ? "取消拉黑" : "拉黑"}
          </button>
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            disabled={!peer}
            onClick={() => peer && ctx.report({ kind: "player", publicId: peer.publicId }, `举报玩家 ${peer.username}`)}
          >
            <LuFlag aria-hidden />
            举报
          </button>
        </span>
      </div>
      <div className="chat-scroll" ref={listRef} onScroll={onListScroll} role="log" aria-live="polite">
        {hasMore && (
          <button type="button" className="chat-more" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? "加载中…" : "加载更早的消息"}
          </button>
        )}
        {state === "loading" && <EmptyNote>正在加载…</EmptyNote>}
        {state === "error" && <EmptyNote>加载失败，返回会话列表再试一次。</EmptyNote>}
        {state === "ready" && messages.length === 0 && <EmptyNote>还没有消息，先打个招呼吧。</EmptyNote>}
        {messages.map((message) => (
          <MessageRow
            key={message.id}
            sender={message.from}
            body={message.body}
            card={message.card}
            createdAt={message.createdAt}
            ctx={ctx}
            onReport={() => ctx.report({ kind: "dm", messageId: message.id }, `举报 ${message.from.username} 的私聊`)}
          />
        ))}
      </div>
      <Composer placeholder={`发私聊给 ${peer?.username ?? "对方"}`} lock={lock} onSend={send} />
    </>
  )
}
