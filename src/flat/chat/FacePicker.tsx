import { useEffect, useEffectEvent, useId, useRef, useState } from "react"

import {
  CHAT_FACE_KINDS,
  faceById,
  facesOfKind,
  type ChatFace,
  type ChatFaceKind,
} from "@choke/shared/chat-faces"

import { useFlat } from "@/flat/context"

import { FaceImage } from "./FaceImage"
import { faceSrc, pushRecentFace, readRecentFaces } from "./faces"

type Tab = "recent" | ChatFaceKind

/**
 * 表情面板。compose 是输入框旁的表情按钮：小黄脸、Emoji、osu! 插进草稿，超级表情直接单独发；
 * react 是给消息贴表情的「更多」：四类都能选。素材署名见 public/chat-faces/CREDITS.md。
 * 面板里默认静态图，鼠标悬停或键盘聚焦的那一格才放动图（触屏保持静态）。
 * 宽屏浮在触发位置上方，窄屏贴着底部铺满宽度（样式见 chat.css 的 .chat-faces）。
 */
export function FacePicker({
  mode,
  stickers = true,
  onPick,
  onClose,
}: {
  mode: "compose" | "react"
  /** 要不要显示超级表情页签（compose 时只读频道不能发） */
  stickers?: boolean
  onPick: (face: ChatFace) => void
  onClose: () => void
}) {
  const { user } = useFlat()
  const [recent, setRecent] = useState(() =>
    readRecentFaces(user.id)
      .map((id) => faceById(id))
      .filter(
        (face): face is ChatFace =>
          !!face && (stickers || face.kind !== "sticker")
      )
  )
  const [tab, setTab] = useState<Tab>(recent.length ? "recent" : "face")
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const tabs: { id: Tab; label: string }[] = [
    { id: "recent", label: "最近" },
    ...CHAT_FACE_KINDS.filter((kind) => stickers || kind.id !== "sticker"),
  ]
  const faces = tab === "recent" ? recent : facesOfKind(tab)
  const close = useEffectEvent(onClose)

  // 打开时把焦点放进面板，关掉时还给原来的按钮；点面板外面、按 Esc 都关
  useEffect(() => {
    const box = panel.current
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    box
      ?.querySelector<HTMLElement>("[aria-selected=true]")
      ?.focus({ preventScroll: true })
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (box?.contains(target) || target?.closest?.("[data-face-trigger]"))
        return
      close()
    }
    document.addEventListener("pointerdown", away)
    return () => {
      document.removeEventListener("pointerdown", away)
      if (box?.contains(document.activeElement))
        opener?.focus({ preventScroll: true })
    }
  }, [])

  const pick = (face: ChatFace) => {
    const next = pushRecentFace(user.id, face.id)
    // 正在看「最近」时不重排，免得点到的格子从手指下跑掉
    if (tab !== "recent")
      setRecent(
        next
          .map((faceId) => faceById(faceId))
          .filter(
            (item): item is ChatFace =>
              !!item && (stickers || item.kind !== "sticker")
          )
      )
    onPick(face)
  }

  return (
    <div
      ref={panel}
      className="chat-faces"
      data-mode={mode}
      role="dialog"
      aria-label={mode === "react" ? "选择要贴的表情" : "表情"}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="chat-faces__tabs" role="tablist" aria-label="表情分类">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${id}-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${id}-grid`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return
              event.preventDefault()
              const at = tabs.findIndex((t) => t.id === tab)
              const next =
                tabs[
                  (at + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) %
                    tabs.length
                ]!
              setTab(next.id)
              document.getElementById(`${id}-${next.id}`)?.focus()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        className="chat-faces__grid"
        id={`${id}-grid`}
        role="tabpanel"
        aria-labelledby={`${id}-${tab}`}
        data-kind={tab}
      >
        {faces.length === 0 && (
          <p className="chat-faces__empty">用过的表情会出现在这里。</p>
        )}
        {faces.map((face) => (
          <FaceCell key={face.id} face={face} onPick={() => pick(face)} />
        ))}
      </div>
      {mode === "compose" && tab === "sticker" && (
        <p className="chat-faces__hint">
          超级表情点一下就单独发出，不影响正在写的草稿
        </p>
      )}
    </div>
  )
}

/**
 * 面板里的一格。小黄脸全放动图约 15MB、超级表情更重，所以只有鼠标悬停（不含触屏）
 * 或键盘聚焦（:focus-visible，点按带来的焦点不算）的这一格才放动图。
 */
function FaceCell({ face, onPick }: { face: ChatFace; onPick: () => void }) {
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  return (
    <button
      type="button"
      className="chat-faces__cell"
      data-kind={face.kind}
      title={face.name}
      aria-label={face.name}
      onClick={onPick}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHover(true)
      }}
      onPointerLeave={() => setHover(false)}
      onFocus={(event) =>
        setFocus(event.currentTarget.matches(":focus-visible"))
      }
      onBlur={() => setFocus(false)}
    >
      <FaceImage
        src={faceSrc(face.id)}
        play={hover || focus}
        alt=""
        loading="lazy"
        decoding="async"
      />
    </button>
  )
}
