import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type UIEvent,
} from "react"
import { LuBan, LuFlag, LuSend, LuX } from "react-icons/lu"

import {
  CHAT_MAX_LENGTH,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  REPORT_REASON_IDS,
  chatLength,
  normalizeChatBody,
  type ChatCardSnapshot,
  type ChatEvent,
  type ChatUserBrief,
  type ReportReason,
} from "@choke/shared/chat"

import { ApiError, fetchCardByUuid } from "@/desk/session/api"
import type { Notify } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"

import { submitReport, type ReportTarget } from "./api"
import { CardLink, type CardLinkData } from "./CardLink"
import { findCardLink } from "./card-link"

/** 页面把 WebSocket 事件分发给当前打开的视图；reconnect 是掉线重连成功，视图要补取漏掉的消息 */
export type BusEvent = ChatEvent | { type: "reconnect" }

export interface ChatBus {
  subscribe: (listener: (event: BusEvent) => void) => () => void
}

export interface ChatCtx {
  meId: number | null
  meName: string
  notify: Notify
  bus: ChatBus
  /** 现在为什么不能发言（没解锁、被禁言）；能发言是 null */
  sendLock: string | null
  openDm: (publicId: number) => void
  report: (target: ReportTarget, title: string) => void
  /** 拉黑（会先确认）；真的拉黑了返回 true */
  block: (player: { publicId: number; username: string }) => Promise<boolean>
}

export const errText = (error: unknown) =>
  error instanceof ApiError ? error.message : "操作失败，请稍后再试"

export function Avatar({ name, osuId }: { name: string; osuId: number | null }) {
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

export function formatTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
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
            className={name.toLowerCase() === me ? "chat-mention chat-mention--me" : "chat-mention"}
          >
            {part}
          </mark>
        )
      })}
    </>
  )
}

export function MessageRow({
  sender,
  body,
  card,
  createdAt,
  ctx,
  pull = false,
  onReport,
  onBlock,
  onOpenDm,
}: {
  sender: ChatUserBrief
  body: string
  card: ChatCardSnapshot | null
  createdAt: string
  ctx: ChatCtx
  /** 系统播报的抽卡：没有举报和拉黑 */
  pull?: boolean
  onReport?: () => void
  onBlock?: () => void
  onOpenDm?: () => void
}) {
  const mine = ctx.meId !== null && sender.publicId === ctx.meId
  const showTools = !pull && !mine
  return (
    <div className={mine ? "chat-msg chat-msg--mine" : "chat-msg"} data-kind={pull ? "pull" : undefined}>
      <Avatar name={sender.username} osuId={sender.osuId} />
      <div className="chat-msg__main">
        <div className="chat-msg__head">
          {mine || !onOpenDm ? (
            <span className="chat-msg__name">{sender.username}</span>
          ) : (
            <button type="button" className="chat-msg__name" title="发起私聊" onClick={onOpenDm}>
              {sender.username}
            </button>
          )}
          <time className="chat-msg__time" dateTime={createdAt}>
            {formatTime(createdAt)}
          </time>
        </div>
        {pull && card ? (
          <p className="chat-msg__body">
            抽到了 <CardLink card={card} />
          </p>
        ) : (
          <>
            {body && (
              <p className="chat-msg__body">
                <Body text={body} meName={ctx.meName} />
              </p>
            )}
            {card && <CardLink card={card} />}
          </>
        )}
      </div>
      {showTools && (
        <div className="chat-msg__tools">
          {onReport && (
            <button type="button" className="chat-tool" title="举报这条消息" aria-label="举报这条消息" onClick={onReport}>
              <LuFlag aria-hidden />
            </button>
          )}
          {onBlock && (
            <button type="button" className="chat-tool" title="拉黑发言的人" aria-label="拉黑发言的人" onClick={onBlock}>
              <LuBan aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** 消息列表的滚动：在底部时来了新消息就跟着滚；往上翻看历史时不打断。外面按频道 / 对方 key 过，切换时整个重新挂载 */
export function useMessageScroll(lastId: number | undefined) {
  const ref = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(true)
  useLayoutEffect(() => {
    const box = ref.current
    if (box && stuck) box.scrollTop = box.scrollHeight
  }, [stuck, lastId])
  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget
    setStuck(box.scrollHeight - box.scrollTop - box.clientHeight < 80)
  }
  return [ref, onScroll, () => setStuck(true)] as const
}

export function Composer({
  placeholder,
  lock,
  onSend,
}: {
  placeholder: string
  /** 不能发言的原因；有值时输入框禁用并显示在上面 */
  lock: string | null
  /** 出错要自己提示并 throw，输入框里的字才会保留；cardUuid 是识别出来的卡片分享 */
  onSend: (body: string, cardUuid?: string) => Promise<void>
}) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<{ uuid: string; card: CardLinkData | null } | null>(null)
  // 玩家点了预览上的 ×：这条链接就当普通文字发
  const [dismissed, setDismissed] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // 文字里出现本站的卡片链接，就去问服务端这张卡是不是真的存在
  const found = findCardLink(text)
  const uuid = found?.uuid ?? null
  useEffect(() => {
    if (!uuid) return
    const controller = new AbortController()
    fetchCardByUuid(uuid, controller.signal).then(
      ({ card }) =>
        setCheck({ uuid, card: { uuid, name: card.name, rarity: card.rarity, job: card.job, level: card.level } }),
      () => {
        if (!controller.signal.aborted) setCheck({ uuid, card: null })
      },
    )
    return () => controller.abort()
  }, [uuid])

  const active = found !== null && dismissed !== found.uuid
  const verdict = !found || !active ? null : check?.uuid === found.uuid ? (check.card ? "ok" : "bad") : "checking"
  const shared = verdict === "ok" ? (check?.card ?? null) : null
  const outgoing = normalizeChatBody(shared && found ? found.rest : text)
  const length = chatLength(outgoing)
  const tooLong = length > CHAT_MAX_LENGTH
  const canSend = !lock && !busy && !tooLong && verdict !== "checking" && (outgoing !== "" || shared !== null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSend) return
    setBusy(true)
    try {
      await onSend(outgoing, shared?.uuid)
      setText("")
      setDismissed(null)
    } catch {
      // 提示已经由 onSend 给过
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  return (
    <div className="chat-composer-wrap">
      {lock && <p className="chat-notice">{lock}</p>}
      {shared && (
        <div className="chat-share">
          <span className="chat-share__hint">将作为卡片分享发送</span>
          <CardLink card={shared} plain />
          <button
            type="button"
            className="chat-tool"
            title="不作为卡片发送，保留成文字"
            aria-label="不作为卡片发送，保留成文字"
            onClick={() => found && setDismissed(found.uuid)}
          >
            <LuX aria-hidden />
          </button>
        </div>
      )}
      {verdict === "checking" && <p className="chat-notice chat-notice--quiet">正在核对卡片链接…</p>}
      {verdict === "bad" && <p className="chat-notice">这个链接对应的卡不存在，会按普通文字发送。</p>}
      <form className="chat-composer" onSubmit={submit}>
        <input
          ref={inputRef}
          className="chat-input"
          value={text}
          placeholder={placeholder}
          disabled={!!lock}
          enterKeyHint="send"
          autoComplete="off"
          aria-label={placeholder}
          onChange={(event) => setText(event.target.value)}
        />
        {length > CHAT_MAX_LENGTH - 100 && (
          <span className={tooLong ? "chat-count chat-count--over" : "chat-count"}>
            {length}/{CHAT_MAX_LENGTH}
          </span>
        )}
        <button type="submit" className="arc-btn arc-btn--primary" disabled={!canSend}>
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
              <input type="radio" name="reason" checked={reason === id} onChange={() => setReason(id)} />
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
        <p className="chat-notice">恶意举报会被限制。管理员只能看到被举报消息和它前后的几条对话。</p>
        <div className="chat-report__actions">
          <button type="button" className="arc-btn arc-btn--ghost" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" className="arc-btn arc-btn--primary" disabled={busy || (needNote && !note.trim())}>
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
