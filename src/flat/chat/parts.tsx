import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useId,
  memo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { LuBan, LuFlag, LuLayers, LuLink, LuSend, LuX } from "react-icons/lu"

import {
  CHAT_MAX_LENGTH,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  REPORT_REASON_IDS,
  chatLength,
  normalizeChatBody,
  type ChatMessageView,
  type DirectMessageView,
  type ChatEvent,
  type ChatUserBrief,
  type ReportReason,
} from "@choke/shared/chat"

import { battlePower } from "@/card/data"
import { ApiError, fetchCardByUuid, toFace } from "@/desk/session/api"
import { useFlat, type Notify } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"

import {
  fetchPlayers,
  submitReport,
  type PlayerRow,
  type ReportTarget,
} from "./api"
import { CardLink, type CardLinkData } from "./CardLink"
import { CHAT_CARD_TYPE, cardLinkPath, cardErrorText, findCardLink } from "./card-link"

/** 页面把 WebSocket 事件分发给当前打开的视图；reconnect 是掉线重连成功，视图要补取漏掉的消息 */
export type BusEvent =
  | ChatEvent
  | { type: "reconnect" }
  | { type: "relation" }
  | { type: "read"; peer: number | null; lastId: number }
  | { type: "block"; id: number; blocked: boolean }

export interface ChatBus {
  subscribe: (listener: (event: BusEvent) => void) => () => void
}

export interface ChatCtx {
  meId: number | null
  meName: string
  pick: (choose:(uuid:string)=>void)=>void
  inspect: (card: CardLinkData) => void
  notify: Notify
  bus: ChatBus
  /** 现在为什么不能发言（没解锁、被禁言）；能发言是 null */
  sendLock: string | null
  openDm: (publicId: number) => void
  report: (target: ReportTarget, title: string) => void
  player: (player: ChatUserBrief) => void
  emit: (event: BusEvent) => void
  block: (player: ChatUserBrief, blocked?: boolean) => Promise<void>
}

export const errText = (error: unknown) =>
  error instanceof ApiError ? error.message : "操作失败，请稍后再试"

export function Avatar({
  name,
  osuId,
}: {
  name: string
  osuId: number | null
}) {
  const [failed, setFailed] = useState(false)
  if (osuId && !failed) {
    return (
      <img
        className="chat-avatar"
        src={`https://a.ppy.sh/${osuId}`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span className="chat-avatar chat-avatar--letter" aria-hidden>
      {Array.from(name)[0]?.toUpperCase() ?? "?"}
    </span>
  )
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
})

export function formatTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const time = clock.format(date)
  if (date.toDateString() === now.toDateString()) return time
  return `${date.getMonth() + 1}/${date.getDate()} ${time}`
}

const MENTION = /(@\[[^\]\n]{1,30}\]|@[\p{L}\p{N}_-]{1,30})/gu

/** 正文里的 @ 提及高亮；提到我的用主色 */
function Body({ text, meName }: { text: string; meName: string }) {
  const parts = text.split(MENTION)
  const me = meName.toLowerCase()
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) return part
        const name = part.startsWith("@[") ? part.slice(2, -1) : part.slice(1)
        return (
          <mark
            key={index}
            className={
              name.toLowerCase() === me
                ? "chat-mention chat-mention--me"
                : "chat-mention"
            }
          >
            {part}
          </mark>
        )
      })}
    </>
  )
}

export const MessageRow = memo(function MessageRow({
  message,
  previous,
  ctx,
}: {
  message: ChatMessageView | DirectMessageView
  previous: string | undefined
  ctx: ChatCtx
}) {
  const { id, body, card, createdAt } = message
  const date = new Date(createdAt)
  const startDay =
    !previous || date.toDateString() !== new Date(previous).toDateString()
  const dm = "from" in message
  const sender = dm ? message.from : message.sender
  const pull = !dm && message.kind === "pull"
  const mine = ctx.meId !== null && sender.publicId === ctx.meId
  const showTools = !pull && !mine && sender.publicId > 0
  return (
    <>
      {startDay && (
        <time className="chat-date" dateTime={createdAt}>
          {date.toLocaleDateString()}
        </time>
      )}
      <div
        data-message={id}
        className={mine ? "chat-msg chat-msg--mine" : "chat-msg"}
        data-kind={pull ? "pull" : undefined}
      >
        {showTools && !dm ? (
          <button
            className="chat-avatar-btn"
            aria-label={`查看 ${sender.username} 的操作`}
            onClick={() => ctx.player(sender)}
          >
            <Avatar name={sender.username} osuId={sender.osuId} />
          </button>
        ) : (
          <Avatar name={sender.username} osuId={sender.osuId} />
        )}
        <div className="chat-msg__main">
          <div className="chat-msg__head">
            {!showTools || dm ? (
              <span className="chat-msg__name">{sender.username}</span>
            ) : (
              <button
                type="button"
                className="chat-msg__name"
                title="发起私聊"
                onClick={() => ctx.openDm(sender.publicId)}
              >
                {sender.username}
              </button>
            )}
            <time className="chat-msg__time" dateTime={createdAt}>
              {clock.format(date)}
            </time>
          </div>
          {pull && card ? (
            <p className="chat-msg__body">
              抽到了
              <CardLink card={card} onInspect={ctx.inspect} />
            </p>
          ) : (
            <>
              {body && (
                <p className="chat-msg__body">
                  <Body text={body} meName={ctx.meName} />
                </p>
              )}
              {card && <CardLink card={card} onInspect={ctx.inspect} />}
            </>
          )}
        </div>
        {showTools && (
          <div className="chat-msg__tools">
            <button
              type="button"
              className="chat-tool"
              title="举报这条消息"
              aria-label="举报这条消息"
              onClick={() =>
                ctx.report(
                  { kind: dm ? "dm" : "channel", messageId: id },
                  `举报 ${sender.username} 的消息`
                )
              }
            >
              <LuFlag aria-hidden />
            </button>
            {!dm && (
              <button
                type="button"
                className="chat-tool chat-quick-block"
                title="拉黑"
                aria-label="拉黑发言的人"
                onClick={() => void ctx.block(sender)}
              >
                <LuBan aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
})

/** 只查当前光标前的提及，避开邮箱、链接及已经完成的提及。 */
function useMentionPlayers(query: string | null) {
  const [result, setResult] = useState<{
    query: string
    rows: PlayerRow[]
    failed?: boolean
  } | null>(null)
  useEffect(() => {
    if (query === null) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(
      async () => {
        try {
          const [recent, friends] = await Promise.all([
            fetchPlayers("all", query, 1, signal, "recent"),
            query ? undefined : fetchPlayers("friends", "", 1, signal),
          ])
          if (signal.aborted) return
          const players = new Map<number, PlayerRow>()
          for (const row of [...(friends?.players ?? []), ...recent.players]) {
            if (!row.isSelf && !row.blocked && !row.username.includes("]"))
              players.set(row.publicId, row)
          }
          setResult({
            query,
            rows: [...players.values()].sort(
              (a, b) =>
                Number(b.username.toLowerCase() === query.toLowerCase()) -
                Number(a.username.toLowerCase() === query.toLowerCase())
            ),
          })
        } catch {
          if (!signal.aborted) setResult({ query, rows: [], failed: true })
        }
      },
      query ? 180 : 0
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])
  return result?.query === query ? result : null
}

export function Composer({
  room,
  placeholder,
  lock,
  onSend,
  pick,
}: {
  pick: ChatCtx["pick"]
  room: string
  placeholder: string
  /** 不能发言的原因；有值时输入框禁用并显示在上面 */
  lock: string | null
  /** 出错要自己提示并 throw，输入框里的字才会保留；cardUuid 是识别出来的卡片分享 */
  onSend: (body: string, cardUuid?: string) => Promise<void>
}) {
  const { chatMemory, progress, notify } = useFlat()
  const { drafts, sending } = chatMemory
  const [text, setText] = useState(() => drafts.get(room)?.text ?? "")
  const [busy, setBusy] = useState(sending.has(room))
  const [check, setCheck] = useState<{
    uuid: string
    error?: string
    card: CardLinkData | null
  } | null>(null)
  const [revision, retry] = useState(0)
  const [previewOpen, setPreviewOpen] = useState(false)
  // 仅在玩家明确选择仅发链接时保留原文。
  const [dismissed, setDismissed] = useState(
    () => drafts.get(room)?.dismissed ?? null
  )
  const composing = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  const restore = useRef<number | null>(null)
  const listId = useId()
  const query =
    room === "general" && !lock && caret !== null
      ? (text
          .slice(0, caret)
          .match(
            /(?:^|[\s，。！？、：；（(])@([^\s@[\]，。！？、：；]{0,30})$/u
          )?.[1] ?? null)
      : null
  const matches = useMentionPlayers(query)
  const rows = matches?.rows ?? []
  const activeRow = rows[index] ?? rows[0]
  const activeId = activeRow && listId + "-" + activeRow.publicId

  function edit(value: string) {
    setText(value)
    const keepLink =
      dismissed && findCardLink(value)?.uuid === dismissed ? dismissed : null
    setDismissed(keepLink)
    if (value) drafts.set(room, { text: value, dismissed: keepLink })
    else {
      drafts.delete(room)
      setDismissed(null)
    }
  }
  function trackCaret(el: HTMLInputElement) {
    if (room !== "general") return
    setCaret(
      !composing.current && el.selectionStart === el.selectionEnd
        ? el.selectionStart
        : null
    )
    if (el.selectionStart !== caret || el.value !== text) setIndex(0)
  }
  function choose(name: string) {
    if (caret === null || query === null) return
    const token = /^[\p{L}\p{N}_-]+$/u.test(name)
      ? "@" + name
      : "@[" + name + "]"
    const before = text.slice(0, caret - query.length - 1) + token + " "
    restore.current = before.length
    edit(before + text.slice(caret).replace(/^ /, ""))
    setCaret(null)
  }
  useLayoutEffect(() => {
    if (restore.current !== null) {
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(restore.current, restore.current)
      restore.current = null
    }
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" })
  }, [activeId, text])
  // 切出再切回时，之前的发送可能还没完成，只清掉匹配的那份草稿。
  useEffect(() => {
    const settle = () => {
      setBusy(false)
      if (!drafts.has(room)) {
        setText("")
        setDismissed(null)
      }
    }
    chatMemory.settled.addEventListener(room, settle)
    return () => chatMemory.settled.removeEventListener(room, settle)
  }, [chatMemory, room, drafts])

  // 文字里出现本站的卡片链接，就去问服务端这张卡是不是真的存在
  const found = findCardLink(text)
  const uuid = found && dismissed !== found.uuid ? found.uuid : null
  useEffect(() => {
    if (!uuid) return
    const controller = new AbortController()
    fetchCardByUuid(uuid, controller.signal).then(
      ({ card }) =>
        setCheck({
          uuid,
          card: {
            uuid,
            cardId: card.id,
            art: card.art,
            constellation: card.constellation,
            foil: card.foil ?? false,
            serial: card.serial,
            bp: battlePower(toFace(card)),
            name: card.name,
            rarity: card.rarity,
            job: card.job,
            level: card.level,
          },
        }),
      (error) => {
        if (!controller.signal.aborted)
          setCheck({ uuid, card: null, error: cardErrorText(error) })
      }
    )
    return () => controller.abort()
  }, [uuid, revision])

  const active = found !== null && dismissed !== found.uuid
  const verdict =
    !found || !active
      ? null
      : check?.uuid === found.uuid
        ? check.card
          ? "ok"
          : "bad"
        : "checking"
  const shared = verdict === "ok" ? (check?.card ?? null) : null
  const outgoing = normalizeChatBody(shared && found ? found.rest : text)
  const length = chatLength(outgoing)
  const tooLong = length > CHAT_MAX_LENGTH
  const canSend =
    !lock &&
    !busy &&
    !tooLong &&
    verdict !== "checking" &&
    verdict !== "bad" &&
    (outgoing !== "" || shared !== null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSend || composing.current || sending.has(room)) return
    input.current?.focus({ preventScroll: true })
    sending.add(room)
    const sent = drafts.get(room)
    setBusy(true)
    try {
      await onSend(outgoing, shared?.uuid)
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        input.current?.form
          ?.querySelector("[type=submit]")
          ?.animate([{ transform: "scale(.92)" }, { transform: "scale(1)" }], {
            duration: 160,
          })
      if (drafts.get(room) === sent) drafts.delete(room)
    } catch {
      // 提示已经由 onSend 给过
    } finally {
      sending.delete(room)
      chatMemory.settled.dispatchEvent(new Event(room))
    }
  }

  const dropReason = () =>
    lock ||
    (busy
      ? "消息发送中"
      : composing.current
        ? "请先完成输入"
        : found
          ? "每条消息只能分享一张卡，请先移除已有链接"
          : "")
  function addCard(uuid:string) {
    const reason = dropReason()
    if (reason) return notify(reason)
    edit(text + (text ? " " : "") + cardLinkPath(uuid))
    setCaret(null)
    input.current?.focus({ preventScroll: true })
  }
  const handleDrag = useEffectEvent((event: DragEvent, panel: HTMLElement) => {
    const data = event.dataTransfer
    if (!data?.types.includes(CHAT_CARD_TYPE)) return
    event.preventDefault()
    const reason = dropReason()
    if (event.type === "dragover") {
      data.dropEffect = "copy"
      const hint = reason || "松开添加到草稿"
      if (panel.dataset.drop !== hint) panel.dataset.drop = hint
      return
    }
    delete panel.dataset.drop
    const path = data.getData(CHAT_CARD_TYPE)
    const card = findCardLink(path)
    if (!card || path !== "/cards/" + card.uuid) return
    addCard(card.uuid)
  })
  useEffect(() => {
    const panel = input.current?.closest<HTMLElement>(".chat-panel")
    if (!panel) return
    const controller = new AbortController()
    const { signal } = controller
    const clear = () => {
      delete panel.dataset.drop
    }
    panel.addEventListener("dragover", (e) => handleDrag(e, panel), { signal })
    panel.addEventListener("drop", (e) => handleDrag(e, panel), { signal })
    panel.addEventListener(
      "dragleave",
      (e) => {
        if (!(
          e.relatedTarget instanceof Node && panel.contains(e.relatedTarget)
        ))
          clear()
      },
      { signal }
    )
    window.addEventListener("dragend", clear, { signal })
    return () => {
      controller.abort()
      clear()
    }
  }, [])
  function removeCard() {
    edit(found?.rest ?? "")
    setPreviewOpen(false)
    setCheck(null)
    input.current?.focus({ preventScroll: true })
  }
  return (
    <div className="chat-composer-wrap">
      {lock && (
        <p className="chat-notice">
          {lock}{" "}
          {!progress.linkedAccount && (
            <a href="/home?panel=account">去绑定 osu!</a>
          )}
        </p>
      )}
      {active && found && (
        <div className="chat-share" data-open={previewOpen || undefined}>
          {shared ? (
            <>
              <span className="chat-share__hint">将作为卡片分享发送</span>
              <button
                className="chat-share__summary"
                type="button"
                aria-expanded={previewOpen}
                onClick={() => setPreviewOpen((v) => !v)}
              >
                {shared.art && (
                  <img src={shared.art} alt="" referrerPolicy="no-referrer" />
                )}
                {shared.name} · {previewOpen ? "收起" : "展开"}
              </button>
              <CardLink card={shared} plain />
            </>
          ) : (
            <span className="chat-check" role="status">
              {verdict === "bad" ? check?.error : "正在验证卡牌…"}
              {verdict === "bad" && (
                <button
                  className="chat-link"
                  onClick={() => {
                    setCheck(null)
                    retry((n) => n + 1)
                  }}
                >
                  重试
                </button>
              )}
            </span>
          )}
          <button
            type="button"
            className="chat-tool"
            title="仅发链接"
            aria-label="仅发链接"
            onClick={() => {
              setDismissed(found.uuid)
              drafts.set(room, { text, dismissed: found.uuid })
              input.current?.focus({ preventScroll: true })
            }}
          >
            <LuLink />
          </button>
          <button
            type="button"
            className="chat-tool"
            title="移除分享卡"
            aria-label="移除分享卡"
            onClick={removeCard}
          >
            <LuX />
          </button>
        </div>
      )}
      <form className="chat-composer" onSubmit={submit}>
        <button type="button" className="chat-tool chat-pick" disabled={!!lock || busy || !!found} title="从卡册分享" aria-label="从卡册分享" onClick={()=>pick(addCard)}><LuLayers /></button>
        {query !== null && (
          <div
            className="chat-candidates"
            onMouseDown={(event) => event.preventDefault()}
          >
            <div
              className="chat-candidates__list"
              id={listId}
              role="listbox"
              aria-label="提及玩家"
            >
              {rows.map((row) => (
                <div
                  key={row.publicId}
                  id={listId + "-" + row.publicId}
                  role="option"
                  aria-selected={row === activeRow}
                  onClick={() => choose(row.username)}
                >
                  <Avatar name={row.username} osuId={row.osuId} />
                  <span title={row.username}>{row.username}</span>
                  <small>
                    {row.relation.friend && "好友 · "}#{row.publicId}
                  </small>
                </div>
              ))}
              {!rows.length && (
                <p>
                  {!matches
                    ? "正在查找玩家…"
                    : matches.failed
                      ? "暂时无法查找玩家"
                      : "没有找到匹配的玩家"}
                </p>
              )}
            </div>
          </div>
        )}
        <input
          ref={input}
          role={room === "general" ? "combobox" : undefined}
          aria-autocomplete={room === "general" ? "list" : undefined}
          aria-expanded={room === "general" ? query !== null : undefined}
          aria-controls={query !== null ? listId : undefined}
          aria-activedescendant={activeId}
          onClick={(event) => trackCaret(event.currentTarget)}
          onKeyUp={(event) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              trackCaret(event.currentTarget)
          }}
          onBlur={() => setCaret(null)}
          onCompositionStart={() => {
            composing.current = true
            setCaret(null)
          }}
          onCompositionEnd={(event) => {
            composing.current = false
            trackCaret(event.currentTarget)
          }}
          className="chat-input"
          value={text}
          placeholder={placeholder}
          disabled={!!lock}
          enterKeyHint="send"
          autoComplete="off"
          aria-label={placeholder}
          onKeyDown={(event) => {
            if (
              composing.current ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            ) {
              if (event.key === "Enter") event.stopPropagation()
              return
            }
            if (query === null) return
            const key = event.key
            if (key === "Escape") setCaret(null)
            else if (activeRow && (key === "ArrowUp" || key === "ArrowDown"))
              setIndex(
                (index + (key === "ArrowUp" ? -1 : 1) + rows.length) %
                  rows.length
              )
            else if (
              activeRow &&
              (key === "Enter" || (key === "Tab" && !event.shiftKey))
            )
              choose(activeRow.username)
            else if (key !== "Enter" || matches) return
            event.preventDefault()
            event.stopPropagation()
          }}
          onChange={(event) => {
            edit(event.currentTarget.value)
            trackCaret(event.currentTarget)
          }}
        />
        {length > CHAT_MAX_LENGTH - 100 && (
          <span
            className={tooLong ? "chat-count chat-count--over" : "chat-count"}
          >
            {length}/{CHAT_MAX_LENGTH}
          </span>
        )}
        <button
          type="submit"
          className="arc-btn arc-btn--primary"
          disabled={!canSend}
        >
          <LuSend aria-hidden />
          发送
        </button>
      </form>
    </div>
  )
}

export function ReportDialog({
  target,
  title,
  notify,
  onClose,
}: {
  target: ReportTarget
  title: string
  notify: Notify
  onClose: () => void
}) {
  const [reason, setReason] = useState<ReportReason>("abuse")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const needNote = reason === "other"

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || (needNote && !note.trim())) return
    setBusy(true)
    try {
      await submitReport(target, reason, normalizeChatBody(note))
      notify("已提交举报，管理员处理后会通过邮件告诉你结果", "success")
      onClose()
    } catch (error) {
      notify(errText(error), "error")
      setBusy(false)
    }
  }

  return (
    <FlatDialog title={title} onClose={onClose} busy={busy}>
      <form className="chat-report" onSubmit={submit}>
        <fieldset className="chat-report__reasons">
          <legend className="arc-sr-only">举报理由</legend>
          {REPORT_REASON_IDS.map((id) => (
            <label key={id} className="chat-report__reason">
              <input
                type="radio"
                name="reason"
                checked={reason === id}
                onChange={() => setReason(id)}
              />
              <span>{REPORT_REASONS[id]}</span>
            </label>
          ))}
        </fieldset>
        <label className="chat-report__note">
          <span>{needNote ? "说明（必填）" : "补充说明（选填）"}</span>
          <textarea
            className="chat-input chat-input--area"
            value={note}
            maxLength={REPORT_NOTE_MAX}
            rows={3}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <p className="chat-notice">
          恶意举报会被限制。管理员只能看到被举报消息和它前后的几条对话。
        </p>
        <div className="chat-report__actions">
          <button
            type="button"
            className="arc-btn arc-btn--ghost"
            disabled={busy}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="submit"
            className="arc-btn arc-btn--primary"
            disabled={busy || (needNote && !note.trim())}
          >
            提交举报
          </button>
        </div>
      </form>
    </FlatDialog>
  )
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="chat-empty">{children}</p>
}
