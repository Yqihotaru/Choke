import { useEffect, useRef, useState } from "react"

import { CHAT_SOCKET_PING_MS, framedEvents, type ChatEvent, type ChatFrame } from "@choke/shared/chat"

export type SocketState = "connecting" | "open" | "closed" | "unauthorized" | "limit"

const RETRY_MIN_MS = 1_000
const RETRY_MAX_MS = 20_000

function socketUrl() {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws"
  return `${scheme}://${window.location.host}/api/chat/ws`
}

/**
 * 聊天的实时推送。掉线后按退避时间自动重连，重连成功时调 onReconnect 让页面补取漏掉的消息；
 * 4401 是没登录，不再重连。onEvent 每次渲染可以换新，内部始终用最新的。
 */
export function useChatSocket(
  onEvent: (event: ChatEvent) => void,
  onReconnect: () => void,
) {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<SocketState>("connecting")
  const eventRef = useRef(onEvent)
  const reconnectRef = useRef(onReconnect)
  useEffect(() => {
    eventRef.current = onEvent
    reconnectRef.current = onReconnect
  })

  useEffect(() => {
    let socket: WebSocket | null = null
    let retry: number | undefined
    let ping: number | undefined
    let delay = RETRY_MIN_MS
    let stopped = false
    let everOpened = attempt > 0

    const connect = () => {
      setStatus("connecting")
      socket = new WebSocket(socketUrl())
      socket.onopen = () => {
        delay = RETRY_MIN_MS
        setStatus("open")
        if (everOpened) reconnectRef.current()
        everOpened = true
        ping = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "ping" }))
        }, CHAT_SOCKET_PING_MS)
      }
      socket.onmessage = (message) => {
        try {
          // 热闹时服务端会把一小段时间内的事件合成一帧，这里拆开后按原顺序逐个交给页面
          for (const event of framedEvents(JSON.parse(String(message.data)) as ChatFrame)) eventRef.current(event)
        } catch {
          // 看不懂的消息直接忽略
        }
      }
      socket.onclose = (event) => {
        window.clearInterval(ping)
        if (stopped) return
        // 被其他标签顶掉时等待手动重连，避免几个标签轮流挤占名额。
        if (event.code === 4401) return setStatus("unauthorized")
        if (event.code === 4409) return setStatus("limit")
        setStatus("closed")
        retry = window.setTimeout(connect, delay)
        delay = Math.min(RETRY_MAX_MS, delay * 2)
      }
    }
    connect()

    return () => {
      stopped = true
      window.clearTimeout(retry)
      window.clearInterval(ping)
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close()
      }
    }
  }, [attempt])

  return { status, reconnect: () => setAttempt((n) => n + 1) }
}
