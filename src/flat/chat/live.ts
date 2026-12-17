import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react"
import { playSfx } from "@/audio/sfx"
import type { ChatMessageView } from "@choke/shared/chat"
import { useFlat } from "../context"
import { useChatSocket } from "./socket"
import { refreshChatBadge } from "./unread-store"
import type { BusEvent, ChatBus } from "./parts"

function mentionsMe(message: ChatMessageView, id: number | null) {
  return message.mentions.some((m) => m.publicId === id)
}

/** 最小化时只留推送和摘要，消息正文、历史及已读计时器随会话卸载。 */
export function useLiveChat(minimized: boolean) {
  const { user, notify } = useFlat()
  const key = `choke.chat.quiet.${user.id}`
  const [quiet, setQuiet] = useState(() => {
    try {
      return localStorage.getItem(key) === "1"
    } catch {
      return false
    }
  })
  const toggleQuiet = () => {
    setQuiet(!quiet)
    try {
      localStorage.setItem(key, quiet ? "0" : "1")
    } catch {
      /* 保留当前窗口的偏好 */
    }
    notify(quiet ? "已开启私聊和提及提示音" : "已开启聊天免打扰，保留未读数字")
  }
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === key) setQuiet(e.newValue === "1")
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [key])
  const [mutedUntil, setMutedUntil] = useState<Date | null>(null)
  const listeners = useRef(new Set<(event: BusEvent) => void>())
  const bus = useMemo<ChatBus>(
    () => ({
      subscribe(listener) {
        listeners.current.add(listener)
        return () => {
          listeners.current.delete(listener)
        }
      },
    }),
    []
  )
  const emit = useCallback((event: BusEvent) => {
    for (const listener of listeners.current) listener(event)
  }, [])
  const lastTone = useRef(0)
  const socket = useChatSocket(
    (event) => {
      if (event.type === "muted") {
        setMutedUntil(new Date(event.until))
        notify("你被禁言了，暂时不能发言", "error")
      } else if (event.type === "unmuted") {
        setMutedUntil(null)
        notify("禁言已解除，可以发言了", "success")
      }
      emit(event)
      if (!minimized || quiet || !document.hasFocus() || document.hidden) return
      const urgent =
        event.type === "dm"
          ? event.message.to.publicId === user.publicId
          : event.type === "message" &&
            event.message.sender.publicId !== user.publicId &&
            mentionsMe(event.message, user.publicId)
      if (
        urgent &&
        Date.now() - lastTone.current >= 3000 &&
        !document.querySelector(".xp-fight-screen")
      ) {
        lastTone.current = Date.now()
        playSfx("notify", { volume: 0.52 })
      }
    },
    () => emit({ type: "reconnect" })
  )
  // 切换窗口模式不能取消已排队的未读刷新。
  const normalDelay = useEffectEvent(() => (minimized ? 900 : 3000))
  useEffect(() => {
    let timer: number | undefined
    let urgentPending = false
    const flush = () => {
      window.clearTimeout(timer)
      timer = undefined
      urgentPending = false
      if (!document.hidden) void refreshChatBadge()
    }
    const off = bus.subscribe((event) => {
      if (
        event.type === "read" ||
        event.type === "block" ||
        event.type === "reconnect"
      )
        return flush()
      if (
        event.type !== "dm" &&
        event.type !== "message" &&
        event.type !== "message_deleted" &&
        event.type !== "recall"
      )
        return
      const urgent =
        event.type === "dm" ||
        (event.type === "message" && mentionsMe(event.message, user.publicId))
      if (timer !== undefined && (!urgent || urgentPending)) return
      window.clearTimeout(timer)
      urgentPending = urgent
      timer = window.setTimeout(flush, urgent ? 160 : normalDelay())
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [bus, user.publicId])
  useEffect(() => {
    if (!mutedUntil) return
    const wait = Math.min(
      2_000_000_000,
      Math.max(0, mutedUntil.getTime() - Date.now())
    )
    const timer = window.setTimeout(() => setMutedUntil(null), wait)
    return () => window.clearTimeout(timer)
  }, [mutedUntil])
  return { bus, emit, mutedUntil, quiet, toggleQuiet, ...socket }
}
