import { fetchUserCards, type ApiUserCard } from "@/desk/session/api"

export interface LoadedCards {
  rows: ApiUserCard[]
  /** 服务端报告的总数；可能大于 rows.length（触发安全上限时） */
  total: number
  truncated: boolean
}

const PAGE_SIZE = 60
/** 安全上限：正常账号远低于这个数；防止 total 异常时无限翻页 */
const MAX_PAGES = 200
/** 第一页回来知道总数后，其余页同时在途的请求数 */
const CONCURRENCY = 6

/** 把玩家的全部卡分页取回来（接口一页最多 60 张），按稀有度排序；第一页拿到总数后其余页并行取 */
export async function loadAllCards(userId: string, signal?: AbortSignal): Promise<LoadedCards> {
  const first = await fetchUserCards(userId, { sort: "rarity", page: 0, limit: PAGE_SIZE, signal })
  const total = first.total
  const pageCount = Math.min(MAX_PAGES, Math.ceil(total / PAGE_SIZE))
  const pages: ApiUserCard[][] = [first.rows]

  let next = 1
  const worker = async () => {
    while (next < pageCount) {
      const page = next++
      const res = await fetchUserCards(userId, { sort: "rarity", page, limit: PAGE_SIZE, signal })
      pages[page] = res.rows
    }
  }
  await Promise.all(Array.from({ length: Math.max(0, Math.min(CONCURRENCY, pageCount - 1)) }, worker))

  // 翻页期间有卡进出会让相邻页错位，按实例 id 去重
  const seen = new Set<number>()
  const rows: ApiUserCard[] = []
  for (const page of pages) {
    for (const row of page ?? []) {
      if (seen.has(row.userCardId)) continue
      seen.add(row.userCardId)
      rows.push(row)
    }
  }
  return { rows, total, truncated: rows.length < total }
}
