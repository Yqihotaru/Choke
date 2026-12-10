import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react"
import { FiChevronLeft, FiMoreHorizontal, FiX } from "react-icons/fi"

import { speakerName } from "@/i18n/labels"
import { useT, type MessageKey } from "@/i18n/messages"

/* ============ 群聊：整局远征一个群，剧情 / 事件以群消息的形式流进来 ============ */

type Role = "teammate" | "boss" | "member"

/** 已知说话人的身份；不在表里的按普通群友处理 */
export const SPEAKER_ROLE: Record<string, Role> = {
  队友投影: "teammate",
  折返滑条怨灵: "boss",
  巨像节拍器: "boss",
  蚀拍日蚀: "boss",
  "727 的残影": "boss",
}

const ROLE_TITLE: Record<Role, MessageKey | null> = {
  teammate: "chat.roleTeammate",
  boss: "chat.roleBoss",
  member: null,
}

/** 名字 → 稳定的头像色相 */
function hueOf(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

export type ChatItem =
  | { kind: "divider"; text: string }
  | { kind: "system"; text: string; tone?: "warn" }
  | { kind: "msg"; speaker: string; text: string }
  | { kind: "me"; text: string }

/** 每个剧情 / 事件节点处理完后，把它在群里留下的消息存一段 */
export interface ChatSegment {
  nodeId: string
  items: ChatItem[]
}

/* ---------- 本地存档：按用户 + 远征局存；换了一局就清掉旧的 ---------- */

const STORE_PREFIX = "choke:xp-chat:"

function storeKey(userId: string, runId: number) {
  return `${STORE_PREFIX}${userId}:${runId}`
}

export function loadChat(userId: string, runId: number): ChatSegment[] {
  try {
    const own = storeKey(userId, runId)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith(`${STORE_PREFIX}${userId}:`) && key !== own)
        localStorage.removeItem(key)
    }
    const raw = localStorage.getItem(own)
    const parsed = raw
      ? (JSON.parse(raw) as { segments?: ChatSegment[] })
      : null
    return Array.isArray(parsed?.segments) ? parsed.segments : []
  } catch {
    return []
  }
}

export function saveChat(
  userId: string,
  runId: number,
  segments: ChatSegment[]
) {
  try {
    localStorage.setItem(storeKey(userId, runId), JSON.stringify({ segments }))
  } catch {
    // 存不下（隐私模式 / 配额满）就只在本次页面里保留
  }
}

/* ---------- 剧情已读进度：按 runId:nodeId 存在 sessionStorage，刷新 / 提交失败重入时不再从第 1 条重头点 ---------- */

const PROGRESS_PREFIX = "choke:xp-chat-progress:"

export interface ChatProgress {
  shown: number
  /** 各组选项选了第几项；没选是 null */
  choices: (number | null)[]
}

export function loadProgress(
  runId: number,
  nodeId: string
): ChatProgress | null {
  try {
    const own = `${PROGRESS_PREFIX}${runId}:`
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(PROGRESS_PREFIX) && !key.startsWith(own))
        sessionStorage.removeItem(key)
    }
    const raw = sessionStorage.getItem(`${own}${nodeId}`)
    const parsed = raw ? (JSON.parse(raw) as Partial<ChatProgress>) : null
    if (
      !parsed ||
      typeof parsed.shown !== "number" ||
      !Array.isArray(parsed.choices)
    )
      return null
    return { shown: parsed.shown, choices: parsed.choices }
  } catch {
    return null
  }
}

export function saveProgress(
  runId: number,
  nodeId: string,
  progress: ChatProgress
) {
  try {
    sessionStorage.setItem(
      `${PROGRESS_PREFIX}${runId}:${nodeId}`,
      JSON.stringify(progress)
    )
  } catch {
    // 存不下就只在本次页面里保留
  }
}

/* ---------- 消息渲染 ---------- */

export function ChatMessage({
  item,
  live,
}: {
  item: ChatItem
  live?: boolean
}) {
  const t = useT()
  // 条件类名放在 JSX 外面拼：prettier 的 tailwind 排序会吃掉 className 字符串里的前导空格
  const enter = live ? " xp-chat__in" : ""
  const enterMe = live ? " xp-chat__in-me" : ""
  if (item.kind === "divider") {
    return (
      <div className={`xp-chat__divider${enter}`}>
        <span>{item.text}</span>
      </div>
    )
  }
  if (item.kind === "system") {
    return (
      <div className={`xp-chat__sys${enter}`} data-tone={item.tone}>
        <span>{item.text}</span>
      </div>
    )
  }
  if (item.kind === "me") {
    return (
      <div className={`xp-chat__row xp-chat__row--me${enterMe}`}>
        <div className="xp-chat__bubble">{item.text}</div>
        <span className="xp-chat__avatar xp-chat__avatar--me" aria-hidden>
          {t("chat.me")}
        </span>
      </div>
    )
  }
  const role = SPEAKER_ROLE[item.speaker] ?? "member"
  const titleKey = ROLE_TITLE[role]
  const name = speakerName(item.speaker, t)
  return (
    <div className={`xp-chat__row${enter}`} data-role={role}>
      <span
        className="xp-chat__avatar"
        style={{ "--h": hueOf(item.speaker) } as CSSProperties}
        aria-hidden
      >
        {name.slice(0, 1)}
      </span>
      <div className="xp-chat__col">
        <span className="xp-chat__name">
          {titleKey && <em>{t(titleKey)}</em>}
          {name}
        </span>
        <div className="xp-chat__bubble">{item.text}</div>
      </div>
    </div>
  )
}

/** 群聊窗口（QQ 群样式）：居中群名标题栏、中间消息流（历史 + 正在进行的这段）、底部快捷回复 */
export function ChatPanel({
  title,
  members,
  history,
  live,
  onAdvance,
  footer,
  onClose,
  error,
  onResync,
}: {
  title: string
  members: number
  history: ChatItem[]
  live: ChatItem[]
  /** 等待玩家推进时给：点聊天区出下一条；不给就是静态（历史回看 / 等选项 / 已看完） */
  onAdvance?: () => void
  footer?: ReactNode
  /** 标题栏右侧关闭；不给就不显示（剧情 / 事件进行中必须回答） */
  onClose?: () => void
  /** 提交剧情 / 事件失败的提示：显示在手机里底栏上方，不会被压在地图后面 */
  error?: string | null
  /** 「重新同步」：重新拉一次远征状态（服务端可能已经收下了这次提交） */
  onResync?: () => void
}) {
  const t = useT()
  const rootRef = useRef<HTMLElement>(null)
  const scrollRef = useChatScroll(live.length)
  useChatFocusTrap(rootRef)
  return (
    <section
      ref={rootRef}
      className="xp-chat"
      aria-label={t("chat.aria", { title })}
      tabIndex={-1}
    >
      <header className="xp-chat__head">
        {onClose ? (
          <button
            type="button"
            className="xp-chat__back"
            aria-label={t("chat.closeEsc")}
            onClick={onClose}
          >
            <FiChevronLeft aria-hidden />
          </button>
        ) : (
          <span className="xp-chat__back" aria-hidden />
        )}
        <div className="xp-chat__title">
          <h2>
            {title} <small>({members})</small>
          </h2>
          <span className="xp-chat__sub">
            {onAdvance
              ? t("chat.advanceHint")
              : t("chat.members", { n: members })}
          </span>
        </div>
        <span className="xp-chat__back" aria-hidden>
          <FiMoreHorizontal />
        </span>
      </header>
      <div
        className="xp-chat__log"
        ref={scrollRef}
        onClick={
          onAdvance &&
          (() => {
            // 拖选文字时不算点击推进
            if (!window.getSelection()?.toString()) onAdvance()
          })
        }
        aria-live="polite"
        data-live={onAdvance ? true : undefined}
      >
        {history.length === 0 && live.length === 0 && (
          <p className="xp-chat__empty">{t("chat.quiet")}</p>
        )}
        {history.map((item, index) => (
          <ChatMessage key={`h${index}`} item={item} />
        ))}
        {live.map((item, index) => (
          <ChatMessage key={`l${index}`} item={item} live />
        ))}
      </div>
      {error && (
        <div className="xp-chat__alert" role="alert">
          <span>{error}</span>
          {onResync && (
            <button
              type="button"
              className="xp-chat__resync"
              onClick={onResync}
            >
              {t("chat.resync")}
            </button>
          )}
        </div>
      )}
      {footer && <footer className="xp-chat__foot">{footer}</footer>}
    </section>
  )
}

/** 可以 Tab 到的控件 */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
/** 盖在手机上面的更高层弹层：它们自己管焦点，手机让开 */
const UPPER_LAYER = ".card-detail, .about-policy-layer, dialog[open]"

/**
 * 手机的模态焦点：一打开就把焦点放进手机（键盘玩家直接按空格逐条读），
 * Tab / Shift+Tab 只在手机所在的模态层里循环，关掉时把焦点还给打开前的元素。
 */
function useChatFocusTrap(rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const scope = root.closest<HTMLElement>(".xp-chat-modal") ?? root
    const previous =
      document.activeElement instanceof HTMLElement &&
      !scope.contains(document.activeElement)
        ? document.activeElement
        : null
    root.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) return
      if (document.querySelector(UPPER_LAYER)) return
      const items = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (item) => item.getClientRects().length > 0
      )
      const active = document.activeElement
      const inside = active instanceof Node && scope.contains(active)
      if (items.length === 0) {
        event.preventDefault()
        root.focus({ preventScroll: true })
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      if (event.shiftKey) {
        if (!inside || active === first || active === root) {
          event.preventDefault()
          last.focus()
        }
      } else if (!inside || active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [rootRef])
}

/**
 * 聊天区滚动：刚打开时定位到底；之后多了实时消息，只在原本贴底时跟到最新一条；减少动效时不做平滑。
 * 玩家往上翻历史时不会被新消息或重渲染拽回底部；底栏变高把可视区挤矮时，原本贴底的仍保持贴底。
 */
function useChatScroll(liveCount: number) {
  const ref = useRef<HTMLDivElement>(null)
  const lastCount = useRef<number | null>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const first = lastCount.current === null
    const grew = !first && liveCount > lastCount.current!
    lastCount.current = liveCount
    if (!first && !grew) return
    if (!first && !pinned.current) return
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    el.scrollTo({
      top: el.scrollHeight,
      behavior: first || reduce ? "auto" : "smooth",
    })
  }, [liveCount])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    }
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener("scroll", onScroll)
    }
  }, [])

  return ref
}

/** 窄屏的选中格详情：从底部滑入，换内容（id 变）时内容淡入；右上角关闭 */
export function ChatSheet({
  id,
  onClose,
  children,
}: {
  id: string
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  return (
    <div className="xp-chat__sheet">
      <button
        type="button"
        className="xp-pop__close"
        aria-label={t("chat.closeDetail")}
        onClick={onClose}
      >
        <FiX aria-hidden />
      </button>
      <div className="xp-detail" key={id}>
        {children}
      </div>
    </div>
  )
}

/**
 * 逐条揭示：玩家点一下出一条，没有任何自动连发。
 * 一进来就先露出第 1 条（或已读进度 initialShown）；遇到没选的选项（blocked）停下，看完（done）等「继续」。
 */
export function useReveal(
  total: number,
  blockedAt: (shown: number) => boolean,
  initialShown = 1
) {
  const [shown, setShown] = useState(() =>
    Math.max(0, Math.min(total, initialShown))
  )
  const blocked = blockedAt(shown)
  // 末行本身是还没选的选项时不算看完：空格 / 回车继续等，只能用数字键或回复按钮作答
  const done = shown >= total && !blocked
  const waiting = !done && !blocked

  /** 严格只推进 1 条；同一帧连点两次也不会越过选项或结尾 */
  const advance = () => {
    if (!waiting) return
    setShown((value) =>
      value >= total || blockedAt(value) ? value : value + 1
    )
  }
  return { shown, blocked, done, waiting, advance, setShown }
}

/** 文本输入类控件：按键一律留给它们 */
const TYPING_TARGET =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"]'
/** 聊天手机之外的其它弹层（远征抽屉、卡牌详情、关于 / 政策层、原生 dialog、别的模态） */
const OTHER_LAYER =
  ".xp-drawer, .card-detail, .about-policy-layer, dialog[open], [aria-modal='true']:not(.xp-chat-modal)"
/** 能被空格 / 回车原生点击的控件：交给它自己，避免「原生点击 + 全局按键」推进两条 */
const CLICKABLE = "button, a[href], summary, [role=button]"

/**
 * 全局快捷键：剧情 / 事件进行时，空格 / 回车 / 数字键直接作用于群聊。
 * 只认手机里的按键：焦点在群聊里；或焦点落在模态层空白处 / body 上且没有别的弹层（抽屉、卡牌详情……）开着。
 * 让开输入框，以及焦点所在按钮的空格 / 回车；按住不放的连发一律吞掉，不会一路读到结尾直接提交。
 */
function inChatScope(target: Element | null) {
  if (target?.closest(".xp-chat")) return true
  const loose =
    !target ||
    target === document.body ||
    target === document.documentElement ||
    Boolean(target.closest(".xp-chat-modal"))
  return loose && !document.querySelector(OTHER_LAYER)
}

export function useChatKeys(handler: (event: KeyboardEvent) => void) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return
      const target = event.target instanceof Element ? event.target : null
      if (!inChatScope(target)) return
      if (target?.closest(TYPING_TARGET)) return
      if (event.repeat) {
        // 连发的空格 / 回车也拦住按钮的原生重复点击
        if (event.key === " " || event.key === "Enter") event.preventDefault()
        return
      }
      if (
        (event.key === " " || event.key === "Enter") &&
        target?.closest(CLICKABLE)
      )
        return
      ref.current(event)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}
