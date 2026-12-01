import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

/* ============ 群聊：整局远征一个群，剧情 / 事件以群消息的形式流进来 ============ */

type Role = "teammate" | "boss" | "member"

/** 已知说话人的身份；不在表里的按普通群友处理 */
export const SPEAKER_ROLE: Record<string, Role> = {
  队友投影: "teammate",
  巨像节拍器: "boss",
  蚀拍日蚀: "boss",
}

const ROLE_TITLE: Record<Role, string | null> = { teammate: "队友", boss: "首领", member: null }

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
          我
        </span>
      </div>
    )
  }
  const role = SPEAKER_ROLE[item.speaker] ?? "member"
  const title = ROLE_TITLE[role]
  return (
    <div className={`xp-chat__row${enter}`} data-role={role}>
      <span className="xp-chat__avatar" style={{ "--h": hueOf(item.speaker) } as CSSProperties} aria-hidden>
        {item.speaker.slice(0, 1)}
      </span>
      <div className="xp-chat__col">
        <span className="xp-chat__name">
          {title && <em>{title}</em>}
          {item.speaker}
        </span>
        <div className="xp-chat__bubble">{item.text}</div>
      </div>
    </div>
  )
}

function TypingRow({ speaker }: { speaker: string }) {
  const role = SPEAKER_ROLE[speaker] ?? "member"
  return (
    <div className="xp-chat__row xp-chat__in" data-role={role} aria-hidden>
      <span className="xp-chat__avatar" style={{ "--h": hueOf(speaker) } as CSSProperties}>
        {speaker.slice(0, 1)}
      </span>
      <div className="xp-chat__col">
        <span className="xp-chat__name">{speaker} 正在输入…</span>
        <div className="xp-chat__bubble xp-chat__typing">
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  )
}

/** 群聊面板：顶部群名、中间消息流（历史 + 正在进行的这段）、底部快捷回复 */
export function ChatPanel({
  title,
  members,
  history,
  live,
  typing,
  onAdvance,
  footer,
  sheet,
}: {
  title: string
  members: number
  history: ChatItem[]
  live: ChatItem[]
  typing: string | null
  onAdvance?: () => void
  footer?: ReactNode
  /** 底部弹出卡片；有快捷回复时不显示 */
  sheet?: ReactNode
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [history.length, live.length, typing])
  return (
    <section className="xp-chat" aria-label={`群聊：${title}`}>
      <header className="xp-chat__head">
        <span className="xp-chat__group-avatar" aria-hidden>
          群
        </span>
        <div>
          <h2>
            {title} <small>({members})</small>
          </h2>
          {onAdvance && <span className="xp-chat__sub">点击 / 空格 跳过等待</span>}
        </div>
      </header>
      <div className="xp-chat__log" ref={scrollRef} onClick={onAdvance} aria-live="polite" data-live={onAdvance ? true : undefined}>
        {history.length === 0 && live.length === 0 && !typing && (
          <p className="xp-chat__empty">群里还很安静。走到剧情或事件格时，消息会出现在这里。</p>
        )}
        {history.map((item, index) => (
          <ChatMessage key={`h${index}`} item={item} />
        ))}
        {live.map((item, index) => (
          <ChatMessage key={`l${index}`} item={item} live />
        ))}
        {typing && <TypingRow speaker={typing} />}
      </div>
      {footer ? <footer className="xp-chat__foot">{footer}</footer> : sheet}
    </section>
  )
}

/** 群聊底部弹出卡片：首次出现从下方滑入；换内容（id 变）时内容淡入并自动展开；抓手可收起正文，只留标题和按钮 */
export function ChatSheet({ id, children }: { id: string; children: ReactNode }) {
  const [min, setMin] = useState(false)
  const [shownId, setShownId] = useState(id)
  if (shownId !== id) {
    setShownId(id)
    setMin(false)
  }
  return (
    <div className="xp-chat__sheet" data-min={min || undefined}>
      <button
        type="button"
        className="xp-chat__grip"
        aria-label={min ? "展开详情" : "收起详情"}
        aria-expanded={!min}
        onClick={() => setMin((value) => !value)}
      />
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
