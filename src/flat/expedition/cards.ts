import { loadAllCards as loadAllPages } from "@/desk/expedition/cards"
import { type ApiUserCard } from "@/desk/session/api"

export interface LoadedCards {
  rows: ApiUserCard[]
  /** 服务端报告的总数；可能大于 rows.length（触发安全上限时） */
  total: number
  truncated: boolean
}

const CACHE_TTL_MS = 60_000

const cache = new Map<string, { data: LoadedCards; at: number }>()
const inFlight = new Map<string, Promise<LoadedCards>>()

async function fetchAllPages(userId: string): Promise<LoadedCards> {
  const result = await loadAllPages(userId)
  cache.set(userId, { data: result, at: Date.now() })
  return result
}

export function getCachedCards(userId: string): LoadedCards | null {
  const entry = cache.get(userId)
  if (!entry) return null
  if (Date.now() - entry.at > CACHE_TTL_MS) return null
  return entry.data
}

export function preloadAllCards(userId: string): void {
  if (getCachedCards(userId) || inFlight.has(userId)) return
  const promise = fetchAllPages(userId)
    .catch(() => ({ rows: [], total: 0, truncated: false }))
    .finally(() => {
      inFlight.delete(userId)
    })
  inFlight.set(userId, promise)
}

/** 把玩家的全部卡分页取回来（接口一页最多 60 张），按稀有度排序；命中热缓存则直接复用 */
export async function loadAllCards(userId: string, signal?: AbortSignal): Promise<LoadedCards> {
  const warm = getCachedCards(userId)
  if (warm) return warm

  let promise = inFlight.get(userId)
  if (!promise) {
    promise = fetchAllPages(userId).finally(() => {
      inFlight.delete(userId)
    })
    inFlight.set(userId, promise)
  }

  if (!signal) return promise
  if (signal.aborted) throw new DOMException("Aborted", "AbortError")
  return new Promise<LoadedCards>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"))
    signal.addEventListener("abort", onAbort, { once: true })
    promise.then(
      (res) => {
        signal.removeEventListener("abort", onAbort)
        resolve(res)
      },
      (err) => {
        signal.removeEventListener("abort", onAbort)
        reject(err)
      },
    )
  })
}
