import { useEffect, useSyncExternalStore } from "react"

import { fetchPrivateTradeSummary } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { featureLockHint } from "@/tutorial/unlocks"

/**
 * 私下交易的小红点：别人发给我、还没处理的请求数。侧栏、底部 Dock、「更多」页和市场页签读同一份。
 * 服务端不推送：有订阅者时每分钟取一次，页面切回前台再取一次；自己处理完请求后调 refreshTradeBadge()。
 */
interface TradeBadgeState {
  owner: string | null
  incoming: number
}

const EMPTY: TradeBadgeState = { owner: null, incoming: 0 }
const POLL_MS = 60_000

let state = EMPTY
let seq = 0
const listeners = new Set<() => void>()
let timer: number | undefined

function set(next: TradeBadgeState) {
  state = next
  for (const listener of listeners) listener()
}

async function load(owner: string, id: number) {
  try {
    const { incoming } = await fetchPrivateTradeSummary(owner)
    if (id === seq && state.owner === owner) set({ owner, incoming })
  } catch {
    // 红点取不到就保持原样，下一轮再试
  }
}

/** 重新取一次；处理完请求、发起交易之后调 */
export function refreshTradeBadge(): Promise<void> {
  const owner = state.owner
  if (!owner) return Promise.resolve()
  seq += 1
  return load(owner, seq)
}

/** 市场页拿到完整列表后直接对账，省一次请求 */
export function applyTradeBadge(owner: string, incoming: number) {
  if (state.owner !== owner || state.incoming === incoming) return
  seq += 1
  set({ owner, incoming })
}

function onVisible() {
  if (document.visibilityState === "visible") void refreshTradeBadge()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshTradeBadge()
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

/** 待处理的收到请求数；市场没解锁（游客、没绑定）时不请求，一直是 0 */
export function useIncomingTrades(): number {
  const { user, progress } = useFlat()
  const owner = featureLockHint("market", progress) === null ? user.id : null
  useEffect(() => {
    if (state.owner === owner) return
    seq += 1
    set({ ...EMPTY, owner })
    void refreshTradeBadge()
  }, [owner])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return snapshot.owner === owner ? snapshot.incoming : 0
}
