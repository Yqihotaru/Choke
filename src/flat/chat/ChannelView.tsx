import { useCallback, useEffect, useRef, useState } from "react"

import type { ChatChannelDef, ChatMessageView } from "@choke/shared/chat"

import { fetchChannelMessages, markChannelRead, sendChannelMessage } from "./api"
import {
  Composer,
  EmptyNote,
  MessageRow,
  errText,
  useMessageScroll,
  type ChatCtx,
} from "./parts"
import { refreshChatBadge } from "./unread-store"

export function ChannelView({ channel, ctx }: { channel: ChatChannelDef; ctx: ChatCtx }) {
  const [messages, setMessages] = useState<ChatMessageView[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const [loadingOlder, setLoadingOlder] = useState(false)
  const lastId = messages.at(-1)?.id
  const [listRef, onListScroll, stickToBottom] = useMessageScroll(lastId)

  const append = useCallback((message: ChatMessageView) => {
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
  }, [])

  const loadLatest = useCallback(
    (signal?: AbortSignal) =>
      fetchChannelMessages(channel.id, undefined, signal).then((page) => {
        setMessages(page.messages)
        setHasMore(page.hasMore)
        setState("ready")
      }),
    [channel.id],
  )

  const notifyRef = useRef(ctx.notify)
  useEffect(() => {
    notifyRef.current = ctx.notify
  })

  // 外面按频道 key 过，切频道会整个重新挂载，所以这里不用重置状态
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
        if (event.type === "message" && event.message.channel === channel.id) append(event.message)
        else if (event.type === "message_deleted" && event.channel === channel.id) {
          setMessages((prev) => prev.filter((m) => m.id !== event.id))
        } else if (event.type === "reconnect") void loadLatest().catch(() => undefined)
      }),
    [ctx.bus, channel.id, append, loadLatest],
  )

  // 看到了最新一条就标已读，导航上的角标跟着消掉
  useEffect(() => {
    if (!lastId) return
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return
      markChannelRead(channel.id, lastId)
        .then(() => refreshChatBadge())
        .catch(() => undefined)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [lastId, channel.id])

  const loadOlder = async () => {
    const first = messages[0]
    if (!first || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await fetchChannelMessages(channel.id, first.id)
      setMessages((prev) => [...page.messages.filter((m) => !prev.some((p) => p.id === m.id)), ...prev])
      setHasMore(page.hasMore)
    } catch (error) {
      ctx.notify(errText(error), "error")
    } finally {
      setLoadingOlder(false)
    }
  }

  const send = async (body: string, cardUuid?: string) => {
    try {
      const { message } = await sendChannelMessage(channel.id, body, cardUuid)
      stickToBottom()
      append(message)
    } catch (error) {
      ctx.notify(errText(error), "error")
      throw error
    }
  }

  const blockSender = async (sender: ChatMessageView["sender"]) => {
    if (await ctx.block(sender)) {
      setMessages((prev) => prev.filter((m) => m.sender.publicId !== sender.publicId))
    }
  }

  return (
    <>
      <div className="chat-scroll" ref={listRef} onScroll={onListScroll} role="log" aria-live="polite">
        {hasMore && (
          <button type="button" className="chat-more" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? "加载中…" : "加载更早的消息"}
          </button>
        )}
        {state === "loading" && <EmptyNote>正在加载…</EmptyNote>}
        {state === "error" && (
          <EmptyNote>
            加载失败。
            <button type="button" className="chat-link" onClick={() => void loadLatest().catch(() => undefined)}>
              重试
            </button>
          </EmptyNote>
        )}
        {state === "ready" && messages.length === 0 && (
          <EmptyNote>{channel.writable ? "还没有人说话，来打个招呼吧。" : "还没有人抽到神话及以上的卡。"}</EmptyNote>
        )}
        {messages.map((message) => (
          <MessageRow
            key={message.id}
            sender={message.sender}
            body={message.body}
            card={message.card}
            createdAt={message.createdAt}
            ctx={ctx}
            pull={message.kind === "pull"}
            onOpenDm={() => ctx.openDm(message.sender.publicId)}
            onReport={() =>
              ctx.report({ kind: "channel", messageId: message.id }, `举报 ${message.sender.username} 的发言`)
            }
            onBlock={() => void blockSender(message.sender)}
          />
        ))}
      </div>
      {channel.writable ? (
        <Composer placeholder="说点什么，@名字 可提到别人" lock={ctx.sendLock} onSend={send} />
      ) : (
        <p className="chat-notice chat-notice--bar">这个频道由系统播报，玩家抽到神话及以上稀有度的卡时会出现在这里。</p>
      )}
    </>
  )
}
