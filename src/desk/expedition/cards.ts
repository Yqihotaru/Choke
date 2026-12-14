import { CARD_PAGE_SIZE, MAX_CARD_PAGES, fetchUserCards, type ApiUserCard, type SortOrder } from "@/desk/session/api"

export interface LoadedCards<T = ApiUserCard> {
  rows: T[]
  /** 服务端报告的总数；可能大于 rows.length（触发安全上限时） */
  total: number
  truncated: boolean
}

interface PageOptions {
  order?: SortOrder
  /** 消耗材料必须读完整本，按首批总数封顶，不接受截断结果。 */
  complete?: boolean
}

/** 整本卡册按稀有度顺序分批读取，默认保留 200 页上限。 */
export async function loadCardPages<T>(
  userId: string,
  convert: (row: ApiUserCard) => T,
  signal?: AbortSignal,
  { order, complete }: PageOptions = {},
): Promise<LoadedCards<T>> {
  const rows: T[] = []
  const seen = new Set<number>()
  let total = 0
  let page = 0
  let pageLimit = MAX_CARD_PAGES
  while (page < pageLimit) {
    signal?.throwIfAborted()
    const res = await fetchUserCards(userId, {
      sort: "rarity",
      order,
      page,
      pages: Math.min(4, pageLimit - page),
      limit: CARD_PAGE_SIZE,
      signal,
    })
    signal?.throwIfAborted()
    if (complete) {
      if (page === 0) pageLimit = Math.ceil(res.total / CARD_PAGE_SIZE)
      else if (res.total !== total) throw new Error("卡册数量已变化，请重新读取")
    }
    total = res.total
    for (const row of res.rows) {
      if (seen.has(row.userCardId)) {
        if (complete) throw new Error("卡册内容已变化，请重新读取")
        continue
      }
      seen.add(row.userCardId)
      rows.push(convert(row))
    }
    if (res.rows.length === 0 || page * CARD_PAGE_SIZE + res.rows.length >= total) break
    // 旧服务端忽略 pages，只返回一页。按照实际返回的张数前进。
    page += Math.ceil(res.rows.length / CARD_PAGE_SIZE)
  }
  if (complete && rows.length !== total) throw new Error("卡册读取不完整，请重试")
  return { rows, total, truncated: rows.length < total }
}

export function loadAllCards(userId: string, signal?: AbortSignal, options?: PageOptions) {
  return loadCardPages(userId, (row) => row, signal, options)
}
