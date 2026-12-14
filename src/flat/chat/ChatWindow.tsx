import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react"
import {
  LuMaximize2,
  LuMessageCircle,
  LuMinimize2,
  LuMinus,
  LuX,
} from "react-icons/lu"
import { prefersReducedMotion } from "../ui/motion"
import { useFlat } from "../context"

const KEY = "choke.chat.window"
type Box = { left: number; top: number; width: number; height: number }

function fit(box?: Box): Box {
  const width = Math.min(innerWidth - 16, Math.max(360, box?.width ?? 412))
  const height = Math.min(
    innerHeight - 16,
    Math.max(360, box?.height ?? Math.min(580, innerHeight - 164))
  )
  return {
    width,
    height,
    left: Math.max(
      8,
      Math.min(innerWidth - width - 8, box?.left ?? innerWidth - width - 20)
    ),
    top: Math.max(
      8,
      Math.min(innerHeight - height - 8, box?.top ?? innerHeight - height - 94)
    ),
  }
}

function initialBox() {
  try {
    const box = JSON.parse(localStorage.getItem(KEY) ?? "null")
    if (
      box &&
      [box.left, box.top, box.width, box.height].every(Number.isFinite)
    )
      return fit(box)
  } catch {
    /* 禁用本地存储时仍可拖动 */
  }
  return fit()
}

export function ChatWindow({
  onClose,
  children,
}: {
  onClose: () => void
  children: (wide: boolean, leaving: boolean) => ReactNode
}) {
  const { toggleChat, chatMemory } = useFlat()
  const root = useRef<HTMLElement>(null)
  const [expanded, setExpanded] = useState(chatMemory.expanded)
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  function hide(close = false) {
    const action = close ? onClose : toggleChat
    const el = root.current
    if (!el || prefersReducedMotion()) return action()
    setLeaving(true)
    const ballX = chatMemory.ballX ?? innerWidth
    const end = close
      ? "scale(.97)"
      : innerWidth <= 839
        ? "translateY(26px)"
        : `translateX(${ballX < el.offsetLeft + el.offsetWidth / 2 ? -20 : 20}px) translateY(14px) scale(.93)`
    el.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: end },
      ],
      { duration: 150, easing: "ease-in", fill: "forwards" }
    )
    timer.current = window.setTimeout(action, 150)
  }
  const beforeResize = useRef<DOMRect | null>(null)
  function expand() {
    beforeResize.current = root.current?.getBoundingClientRect() ?? null
    chatMemory.setExpanded(!expanded)
    setExpanded(!expanded)
  }
  useLayoutEffect(() => {
    const el = root.current!,
      prev = beforeResize.current
    if (!prev || prefersReducedMotion()) return
    const next = el.getBoundingClientRect()
    el.animate(
      [
        {
          transformOrigin: "top left",
          transform: `translate(${prev.x - next.x}px,${prev.y - next.y}px) scale(${prev.width / next.width},${prev.height / next.height})`,
        },
        { transformOrigin: "top left", transform: "none" },
      ],
      { duration: 210, easing: "cubic-bezier(.22,1,.36,1)" }
    )
  }, [expanded])
  const [box, setBox] = useState(initialBox)
  const drag = useRef<{
    id: number
    x: number
    y: number
    box: Box
    resize: boolean
  } | null>(null)

  useLayoutEffect(() => {
    const el = root.current!
    el.focus({ preventScroll: true })
    const viewport = window.visualViewport
    const sync = () => {
      const keyboard =
        viewport && viewport.scale === 1 && viewport.height < innerHeight - 100
      if (keyboard) {
        el.style.setProperty("--keyboard-height", viewport.height + "px")
        el.style.setProperty("--keyboard-top", viewport.offsetTop + "px")
      } else {
        el.style.removeProperty("--keyboard-height")
        el.style.removeProperty("--keyboard-top")
      }
    }
    const resize = () => {
      if (innerWidth > 839) setBox(initialBox())
      sync()
    }
    sync()
    window.addEventListener("resize", resize)
    viewport?.addEventListener("resize", sync)
    viewport?.addEventListener("scroll", sync)
    return () => {
      window.removeEventListener("resize", resize)
      viewport?.removeEventListener("resize", sync)
      viewport?.removeEventListener("scroll", sync)
      window.clearTimeout(timer.current)
    }
  }, [])

  function start(event: PointerEvent<HTMLElement>, resize: boolean) {
    if (
      expanded ||
      innerWidth <= 839 ||
      !event.isPrimary ||
      event.button !== 0 ||
      (event.target as Element).closest("button")
    )
      return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      box,
      resize,
    }
  }
  return (
    <section
      ref={root}
      className="chat-window"
      role="dialog"
      aria-label="聊天窗口"
      tabIndex={-1}
      inert={leaving}
      data-expanded={expanded || undefined}
      style={box}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          (event.target as Element).closest("dialog")
        )
          return
        if (expanded) expand()
        else hide()
      }}
      onPointerMove={(event) => {
        const d = drag.current
        if (!d || d.id !== event.pointerId) return
        const dx = event.clientX - d.x,
          dy = event.clientY - d.y
        const b = d.box
        setBox(
          fit(
            d.resize
              ? {
                  ...b,
                  width: Math.min(innerWidth - b.left - 8, b.width + dx),
                  height: Math.min(innerHeight - b.top - 8, b.height + dy),
                }
              : { ...b, left: b.left + dx, top: b.top + dy }
          )
        )
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.id !== event.pointerId) return
        drag.current = null
        try {
          localStorage.setItem(KEY, JSON.stringify(box))
        } catch {
          /* 仅当前窗口生效 */
        }
      }}
    >
      <header onPointerDown={(e) => start(e, false)}>
        <LuMessageCircle aria-hidden />
        聊天
        <button aria-label="最小化聊天" title="最小化" onClick={() => hide()}>
          <LuMinus />
        </button>
        <button
          aria-label={expanded ? "还原聊天" : "最大化聊天"}
          title={expanded ? "还原" : "最大化"}
          onClick={expand}
        >
          {expanded ? <LuMinimize2 /> : <LuMaximize2 />}
        </button>
        <button aria-label="关闭聊天" title="关闭" onClick={() => hide(true)}>
          <LuX />
        </button>
      </header>
      {children(expanded || box.width >= 740, leaving)}
      {!expanded && (
        <i
          className="chat-resize"
          aria-hidden
          onPointerDown={(e) => start(e, true)}
        />
      )}
    </section>
  )
}
