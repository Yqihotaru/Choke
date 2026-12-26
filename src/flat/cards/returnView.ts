import { cameFromCardPage } from "@/flat/router"

/**
 * 从完整详情页返回时恢复原来的样子。
 * 离开前存一份在内存里，并在当前这条历史记录上打个标记；回到带标记的那条记录、
 * 且上一页确实是完整详情页时才读得到。刷新、从导航重新进来都读不到，页面就是默认样子。
 */
export type ReturnPage = "album" | "deck"

interface SavedView {
  key: string
  userId: string
  view: unknown
}

const saved = new Map<ReturnPage, SavedView>()

export function saveReturnView<T>(
  page: ReturnPage,
  userId: string,
  view: T
): void {
  const key = `${page}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`
  saved.set(page, { key, userId, view })
  window.history.replaceState({ ...window.history.state, returnView: key }, "")
}

/** 纯读取，可在 useState 初始化里反复调用；不是从完整详情页返回时给 null */
export function readReturnView<T>(page: ReturnPage, userId: string): T | null {
  const entry = saved.get(page)
  if (!entry || entry.userId !== userId) return null
  if (window.history.state?.returnView !== entry.key) return null
  return cameFromCardPage() ? (entry.view as T) : null
}
