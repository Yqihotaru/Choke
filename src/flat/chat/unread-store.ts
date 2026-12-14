import { useEffect, useEffectEvent, useSyncExternalStore } from "react"

import { useFlat } from "@/flat/context"

import { fetchChannels, type ChannelSummary } from "./api"

/**
 * 导航上的聊天角标：频道和私聊的未读总数。打开或最小化时由推送触发更新，
 * 有订阅者时每分钟取一次，页面切回前台再取一次；在聊天页里读完消息后调 refreshChatBadge()。
 */
interface ChatBadgeState {
  owner: string | null
  unread: number
  /** 有人 @ 我或者私聊我：角标用醒目的颜色 */
  urgent: boolean
  channels: ChannelSummary[]
  dmUnread: number
}

const EMPTY: ChatBadgeState = { owner: null, unread: 0, urgent: false, channels: [], dmUnread: 0 }
const POLL_MS = 60_000

let state = EMPTY
let seq = 0
const listeners = new Set<() => void>()
let timer: number | undefined

function set(next: ChatBadgeState) {
  state = next
  for (const listener of listeners) listener()
}

async function load(owner: string, id: number) {
  try {
    const { channels, dmUnread } = await fetchChannels()
    if (id !== seq || state.owner !== owner) return
    const channelUnread = channels.reduce((sum, channel) => sum + channel.unread, 0)
    const mentions = channels.reduce((sum, channel) => sum + channel.mentions, 0)
    set({ owner, channels, dmUnread, unread: channelUnread + dmUnread, urgent: mentions + dmUnread > 0 })
  } catch {
    // 角标取不到就保持原样，下一轮再试
  }
}

export function refreshChatBadge(): Promise<void> {
  const owner = state.owner
  if (!owner) return Promise.resolve()
  seq += 1
  return load(owner, seq)
}

function onVisible() {
  if (document.visibilityState === "visible") void refreshChatBadge()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshChatBadge()
    }, POLL_MS)
    document.addEventListener("visibilitychange", onVisible)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }
}

const getSnapshot = () => state

export function useChatBadge() {
  const { user } = useFlat()
  const owner = user.id
  useEffect(() => {
    if (state.owner === owner) return
    seq += 1
    set({ ...EMPTY, owner })
    void refreshChatBadge()
  }, [owner])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return snapshot.owner === owner ? snapshot : EMPTY
}

/** 频道和私聊按会话挂载。切回前台时补报后台收到的最后一条。 */
export function useMarkRead(lastId: number | undefined, mark: (id: number) => Promise<unknown>) {
  const submit = useEffectEvent((id: number) => mark(id))
  useEffect(() => {
    if (!lastId) return
    let timer: number | undefined
    const schedule = () => {
      window.clearTimeout(timer)
      if (document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return
      timer = window.setTimeout(() => {
        if (document.querySelector("dialog[open]")) return
        document.removeEventListener("visibilitychange", schedule)
        document.removeEventListener("close", schedule, true)
        if (document.visibilityState === "visible") void submit(lastId).catch(() => undefined)
      }, 600)
    }
    document.addEventListener("visibilitychange", schedule)
    document.addEventListener("close", schedule, true)
    schedule()
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", schedule)
      document.removeEventListener("close", schedule, true)
    }
  }, [lastId])
}
