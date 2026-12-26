import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useId,
  memo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import {
  LuBan,
  LuFlag,
  LuLayers,
  LuLink,
  LuPlus,
  LuReply,
  LuSend,
  LuSmile,
  LuSmilePlus,
  LuUndo2,
  LuX,
} from "react-icons/lu"

import {
  CHAT_MAX_LENGTH,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  REPORT_REASON_IDS,
  canRecallAt,
  chatLength,
  hasVisibleText,
  normalizeChatBody,
  type ChatMessageView,
  type ChatReaction,
  type ChatReplyRef,
  type DirectMessageView,
  type ChatEvent,
  type ChatUserBrief,
  type ReportReason,
} from "@choke/shared/chat"
import {
  faceById,
  inlineToken,
  parseFaceTokens,
  reactionKeyOf,
  stickerOf,
  stickerToken,
  type ChatFace,
} from "@choke/shared/chat-faces"

import { battlePower } from "@/card/data"
import { ApiError, fetchCardByUuid, toFace } from "@/desk/session/api"
import { useFlat, type Notify } from "@/flat/context"
import { formatPublicId } from "@/lib/publicId"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"

import {
  fetchPlayers,
  submitReport,
  type PlayerRow,
  type ReportTarget,
} from "./api"
import { CardLink, type CardLinkData } from "./CardLink"
import {
  CHAT_CARD_TYPE,
  cardLinkPath,
  cardErrorText,
  findCardLink,
} from "./card-link"
import { FacePicker } from "./FacePicker"
import { FaceImage } from "./FaceImage"
import {
  faceAnimUrl,
  faceSrc,
  pushRecentFacesIn,
  readQuickReactions,
} from "./faces"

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
  pick: (choose: (uuid: string) => void) => void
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

/**
 * 正文里的一个表情（小黄脸、Emoji 或 osu!），按字号缩放；会动的滚进视口才播放。
 * osu! 的图长宽比不一，固定高度、宽度跟着图走（见 chat.css 的 .chat-face--osu）
 */
function FaceImg({ face }: { face: ChatFace }) {
  return (
    <FaceImage
      src={faceSrc(face.id)}
      className={face.kind === "osu" ? "chat-face chat-face--osu" : "chat-face"}
      alt={face.name}
      title={face.name}
      loading="lazy"
    />
  )
}

/** 一段普通文字里的 `[qq:编号]` 和表里有的 Emoji 换成 QQ 表情，其余原样 */
function Faces({ text }: { text: string }) {
  return (
    <>
      {parseFaceTokens(text).map((part, index) =>
        typeof part === "string" ? (
          part
        ) : (
          <FaceImg key={index} face={part.face} />
        )
      )}
    </>
  )
}

/** 正文：@ 提及高亮（提到我的用主色，认得出是谁的可以点开名片），再把表情换成图 */
function Body({
  text,
  meName,
  mentions,
  onPlayer,
}: {
  text: string
  meName: string
  mentions?: ChatMessageView["mentions"]
  onPlayer?: (player: ChatUserBrief) => void
}) {
  const parts = text.split(MENTION)
  const me = meName.toLowerCase()
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) return <Faces key={index} text={part} />
        const name = part.startsWith("@[") ? part.slice(2, -1) : part.slice(1)
        const className =
          name.toLowerCase() === me
            ? "chat-mention chat-mention--me"
            : "chat-mention"
        const who = mentions?.find(
          (m) => m.username.toLowerCase() === name.toLowerCase()
        )
        if (!who || !onPlayer)
          return (
            <mark key={index} className={className}>
              {part}
            </mark>
          )
        return (
          <button
            key={index}
            type="button"
            className={className}
            title={`查看 ${who.username} 的名片`}
            onClick={() =>
              onPlayer({
                publicId: who.publicId,
                username: who.username,
                osuId: null,
              })
            }
          >
            {part}
          </button>
        )
      })}
    </>
  )
}

/** 消息上的动作（贴表情、回复、撤回、跳到原消息），由会话视图提供（每个会话一份，引用稳定） */
export interface MessageActions {
  /** 贴上或撤掉（已经贴过就撤） */
  toggle: (id: number, emoji: string) => void
  /** 打开某条消息的快捷条；null 关掉 */
  bar: (id: number | null) => void
  /** 打开完整的表情面板 */
  more: (id: number) => void
  /** 引用回复这条：输入框上方出现引用条 */
  reply: (id: number) => void
  /** 撤回自己的这条 */
  recall: (id: number) => void
  /** 滚到被引用的原消息并短暂高亮；不在已加载的历史里就提示 */
  jump: (id: number) => void
  /** 本次会话里自己撤回时留在内存里的原文，没有（刷新过、在别处撤回的）是 undefined */
  draftOf: (id: number) => string | undefined
  /** 把撤回的原文放回输入框 */
  reedit: (id: number) => void
}

const LONG_PRESS_MS = 450

/** 触屏长按消息：打开贴表情快捷条。按在按钮、链接上不算，手指挪动超过 10px 取消 */
function useLongPress(onLong: (() => void) | undefined) {
  const pending = useRef<{ timer: number; x: number; y: number } | null>(null)
  const fired = useRef(false)
  const cancel = () => {
    if (!pending.current) return
    window.clearTimeout(pending.current.timer)
    pending.current = null
  }
  // 还没按够时消息行就被移除（切会话、消息被删、列表回收），计时器要跟着清掉，不然会给已经不在的行开快捷条
  useEffect(() => {
    const timer = pending
    return () => {
      if (timer.current) window.clearTimeout(timer.current.timer)
      timer.current = null
    }
  }, [])
  if (!onLong) return {}
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      cancel()
      fired.current = false
      if (
        event.pointerType !== "touch" ||
        (event.target as Element).closest("button, a, input")
      )
        return
      pending.current = {
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          pending.current = null
          fired.current = true
          onLong()
        }, LONG_PRESS_MS),
      }
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const start = pending.current
      if (
        start &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10
      )
        cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    // 长按已经打开快捷条时，不再弹系统菜单
    onContextMenu: (event: ReactMouseEvent) => {
      if (fired.current) event.preventDefault()
      fired.current = false
    },
  }
}

/** 消息下面的表情：图 + 人数，自己贴过的高亮，点一下贴上或撤掉 */
function ReactionChips({
  id,
  reactions,
  react,
}: {
  id: number
  reactions: ChatReaction[]
  react: MessageActions
}) {
  return (
    <div className="chat-reacts">
      {reactions.map((reaction) => {
        const name = faceById(reaction.emoji)?.name ?? reaction.emoji
        return (
          <button
            key={reaction.emoji}
            type="button"
            className="chat-react"
            aria-pressed={reaction.mine}
            aria-label={`${name}，${reaction.count} 人${reaction.mine ? "，包括你" : ""}`}
            title={reaction.mine ? `${name}（点击撤销）` : name}
            onClick={() => react.toggle(id, reaction.emoji)}
          >
            <FaceImage src={faceSrc(reaction.emoji)} alt="" loading="lazy" />
            <span>{reaction.count}</span>
          </button>
        )
      })}
      <button
        type="button"
        className="chat-react chat-react--add"
        data-face-trigger
        aria-label="再贴一个表情"
        title="贴表情"
        onClick={() => react.bar(id)}
      >
        <LuSmilePlus aria-hidden />
      </button>
    </div>
  )
}

/**
 * 悬停或长按消息后弹出的快捷条：最近用过的 6 个表情（不够用默认的补齐）加「更多」。
 * 打开时读一次就固定，点了也不重排，免得点到的位置从指针下跑掉；新的顺序下次打开才生效
 */
function QuickReactions({
  id,
  reactions,
  react,
  canReply,
  canRecall,
}: {
  id: number
  reactions: ChatReaction[]
  react: MessageActions
  /** 触屏长按出来的就是这条，回复、撤回也放在这里（有鼠标时它们在悬停工具栏里，这里藏起来） */
  canReply: boolean
  canRecall: boolean
}) {
  const { user } = useFlat()
  const [faces] = useState(() => readQuickReactions(user.id))
  const box = useRef<HTMLDivElement>(null)
  const close = useEffectEvent(() => react.bar(null))
  useEffect(() => {
    const el = box.current
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    el?.querySelector("button")?.focus({ preventScroll: true })
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (el?.contains(target) || target?.closest?.("[data-face-trigger]"))
        return
      close()
    }
    document.addEventListener("pointerdown", away)
    return () => {
      document.removeEventListener("pointerdown", away)
      if (el?.contains(document.activeElement))
        opener?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div
      ref={box}
      className="chat-quick"
      role="toolbar"
      aria-label="贴表情"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        react.bar(null)
      }}
    >
      {faces.map((emoji) => {
        const name = faceById(emoji)?.name ?? emoji
        return (
          <button
            key={emoji}
            type="button"
            className="chat-quick__face"
            aria-pressed={reactions.some((r) => r.emoji === emoji && r.mine)}
            aria-label={name}
            title={name}
            onClick={() => react.toggle(id, emoji)}
          >
            <FaceImage src={faceSrc(emoji)} alt="" />
          </button>
        )
      })}
      <button
        type="button"
        className="chat-quick__more"
        aria-label="更多表情"
        title="更多表情"
        onClick={() => react.more(id)}
      >
        <LuPlus aria-hidden />
      </button>
      {canReply && (
        <button
          type="button"
          className="chat-quick__act"
          onClick={() => react.reply(id)}
        >
          <LuReply aria-hidden />
          回复
        </button>
      )}
      {canRecall && (
        <button
          type="button"
          className="chat-quick__act"
          onClick={() => react.recall(id)}
        >
          <LuUndo2 aria-hidden />
          撤回
        </button>
      )}
    </div>
  )
}

const QUOTE_STATUS_TEXT = {
  recalled: "原消息已撤回",
  deleted: "原消息已删除",
  hidden: "原消息不可见",
}

/** 消息里的引用块显示原发言人和摘要，或原消息的状态 */
function Quote({
  quote,
  onJump,
}: {
  quote: ChatReplyRef
  onJump: ((id: number) => void) | undefined
}) {
  const gone = quote.state === "ok" ? null : QUOTE_STATUS_TEXT[quote.state]
  const jump = quote.state === "hidden" ? undefined : onJump
  const label = gone ?? `回复 ${quote.sender.username}：${quote.preview}`
  return (
    <button
      type="button"
      className="chat-quote"
      data-gone={gone ? "" : undefined}
      disabled={!jump}
      aria-label={jump ? `${label}，${gone ? "查看位置" : "查看原消息"}` : label}
      onClick={() => jump?.(quote.id)}
    >
      <LuReply aria-hidden />
      {gone ? (
        <span className="chat-quote__text">{gone}</span>
      ) : (
        <>
          <b className="chat-quote__who">{quote.sender.username}</b>
          <span className="chat-quote__text">{quote.preview}</span>
        </>
      )}
    </button>
  )
}

export const MessageRow = memo(function MessageRow({
  message,
  previous,
  ctx,
  react,
  barOpen = false,
}: {
  message: ChatMessageView | DirectMessageView
  previous: string | undefined
  ctx: ChatCtx
  react?: MessageActions
  /** 这条消息的贴表情快捷条开着 */
  barOpen?: boolean
}) {
  const { id, body, card, createdAt, reactions, replyTo } = message
  const date = new Date(createdAt)
  const startDay =
    !previous || date.toDateString() !== new Date(previous).toDateString()
  const dm = "from" in message
  const sender = dm ? message.from : message.sender
  const pull = !dm && message.kind === "pull"
  const mine = ctx.meId !== null && sender.publicId === ctx.meId
  const showTools = !pull && !mine && sender.publicId > 0
  // 点头像看名片：别人的消息都可以（频道、私聊、抽卡播报）；点名字仍然是发起私聊
  const canProfile = !mine && sender.publicId > 0
  const sticker = card ? null : stickerOf(body)
  const recalled = message.recalled
  const press = useLongPress(
    react && !recalled ? () => react.bar(id) : undefined
  )
  const canReply = !!react && !pull && !ctx.sendLock
  // 撤回时限按渲染时算；行是 memo 的，指针移进来时重新判断一次，过了时限按钮就消失
  const canRecall = !!react && mine && !pull && canRecallAt(createdAt)
  const [, recheck] = useState(0)
  const dateLine = startDay && (
    <time className="chat-date" dateTime={createdAt}>
      {date.toLocaleDateString()}
    </time>
  )
  if (recalled) {
    const draft = mine ? react?.draftOf(id) : undefined
    return (
      <>
        {dateLine}
        <p data-message={id} className="chat-recalled">
          {mine ? (
            "你撤回了一条消息"
          ) : (
            <>
              <span className="chat-recalled__who">{sender.username}</span>{" "}
              撤回了一条消息
            </>
          )}
          {draft !== undefined && (
            <button
              type="button"
              className="chat-link"
              onClick={() => react?.reedit(id)}
            >
              重新编辑
            </button>
          )}
        </p>
      </>
    )
  }
  // 撤回的已在上面返回（body 是空串），这里只处理正常消息。
  // 认不出的贴表情不显示，和服务端 reactionKeyOf 规范化一致
  const shownReactions = reactions.filter((r) => reactionKeyOf(r.emoji) !== null)
  return (
    <>
      {dateLine}
      <div
        data-message={id}
        className={mine ? "chat-msg chat-msg--mine" : "chat-msg"}
        data-kind={pull ? "pull" : undefined}
        data-bar={barOpen || undefined}
        onPointerEnter={canRecall ? () => recheck((n) => n + 1) : undefined}
        {...press}
      >
        {canProfile ? (
          <button
            className="chat-avatar-btn"
            aria-label={`查看 ${sender.username} 的名片`}
            onClick={() => ctx.player(sender)}
          >
            <Avatar name={sender.username} osuId={sender.osuId} />
          </button>
        ) : (
          <Avatar name={sender.username} osuId={sender.osuId} />
        )}
        <div className="chat-msg__main">
          <div className="chat-msg__head">
            {pull && canProfile ? (
              <button
                type="button"
                className="chat-msg__name"
                title="查看名片"
                onClick={() => ctx.player(sender)}
              >
                {sender.username}
              </button>
            ) : !showTools || dm ? (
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
          {replyTo && <Quote quote={replyTo} onJump={react?.jump} />}
          {pull && card ? (
            <>
              <p className="chat-msg__body">抽到了</p>
              <CardLink card={card} onInspect={ctx.inspect} />
            </>
          ) : sticker ? (
            <img
              className="chat-sticker"
              src={faceAnimUrl(sticker.id)}
              alt={sticker.name}
              title={sticker.name}
              loading="lazy"
              draggable={false}
            />
          ) : (
            <>
              {body && (
                <p className="chat-msg__body">
                  <Body
                    text={body}
                    meName={ctx.meName}
                    mentions={dm ? undefined : message.mentions}
                    onPlayer={ctx.player}
                  />
                </p>
              )}
              {card && <CardLink card={card} onInspect={ctx.inspect} />}
            </>
          )}
          {react && shownReactions.length > 0 && (
            <ReactionChips id={id} reactions={shownReactions} react={react} />
          )}
        </div>
        <div className="chat-msg__tools">
          {react && (
            <button
              type="button"
              className="chat-tool chat-react-btn"
              data-face-trigger
              title="贴表情"
              aria-label="贴表情"
              aria-expanded={barOpen}
              onClick={() => react.bar(barOpen ? null : id)}
            >
              <LuSmilePlus aria-hidden />
            </button>
          )}
          {react && canReply && (
            <button
              type="button"
              className="chat-tool chat-msg-act"
              title="回复"
              aria-label="回复这条消息"
              onClick={() => react.reply(id)}
            >
              <LuReply aria-hidden />
            </button>
          )}
          {react && canRecall && (
            <button
              type="button"
              className="chat-tool chat-msg-act"
              title="撤回"
              aria-label="撤回这条消息"
              onClick={() => react.recall(id)}
            >
              <LuUndo2 aria-hidden />
            </button>
          )}
          {showTools && (
            <>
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
            </>
          )}
        </div>
        {react && barOpen && (
          <QuickReactions
            id={id}
            reactions={reactions}
            react={react}
            canReply={canReply}
            canRecall={canRecall}
          />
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

/** 会话视图操作输入框用：重新编辑撤回的消息、点「回复」后聚焦 */
export interface ComposerHandle {
  /** 把文字放进输入框：空着就直接放，已经有字就接在后面，光标放到最后 */
  fill: (text: string) => void
  focus: () => void
}

/** 输入框上方的引用条要显示的：回复谁、原消息摘要 */
export interface ComposerQuote {
  name: string
  preview: string
}

export function Composer({
  room,
  placeholder,
  lock,
  onSend,
  stickers = false,
  pick,
  control,
  quote = null,
  onQuoteCancel,
}: {
  control?: Ref<ComposerHandle>
  /** 正在引用回复的消息；发送成功后由会话视图清掉 */
  quote?: ComposerQuote | null
  onQuoteCancel?: () => void
  pick: ChatCtx["pick"]
  /** 显示超级表情页签。超级表情也经 onSend 发（单独一条，不动草稿），和普通消息共用发送中状态 */
  stickers?: boolean
  room: string
  placeholder: string
  /** 不能发言的原因；有值时输入框禁用并显示在上面 */
  lock: string | null
  /** 出错要自己提示并 throw，输入框里的字才会保留；cardUuid 是识别出来的卡片分享 */
  onSend: (body: string, cardUuid?: string) => Promise<void>
}) {
  const { chatMemory, progress, notify, user } = useFlat()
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
  const [faces, setFaces] = useState(false)
  // 表情插在哪：输入框失焦后 selectionStart 还在，但点表情面板时焦点已经不在输入框里了
  const insertAt = useRef<number | null>(null)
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
  useImperativeHandle(control, () => ({
    fill(value) {
      const next = text ? `${text} ${value}` : value
      restore.current = next.length
      edit(next)
      setCaret(null)
    },
    focus() {
      input.current?.focus({ preventScroll: true })
    },
  }))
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
    (hasVisibleText(outgoing) || shared !== null)

  /**
   * 普通消息和超级表情共用的发送入口：同一个会话同时只发一条（前一条没回来就不再发，免得并行撞上发言限流）。
   * done 在发送成功后、发送中状态解除前执行，用来清草稿。
   */
  async function deliver(body: string, cardUuid?: string, done?: () => void) {
    sending.add(room)
    setBusy(true)
    try {
      await onSend(body, cardUuid)
      pushRecentFacesIn(user.id, body)
      done?.()
    } catch {
      // 提示已经由 onSend 给过
    } finally {
      sending.delete(room)
      chatMemory.settled.dispatchEvent(new Event(room))
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSend || composing.current || sending.has(room)) return
    input.current?.focus({ preventScroll: true })
    const sent = drafts.get(room)
    await deliver(outgoing, shared?.uuid, () => {
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        input.current?.form
          ?.querySelector("[type=submit]")
          ?.animate([{ transform: "scale(.92)" }, { transform: "scale(1)" }], {
            duration: 160,
          })
      if (drafts.get(room) === sent) drafts.delete(room)
    })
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
  function addCard(uuid: string) {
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
  /** 小黄脸和 osu! 插令牌、Emoji 插字符，都放在光标处；超级表情直接单独发 */
  function pickFace(face: ChatFace) {
    if (face.kind === "sticker") {
      if (lock) return
      if (sending.has(room)) return notify("上一条消息还在发送，稍等一下")
      setFaces(false)
      // 草稿不动：超级表情单独一条，发完输入框里正在写的字还在
      void deliver(stickerToken(face.id))
      return
    }
    const token = inlineToken(face)
    const at = Math.min(insertAt.current ?? text.length, text.length)
    const next = text.slice(0, at) + token + text.slice(at)
    if (chatLength(normalizeChatBody(next)) > CHAT_MAX_LENGTH)
      return notify(`消息最多 ${CHAT_MAX_LENGTH} 个字，放不下这个表情了`)
    edit(next)
    insertAt.current = at + token.length
  }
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
            <Link to={FLAT_ROUTES.account}>去绑定 osu!</Link>
          )}
        </p>
      )}
      {active && found && (
        <div className="chat-share" data-open={previewOpen || undefined}>
          {shared ? (
            <>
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
      {quote && !lock && (
        <div className="chat-reply-bar">
          <LuReply aria-hidden />
          <span className="chat-reply-bar__text">
            回复 <b>{quote.name}</b>：{quote.preview}
          </span>
          <button
            type="button"
            className="chat-tool"
            title="取消回复"
            aria-label="取消回复"
            onClick={() => {
              onQuoteCancel?.()
              input.current?.focus({ preventScroll: true })
            }}
          >
            <LuX />
          </button>
        </div>
      )}
      <form className="chat-composer" onSubmit={submit}>
        <button
          type="button"
          className="chat-tool chat-pick"
          disabled={!!lock || busy || !!found}
          title="从卡册分享"
          aria-label="从卡册分享"
          onClick={() => pick(addCard)}
        >
          <LuLayers />
        </button>
        <button
          type="button"
          className="chat-tool chat-face-btn"
          data-face-trigger
          disabled={!!lock}
          title="表情"
          aria-label="表情"
          aria-expanded={faces && !lock}
          onClick={() => setFaces((open) => !open)}
        >
          <LuSmile aria-hidden />
        </button>
        {faces && !lock && (
          <FacePicker
            mode="compose"
            stickers={stickers}
            onPick={pickFace}
            onClose={() => setFaces(false)}
          />
        )}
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
                    {row.relation.friend && "好友 · "}#{formatPublicId(row.publicId)}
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
          onSelect={(event) => {
            insertAt.current = event.currentTarget.selectionStart
          }}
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
            if (query === null) {
              // 没在选提及的人时，Esc 取消引用回复
              if (event.key === "Escape" && quote && onQuoteCancel) {
                event.preventDefault()
                event.stopPropagation()
                onQuoteCancel()
              }
              return
            }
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
