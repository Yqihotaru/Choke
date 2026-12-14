import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { LuArrowDown, LuEllipsis, LuHash, LuSparkles } from "react-icons/lu"
import {
  CHAT_CHANNELS,
  CHAT_HISTORY_DEFAULT,
  type ChatMessageView,
  type ChatUserBrief,
  type DirectMessageView,
} from "@choke/shared/chat"
import { useFlat } from "@/flat/context"
import { WbWatermark } from "@/flat/ui/Workbench"
import {
  fetchChannelMessages,
  fetchDirectThread,
  markChannelRead,
  markDirectRead,
  sendChannelMessage,
  sendDirectMessage,
} from "./api"
import {
  Avatar,
  Composer,
  EmptyNote,
  MessageRow,
  errText,
  type BusEvent,
  type ChatCtx,
} from "./parts"
import { prefersReducedMotion } from "../ui/motion"
import { useMarkRead } from "./unread-store"
import type { Room } from "./ChatPage"

type Message = ChatMessageView | DirectMessageView

// 自动跟随时按整页回收旧行，手动翻阅和加载历史期间保留所有已读入的行。
const LIVE_TAIL = 5 * CHAT_HISTORY_DEFAULT
const TRIM_AT = LIVE_TAIL + CHAT_HISTORY_DEFAULT

function merge(a: Message[], b: Message[]) {
  const rows = new Map(a.map((m) => [m.id, m]))
  for (const m of b) rows.set(m.id, m)
  return [...rows.values()].sort((x, y) => x.id - y.id)
}

function firstVisible(box: HTMLElement) {
  const top = box.getBoundingClientRect().top
  for (const row of box.querySelectorAll<HTMLElement>("[data-message]")) {
    const rect = row.getBoundingClientRect()
    if (rect.bottom > top)
      return { id: Number(row.dataset.message), offset: rect.top - top }
  }
}

/** 每个会话独立挂载。历史、实时推送、发送回执按同一实例 ID 去重。 */
export function Conversation({
  room,
  ctx,
  visible,
  back,
  connection,
}: {
  room: Room
  ctx: ChatCtx
  visible: boolean
  back: ReactNode
  connection: ReactNode
}) {
  const { chatMemory } = useFlat()
  const key = String(room)
  const [messages, setMessages] = useState<Message[]>([])
  const [peer, setPeer] = useState<ChatUserBrief | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [more, setMore] = useState(false)
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const [older, setOlder] = useState(false)
  const [revision, reload] = useState<{ before?: number }>({})
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const bottom = pausedAt === null
  const [gap, setGap] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef(chatMemory.anchors.get(key))
  const follow = useRef(!chatMemory.anchors.has(key))
  const latest = messages.at(-1)?.id
  const [confirmed, setConfirmed] = useState(0)
  const request = useRef<AbortController | null>(null)
  const pending = useRef<Message[]>([])
  const deleted = useRef(new Set<number>())
  const dm = typeof room === "number"
  const arrivals = useRef(0)
  const append = (message: Message) => {
    if (!request.current && follow.current && message.id > (latest ?? 0))
      arrivals.current++
    if (request.current) pending.current.push(message)
    setMessages((rows) => {
      const last = rows.at(-1)
      if (!last || message.id > last.id) return [...rows, message]
      return rows.some((m) => m.id === message.id)
        ? rows
        : merge(rows, [message])
    })
  }
  const remember = () => {
    if (list.current && !follow.current)
      anchor.current = firstVisible(list.current) ?? anchor.current
  }
  const retry = () => {
    remember()
    reload({})
  }

  const load = useEffectEvent(async (before?: number) => {
    request.current?.abort()
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    pending.current = []
    deleted.current.clear()
    try {
      const fetchPage = async (cursor?: number) => {
        if (typeof room !== "number")
          return fetchChannelMessages(room, cursor, signal)
        const result = await fetchDirectThread(room, cursor, signal)
        if (!signal.aborted) {
          setPeer(result.peer)
          setBlocked(result.blockedByMe)
        }
        return result
      }
      let page = await fetchPage(before)
      let rows: Message[] = page.messages
      // 回到档案前的阅读位置或断线补取时，最多再取两页。旧页从服务端重读，以反映删帖和拉黑。
      const target = before
        ? undefined
        : (anchor.current?.id ?? messages[0]?.id)
      for (
        let n = 0;
        n < 2 && target && page.hasMore && rows[0] && rows[0].id > target;
        n++
      ) {
        page = await fetchPage(rows[0].id)
        rows = [...page.messages, ...rows]
      }
      if (signal.aborted) return
      if (before || messages.length) remember()
      const fresh = merge(rows, pending.current).filter(
        (m) => !deleted.current.has(m.id)
      )
      if (!before)
        setGap(
          !!anchor.current && !fresh.some((m) => m.id === anchor.current?.id)
        )
      setMessages((prev) => (before ? merge(fresh, prev) : fresh))
      setMore(page.hasMore)
      setState("ready")
    } catch (error) {
      if (!signal.aborted) {
        if (!before) setState("error")
        ctx.notify(errText(error), "error")
      }
    } finally {
      if (!signal.aborted) {
        request.current = null
        pending.current = []
        deleted.current.clear()
        setOlder(false)
      }
    }
  })
  useEffect(() => {
    void load(revision.before)
    return () => request.current?.abort()
  }, [revision])

  const receive = useEffectEvent((event: BusEvent) => {
    if (event.type === "message" && event.message.channel === room)
      append(event.message)
    if (
      event.type === "dm" &&
      (event.message.from.publicId === room ||
        event.message.to.publicId === room)
    )
      append(event.message)
    if (event.type === "message_deleted" && event.channel === room) {
      if (request.current) deleted.current.add(event.id)
      setMessages((rows) => rows.filter((m) => m.id !== event.id))
    }
    if (event.type === "block" && (room === "general" || event.id === room)) {
      if (room === event.id) setBlocked(event.blocked)
      if (event.blocked && room === "general")
        setMessages((rows) =>
          rows.filter((m) => "sender" in m && m.sender.publicId !== event.id)
        )
      retry()
    }
    if (event.type === "reconnect") retry()
  })
  useEffect(() => ctx.bus.subscribe((event) => receive(event)), [ctx.bus])

  useLayoutEffect(() => {
    const box = list.current!
    const panel = box.closest<HTMLElement>(".chat-panel")!
    const resize = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (target !== panel) continue
        panel.toggleAttribute(
          "data-small-share",
          contentRect.height <= 370 || contentRect.width <= 340
        )
        panel.toggleAttribute("data-short-hint", contentRect.width <= 585)
        panel.style.setProperty(
          "--chat-candidate-max",
          Math.round(contentRect.height * 0.58) + "px"
        )
      }
      if (follow.current) box.scrollTop = box.scrollHeight
    })
    resize.observe(box)
    resize.observe(panel)
    return () => {
      resize.disconnect()
      const point = !follow.current && firstVisible(box)
      if (point) chatMemory.anchors.set(key, point)
      else chatMemory.anchors.delete(key)
    }
  }, [key, chatMemory])
  const update = useCallback(() => {
    const box = list.current!
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 3
    follow.current = atEnd
    setPausedAt((previous) => (atEnd ? null : (previous ?? latest ?? 0)))
  }, [latest])
  useLayoutEffect(() => {
    const box = list.current!
    const incoming = arrivals.current
    arrivals.current = 0
    if (state !== "ready") return
    if (
      bottom &&
      follow.current &&
      !anchor.current &&
      !request.current &&
      messages.length >= TRIM_AT
    ) {
      setMore(true)
      setMessages(messages.slice(-LIVE_TAIL))
    }
    if (incoming === 1 && follow.current && !prefersReducedMotion()) {
      box.lastElementChild?.animate(
        [
          { opacity: 0.3, translate: "0 3px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 140 }
      )
    }
    const point = anchor.current
    if (point) {
      const row = box.querySelector<HTMLElement>(`[data-message="${point.id}"]`)
      if (row)
        box.scrollTop +=
          row.getBoundingClientRect().top -
          box.getBoundingClientRect().top -
          point.offset
      else box.scrollTop = 0
      anchor.current = undefined
      update()
    } else if (follow.current) {
      // 上翻阅读时追加消息无需同步测量整个列表。
      box.scrollTop = box.scrollHeight
    }
  }, [messages, state, update, bottom])

  const jump = () => {
    setGap(false)
    anchor.current = undefined
    follow.current = true
    if (list.current) {
      list.current.scrollTop = list.current.scrollHeight
      update()
    }
  }
  useMarkRead(
    visible &&
      state === "ready" &&
      bottom &&
      !gap &&
      latest &&
      latest > confirmed
      ? latest
      : undefined,
    async (id) => {
      if (typeof room === "number") await markDirectRead(room, id)
      else await markChannelRead(room, id)
      setConfirmed(id)
      ctx.emit({ type: "read", peer: dm ? room : null, lastId: id })
    }
  )

  const send = async (text: string, uuid?: string) => {
    try {
      const { message } =
        typeof room === "number"
          ? await sendDirectMessage(room, text, uuid)
          : await sendChannelMessage(room, text, uuid)
      jump()
      append(message)
    } catch (error) {
      ctx.notify(errText(error), "error")
      throw error
    }
  }
  const pulls = room === "pulls"
  const title = dm
    ? (peer?.username ?? "私聊")
    : CHAT_CHANNELS[room].label + (pulls ? "播报" : "")
  const missed = pausedAt ? messages.filter((m) => m.id > pausedAt).length : 0
  return (
    <>
      <div className="chat-thread-head">
        <WbWatermark text="CHAT" />
        {back}
        {peer ? (
          <Avatar name={peer.username} osuId={peer.osuId} />
        ) : pulls ? (
          <LuSparkles />
        ) : (
          <LuHash />
        )}
        <div className="chat-thread-head__who">
          <b title={title}>{title}</b>
          <small>
            {dm ? `私聊 · #${room}` : pulls ? "系统播报 · 只读" : "公共频道"}
          </small>
        </div>
        {connection}
        {peer && (
          <button
            className="chat-tool"
            aria-label="玩家操作"
            onClick={() => ctx.player(peer)}
          >
            <LuEllipsis />
          </button>
        )}
      </div>
      <div className="chat-stream">
        <div
          className="chat-scroll"
          ref={list}
          onScroll={update}
          role="log"
          aria-label={title}
          aria-live="polite"
        >
          {more && (
            <button
              className="chat-more"
              disabled={older}
              onClick={() => {
                setOlder(true)
                reload({ before: messages[0]?.id })
              }}
            >
              {older ? "加载中…" : "加载更早的消息"}
            </button>
          )}
          {state === "loading" && <EmptyNote>正在加载…</EmptyNote>}
          {state === "error" && (
            <EmptyNote>
              同步失败。
              <button className="chat-link" onClick={retry}>
                重试
              </button>
            </EmptyNote>
          )}
          {state === "ready" && !messages.length && (
            <EmptyNote>
              {pulls
                ? "还没有人抽到神话及以上的卡。"
                : dm
                  ? "发一条消息，开始聊天吧。"
                  : "还没有人说话，来打个招呼吧。"}
            </EmptyNote>
          )}
          {messages.map((message, i) => (
            <MessageRow
              key={message.id}
              message={message}
              previous={messages[i - 1]?.createdAt}
              ctx={ctx}
            />
          ))}
        </div>
        {(gap || !bottom) && (
          <button className="chat-jump" onClick={jump}>
            <LuArrowDown />
            {gap
              ? "原位置已失效，回到最新"
              : missed
                ? `${missed} 条新消息`
                : "回到最新"}
          </button>
        )}
      </div>
      {!dm && !CHAT_CHANNELS[room].writable ? (
        <p className="chat-notice chat-notice--bar">
          这里展示玩家抽到神话和棱彩卡的记录。
        </p>
      ) : (
        <Composer
          room={key}
          placeholder={dm ? `发给 ${title}` : "在综合频道发言，@名字 提及玩家"}
          lock={
            blocked
              ? "你已拉黑对方，请先取消拉黑。"
              : dm && !peer
                ? "正在确认会话…"
                : ctx.sendLock
          }
          pick={ctx.pick}
          onSend={send}
        />
      )}
    </>
  )
}
