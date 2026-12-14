import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { CHAT_CHANNELS, type ChatEvent } from "@choke/shared/chat"

import { useFlat } from "@/flat/context"
import { featureLockHint } from "@/tutorial/unlocks"

import { blockPlayer, fetchChannels, type ChannelSummary, type ReportTarget } from "./api"
import { ChannelView } from "./ChannelView"
import { DmView } from "./DmView"
import {
  ReportDialog,
  errText,
  type BusEvent,
  type ChatBus,
  type ChatCtx,
} from "./parts"
import { PlayersView } from "./PlayersView"
import { useChatSocket } from "./socket"

import "./chat.css"

type Tab = "general" | "pulls" | "dm" | "players"

const TABS: { id: Tab; label: string }[] = [
  { id: "general", label: CHAT_CHANNELS.general.label },
  { id: "pulls", label: CHAT_CHANNELS.pulls.label },
  { id: "dm", label: "私聊" },
  { id: "players", label: "玩家" },
]

const SOCKET_TEXT = {
  connecting: "连接中…",
  open: "实时连接",
  closed: "连接断开，正在重连…",
} as const

export function ChatPage() {
  const { user, progress, notify } = useFlat()
  const [tab, setTab] = useState<Tab>("general")
  const [peerId, setPeerId] = useState<number | null>(null)
  const [reporting, setReporting] = useState<{ target: ReportTarget; title: string } | null>(null)
  const [mutedUntil, setMutedUntil] = useState<Date | null>(null)
  const [summary, setSummary] = useState<{ channels: ChannelSummary[]; dmUnread: number } | null>(null)

  const listeners = useRef(new Set<(event: BusEvent) => void>())
  const bus = useMemo<ChatBus>(
    () => ({
      subscribe: (listener) => {
        listeners.current.add(listener)
        return () => {
          listeners.current.delete(listener)
        }
      },
    }),
    [],
  )
  const emit = useCallback((event: BusEvent) => {
    for (const listener of listeners.current) listener(event)
  }, [])

  const refreshSummary = useCallback(() => {
    fetchChannels().then(setSummary, () => undefined)
  }, [])

  const socket = useChatSocket(
    (event: ChatEvent) => {
      if (event.type === "muted") {
        setMutedUntil(new Date(event.until))
        notify("你被禁言了，暂时不能发言", "error")
      } else if (event.type === "unmuted") {
        setMutedUntil(null)
        notify("禁言已解除，可以发言了", "success")
      }
      emit(event)
    },
    () => {
      emit({ type: "reconnect" })
      refreshSummary()
    },
  )

  // 切标签时刷新未读；别的标签有新消息时隔几秒再刷，避免热闹的频道每条都请求一次
  useEffect(() => {
    refreshSummary()
  }, [tab, refreshSummary])
  useEffect(() => {
    let timer: number | undefined
    const off = bus.subscribe((event) => {
      if (event.type !== "message" && event.type !== "dm") return
      window.clearTimeout(timer)
      timer = window.setTimeout(refreshSummary, 3_000)
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [bus, refreshSummary])

  const locked = featureLockHint("chat", progress)
  // 禁言到期（或管理员提前解除）后由定时器清掉；用服务端推来的时间，不在渲染里读时钟
  useEffect(() => {
    if (!mutedUntil) return
    const wait = Math.min(2_000_000_000, Math.max(0, mutedUntil.getTime() - Date.now()))
    const timer = window.setTimeout(() => setMutedUntil(null), wait)
    return () => window.clearTimeout(timer)
  }, [mutedUntil])
  const sendLock =
    locked ??
    (mutedUntil
      ? `你被禁言到 ${mutedUntil.toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}，期间不能发言。`
      : null)

  const ctx: ChatCtx = {
    meId: user.publicId,
    meName: user.username,
    notify,
    bus,
    sendLock,
    openDm: (publicId) => {
      setPeerId(publicId)
      setTab("dm")
    },
    report: (target, title) => setReporting({ target, title }),
    block: async (player) => {
      const sure = window.confirm(
        `拉黑 ${player.username}？\n你将看不到对方的发言，对方也不能私聊或关注你，双方的关注关系会被取消。`,
      )
      if (!sure) return false
      try {
        await blockPlayer(player.publicId)
        notify(`已拉黑 ${player.username}`, "success")
        return true
      } catch (error) {
        notify(errText(error), "error")
        return false
      }
    },
  }

  const unreadOf = (id: Tab): number => {
    if (!summary || id === tab) return 0
    if (id === "dm") return summary.dmUnread
    if (id === "general" || id === "pulls") return summary.channels.find((c) => c.id === id)?.unread ?? 0
    return 0
  }

  return (
    <section className="arc-page arc-page--narrow arc-page--fill chat" aria-label="聊天">
      <div className="arc-toolbar">
        <div className="arc-seg" role="tablist" aria-label="聊天分区">
          {TABS.map((item) => {
            const unread = unreadOf(item.id)
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="arc-seg__item"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {unread > 0 && (
                  <span className="arc-seg__badge">{unread > 99 ? "99+" : unread}</span>
                )}
              </button>
            )
          })}
        </div>
        <span className="arc-toolbar__spacer" />
        <span className="chat-status" data-state={socket} role="status">
          <i aria-hidden />
          {SOCKET_TEXT[socket]}
        </span>
      </div>

      <div className="arc-panel arc-panel--flush chat-panel">
        {tab === "general" && <ChannelView key="general" channel={CHAT_CHANNELS.general} ctx={ctx} />}
        {tab === "pulls" && <ChannelView key="pulls" channel={CHAT_CHANNELS.pulls} ctx={ctx} />}
        {tab === "dm" && <DmView peerId={peerId} setPeerId={setPeerId} ctx={ctx} />}
        {tab === "players" && <PlayersView ctx={ctx} />}
      </div>

      {reporting && (
        <ReportDialog
          target={reporting.target}
          title={reporting.title}
          notify={notify}
          onClose={() => setReporting(null)}
        />
      )}
    </section>
  )
}
