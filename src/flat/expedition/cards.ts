import { loadCardPages, type LoadedCards } from "@/desk/expedition/cards"
import { toExpeditionRow, type PoolRow } from "@/desk/expedition/poolRows"

const CACHE_TTL_MS = 60_000

/** 只在这次远征大厅与准备页之间共享。离开页面、切号或开始远征时释放。 */
export function createCardPool(userId: string) {
  let cached: LoadedCards<PoolRow> | null = null
  let expires = 0
  let pending: Promise<LoadedCards<PoolRow>> | null = null
  let controller: AbortController | null = null

  function current() {
    return Date.now() < expires ? cached : null
  }

  function load() {
    const warm = current()
    if (warm) return Promise.resolve(warm)
    if (pending) return pending
    const request = new AbortController()
    controller = request
    pending = loadCardPages(userId, toExpeditionRow, request.signal)
      .then((result) => {
        request.signal.throwIfAborted()
        cached = result
        expires = Date.now() + CACHE_TTL_MS
        return result
      })
      .finally(() => {
        if (controller === request) {
          controller = null
          pending = null
        }
      })
    return pending
  }

  function clear() {
    controller?.abort()
    controller = null
    pending = cached = null
  }

  return { current, load, clear }
}
