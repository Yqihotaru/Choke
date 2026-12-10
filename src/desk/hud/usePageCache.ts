import { useEffect, useRef, useState } from "react"

import { onIdle } from "@/lib/idle"

import { usePanel } from "./HudPanel"

interface PageCacheState<T> {
  key: string
  /** 同一 scope 内换 key（换筛选 / 搜索 / 排序）时，新数据到之前继续展示上一份 */
  scope: string
  /** 写入缓存时的当前页 */
  page: number
  pages: Map<number, T>
}

/**
 * 分页数据缓存：先拿当前页，面板展开动画播完、浏览器空闲时再预取前后各一页，
 * 翻页时直接用缓存。key 变了（换筛选、换账号、数据失效）整份缓存作废。
 * 返回当前页和缓存里相邻的页（按页码排序），没加载完的当前页是 null；最多三页，翻多少次都不会堆积。
 *
 * scope 相同而 key 变了时（例如同一账号换了筛选），新一页到之前把上一份的当前页顶上来（stale = true），
 * 由界面叠一层「加载中」，不再整页闪成空骨架。scope 不同（换账号）照旧清空。
 */
export function usePageCache<T extends { total: number }>(
  key: string,
  page: number,
  pageSize: number,
  load: (page: number, signal: AbortSignal) => Promise<T>,
  scope = ""
): { entries: [number, T | null][]; stale: boolean } {
  const { whenIdle } = usePanel()
  const [cache, setCache] = useState<PageCacheState<T>>(() => ({
    key: "",
    scope: "",
    page: 0,
    pages: new Map(),
  }))
  const latest = useRef(cache)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    if (latest.current.key !== key)
      latest.current = { key, scope, page, pages: new Map() }
    const get = async (index: number) => {
      const cached = latest.current.pages.get(index)
      if (cached) return cached
      const result = await load(index, controller.signal)
      if (controller.signal.aborted) return null
      const pages = new Map(latest.current.pages)
      pages.set(index, result)
      for (const other of pages.keys())
        if (Math.abs(other - page) > 1) pages.delete(other)
      latest.current = { key, scope, page, pages }
      setCache(latest.current)
      return result
    }
    void get(page)
      .then(async (current) => {
        if (!current) return
        await whenIdle()
        if (controller.signal.aborted) return
        const count = Math.max(1, Math.ceil(current.total / pageSize))
        onIdle(() => {
          if (controller.signal.aborted) return
          void Promise.all(
            [page - 1, page + 1]
              .filter((index) => index >= 0 && index < count)
              .map(get)
          ).catch((error: unknown) => {
            if (!controller.signal.aborted) throw error
          })
        }, 1000)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) throw error
      })
    return () => controller.abort()
  }, [key, page, pageSize, load, whenIdle, scope])
  if (cache.key !== key) {
    const previous =
      key && cache.key && cache.scope === scope
        ? cache.pages.get(cache.page)
        : undefined
    return previous
      ? { entries: [[page, previous]], stale: true }
      : { entries: [[page, null]], stale: false }
  }
  const entries: [number, T | null][] = [
    [page, cache.pages.get(page) ?? null],
    ...Array.from(cache.pages).filter(
      ([index]) => index !== page && Math.abs(index - page) <= 1
    ),
  ]
  return { entries: entries.sort(([a], [b]) => a - b), stale: false }
}
