import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { GiTwoCoins } from "react-icons/gi"
import {
  LuChevronRight,
  LuLock,
  LuRefreshCw,
  LuSearchX,
  LuStore,
  LuTag,
} from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type Rarity } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  ApiError,
  buyMarketListing,
  fetchMarketHistory,
  fetchMarketPage,
  fetchOwnBids,
  fetchOwnListings,
  toFace,
  unlistMarketCard,
  type MarketCardType,
  type MarketListing,
  type MarketSort,
  type OwnMarketListing,
} from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { formatPublicId } from "@/lib/publicId"
import { rarityName } from "@/i18n/rarity"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"
import {
  constellationCap,
  isHeroCardId,
  levelCap,
} from "@choke/shared/progression"

import { CardDetailDialog, cardArchiveRows } from "../cards/CardDetailView"
import { CardSearch, useCardPageSize, useCardSearch } from "../cards/CardPages"
import { useFlat } from "../context"
import { Link } from "../Link"
import { refreshQuests } from "../quests/store"
import { FLAT_ROUTES, BIDS_PATH, OWN_LISTINGS_PATH, TRADES_PATH, useRouteSearch } from "../router"
import { AnimatedNumber } from "../ui/AnimatedNumber"
import { cue } from "../ui/cue"
import { FlatSelect } from "../ui/FlatSelect"
import {
  prefersReducedMotion,
  usePhaseSwitch,
  useReducedMotion,
  useStickyData,
  type SwitchPhase,
} from "../ui/motion"
import { RefetchWhenDue } from "../ui/time"
import { useResource } from "../ui/useResource"
import { HitBurst, WbCount, WbHead, WbTabs, WbWatermark } from "../ui/Workbench"
import { WB_THEMES } from "../ui/workbenchThemes"
import { BidsView } from "./BidsView"
import { TradesView } from "./TradesView"
import { useIncomingTrades } from "./trade-store"
import { MarketPager, PageCount, RARITY_TIER, EXPIRY } from "./MarketPager"
import "./market.css"

const COINS = new Intl.NumberFormat("en-US")
const SELL_PATH = `${FLAT_ROUTES.album}?mode=list`

/** 在售 ⇄ 我的挂单：旧卡先退这么久，再换视图重挂（L2） */
const VIEW_EXIT_MS = 200
/** 成交 / 下架回包后弹窗多停这么久：印章落定 + 命中光环；Esc / 关闭键可直接跳过 */
const SETTLE_MS = 560
/** 印章约在 60% 处落定（ui-stamp-in 420ms），命中光环跟着炸开 */
const STAMP_BURST_MS = 220
/** 离架飞收时长：放完才重取，剩下的卡再 FLIP 补位 */
const LEAVE_MS = 320
/** 卡面倾角上限（度） */
const TILT_DEG = 6
/** 成交补位（FLIP）时长；同一次补位里新补进来的卡晚这么久再浮起 */
const FLIP_MS = 360
const FLIP_ARRIVE_DELAY_MS = 120
const FLIP_EASE = "cubic-bezier(0.22, 1, 0.36, 1)"

type View = "public" | "own" | "bids" | "trades"
type Selection =
  | { kind: "public"; listing: MarketListing }
  | { kind: "own"; listing: OwnMarketListing }
type TradeError = { text: string; gone: boolean }
type SettleKind = "bought" | "unlisted"
type Settle = { kind: SettleKind; id: number; message: string }
/** 展架重挂时怎么进场：page 随页面进场、switch 换视图 / 换筛选、slide 翻页 */
type EnterMode = "page" | "switch" | "slide"
type PageDir = "next" | "prev"

/** 网格挂载后的进场窗口：窗口内逐张浮起 / 滑入，之后的重排（成交补位、刷新）不再重放进场 */
const ENTER_WINDOW_MS: Record<EnterMode, number> = {
  page: 1600,
  switch: 800,
  slide: 760,
}

/** 公开页的一页结果，带上它属于哪组查询、第几页：展架按它决定要不要重挂、往哪边滑 */
interface ShelfPage {
  rows: MarketListing[]
  total: number
  page: number
  query: string
}

/**
 * 市场：远征工作台全宽版。上面一整块磨砂头舱（大字页签 + 件数 + 上架键，下排筛选），
 * 下面 6 × 3 展架直接落在页面上，不再包进工作台板（板的内边距会把 1280 宽下的六列挤成五列）。
 * 页名在顶栏面包屑（绿色），这里不放大标题。游客只读浏览：能看、能查成交参考，不能买
 */
export function MarketPage() {
  const { user, progress, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const reduced = useReducedMotion()
  const viewParam = new URLSearchParams(useRouteSearch()).get("view")
  const view: View =
    viewParam === "own"
      ? "own"
      : viewParam === "bids"
        ? "bids"
        : viewParam === "trades"
          ? "trades"
          : "public"
  const incomingTrades = useIncomingTrades()
  // 页签点下去就补间；展架先退 200ms 再按新视图重挂
  const { shown: shownView, phase: viewPhase } = usePhaseSwitch(
    view,
    VIEW_EXIT_MS
  )
  const lock = featureLockHint("market", progress)
  const lockTag = featureLockTag("market", progress)
  const [search, setSearch] = useState("")
  const [rarity, setRarity] = useState<Rarity | "">("")
  const [type, setType] = useState<MarketCardType | "">("")
  const [sort, setSort] = useState<MarketSort>("new")
  const [selected, setSelected] = useState<Selection | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TradeError | null>(null)
  const [settle, setSettle] = useState<Settle | null>(null)
  /** 刚成交 / 下架、正在离架的那张；reloaded = 已经发出重取，等新数据回来再清掉 */
  const [leaving, setLeaving] = useState<{
    id: number
    reloaded: boolean
  } | null>(null)
  const [enter, setEnter] = useState<{ mode: EnterMode; dir: PageDir }>({
    mode: "page",
    dir: "next",
  })
  const [spinning, setSpinning] = useState(false)
  const [lastShown, setLastShown] = useState(shownView)
  const inFlight = useRef(false)
  /** 正在停顿确认的挂单 id：定时器和 Esc 谁先到谁收尾，另一个不再重复 */
  const settling = useRef<number | null>(null)
  const timers = useRef(new Set<number>())
  const resultsRef = useRef<HTMLElement>(null)
  // 宽屏一排六张、三排正好一页
  const limit = useCardPageSize(18, 8)
  const q = useCardSearch(search)
  const typing = search.trim() !== q
  const [paging, setPaging] = useState({ page: 0, limit })
  const page = paging.limit === limit ? paging.page : 0
  const loadPublic = useCallback(
    (signal: AbortSignal) =>
      fetchMarketPage({
        q,
        rarity,
        type,
        sort,
        limit,
        offset: page * limit,
        signal,
      }).then((result): ShelfPage => ({
        rows: result.rows,
        total: result.total,
        page,
        query: [q, rarity, type, sort, limit].join("\n"),
      })),
    [q, rarity, type, sort, limit, page]
  )
  const loadOwn = useCallback(
    (signal: AbortSignal) => fetchOwnListings(user.id, signal),
    [user.id]
  )
  const listed = useResource(view === "public" && !typing ? loadPublic : null)
  // 我的挂单一直取：页签上的计数要用它的条数
  const own = useResource(loadOwn)
  // 我的求购同样常驻：页签计数、求购视图的「我的求购」都用它
  const loadOwnBids = useCallback(
    (signal: AbortSignal) => fetchOwnBids(user.id, signal),
    [user.id]
  )
  const ownBidsRes = useResource(loadOwnBids)
  const ownBidsShelf = useStickyData(ownBidsRes.data)
  const { reload: reloadOwnBids } = ownBidsRes
  const ownBids = useMemo(
    () => ({
      data: ownBidsShelf.data,
      error: ownBidsRes.error,
      reload: reloadOwnBids,
    }),
    [ownBidsShelf.data, ownBidsRes.error, reloadOwnBids]
  )
  const { reload: reloadPublic } = listed
  const { reload: reloadOwn } = own
  // 重取期间 useResource 先回 null：留住上一份继续显示（标 stale），翻页、成交后都不闪白
  const publicShelf = useStickyData(listed.data)
  const ownShelf = useStickyData(own.data)
  const pageCount = Math.max(
    1,
    Math.ceil((publicShelf.data?.total ?? 0) / limit)
  )
  // 公开页和我的挂单各自按最早到期时间重取：计数常驻在页签上，不能只在「我的挂单」视图里才对账
  const publicExpiry =
    view === "public" ? earliestExpiry(listed.data?.rows) : Infinity
  const ownExpiry = earliestExpiry(own.data)
  // 公开页手动刷新或到期结算时，个人挂单可能也被结算了，一起重取；改搜索 / 筛选不走这里，不会多拉 own
  const refreshPublic = useCallback(() => {
    reloadPublic()
    reloadOwn()
  }, [reloadPublic, reloadOwn])
  const publicLoading = view === "public" && !listed.data && !listed.error
  const resetPage = () => {
    setEnter({ mode: "switch", dir: "next" })
    setPaging({ page: 0, limit })
  }
  // 只要有任意一项筛选或搜索词生效，就在筛选行上给「清空筛选」（与卡册 / 图鉴同一规则）
  const filtered = Boolean(search.trim() || rarity || type)
  const clearFilters = () => {
    resetPage()
    setSearch("")
    setRarity("")
    setType("")
  }
  const kindOptions: readonly (readonly [MarketCardType | "", string])[] = [
    ["", t("market.kind.all")],
    ["pool", t("market.kind.pool")],
    ["mirror", t("market.kind.mirror")],
  ]
  const gradeOptions: readonly (readonly [Rarity | "", string])[] = [
    ["", t("market.rarity.all")],
    ...RARITIES.map((rarity) => [rarity, rarityName(rarity, locale)] as const),
  ]
  const sortOptions: readonly (readonly [MarketSort, string])[] = [
    ["new", t("market.sort.new")],
    ["asc", t("market.sort.asc")],
    ["desc", t("market.sort.desc")],
  ]
  if (paging.limit !== limit) setPaging({ page: 0, limit })
  else if (listed.data && page >= pageCount)
    setPaging({ page: pageCount - 1, limit })
  // 视图真正换过去那一拍：新展架按「换视图」进场，刷新键的转圈不带到另一个视图
  if (lastShown !== shownView) {
    setLastShown(shownView)
    setEnter({ mode: "switch", dir: "next" })
    setSpinning(false)
  }
  // 减弱动效时图标不转，没有 animationiteration 来收尾：请求一结束就收
  if (spinning && reduced && !publicLoading) setSpinning(false)
  // 离架那张：重取的新数据回来就清掉（旧 rows 里它一直是透明的，补位交给 FLIP）
  const freshRows = shownView === "public" ? listed.data?.rows : own.data
  if (leaving?.reloaded && freshRows) setLeaving(null)

  // 「我的挂单」的查询也会处理到期退押金，钱包随后对账。
  useEffect(() => {
    if (own.data) refreshUser()
  }, [own.data, refreshUser])
  // 求购单的到期退款同样在查询时结算
  useEffect(() => {
    if (ownBidsRes.data) refreshUser()
  }, [ownBidsRes.data, refreshUser])

  // 离开页面时停掉还没走完的停顿 / 离架定时器
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) window.clearTimeout(timer)
      pending.clear()
    }
  }, [])

  function later(run: () => void, ms: number) {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, ms)
    timers.current.add(timer)
  }

  function inspect(selection: Selection) {
    setError(null)
    setSelected(selection)
  }

  function turnPage(index: number) {
    cue("slide")
    setEnter({ mode: "slide", dir: index > page ? "next" : "prev" })
    resultsRef.current?.focus()
    setPaging({ page: index, limit })
  }

  /** 成交后的重取：两边都拉，焦点落回展架（刚才那张卡已经不在了） */
  function refetchAfterTrade() {
    reloadPublic()
    reloadOwn()
    resultsRef.current?.focus({ preventScroll: true })
  }

  /**
   * 停顿确认收尾（定时器到点或玩家按 Esc / 关闭键，谁先到谁做）：关弹窗 →
   * 展架上这张播 320ms 离架 → 放完再重取，剩下的卡由 FLIP 补位。减弱动效时直接关、直接重取
   */
  function finishTrade(id: number) {
    if (settling.current !== id) return
    settling.current = null
    inFlight.current = false
    setSettle(null)
    setSelected(null)
    if (prefersReducedMotion()) {
      refetchAfterTrade()
      return
    }
    setLeaving({ id, reloaded: false })
    later(() => {
      setLeaving((now) => (now && now.id === id ? { id, reloaded: true } : now))
      refetchAfterTrade()
    }, LEAVE_MS)
  }

  /** 回包成功：音效一次排进音频时钟；弹窗上落印 560ms 后再收（减弱动效只留一声确认音，立刻收） */
  function beginSettle(next: Settle) {
    settling.current = next.id
    if (prefersReducedMotion()) {
      cue(next.kind === "bought" ? "claim" : "stamp")
      finishTrade(next.id)
      return
    }
    if (next.kind === "bought") {
      cue("coin")
      cue("stamp", 80)
      cue("claim", 260)
    } else {
      cue("whoosh")
      cue("stamp", 80)
    }
    setSettle(next)
    later(() => finishTrade(next.id), SETTLE_MS)
  }

  function closeDialog() {
    if (settling.current !== null) finishTrade(settling.current)
    else setSelected(null)
  }

  async function transact(selection: Selection) {
    if (inFlight.current || error?.gone || lock) return
    const { listing } = selection
    if (
      selection.kind === "public" &&
      (selection.listing.sellerId === user.id || user.coins < listing.price)
    )
      return
    inFlight.current = true
    setBusy(true)
    setError(null)
    let changed = false
    let done: Settle | null = null
    try {
      if (selection.kind === "own") {
        const result = await unlistMarketCard(user.id, listing.id)
        done = {
          kind: "unlisted",
          id: listing.id,
          message: t("market.unlistedMsg", {
            name: listing.card.name,
            n: COINS.format(result.depositRefunded),
          }),
        }
      } else {
        const result = await buyMarketListing(user.id, listing.id)
        done = {
          kind: "bought",
          id: listing.id,
          message: t("market.boughtMsg", {
            name: listing.card.name,
            n: COINS.format(result.price),
          }),
        }
        void refreshQuests()
      }
      // toast 只显示文字：成交音由页面自己编排，不叠 success 音
      notify(done.message)
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.code : undefined
      const gone =
        code === "not_found" ||
        code === "listing_expired" ||
        code === "card_moved"
      changed =
        gone ||
        code === "network" ||
        code === "timeout" ||
        code === "bad_response"
      setError({
        text: reason instanceof Error ? reason.message : t("market.tradeFail"),
        gone,
      })
    } finally {
      // busy 只管「请求在途」：停顿确认期间弹窗可以 Esc / 关闭跳过，确认键另由 settle 锁住
      setBusy(false)
      refreshUser()
      if (done) beginSettle(done)
      else {
        inFlight.current = false
        if (changed) {
          reloadPublic()
          reloadOwn()
        }
      }
    }
  }

  const onTabsClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    // 同步首音：点到另一个页签才算切换，全局兜底的点击音会自动让位
    if (
      event.target instanceof Element &&
      event.target.closest(".wb-tabs__btn:not([aria-current])")
    )
      cue("tab")
  }

  const ownCount = ownShelf.data?.length ?? 0
  const ownBidCount = ownBidsShelf.data?.length ?? 0
  const onBids = shownView === "bids"
  const onTrades = shownView === "trades"
  const onSide = onBids || onTrades
  const shelf = shownView === "public" ? publicShelf : ownShelf
  const shelfError = shownView === "public" ? listed.error : own.error
  const rows = shownView === "public" ? publicShelf.data?.rows : ownShelf.data
  const total =
    shownView === "public" ? publicShelf.data?.total : ownShelf.data?.length
  const here = Math.min(page, pageCount - 1)
  const shelfKey =
    shownView === "public"
      ? `public:${publicShelf.data?.query}:${publicShelf.data?.page}`
      : "own"
  const stale = shelf.stale && viewPhase === "idle" && !leaving
  const exiting = viewPhase === "exiting" ? "exiting" : undefined
  const reloadCurrent = shownView === "public" ? refreshPublic : reloadOwn

  let body: ReactNode
  if (shelfError) {
    body = (
      <div className="arc-empty" role="alert" data-phase={exiting}>
        <p className="arc-empty__title">{shelfError}</p>
        <div className="arc-empty__actions">
          <button
            type="button"
            className="arc-btn arc-btn--primary"
            onClick={reloadCurrent}
          >
            {t("common.retry")}
          </button>
        </div>
      </div>
    )
  } else if (!rows) {
    body = (
      <div className="arc-empty" role="status" data-phase={exiting}>
        <span className="arc-empty__icon" aria-hidden>
          <LuStore />
        </span>
        <p className="arc-empty__text">{t("market.loadingListings")}</p>
      </div>
    )
  } else if (!rows.length) {
    body = (
      <MarketEmpty
        key={shownView}
        view={shownView}
        filtered={filtered}
        canSell={!lock}
        phase={viewPhase}
        onClear={clearFilters}
      />
    )
  } else {
    body = (
      <MarketShelf
        key={shelfKey}
        mode={enter.mode}
        dir={enter.dir}
        phase={viewPhase}
        stale={stale}
        ids={(rows ?? []).map((row) => row.id).join(",")}
        label={
          shownView === "public"
            ? t("market.shelfPublic")
            : t("market.resultsOwn")
        }
      >
        {shownView === "public"
          ? publicShelf.data?.rows.map((listing, index) => (
              <ListingTile
                key={listing.id}
                index={index}
                listing={listing}
                mine={listing.sellerId === user.id}
                leaving={leaving?.id === listing.id}
                cta={
                  listing.sellerId === user.id
                    ? t("market.resultsOwn")
                    : lock
                      ? (lockTag ?? t("common.detail"))
                      : t("shop.buy")
                }
                ctaPrimary={!lock && listing.sellerId !== user.id}
                meta={listing.sellerName}
                onOpen={() => inspect({ kind: "public", listing })}
              />
            ))
          : ownShelf.data?.map((listing, index) => {
              const expiry = Date.parse(listing.expiresAt)
              return (
                <ListingTile
                  key={listing.id}
                  index={index}
                  listing={listing}
                  mine
                  leaving={leaving?.id === listing.id}
                  cta={t("market.manage")}
                  ctaPrimary={false}
                  meta={
                    Number.isFinite(expiry) ? EXPIRY[locale].format(expiry) : ""
                  }
                  onOpen={() => inspect({ kind: "own", listing })}
                />
              )
            })}
      </MarketShelf>
    )
  }

  return (
    <section
      className="arc-page arc-page--wide wb-page market-page"
      data-wb="market"
      aria-label={t("nav.market")}
    >
      <div className="wb-head market-head" data-wb-slot="head">
        <WbWatermark text={WB_THEMES.market.watermark} />
        <div className="market-head__bar">
          <div className="market-head__tabs" onClick={onTabsClick}>
            <WbTabs
              as="link"
              current={view}
              label={t("market.viewsAria")}
              items={[
                {
                  id: "public",
                  label: t("market.viewOnSale"),
                  to: FLAT_ROUTES.market,
                },
                {
                  id: "own",
                  label: t("market.viewOwn"),
                  to: OWN_LISTINGS_PATH,
                  count:
                    ownCount > 0 ? (
                      <AnimatedNumber value={ownCount} />
                    ) : undefined,
                },
                {
                  id: "bids",
                  label: t("market.viewBids"),
                  to: BIDS_PATH,
                  count:
                    ownBidCount > 0 ? (
                      <AnimatedNumber value={ownBidCount} />
                    ) : undefined,
                },
                {
                  id: "trades",
                  label: t("market.viewTrades"),
                  to: TRADES_PATH,
                  count:
                    incomingTrades > 0 ? (
                      <span
                        className="trade-tab-alert"
                        role="status"
                        aria-label={t("market.trade.incomingAria", {
                          n: incomingTrades,
                        })}
                      >
                        {incomingTrades > 99 ? "99+" : incomingTrades}
                      </span>
                    ) : undefined,
                },
              ]}
            />
          </div>
          <div className="market-head__aside">
            {total !== undefined && !onSide && (
              <span className="arc-pill arc-pill--good market-head__count">
                <span className="arc-sr-only">
                  {shownView === "public"
                    ? t("market.resultsOnSale")
                    : t("market.resultsOwn")}
                </span>
                <WbCount
                  text={t("market.count", { n: "{n}" })}
                  n={<AnimatedNumber value={total} />}
                />
              </span>
            )}
            {lock ? (
              <>
                <span className="arc-pill market-lock" title={lock}>
                  <LuLock aria-hidden />
                  <span className="market-lock__text">{lock}</span>
                </span>
                {!progress.linkedAccount && (
                  <Link className="arc-btn arc-btn--sm" to={FLAT_ROUTES.account}>
                    {t("market.bind")}
                    <LuChevronRight aria-hidden />
                  </Link>
                )}
              </>
            ) : (
              <Link
                to={SELL_PATH}
                className="arc-btn arc-btn--primary arc-btn--sm"
              >
                <LuTag aria-hidden />
                {t("market.sellFromAlbum")}
              </Link>
            )}
          </div>
        </div>

        {shownView === "public" && (
          <div className="market-filters" data-phase={exiting}>
            <CardSearch
              value={search}
              onChange={(next) => {
                if (next.trim() !== search.trim()) resetPage()
                setSearch(next)
              }}
            />
            <FlatSelect
              label={t("market.filter.kind")}
              value={type}
              options={kindOptions}
              onChange={(next) => {
                resetPage()
                setType(next)
              }}
            />
            <FlatSelect
              label={t("market.filter.rarity")}
              value={rarity}
              options={gradeOptions}
              onChange={(next) => {
                resetPage()
                setRarity(next)
              }}
            />
            <FlatSelect
              label={t("market.filter.sort")}
              value={sort}
              options={sortOptions}
              onChange={(next) => {
                resetPage()
                setSort(next)
              }}
            />
            <button
              type="button"
              className="arc-btn arc-btn--icon arc-btn--sm market-refresh"
              aria-label={t("market.refresh")}
              title={t("market.refresh")}
              aria-busy={spinning || undefined}
              data-spin={spinning && !reduced ? "" : undefined}
              onClick={() => {
                setSpinning(true)
                refreshPublic()
              }}
              onAnimationIteration={(event) => {
                // 至少转满一圈；请求结束后在下一次转回原位时再停，不半途弹回
                if (event.animationName === "market-spin" && !publicLoading)
                  setSpinning(false)
              }}
            >
              <LuRefreshCw aria-hidden />
            </button>
            {filtered && (
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={clearFilters}
              >
                {t("cards.filter.clearAll")}
              </button>
            )}
          </div>
        )}
      </div>

      <section
        ref={resultsRef}
        className="market-results"
        data-wb-slot="main"
        tabIndex={-1}
        aria-labelledby="market-results"
        aria-busy={onSide ? undefined : shelf.stale || (!rows && !shelfError)}
      >
        {onBids ? (
          <BidsView lock={lock} own={ownBids} phase={viewPhase} />
        ) : onTrades ? (
          <TradesView lock={lock} phase={viewPhase} />
        ) : (
          <>
            <WbHead
              id="market-results"
              title={
                shownView === "public"
                  ? t("market.shelfPublic")
                  : t("market.resultsOwn")
              }
              count={
                shownView === "public" && !!total ? (
                  <PageCount here={here} pageCount={pageCount} />
                ) : undefined
              }
            />
            {body}
            {shownView === "public" && !!total && (
              <MarketPager
                page={here}
                pageCount={pageCount}
                phase={viewPhase}
                onChange={turnPage}
              />
            )}
          </>
        )}
        <RefetchWhenDue dueAt={publicExpiry} refetch={refreshPublic} />
        <RefetchWhenDue dueAt={ownExpiry} refetch={reloadOwn} />
        <RefetchWhenDue
          dueAt={earliestExpiry(ownBidsShelf.data)}
          refetch={reloadOwnBids}
        />
      </section>
      {selected && (
        <ListingDialog
          selection={selected}
          busy={busy}
          settled={settle?.id === selected.listing.id ? settle : null}
          lock={lock}
          error={error}
          onClose={closeDialog}
          onConfirm={() => void transact(selected)}
        />
      )}
    </section>
  )
}

/** 一组挂单里最早的到期时间（毫秒）；没有或解析不出就是 Infinity，不调度重取 */
function earliestExpiry(
  listings: readonly { expiresAt: string }[] | null | undefined
) {
  let next = Infinity
  for (const listing of listings ?? []) {
    const at = Date.parse(listing.expiresAt)
    if (Number.isFinite(at) && at < next) next = at
  }
  return next
}

/** 空展架：在售（没人挂 / 筛空了）和我的挂单分开写，图标座颜色也分开（在售翠绿、筛空青、我的粉） */
function MarketEmpty({
  view,
  filtered,
  canSell,
  phase,
  onClear,
}: {
  view: View
  filtered: boolean
  canSell: boolean
  phase: SwitchPhase
  onClear: () => void
}) {
  const t = useT()
  const tone = view === "own" ? "own" : filtered ? "filtered" : "public"
  return (
    <div
      className="arc-empty market-empty"
      role="status"
      data-tone={tone}
      data-phase={phase === "exiting" ? phase : undefined}
    >
      <span className="arc-empty__icon" aria-hidden>
        {tone === "own" ? (
          <LuTag />
        ) : tone === "filtered" ? (
          <LuSearchX />
        ) : (
          <LuStore />
        )}
      </span>
      <p className="arc-empty__title">
        {tone === "own"
          ? t("market.emptyOwn")
          : tone === "filtered"
            ? t("market.emptyFiltered")
            : t("market.emptyPublic")}
      </p>
      {tone === "filtered" ? (
        <div className="arc-empty__actions">
          <button
            type="button"
            className="arc-btn arc-btn--primary"
            onClick={onClear}
          >
            {t("cards.filter.clearAll")}
          </button>
        </div>
      ) : (
        canSell && (
          <div className="arc-empty__actions">
            <Link to={SELL_PATH} className="arc-btn arc-btn--primary">
              <LuTag aria-hidden />
              {t("market.sellFromAlbum")}
            </Link>
          </div>
        )
      )}
    </div>
  )
}

/** 卡面倾角只在「真能悬停、没开减弱动效」的设备上开；低画质另看 <html data-quality> */
let tiltQuery: MediaQueryList | null = null
function canTilt() {
  tiltQuery ??= window.matchMedia(
    "(hover: hover) and (prefers-reduced-motion: no-preference)"
  )
  return tiltQuery.matches && document.documentElement.dataset.quality !== "low"
}

/**
 * 卡面微 3D 倾角：整张展架只挂一个委托的 pointermove（rAF 节流），
 * 给指针下那张卡写 --rx / --ry（±6deg），换卡或离开时把上一张的变量摘掉、由 CSS 260ms 回正
 */
function useShelfTilt() {
  const frame = useRef(0)
  const target = useRef<{ tile: HTMLElement; x: number; y: number } | null>(
    null
  )
  const active = useRef<HTMLElement | null>(null)

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const release = useCallback(() => {
    active.current?.style.removeProperty("--rx")
    active.current?.style.removeProperty("--ry")
    active.current = null
  }, [])

  const move = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "touch" || !canTilt()) return
      const tile =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(".market-tile")
          : null
      const live = tile && !tile.hasAttribute("data-leaving") ? tile : null
      if (active.current && active.current !== live) release()
      target.current = live
        ? { tile: live, x: event.clientX, y: event.clientY }
        : null
      if (!live || frame.current) return
      frame.current = requestAnimationFrame(() => {
        frame.current = 0
        const next = target.current
        if (!next) return
        const rect = next.tile.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        const px = (next.x - rect.left) / rect.width - 0.5
        const py = (next.y - rect.top) / rect.height - 0.5
        next.tile.style.setProperty(
          "--ry",
          `${(px * 2 * TILT_DEG).toFixed(2)}deg`
        )
        next.tile.style.setProperty(
          "--rx",
          `${(-py * 2 * TILT_DEG).toFixed(2)}deg`
        )
        active.current = next.tile
      })
    },
    [release]
  )

  const leave = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    target.current = null
    release()
  }, [release])

  return { move, leave }
}

/**
 * 成交补位（FLIP）：只在展架上的挂单 id 变了的那次提交里量一遍、补一次位；新补进来的卡（下一页顶上来的）浮起。
 * 量的是布局位置（offsetLeft / offsetTop，展架是定位祖先），不受进场、离架、补位动画自己的 translate 影响。
 * 不用共享的 useFlipList：它每次渲染都按 getBoundingClientRect 量，进场窗口里记下的是还带着 12px 浮起位移的位置，
 * 窗口一结束就会把整架卡再「抬」一次；补位途中父组件再渲染（钱包对账、我的挂单回包）也会量到动画中途的位置。
 * WAAPI 不留 fill，放完不残留 translate
 */
function useShelfFlip(
  ref: RefObject<HTMLElement | null>,
  ids: string,
  enabled: boolean
) {
  const last = useRef(new Map<string, { x: number; y: number }>())
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const seen = last.current
    const next = new Map<string, { x: number; y: number }>()
    for (const el of root.querySelectorAll<HTMLElement>(
      ":scope > [data-flip-id]"
    )) {
      const id = el.dataset.flipId
      if (!id) continue
      const pos = { x: el.offsetLeft, y: el.offsetTop }
      next.set(id, pos)
      if (!enabled || seen.size === 0) continue
      const before = seen.get(id)
      if (!before) {
        el.animate(
          [
            { opacity: 0, translate: "0 12px" },
            { opacity: 1, translate: "0 0" },
          ],
          {
            duration: FLIP_MS,
            delay: FLIP_ARRIVE_DELAY_MS,
            easing: FLIP_EASE,
            fill: "backwards",
          }
        )
        continue
      }
      const dx = before.x - pos.x
      const dy = before.y - pos.y
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
        duration: FLIP_MS,
        easing: FLIP_EASE,
      })
    }
    last.current = next
  }, [ref, ids, enabled])
}

/**
 * 展架网格（按「视图 + 查询 + 页码」重挂）：
 * - 进场：随页面逐张浮起 / 换视图逐张浮起 / 翻页按方向横向滑入，只在挂载后的窗口里放；
 * - 换视图：旧卡先逐张下沉退场（data-phase="exiting"）；
 * - 重取期间旧卡降到半透明（data-stale）；成交补位用 FLIP（useShelfFlip）
 */
function MarketShelf({
  mode,
  dir,
  phase,
  stale,
  ids,
  label,
  children,
}: {
  mode: EnterMode
  dir: PageDir
  phase: SwitchPhase
  stale: boolean
  /** 展架上挂单 id 的指纹：变了才量位置、补位 */
  ids: string
  label: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  // 进场方式只认挂载那一刻：窗口内再翻页 / 换筛选，不让正在放的进场中途改向
  const [entry] = useState(() => ({ mode, dir }))
  const [entering, setEntering] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(
      () => setEntering(false),
      ENTER_WINDOW_MS[entry.mode]
    )
    return () => window.clearTimeout(timer)
  }, [entry.mode])
  useShelfFlip(ref, ids, !entering && !reduced)
  const tilt = useShelfTilt()
  return (
    <div
      ref={ref}
      className="market-grid market-shelf"
      role="group"
      aria-label={label}
      data-enter={entering ? entry.mode : undefined}
      data-dir={entry.dir}
      data-phase={phase === "exiting" ? phase : undefined}
      data-stale={stale ? "" : undefined}
      onPointerMove={tilt.move}
      onPointerLeave={tilt.leave}
    >
      {children}
    </div>
  )
}

/** 一张挂单：卡面完整露出，下面卡名、元信息、价格 + 动作三行 */
function ListingTile({
  listing,
  index,
  mine,
  leaving,
  cta,
  ctaPrimary,
  meta,
  onOpen,
}: {
  listing: MarketListing | OwnMarketListing
  /** 在展架里的位置：进退场错峰用 */
  index: number
  mine: boolean
  /** 刚成交 / 下架，正在离架 */
  leaving: boolean
  cta: string
  ctaPrimary: boolean
  meta: string
  onOpen: () => void
}) {
  const { card } = listing
  const face = useMemo(() => toFace(card), [card])
  const t = useT()
  const kind = t(
    card.id.startsWith("mirror-") ? "market.kind.mirror" : "market.kind.pool"
  )
  return (
    <button
      type="button"
      className={[
        "arc-panel arc-panel--interactive market-tile",
        mine && "is-mine",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        {
          "--i": index,
          "--tile-rarity": RARITY_COLOR[card.rarity],
        } as CSSProperties
      }
      data-flip-id={listing.id}
      data-rarity={card.rarity}
      data-tier={RARITY_TIER[card.rarity]}
      data-leaving={leaving ? "" : undefined}
      tabIndex={leaving ? -1 : undefined}
      aria-haspopup="dialog"
      aria-label={t("market.tileAria", {
        name: card.name,
        kind,
        price: COINS.format(listing.price),
      })}
      onClick={onOpen}
    >
      <span className="market-tile__face">
        <GameCardFace card={face} />
      </span>
      <span className="market-tile__name" title={card.name}>
        {card.name}
      </span>
      <span className="market-tile__meta">
        {[kind, `Lv.${card.level}`, meta].filter(Boolean).join(" · ")}
      </span>
      <span className="market-tile__foot">
        <span className="market-price">
          <GiTwoCoins aria-hidden />
          <b className="arc-num">{COINS.format(listing.price)}</b>
        </span>
        <span
          className={[
            "arc-btn arc-btn--sm market-tile__cta",
            ctaPrimary && "arc-btn--primary",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-hidden
        >
          {cta}
        </span>
      </span>
    </button>
  )
}

function ListingDialog({
  selection,
  busy,
  settled,
  lock,
  error,
  onClose,
  onConfirm,
}: {
  selection: Selection
  /** 请求在途：弹窗关不掉、确认键蓄能 */
  busy: boolean
  /** 已经成交 / 下架、正在停顿确认：落印 + 命中光环，可 Esc 跳过 */
  settled: Settle | null
  lock: string | null
  error: TradeError | null
  onClose: () => void
  onConfirm: () => void
}) {
  const { user } = useFlat()
  const t = useT()
  const locale = useLocale()
  const { listing } = selection
  const { card, price } = listing
  const face = useMemo(() => toFace(card), [card])
  const hero = isHeroCardId(card.id)
  const isMirror = card.id.startsWith("mirror-")
  const publicListing = selection.kind === "public" ? selection.listing : null
  const mine = publicListing?.sellerId === user.id
  const missing = price - user.coins
  const expiry = Date.parse(listing.expiresAt)
  const locked = busy || settled !== null
  const loadHistory = useCallback(
    (signal: AbortSignal) => fetchMarketHistory(card.id, signal),
    [card.id]
  )
  const history = useResource(loadHistory)
  const band = history.data?.priceBand

  return (
    <CardDetailDialog
      face={face}
      stageKey={card.userCardId}
      levelCap={levelCap(hero)}
      constellationCap={constellationCap(hero)}
      busy={busy}
      dialogClassName="market-dialog"
      onClose={onClose}
      tags={
        <span className="cdv-tag">
          {t(isMirror ? "market.kind.mirror" : "market.kind.pool")}
        </span>
      }
      archive={cardArchiveRows(face, { t, locale })}
      stageOverlay={
        settled && (
          <>
            <span
              className="market-stamp"
              data-kind={settled.kind}
              aria-hidden
            >
              {t(
                settled.kind === "bought"
                  ? "market.stampBought"
                  : "market.stampUnlisted"
              )}
            </span>
            <HitBurst
              color={
                settled.kind === "bought" ? "var(--arc-good)" : "var(--arc-osu)"
              }
              size={128}
              delay={STAMP_BURST_MS}
            />
          </>
        )
      }
      tools={
        <div className="market-stagefoot">
          <p className="market-price market-price--lg">
            <GiTwoCoins aria-hidden />
            <b className="arc-num">{COINS.format(price)}</b>
            <span>{t("market.coinsUnit")}</span>
          </p>
          {publicListing && (
            <p className="market-note">
              {t("market.seller", { name: publicListing.sellerName })}
              {publicListing.sellerPublicId !== null &&
                ` #${formatPublicId(publicListing.sellerPublicId)}`}
            </p>
          )}
          {Number.isFinite(expiry) && (
            <p className="market-note">
              {t("market.expires")}
              <time dateTime={listing.expiresAt}>
                {EXPIRY[locale].format(expiry)}
              </time>
            </p>
          )}
        </div>
      }
      extra={
        <>
          {isMirror && <p className="market-note">{t("market.mirrorNote")}</p>}
          <section className="market-history" aria-label={t("market.refAria")}>
            {history.error ? (
              <p className="market-note" role="alert">
                {t("market.refFail")}{" "}
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm"
                  onClick={history.reload}
                >
                  {t("common.retry")}
                </button>
              </p>
            ) : !history.data ? (
              <p className="market-note" role="status">
                {t("market.refLoading")}
              </p>
            ) : band ? (
              <>
                <p className="market-history__avg">
                  {t("market.refAvg")}{" "}
                  <b className="arc-num">{COINS.format(band.avgPrice)}</b>{" "}
                  {t("market.coinsUnit")}{" "}
                  <span className="market-note">
                    {t("market.refSamples", { n: band.sampleCount })}
                  </span>
                </p>
                <p className="market-note">
                  {t("market.bandLabel")}
                  <span className="arc-num">
                    {COINS.format(band.minPrice)}–{COINS.format(band.maxPrice)}
                  </span>{" "}
                  {t("market.coinsUnit")}
                </p>
                <details>
                  <summary>{t("market.salesHistory")}</summary>
                  <ul>
                    {history.data.sales.map((sale) => (
                      <li key={sale.id} className="arc-num">
                        {COINS.format(sale.price)} {t("market.coinsUnit")}
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            ) : (
              <p className="market-note">{t("market.noSales")}</p>
            )}
          </section>
          {error && (
            <p className="market-bad" role="alert">
              {error.text}
            </p>
          )}
          {settled ? (
            // 成交后钱包已经对过账：不再按新余额算「还差多少」，直接写结果
            <p className="market-good">{settled.message}</p>
          ) : selection.kind === "own" ? (
            <p className="market-note">
              {lock ??
                t("market.unlistNote", {
                  n: COINS.format(selection.listing.deposit),
                })}
            </p>
          ) : mine ? null : lock ? (
            <p className="market-note">{lock}</p>
          ) : missing > 0 ? (
            <p className="market-bad">
              {t("market.short", { n: COINS.format(missing) })}
            </p>
          ) : (
            <p className="market-note">
              {t("market.afterBuy", { n: COINS.format(user.coins - price) })}
            </p>
          )}
        </>
      }
      actions={
        <div className="cdv-actions">
          <div className="cdv-actions__main">
            <button
              type="button"
              className="arc-btn"
              disabled={busy}
              onClick={onClose}
            >
              {t("common.close")}
            </button>
            {!error?.gone &&
              (selection.kind === "own" ? (
                <button
                  type="button"
                  className="arc-btn arc-btn--danger"
                  aria-busy={busy || undefined}
                  disabled={locked || !!lock}
                  onClick={onConfirm}
                >
                  {busy ? t("market.unlisting") : t("market.confirmUnlist")}
                </button>
              ) : mine ? (
                <Link
                  className="arc-btn"
                  to={OWN_LISTINGS_PATH}
                  onClick={onClose}
                >
                  {t("market.manage")}
                </Link>
              ) : (
                !lock && (
                  <button
                    type="button"
                    className="arc-btn arc-btn--primary"
                    aria-busy={busy || undefined}
                    disabled={locked || missing > 0}
                    onClick={onConfirm}
                  >
                    {busy
                      ? t("market.buying")
                      : t("market.buyFor", { n: COINS.format(price) })}
                  </button>
                )
              ))}
          </div>
        </div>
      }
    />
  )
}
