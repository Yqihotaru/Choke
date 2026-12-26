import { formatPublicId } from "@/lib/publicId"
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { LuArrowDown, LuEllipsis, LuHash, LuSparkles } from "react-icons/lu"
import {
  CHAT_CHANNELS,
  CHAT_HISTORY_DEFAULT,
  chatReplyPreview,
  type ChatMessageView,
  type ChatReactionEvent,
  type ChatReplyState,
  type ChatUserBrief,
  type DirectMessageView,
} from "@choke/shared/chat"
import { reactionKeyOf } from "@choke/shared/chat-faces"
import { useFlat } from "@/flat/context"
import { WbWatermark } from "@/flat/ui/Workbench"
import {
  fetchChannelMessages,
  fetchDirectThread,
  markChannelRead,
  markDirectRead,
  reactChannelMessage,
  reactDirectMessage,
  recallChannelMessage,
  recallDirectMessage,
  sendChannelMessage,
  sendDirectMessage,
} from "./api"
import { cardLinkPath } from "./card-link"
import { FacePicker } from "./FacePicker"
import { pushRecentFace, reactionLimitHint } from "./faces"
import {
  addPending,
  adoptSnapshot,
  applyReactionEvent,
  dropPending,
  newerReactions,
  replayReactionEvents,
  withPending,
  type PendingReactions,
} from "./reactions"
import {
  Avatar,
  Composer,
  EmptyNote,
  MessageRow,
  errText,
  type BusEvent,
  type ChatCtx,
  type ComposerHandle,
  type ComposerQuote,
  type MessageActions,
} from "./parts"
import { prefersReducedMotion } from "../ui/motion"
import { useMarkRead } from "./unread-store"
import type { Room } from "./ChatPage"

type Message = ChatMessageView | DirectMessageView

// 自动跟随时按整页回收旧行，手动翻阅和加载历史期间保留所有已读入的行。
const LIVE_TAIL = 5 * CHAT_HISTORY_DEFAULT
const TRIM_AT = LIVE_TAIL + CHAT_HISTORY_DEFAULT

/** 两批消息按 id 合并，重复的取 b 的，但表情状态留版本较新的那份 */
function merge(a: Message[], b: Message[]) {
  const rows = new Map(a.map((m) => [m.id, m]))
  for (const m of b) rows.set(m.id, newerReactions(rows.get(m.id), m))
  return [...rows.values()].sort((x, y) => x.id - y.id)
}

/** 撤回后的样子：只留标记，正文、卡牌、提及、引用、表情都清掉（和服务端的撤回视图一致） */
function asRecalled<T extends Message>(m: T): T {
  const gone = { recalled: true, body: "", card: null, replyTo: null, reactions: [] }
  return "mentions" in m ? { ...m, ...gone, mentions: [] } : { ...m, ...gone }
}

/** 原消息不可见后，引用块只显示对应状态 */
function quoteGone<T extends Message>(m: T, id: number, state: ChatReplyState): T {
  const quote = m.replyTo
  return quote?.id === id
    ? { ...m, replyTo: { ...quote, state, preview: "" } }
    : m
}

/** 当前账号最多保留最近 20 条撤回草稿供重新编辑 */
const RECALLED_DRAFT_LIMIT = 20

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
  const { chatMemory, user } = useFlat()
  const { recalledDrafts } = chatMemory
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
  // 加载历史期间收到的撤回：历史读回来后补上，免得撤回前的旧快照把它盖回去
  const recalls = useRef(new Set<number>())
  const blockedSenders = useRef(new Set<number>())
  const composer = useRef<ComposerHandle>(null)
  const [reply, setReply] = useState<(ComposerQuote & { id: number; senderPublicId: number }) | null>(
    null
  )
  // 加载历史期间收到的贴表情推送：历史读回来后按版本补上，免得旧快照盖掉
  const liveReactions = useRef<ChatReactionEvent[]>([])
  const dm = typeof room === "number"
  const arrivals = useRef(0)
  const applyBlocks = (message: Message) => {
    if (room !== "general" || !("sender" in message)) return message
    const ids = blockedSenders.current
    if (ids.has(message.sender.publicId)) return null
    const quote = message.replyTo
    return quote?.state === "ok" && ids.has(quote.sender.publicId)
      ? quoteGone(message, quote.id, "hidden")
      : message
  }
  const append = (incoming: Message) => {
    const message = applyBlocks(incoming)
    if (!message) return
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
  // 贴表情：快捷条开在哪条消息上、完整面板给哪条消息开着
  const [bar, setBar] = useState<number | null>(null)
  const [picker, setPicker] = useState<number | null>(null)
  // 还没回来的贴 / 撤。messages 里只放服务端确认过的表情快照，显示时再把这些叠上去
  const [ops, setOps] = useState<PendingReactions>(() => new Map())
  const opSeq = useRef(0)
  const display = useMemo(
    () =>
      ops.size === 0
        ? messages
        : messages.map((m) =>
            ops.has(m.id)
              ? { ...m, reactions: withPending(m.reactions, ops.get(m.id)) }
              : m
          ),
    [messages, ops]
  )
  const shown = useRef(display)
  useLayoutEffect(() => {
    shown.current = display
  })
  // 先在本地叠一笔再发请求；回包是带版本的完整快照，比手上新（或同版本）就收下。
  // 不管成败，回来后都去掉这一笔：失败时显示就回到最新确认的状态，期间别人的更新不受影响
  const toggleReaction = (id: number, key: string) => {
    // 先换成规范编号（㊗️ → ㊗），乐观更新和服务端快照里才是同一项
    const emoji = reactionKeyOf(key) ?? key
    const message = shown.current.find((m) => m.id === id)
    if (!message) return
    const on = !message.reactions.find((r) => r.emoji === emoji)?.mine
    const limit = on ? reactionLimitHint(message.reactions, emoji) : null
    if (limit) return ctx.notify(limit, "error")
    setBar(null)
    setPicker(null)
    // 贴上的（快捷条、胶囊、「更多」面板）记进最近，快捷条下次打开时按新顺序显示
    if (on) pushRecentFace(user.id, emoji)
    const seq = ++opSeq.current
    setOps((all) => addPending(all, id, emoji, { on, seq }))
    const settle = () => setOps((all) => dropPending(all, id, emoji, seq))
    const call =
      typeof room === "number"
        ? reactDirectMessage(room, id, emoji, on)
        : reactChannelMessage(room, id, emoji, on)
    call.then(
      (result) => {
        setMessages((list) =>
          list.map((m) =>
            m.id === id
              ? adoptSnapshot(m, result.version, result.reactions, true)
              : m
          )
        )
        settle()
      },
      (error) => {
        settle()
        ctx.notify(errText(error), "error")
      }
    )
  }
  // 交给消息行的动作要引用稳定（消息行是 memo 的），所以经一个 ref 转到最新的 toggleReaction
  const latestToggle = useRef(toggleReaction)
  useLayoutEffect(() => {
    latestToggle.current = toggleReaction
  })
  const draftKey = (id: number) => `${key}:${id}`
  const startReply = (id: number) => {
    const message = shown.current.find((m) => m.id === id)
    if (!message || message.recalled) return
    setBar(null)
    if (blocked) return ctx.notify("你已拉黑对方，请先取消拉黑。", "error")
    const sender = "from" in message ? message.from : message.sender
    setReply({
      id,
      senderPublicId: sender.publicId,
      name: sender.username,
      preview: chatReplyPreview(message.body, message.card !== null),
    })
    composer.current?.focus()
  }
  // 点撤回时先取原文，撤回成功后存入草稿
  const recall = (id: number) => {
    const message = shown.current.find((m) => m.id === id)
    if (!message || message.recalled) return
    setBar(null)
    const text = [message.body, message.card ? cardLinkPath(message.card.uuid) : ""]
      .filter(Boolean)
      .join(" ")
    const call =
      typeof room === "number"
        ? recallDirectMessage(room, id)
        : recallChannelMessage(room, id)
    call.then(
      () => {
        if (text) {
          const draft = draftKey(id)
          recalledDrafts.delete(draft)
          recalledDrafts.set(draft, text)
          const oldest = recalledDrafts.keys().next().value
          if (oldest !== undefined && recalledDrafts.size > RECALLED_DRAFT_LIMIT)
            recalledDrafts.delete(oldest)
        }
        // 不管推送到没到，都换一个新对象，让这一行带上「重新编辑」重新渲染
        setMessages((rows) =>
          rows.map((m) =>
            m.id === id ? asRecalled(m) : quoteGone(m, id, "recalled")
          )
        )
        setReply((current) => (current?.id === id ? null : current))
      },
      (error) => ctx.notify(errText(error), "error")
    )
  }
  const reedit = (id: number) => {
    const text = recalledDrafts.get(draftKey(id))
    if (text === undefined) return
    recalledDrafts.delete(draftKey(id))
    composer.current?.fill(text)
    setMessages((rows) => rows.map((m) => (m.id === id ? { ...m } : m)))
  }
  const jumpTo = (id: number) => {
    const row = list.current?.querySelector<HTMLElement>(
      `[data-message="${id}"]`
    )
    if (!row) return ctx.notify("原消息较早，未加载")
    row.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    })
    // 重新挂一次属性，连续点同一条也能再闪
    row.removeAttribute("data-flash")
    void row.offsetWidth
    row.setAttribute("data-flash", "")
    window.setTimeout(() => row.removeAttribute("data-flash"), 1600)
  }
  // 消息行是 memo 的，动作要引用稳定：经 ref 转到每次渲染最新的实现
  const latestActions = useRef({ startReply, recall, reedit, jumpTo })
  useLayoutEffect(() => {
    latestActions.current = { startReply, recall, reedit, jumpTo }
  })
  const reactions = useMemo<MessageActions>(
    () => ({
      toggle: (id, emoji) => latestToggle.current(id, emoji),
      bar: setBar,
      more: (id) => {
        setBar(null)
        setPicker(id)
      },
      reply: (id) => latestActions.current.startReply(id),
      recall: (id) => latestActions.current.recall(id),
      jump: (id) => latestActions.current.jumpTo(id),
      reedit: (id) => latestActions.current.reedit(id),
      draftOf: (id) => recalledDrafts.get(`${key}:${id}`),
    }),
    [recalledDrafts, key]
  )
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
    liveReactions.current = []
    deleted.current.clear()
    recalls.current.clear()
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
      const fresh = merge(rows, pending.current)
        .filter((m) => !deleted.current.has(m.id))
        .map((m) => {
          if (recalls.current.has(m.id)) return asRecalled(m)
          const quotedId = m.replyTo?.id
          if (quotedId === undefined) return m
          if (deleted.current.has(quotedId)) return quoteGone(m, quotedId, "deleted")
          if (recalls.current.has(quotedId)) return quoteGone(m, quotedId, "recalled")
          return m
        })
        .flatMap((m) => applyBlocks(m) ?? [])
      if (!before)
        setGap(
          !!anchor.current && !fresh.some((m) => m.id === anchor.current?.id)
        )
      // 读历史期间到的推送、手上已经更新过的表情状态，都按版本留住较新的
      const live = liveReactions.current
      setMessages((prev) => {
        const known = new Map(prev.map((m) => [m.id, m]))
        const loaded = fresh.map((m) =>
          replayReactionEvents(newerReactions(known.get(m.id), m), live, ctx.meId)
        )
        return before ? merge(loaded, prev) : loaded
      })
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
        liveReactions.current = []
        deleted.current.clear()
        recalls.current.clear()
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
    if (
      event.type === "reaction" &&
      (event.scope === "channel"
        ? event.channel === room
        : dm && event.pair.includes(room))
    ) {
      if (request.current) liveReactions.current.push(event)
      setMessages((rows) =>
        rows.map((m) => applyReactionEvent(m, event, ctx.meId))
      )
    }
    if (event.type === "message_deleted" && event.channel === room) {
      if (request.current) deleted.current.add(event.id)
      setMessages((rows) =>
        rows
          .filter((m) => m.id !== event.id)
          .map((m) => quoteGone(m, event.id, "deleted"))
      )
      setReply((current) => (current?.id === event.id ? null : current))
    }
    if (
      event.type === "recall" &&
      (event.scope === "channel"
        ? event.channel === room
        : dm && event.pair.includes(room))
    ) {
      if (request.current) recalls.current.add(event.id)
      setMessages((rows) =>
        rows.map((m) =>
          m.id === event.id
            ? m.recalled
              ? m
              : asRecalled(m)
            : quoteGone(m, event.id, "recalled")
        )
      )
      setReply((current) => (current?.id === event.id ? null : current))
    }
    if (event.type === "block" && (room === "general" || event.id === room)) {
      if (room === event.id) setBlocked(event.blocked)
      if (room === "general") {
        if (event.blocked) {
          blockedSenders.current.add(event.id)
          setMessages((rows) => rows.flatMap((m) => applyBlocks(m) ?? []))
          setReply((current) => current?.senderPublicId === event.id ? null : current)
        } else {
          blockedSenders.current.delete(event.id)
        }
      }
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
    const replyTo = reply?.id
    try {
      const extra = { cardUuid: uuid, replyTo }
      const { message } =
        typeof room === "number"
          ? await sendDirectMessage(room, text, extra)
          : await sendChannelMessage(room, text, extra)
      jump()
      append(message)
      // 发出去之后引用条清掉；期间又换了一条要回复的就留着新的
      setReply((current) => (current?.id === replyTo ? null : current))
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
            {dm ? `私聊 · #${formatPublicId(room)}` : pulls ? "系统播报 · 只读" : "公共频道"}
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
          {display.map((message, i) => (
            <MessageRow
              key={message.id}
              message={message}
              previous={display[i - 1]?.createdAt}
              ctx={ctx}
              react={reactions}
              barOpen={bar === message.id}
            />
          ))}
        </div>
        {picker !== null && (
          <FacePicker
            mode="react"
            onPick={(face) => toggleReaction(picker, face.id)}
            onClose={() => setPicker(null)}
          />
        )}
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
      {(dm || CHAT_CHANNELS[room].writable) && (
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
          stickers
          control={composer}
          quote={reply}
          onQuoteCancel={() => setReply(null)}
        />
      )}
    </>
  )
}
