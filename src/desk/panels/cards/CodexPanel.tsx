import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react"

import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type Rarity } from "@/card/types"

import { CardDetail } from "@/desk/panels/cards/DeskCardDetail"
import {
  defToFace,
  fetchCardCountries,
  fetchCardStats,
  fetchCodexPage,
  fetchUserCodexStats,
  type ApiCardDef,
  type ApiUserCard,
  type CodexStats,
} from "@/desk/session/api"
import { RARITY_COLOR, RARITY_SHORT } from "@/desk/lib/rarity"
import { FitArea } from "@/desk/shell/FitArea"
import { usePanel } from "@/desk/hud/HudPanel"
import { HudSelect, type HudOption } from "@/desk/hud/HudSelect"
import { toCountryOptions } from "@/desk/panels/cards/cardFilter"
import { usePageCache } from "@/desk/hud/usePageCache"
import { BookSpread } from "@/desk/panels/cards/CardBook"
import "@/desk/panels/cards/codex-panel.css"

/** 一个跨页 = 一次请求：左页筛选下面 2 排，右页整页 3 排，每排 4 张 */
const COLS = 4
const LEFT_ROWS = 2
const RIGHT_ROWS = 3
const LEFT_COUNT = COLS * LEFT_ROWS
const PAGE_SIZE = COLS * (LEFT_ROWS + RIGHT_ROWS)

const SORTS = [
  { id: "rarity", label: "稀有度" },
  { id: "pp", label: "pp" },
  { id: "name", label: "名字" },
] as const
const OWNED_FILTERS = [
  { id: "all", label: "全部" },
  { id: "owned", label: "已收集" },
  { id: "unseen", label: "未见" },
] as const

type CodexSort = (typeof SORTS)[number]["id"]
const SORT_OPTIONS: HudOption<CodexSort>[] = SORTS.map((item) => ({
  value: item.id,
  label: `按${item.label}`,
}))
type OwnedFilter = (typeof OWNED_FILTERS)[number]["id"]
/** 搜索词上限（与服务端一致） */
const QUERY_MAX = 64

interface Result {
  rows: ApiCardDef[]
  total: number
  ownedTotal: number
  error: string | null
}

function percent(owned: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((owned / total) * 1000) / 10
}

const num = (value: number) => value.toLocaleString("en-US")

function toPseudoCard(row: ApiCardDef): ApiUserCard {
  return {
    ...row,
    skillRefs: [],
    userCardId: 0,
    level: 1,
    constellation: 0,
    exp: 0,
  }
}

/**
 * 图鉴：书里的一章。左页顶上是收集进度和筛选，下面两排卡；右页三排卡。
 * 已收集的卡亮着，没见过的暗下去；只读，点卡看详情。没登录也能翻。
 */
export const CodexPanel = memo(function CodexPanel({
  userId,
}: {
  userId: string | null
}) {
  const panel = usePanel()
  const [rarity, setRarity] = useState("")
  const [query, setQuery] = useState("")
  const [deferredQuery, setDeferredQuery] = useState("")
  const [sort, setSort] = useState<CodexSort>("rarity")
  const [country, setCountry] = useState("")
  const [ownedFilter, setOwnedFilter] = useState<OwnedFilter>("all")
  const [page, setPage] = useState(0)
  const [dimUnseen, setDimUnseen] = useState(true)
  const [stats, setStats] = useState<CodexStats | null>(null)
  const countryOptions = useMemo(
    () => toCountryOptions(stats?.countries),
    [stats]
  )
  const [statsError, setStatsError] = useState<string | null>(null)
  const [statsReload, setStatsReload] = useState(0)
  const [detail, setDetail] = useState<ApiCardDef | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const onDone = () => setStatsError(null)
    const onFail = (reason: unknown) => {
      if (controller.signal.aborted) return
      setStatsError(reason instanceof Error ? reason.message : "加载统计失败")
    }

    if (!userId) {
      Promise.all([fetchCardStats(), fetchCardCountries(controller.signal)])
        .then(([statsData, countryData]) => {
          const byRarity: CodexStats["byRarity"] = {}
          for (const [key, value] of Object.entries(statsData.byRarity)) {
            byRarity[key] = { total: Number(value), owned: 0 }
          }
          setStats({
            total: Number(statsData.total),
            owned: 0,
            byRarity,
            countries: countryData.map((item) => ({
              code: item.code,
              total: Number(item.total),
              owned: 0,
            })),
          })
          onDone()
        })
        .catch(onFail)

      return () => controller.abort()
    }

    fetchUserCodexStats(userId, controller.signal)
      .then((data) => {
        setStats(data)
        onDone()
      })
      .catch(onFail)

    return () => controller.abort()
  }, [userId, panel.revision, statsReload])

  // 防抖：只有搜索词真的变了才生效并回到第 1 页（同卡册）
  useEffect(() => {
    const next = query.trim()
    if (next === deferredQuery) return
    const timer = window.setTimeout(() => {
      setDeferredQuery(next)
      setPage(0)
    }, 280)
    return () => window.clearTimeout(timer)
  }, [query, deferredQuery])

  const effectiveOwned = userId ? ownedFilter : "all"
  const key = `${userId ?? "guest"}|${rarity}|${deferredQuery}|${country}|${effectiveOwned}|${sort}|${panel.revision}`
  const loadPage = useCallback(
    async (index: number, signal: AbortSignal): Promise<Result> => {
      try {
        const pageData = await fetchCodexPage({
          userId,
          rarity,
          q: deferredQuery,
          country,
          sort,
          owned: effectiveOwned,
          limit: PAGE_SIZE,
          offset: index * PAGE_SIZE,
          signal,
        })
        return {
          rows: userId
            ? pageData.rows
            : pageData.rows.map((row) => ({ ...row, owned: false })),
          total: pageData.total,
          ownedTotal: userId ? (pageData.ownedTotal ?? 0) : 0,
          error: null,
        }
      } catch (reason) {
        if (signal.aborted) throw reason
        return {
          rows: [],
          total: 0,
          ownedTotal: 0,
          error: reason instanceof Error ? reason.message : "加载图鉴失败",
        }
      }
    },
    [userId, rarity, deferredQuery, country, effectiveOwned, sort]
  )
  // 换筛选时保留上一页、叠加载态（同卡册）；换账号 / 登录状态不复用
  const { entries: cachedPages, stale } = usePageCache(
    key,
    page,
    PAGE_SIZE,
    loadPage,
    userId ?? "guest"
  )
  const detailCard = useMemo(
    () => (detail ? toPseudoCard(detail) : null),
    [detail]
  )

  const currentResult = cachedPages.find(([index]) => index === page)?.[1]
  // 渲染期钳制页码（同卡册）
  if (currentResult && !currentResult.error && !stale) {
    const lastPage = Math.max(0, Math.ceil(currentResult.total / PAGE_SIZE) - 1)
    if (page > lastPage) setPage(lastPage)
  }
  const filterLabel = rarity
    ? rarityName(rarity as Rarity, getLocale())
    : "全部品质"
  const progress = stats ? percent(stats.owned, stats.total) : 0
  const resetPage = () => setPage(0)
  /** 任意一项筛选 / 搜索词生效：工具条上就给「清空筛选」 */
  const filtered =
    Boolean(rarity || country || query.trim() || deferredQuery) ||
    effectiveOwned !== "all"
  const clearAll = () => {
    setRarity("")
    setCountry("")
    setQuery("")
    setDeferredQuery("")
    setOwnedFilter("all")
    resetPage()
  }

  const renderPage = (index: number, result: Result | null) => {
    const current = index === page
    const ready = result !== null
    const total = result?.total ?? 0
    const ownedTotal = result?.ownedTotal ?? 0
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const poolBase = effectiveOwned === "unseen" ? total + ownedTotal : total
    const rows = result && !result.error ? result.rows : []
    const busy = current && stale

    const renderGrid = (
      list: ApiCardDef[],
      gridRows: number,
      skeleton: number
    ) => (
      <FitArea
        className="codex-fit"
        cols={COLS}
        rows={gridRows}
        gapX={10}
        gapY={12}
        slack={2}
        style={{ "--rows": gridRows } as CSSProperties}
      >
        <div
          className="bk-cards"
          style={
            {
              "--cols": COLS,
              visibility: ready ? undefined : "hidden",
            } as CSSProperties
          }
          aria-busy={!ready || busy}
        >
          {list.map((row) => (
            <CodexSlot
              key={row.id}
              row={row}
              unseen={!row.owned}
              dimmed={Boolean(userId) && !row.owned && dimUnseen}
              disabled={busy}
              onDetail={setDetail}
            />
          ))}
        </div>
        {/* 骨架只在没数据时挂 */}
        {!ready && (
          <div
            className="bk-cards codex-fit__loading"
            style={{ "--cols": COLS } as CSSProperties}
            aria-hidden
          >
            {Array.from({ length: skeleton }, (_, i) => (
              <div className="bk-slot" key={i} />
            ))}
          </div>
        )}
      </FitArea>
    )

    return (
      <BookSpread
        key={index}
        preload={!current}
        className="codex-panel"
        ready={ready}
        busy={busy}
        pager={{
          page: Math.min(index, totalPages - 1),
          pages: totalPages,
          // 旧页占位时总页数还是旧查询的
          onPage: (next: number) => {
            if (!stale) setPage(next)
          },
        }}
        left={
          <>
            <div className="codex-filters">
              <div
                className="codex-progress"
                data-tutorial-id={current ? "codex-progress" : undefined}
              >
                <div className="codex-progress__line">
                  <span className="bk-label">
                    {userId ? "收集进度" : "全部卡牌"}
                  </span>
                  <span className="bk-num">
                    {!stats
                      ? "—"
                      : userId
                        ? `${num(stats.owned)} / ${num(stats.total)} · ${progress}%`
                        : `${num(stats.total)} 张`}
                  </span>
                </div>
                <div
                  className="bk-bar"
                  role="progressbar"
                  aria-label="收集进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                  style={{ "--p": progress } as CSSProperties}
                >
                  <i />
                </div>
                {statsError && (
                  <div className="codex-stats-error" role="alert">
                    <span className="bk-error">统计加载失败：{statsError}</span>
                    <button
                      type="button"
                      className="bk-btn bk-btn--sm"
                      onClick={() => {
                        setStatsError(null)
                        setStatsReload((value) => value + 1)
                      }}
                    >
                      重试
                    </button>
                  </div>
                )}
              </div>

              <div
                className="codex-rarity"
                role="group"
                aria-label="按稀有度筛选"
              >
                <span className="codex-rarity__label">稀有度</span>
                <div className="bk-chips">
                  {RARITIES.map((item) => {
                    const tier = stats?.byRarity[item]
                    // 收集数不再占地方，鼠标停上去和读屏能看到
                    const count = tier
                      ? userId
                        ? ` · ${num(tier.owned)}/${num(tier.total)}`
                        : ` · ${num(tier.total)}`
                      : ""
                    return (
                      <button
                        key={item}
                        type="button"
                        className="bk-chip codex-rarity__chip"
                        aria-pressed={rarity === item}
                        aria-label={`${rarityName(item, getLocale())}${count}`}
                        title={`${rarityName(item, getLocale())}${count}`}
                        onClick={() => {
                          setRarity(rarity === item ? "" : item)
                          resetPage()
                        }}
                      >
                        <i
                          style={{ "--c": RARITY_COLOR[item] } as CSSProperties}
                          aria-hidden
                        />
                        {RARITY_SHORT[item]}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="codex-toolbar">
                <input
                  className="bk-input codex-toolbar__search"
                  value={query}
                  maxLength={QUERY_MAX}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索玩家名"
                  aria-label="搜索玩家名"
                />
                <HudSelect
                  className="codex-toolbar__country"
                  look="book"
                  label="国家或地区"
                  searchable
                  minWidth={260}
                  value={country}
                  options={countryOptions}
                  onChange={(next) => {
                    setCountry(next)
                    resetPage()
                  }}
                />
                <HudSelect
                  look="book"
                  label="排序"
                  minWidth={140}
                  value={sort}
                  options={SORT_OPTIONS}
                  onChange={(next) => {
                    setSort(next)
                    resetPage()
                  }}
                />
              </div>

              <div className="codex-toolbar">
                {userId && (
                  <div className="bk-seg" role="group" aria-label="收集筛选">
                    {OWNED_FILTERS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={ownedFilter === item.id}
                        onClick={() => {
                          setOwnedFilter(item.id)
                          resetPage()
                        }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
                {userId && (
                  <button
                    type="button"
                    className="bk-chip"
                    aria-pressed={dimUnseen}
                    onClick={() => setDimUnseen((value) => !value)}
                    title="未收集的卡以半透明暗化显示"
                  >
                    暗化未见
                  </button>
                )}
                {filtered && (
                  <button
                    type="button"
                    className="codex-clear"
                    onClick={clearAll}
                  >
                    清空筛选
                  </button>
                )}
                <p className="bk-note codex-count">
                  {filterLabel}{" "}
                  <b className="bk-num">{ready ? num(total) : "—"}</b> 张
                  {userId && ready && total > 0 && (
                    <>
                      {" · 已收集 "}
                      <span className="bk-num">
                        {effectiveOwned === "owned"
                          ? num(ownedTotal)
                          : `${num(ownedTotal)} / ${num(poolBase)} · ${percent(ownedTotal, poolBase)}%`}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {renderGrid(rows.slice(0, LEFT_COUNT), LEFT_ROWS, LEFT_COUNT)}
          </>
        }
        right={
          ready && result.error ? (
            <div className="bk-empty bk-error" role="alert">
              <span>图鉴读取失败：{result.error}</span>
              <button
                type="button"
                className="bk-btn"
                onClick={panel.invalidate}
              >
                重试
              </button>
            </div>
          ) : ready && rows.length === 0 ? (
            <div className="bk-empty">
              <span>当前筛选下没有符合条件的卡</span>
              {filtered && (
                <button
                  type="button"
                  className="bk-btn bk-btn--main"
                  onClick={clearAll}
                >
                  清空筛选
                </button>
              )}
            </div>
          ) : (
            renderGrid(
              rows.slice(LEFT_COUNT),
              RIGHT_ROWS,
              PAGE_SIZE - LEFT_COUNT
            )
          )
        }
      />
    )
  }

  return (
    <>
      {cachedPages.map(([index, result]) => renderPage(index, result))}
      {detailCard && (
        <CardDetail
          key={`codex-${detailCard.id}`}
          hud
          card={detailCard}
          userId={userId}
          readOnly
          onClose={() => setDetail(null)}
        />
      )}
    </>
  )
})

const CodexSlot = memo(function CodexSlot({
  row,
  unseen,
  dimmed,
  disabled,
  onDetail,
}: {
  row: ApiCardDef
  unseen: boolean
  dimmed: boolean
  /** 旧页占位（新筛选的数据还没到）：只看不点 */
  disabled: boolean
  onDetail: (row: ApiCardDef) => void
}) {
  const open = () => {
    if (!disabled) onDetail(row)
  }
  return (
    <div
      className={`codex-slot ${unseen ? "is-unseen" : ""} ${dimmed ? "is-dimmed" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={`${row.name}，${rarityName(row.rarity, getLocale())}${unseen ? "，未收集" : ""}，查看图鉴详情`}
      aria-disabled={disabled || undefined}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          open()
        }
      }}
    >
      <GameCardFace card={defToFace(row)} eager />
    </div>
  )
})
