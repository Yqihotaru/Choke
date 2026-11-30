import { useSyncExternalStore } from "react"

import raw from "./script.json"
import type { TutorialScript } from "./types"

/**
 * 毕业后的界面导览：每个界面讲一次。
 *
 * 服务端的教程状态机不管这里；进度只存在本机 localStorage，按账号分开。
 * 台本在 script.json 的 tour 段里。
 */
export const TOUR_STEP_ORDER = raw.tour.steps as string[]

export type TourScript = TutorialScript & {
  /** 只在这个功能已解锁时讲（点不开的界面不能让玩家去点） */
  onlyIfUnlocked?: "market"
  /** 只在这个功能没解锁时讲 */
  onlyIfLocked?: "market"
}

export const TOUR_SCRIPTS = raw.tour.scripts as Record<string, TourScript>

export interface TourContext {
  marketUnlocked: boolean
}

function applies(id: string, ctx: TourContext): boolean {
  const script = TOUR_SCRIPTS[id]
  if (script?.onlyIfUnlocked === "market" && !ctx.marketUnlocked) return false
  if (script?.onlyIfLocked === "market" && ctx.marketUnlocked) return false
  return true
}

/** 这个账号实际会走的导览步骤 */
export function tourStepsFor(ctx: TourContext): string[] {
  return TOUR_STEP_ORDER.filter((id) => applies(id, ctx))
}

const STORAGE_PREFIX = "choke.tour.v1:"
const CHANGE_EVENT = "choke-tour-change"

function readDone(userId: string): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_PREFIX + userId)
    if (!stored) return []
    const parsed = JSON.parse(stored) as unknown
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

function writeDone(userId: string, done: string[]) {
  try {
    localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(done))
  } catch {
    // 隐私模式 / 存储已满：本次会话内仍然有效，下次进来会再看到
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** 还没看过的第一个导览步骤；全部看完或跳过了返回 null */
function nextStepOf(userId: string | null, ctx: TourContext): string | null {
  if (!userId) return null
  const done = readDone(userId)
  return tourStepsFor(ctx).find((id) => !done.includes(id)) ?? null
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGE_EVENT, listener)
  window.addEventListener("storage", listener)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    window.removeEventListener("storage", listener)
  }
}

/** 当前该讲的导览步骤；没有或已经看完返回 null */
export function useTourStep(userId: string | null, ctx: TourContext): string | null {
  return useSyncExternalStore(
    subscribe,
    () => nextStepOf(userId, ctx),
    () => null,
  )
}

export function markTourStepDone(userId: string, id: string) {
  const done = readDone(userId)
  if (done.includes(id)) return
  writeDone(userId, [...done, id])
}

/** 跳过整段导览：剩下的步骤全部记为看过 */
export function skipTour(userId: string) {
  writeDone(userId, [...new Set([...readDone(userId), ...TOUR_STEP_ORDER])])
}
