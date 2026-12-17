import { useSyncExternalStore } from "react"

import raw from "./script.json"

/**
 * 毕业后的首次打开提示：玩家第一次打开某个面板时，阿圈在面板顶上说一两句。
 *
 * 服务端的教程状态机不管这里；看过哪些只存在本机 localStorage，按账号分开。
 * 台词在 script.json 的 hints 段里；flat- 开头的几条给扁平界面用（不提桌面物件）。
 */
export type HintId = keyof typeof raw.hints

export const HINT_LINES = Object.fromEntries(
  Object.entries(raw.hints).map(([id, hint]) => [id, hint.lines])
) as Record<HintId, string[]>

export function isHintId(id: string): id is HintId {
  return id in raw.hints
}

const STORAGE_PREFIX = "choke.hints.v1:"
const CHANGE_EVENT = "choke-hints-change"

/**
 * 旧的 12 步导览（choke.tour.v1）里讲过某个面板的账号，新提示当作已读。
 * 全部看完或跳过的账号，这些步骤都在里面，所以一条也不会再弹。
 */
const OLD_TOUR_PREFIX = "choke.tour.v1:"
const OLD_TOUR_STEPS: Partial<Record<HintId, string[]>> = {
  backpack: ["backpack-intro"],
  battle: ["expedition-intro"],
  codex: ["codex-intro"],
  market: ["market-intro", "market-locked"],
  "market-locked": ["market-intro", "market-locked"],
  account: ["account-intro"],
  quests: [],
  shop: [],
  mail: [],
}

function readList(key: string): string[] {
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return []
    const parsed = JSON.parse(stored) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : []
  } catch {
    return []
  }
}

/** 这条提示这个账号看过没有（非 hook 版，挑「下一条该讲哪条」时用） */
export function isHintSeen(userId: string, id: HintId): boolean {
  return isSeen(userId, id)
}

function isSeen(userId: string, id: HintId): boolean {
  if (readList(STORAGE_PREFIX + userId).includes(id)) return true
  const oldTour = readList(OLD_TOUR_PREFIX + userId)
  return (OLD_TOUR_STEPS[id] ?? []).some((step) => oldTour.includes(step))
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGE_EVENT, listener)
  window.addEventListener("storage", listener)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    window.removeEventListener("storage", listener)
  }
}

/** 这条提示这个账号看过没有；没登录当作看过 */
export function useHintSeen(userId: string | null, id: HintId): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (userId ? isSeen(userId, id) : true),
    () => true
  )
}

export function markHintSeen(userId: string, id: HintId) {
  const key = STORAGE_PREFIX + userId
  const seen = readList(key)
  if (seen.includes(id)) return
  try {
    localStorage.setItem(key, JSON.stringify([...seen, id]))
  } catch {
    // 隐私模式 / 存储已满：本次会话内照常收起，下次进来会再看到
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}
