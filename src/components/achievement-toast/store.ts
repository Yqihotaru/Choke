import { useSyncExternalStore } from "react"

/**
 * 成就解锁通知条的全局队列：任何地方调 showAchievementToast 入队，
 * 一次只展示一条，多条按先后顺序依次播放，不重叠。
 */

export interface AchievementToastInput {
  name: string
  /** 隐藏成就用金色样式 */
  isHidden?: boolean
}

export interface AchievementToastItem {
  id: number
  name: string
  isHidden: boolean
}

/** 三段动画的时长（毫秒）：飞入、停留、飞出 */
export interface AchievementToastTiming {
  in: number
  hold: number
  out: number
}

export const DEFAULT_TOAST_TIMING: AchievementToastTiming = { in: 400, hold: 2200, out: 350 }
/** 上一条飞出后到下一条飞入前的间隔，避免两条首尾相接像连成一串 */
const GAP_MS = 160

let timing: AchievementToastTiming = { ...DEFAULT_TOAST_TIMING }
let nextId = 1
let current: AchievementToastItem | null = null
let advancing = false
const queue: AchievementToastItem[] = []
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 时长在每条开始播放时读取一次，调试时改完对下一条生效 */
export function getToastTiming(): AchievementToastTiming {
  return timing
}

export function setToastTiming(patch: Partial<AchievementToastTiming>) {
  const next = { ...timing }
  for (const key of ["in", "hold", "out"] as const) {
    const value = patch[key]
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) next[key] = value
  }
  timing = next
}

export function showAchievementToast(input: AchievementToastInput): number {
  const item: AchievementToastItem = { id: nextId++, name: input.name, isHidden: input.isHidden === true }
  if (current === null && !advancing) {
    current = item
    emit()
  } else {
    queue.push(item)
  }
  return item.id
}

/** 播放完（或被收起）后由通知条自己调用；id 对不上当前这条就忽略，防止重复推进队列 */
export function finishAchievementToast(id: number) {
  if (current?.id !== id) return
  current = null
  emit()
  if (queue.length === 0) return
  advancing = true
  window.setTimeout(() => {
    advancing = false
    current = queue.shift() ?? null
    emit()
  }, GAP_MS)
}

/** 调试用：清空队列并立刻收掉当前这条 */
export function clearAchievementToasts() {
  queue.length = 0
  current = null
  emit()
}

export function useCurrentAchievementToast(): AchievementToastItem | null {
  return useSyncExternalStore(subscribe, () => current)
}
