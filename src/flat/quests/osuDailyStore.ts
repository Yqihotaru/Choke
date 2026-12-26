import { fetchOsuDaily } from "@/desk/session/api"
import type { OsuDailyView } from "@choke/shared/osu-daily"
import { nextReset, resetDayKey } from "@choke/shared/reset"

/**
 * 今日推歌的共享状态，按账号分开存。首页小条、任务页推歌卡、推歌页订阅同一份：
 * 在哪一页点的检查，结果、冷却和「正在检查」别处都看得到，查到一半换页也不丢。
 * 到点换歌也在这里管：有页面开着就盯着换歌时间，过点了重新取。
 */
export interface OsuDailyState {
  /** 还没取到、取不到时是 null */
  view: OsuDailyView | null
  /** 最近一次没取回来 */
  failed: boolean
  /** 冷却结束的本机时间；没在冷却是 0 */
  cooldownUntil: number
  busy: "check" | "claim" | null
  /** 今天的成绩变了（或可能变了）就加 1，排行榜据此重新取 */
  scoreRev: number
  /** 已过期的重置日；取到新歌就清掉 */
  expiredDay: string | null
}

const EMPTY: OsuDailyState = {
  view: null,
  failed: false,
  cooldownUntil: 0,
  busy: null,
  scoreRev: 0,
  expiredDay: null,
}

/** 没取到今天的歌：第一次隔这么久再取，之后每次翻倍，最长 RETRY_MAX_MS */
const RETRY_FIRST_MS = 30_000
const RETRY_MAX_MS = 10 * 60_000

interface Entry {
  state: OsuDailyState
  /** 只认最后发出的那次读取：更早发出的带回来的是旧数据 */
  seq: number
  loading: boolean
  /** 换歌时间；首次取数失败时按本机时间排一次换日刷新 */
  dueAt: number
  /** 最早什么时候可以再自动取 */
  retryAt: number
  wait: number
  /** 有几个页面正开着 */
  watchers: number
}

const entries = new Map<string, Entry>()
const listeners = new Set<() => void>()

function entryOf(userId: string): Entry {
  let entry = entries.get(userId)
  if (!entry) {
    entry = {
      state: EMPTY,
      seq: 0,
      loading: false,
      dueAt: nextReset("daily", Date.now()),
      retryAt: 0,
      wait: RETRY_FIRST_MS,
      watchers: 0,
    }
    entries.set(userId, entry)
  }
  return entry
}

export function subscribeOsuDaily(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** userId = null 表示任务功能没解锁，不取也不显示 */
export function getOsuDaily(userId: string | null): OsuDailyState {
  return (userId !== null && entries.get(userId)?.state) || EMPTY
}

export function patchOsuDaily(userId: string, patch: Partial<OsuDailyState>) {
  const entry = entryOf(userId)
  entry.state = { ...entry.state, ...patch }
  for (const listener of listeners) listener()
}

/** 没取到新歌也得撤下旧歌和当天的榜。 */
function expired({ dueAt }: Entry): Partial<OsuDailyState> {
  return { view: null, expiredDay: resetDayKey(dueAt - 1) }
}

function scheduleRetry(entry: Entry, now: number) {
  entry.retryAt = now + entry.wait
  entry.wait = Math.min(entry.wait * 2, RETRY_MAX_MS)
}

/** 取今天的歌、通过没有、还要冷却多久。不会抛错，失败记在 failed 里 */
export async function loadOsuDaily(userId: string): Promise<void> {
  const entry = entryOf(userId)
  const id = ++entry.seq
  entry.loading = true
  const startedAt = Date.now()
  const due = entry.dueAt <= startedAt
  const retryScheduled = due || (entry.state.failed && entry.state.view === null)
  if (retryScheduled) scheduleRetry(entry, startedAt)
  if (due) {
    if (entry.state.expiredDay === null) patchOsuDaily(userId, { ...expired(entry), failed: false })
  }
  try {
    const view = await fetchOsuDaily(userId)
    if (id !== entry.seq) return
    const now = Date.now()
    if (entry.state.view && view.day < entry.state.view.day) return
    entry.dueAt = Date.parse(view.resetsAt)
    if (entry.dueAt <= now || (entry.state.expiredDay !== null && view.day <= entry.state.expiredDay)) {
      // 重置前发出的请求可能现在才回来；不能把旧歌、成绩或冷却放回去。
      if (!retryScheduled) scheduleRetry(entry, now)
      patchOsuDaily(userId, { view: null, failed: true, expiredDay: entry.state.expiredDay ?? view.day })
      return
    }
    entry.retryAt = 0
    entry.wait = RETRY_FIRST_MS
    patchOsuDaily(userId, {
      view,
      failed: false,
      expiredDay: null,
      cooldownUntil:
        view.cooldownSeconds > 0 ? now + view.cooldownSeconds * 1000 : 0,
    })
  } catch {
    if (id !== entry.seq) return
    const now = Date.now()
    if (!retryScheduled && (entry.state.view === null || entry.dueAt <= now)) scheduleRetry(entry, now)
    // 今天的歌取到过就接着显示；已经过点的撤下，等下一次自动重取
    patchOsuDaily(userId, {
      failed: true,
      ...(entry.dueAt <= now && entry.state.expiredDay === null ? expired(entry) : null),
    })
  } finally {
    if (id === entry.seq) entry.loading = false
  }
}

/**
 * 页面开着的时候盯着换歌时间，返回停止函数。
 * 每秒只比一次时间，不触发重画。不用一个定到 4 点的长定时器：电脑睡眠时它会停走，醒来不会准时响。
 * 标签页在后台时浏览器会放慢计时器，所以回到前台立刻补查一次
 */
export function watchOsuDaily(userId: string): () => void {
  const entry = entryOf(userId)
  // 隔了一夜再进来：昨天的歌先撤下，等这次取回来
  if (entry.watchers === 0 && entry.state.view && entry.dueAt <= Date.now())
    patchOsuDaily(userId, { ...expired(entry), failed: false })
  entry.watchers += 1
  const tick = () => {
    const now = Date.now()
    const due = entry.dueAt <= now
    if (entry.loading) {
      if (due && entry.state.view) patchOsuDaily(userId, { ...expired(entry), failed: false })
      return
    }
    if ((due || (entry.state.failed && entry.state.view === null)) && entry.retryAt <= now)
      void loadOsuDaily(userId)
  }
  const timer = window.setInterval(tick, 1000)
  document.addEventListener("visibilitychange", tick)
  return () => {
    entry.watchers -= 1
    window.clearInterval(timer)
    document.removeEventListener("visibilitychange", tick)
  }
}
