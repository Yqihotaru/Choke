import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { fetchUserCards, type ApiUserCard } from "@/desk/session/api"
import { getLocale } from "@/i18n/locale"
import { translate } from "@/i18n/messages"

/** 接口一页最多 60 张 */
export const CARD_PAGE_SIZE = 60
/** 刷新时最多重取前几页；滚得比这更深的部分，刷新后需要重新往下翻 */
const RELOAD_MAX_PAGES = 10
/** 刷新时同时在途的请求数 */
const CONCURRENCY = 4

export type PagedCardParams = Omit<
  NonNullable<Parameters<typeof fetchUserCards>[1]>,
  "page" | "limit" | "signal" | "ids"
>

interface PagedState {
  key: string
  rows: ApiUserCard[]
  total: number
  /** 已经取回的页数，下一页从这里接着翻 */
  pageCount: number
  error: string | null
  moreFailed: boolean
}

function mergeRows(base: readonly ApiUserCard[], extra: readonly ApiUserCard[]) {
  const seen = new Set(base.map((row) => row.userCardId))
  return [...base, ...extra.filter((row) => !seen.has(row.userCardId))]
}

/**
 * 卡册的服务端分页：筛选、排序、折叠重复都交给接口，只取用得到的几页。
 * 条件变了从第一页重来；滚到底再 loadMore；reload 会保留已经翻开的前几页。
 * params 传 null 表示暂停（例如改走全量本地模式）。
 */
export function usePagedCards(userId: string, params: PagedCardParams | null) {
  const key = params ? JSON.stringify([userId, params]) : null
  const [state, setState] = useState<PagedState | null>(null)
  const [revision, setRevision] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const stateRef = useRef<PagedState | null>(null)
  const moreRef = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    stateRef.current = state
  })

  useEffect(() => {
    if (!key) return
    const [uid, p] = JSON.parse(key) as [string, PagedCardParams]
    const controller = new AbortController()
    const { signal } = controller
    const prev = stateRef.current
    const wanted = prev?.key === key ? prev.pageCount : 1
    const fetchPage = (page: number) =>
      fetchUserCards(uid, { ...p, page, limit: CARD_PAGE_SIZE, signal })

    void (async () => {
      try {
        const first = await fetchPage(0)
        const pageCount = Math.max(
          1,
          Math.min(
            RELOAD_MAX_PAGES,
            wanted,
            Math.ceil(first.total / CARD_PAGE_SIZE)
          )
        )
        const chunks: ApiUserCard[][] = [first.rows]
        let next = 1
        const worker = async () => {
          while (next < pageCount) {
            const page = next++
            chunks[page] = (await fetchPage(page)).rows
          }
        }
        await Promise.all(
          Array.from(
            { length: Math.max(0, Math.min(CONCURRENCY, pageCount - 1)) },
            worker
          )
        )
        if (signal.aborted) return
        setState({
          key,
          rows: mergeRows([], chunks.flat()),
          total: first.total,
          pageCount,
          error: null,
          moreFailed: false,
        })
      } catch (error) {
        if (signal.aborted) return
        setState({
          key,
          rows: [],
          total: 0,
          pageCount: 0,
          error:
            error instanceof Error
              ? error.message
              : translate(getLocale(), "common.loadFail"),
          moreFailed: false,
        })
      }
    })()

    return () => {
      controller.abort()
      moreRef.current?.abort()
    }
  }, [key, revision])

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  /** 取下一页追加到末尾；auto 调用在上次失败后不再自动重试，要用户点重试（force） */
  const loadMore = useCallback(
    (force = false) => {
      const current = stateRef.current
      if (!key || !current || current.key !== key || current.error) return
      if (current.rows.length >= current.total || moreRef.current) return
      if (current.moreFailed && !force) return
      const [uid, p] = JSON.parse(key) as [string, PagedCardParams]
      const controller = new AbortController()
      moreRef.current = controller
      setLoadingMore(true)
      if (current.moreFailed)
        setState((prev) =>
          prev?.key === key ? { ...prev, moreFailed: false } : prev
        )
      fetchUserCards(uid, {
        ...p,
        page: current.pageCount,
        limit: CARD_PAGE_SIZE,
        signal: controller.signal,
      })
        .then((res) => {
          if (controller.signal.aborted) return
          setState((prev) =>
            prev?.key === key
              ? {
                  ...prev,
                  rows: mergeRows(prev.rows, res.rows),
                  // 翻页期间卡被分解了：空页就把总数收回到已有的数量，避免无限往下翻
                  total: res.rows.length === 0 ? prev.rows.length : res.total,
                  pageCount: prev.pageCount + 1,
                }
              : prev
          )
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setState((prev) =>
            prev?.key === key ? { ...prev, moreFailed: true } : prev
          )
        })
        .finally(() => {
          if (moreRef.current === controller) {
            moreRef.current = null
            setLoadingMore(false)
          }
        })
    },
    [key]
  )

  const ready = key !== null && state?.key === key
  return {
    /** 条件的指纹；变了说明是另一份列表，滚动位置该回顶 */
    key,
    rows: ready ? state.rows : undefined,
    total: ready ? state.total : undefined,
    error: ready ? state.error : null,
    hasMore: ready && state.rows.length < state.total,
    loadingMore,
    moreFailed: ready && state.moreFailed,
    loadMore,
    reload,
  }
}
