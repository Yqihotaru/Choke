import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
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

const ROLE_TITLE: Record<Role, MessageKey | null> = { teammate: "chat.roleTeammate", boss: "chat.roleBoss", member: null }

/** 名字 → 稳定的头像色相 */
function hueOf(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

/** 「正在输入」停留多久（毫秒） */
const TYPING_MS = 520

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
      if (key?.startsWith(`${STORE_PREFIX}${userId}:`) && key !== own) localStorage.removeItem(key)
    }
    const raw = localStorage.getItem(own)
    const parsed = raw ? (JSON.parse(raw) as { segments?: ChatSegment[] }) : null
    return Array.isArray(parsed?.segments) ? parsed.segments : []
  } catch {
    return []
  }
}

export function saveChat(userId: string, runId: number, segments: ChatSegment[]) {
  try {
    localStorage.setItem(storeKey(userId, runId), JSON.stringify({ segments }))
  } catch {
    // 存不下（隐私模式 / 配额满）就只在本次页面里保留
  }
}

/* ---------- 消息渲染 ---------- */

export function ChatMessage({ item, live }: { item: ChatItem; live?: boolean }) {
  const t = useT()
  const enter = live ? " xp-chat__in" : ""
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
      <div className={`xp-chat__row xp-chat__row--me${live ? " xp-chat__in-me" : ""}`}>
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
      <span className="xp-chat__avatar" style={{ "--h": hueOf(item.speaker) } as CSSProperties} aria-hidden>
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

function TypingRow({ speaker }: { speaker: string }) {
  const t = useT()
  const role = SPEAKER_ROLE[speaker] ?? "member"
  const name = speakerName(speaker, t)
  return (
    <div className="xp-chat__row xp-chat__in" data-role={role} aria-hidden>
      <span className="xp-chat__avatar" style={{ "--h": hueOf(speaker) } as CSSProperties}>
        {name.slice(0, 1)}
      </span>
      <div className="xp-chat__col">
        <span className="xp-chat__name">{t("chat.typing", { name })}</span>
        <div className="xp-chat__bubble xp-chat__typing">
          <i />
          <i />
          <i />
        </div>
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
  typing,
  onAdvance,
  footer,
  onClose,
}: {
  title: string
  members: number
  history: ChatItem[]
  live: ChatItem[]
  typing: string | null
  onAdvance?: () => void
  footer?: ReactNode
  /** 标题栏右侧关闭；不给就不显示（剧情 / 事件进行中必须回答） */
  onClose?: () => void
}) {
  const t = useT()
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [history.length, live.length, typing])
  return (
    <section className="xp-chat" aria-label={t("chat.aria", { title })}>
      <header className="xp-chat__head">
        {onClose ? (
          <button type="button" className="xp-chat__back" aria-label={t("chat.closeEsc")} onClick={onClose}>
            <FiChevronLeft aria-hidden />
          </button>
        ) : (
          <span className="xp-chat__back" aria-hidden />
        )}
        <div className="xp-chat__title">
          <h2>
            {title} <small>({members})</small>
          </h2>
          <span className="xp-chat__sub">{onAdvance ? t("chat.skipHint") : t("chat.members", { n: members })}</span>
        </div>
        <span className="xp-chat__back" aria-hidden>
          <FiMoreHorizontal />
        </span>
      </header>
      <div className="xp-chat__log" ref={scrollRef} onClick={onAdvance} aria-live="polite" data-live={onAdvance ? true : undefined}>
        {history.length === 0 && live.length === 0 && !typing && (
          <p className="xp-chat__empty">{t("chat.quiet")}</p>
        )}
        {history.map((item, index) => (
          <ChatMessage key={`h${index}`} item={item} />
        ))}
        {live.map((item, index) => (
          <ChatMessage key={`l${index}`} item={item} live />
        ))}
        {typing && <TypingRow speaker={typing} />}
      </div>
      {footer && <footer className="xp-chat__foot">{footer}</footer>}
    </section>
  )
}

/** 窄屏的选中格详情：从底部滑入，换内容（id 变）时内容淡入；右上角关闭 */
export function ChatSheet({ id, onClose, children }: { id: string; onClose: () => void; children: ReactNode }) {
  const t = useT()
  return (
    <div className="xp-chat__sheet">
      <button type="button" className="xp-pop__close" aria-label={t("chat.closeDetail")} onClick={onClose}>
        <FiX aria-hidden />
      </button>
      <div className="xp-detail" key={id}>
        {children}
      </div>
    </div>
  )
}

/** 逐条揭示：下一条若是有人说话，先「正在输入」一会儿；skip 立刻跳过等待 */
export function useReveal(total: number, speakerAt: (index: number) => string | null, blockedAt: (shown: number) => boolean) {
  const [shown, setShown] = useState(0)
  const blocked = blockedAt(shown)
  const done = shown >= total
  const waiting = !done && !blocked
  const nextSpeaker = waiting && shown > 0 ? speakerAt(shown) : null

  useEffect(() => {
    if (!waiting) return
    const delay = nextSpeaker ? TYPING_MS : shown === 0 ? 320 : 420
    const timer = window.setTimeout(() => setShown((value) => value + 1), delay)
    return () => window.clearTimeout(timer)
  }, [nextSpeaker, shown, waiting])

  const skip = () => {
    if (waiting) setShown((value) => value + 1)
  }
  return { shown, typing: nextSpeaker, blocked, done, skip, setShown }
}

/** 全局快捷键：剧情 / 事件进行时，空格 / 回车 / 数字键直接作用于群聊（输入框、按钮上不拦截） */
export function useChatKeys(handler: (event: KeyboardEvent) => void) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("button, input, textarea, [role=dialog]")) return
      ref.current(event)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}
