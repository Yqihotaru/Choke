import { useCallback, useEffect, useRef, useState } from "react"
import { GiTwoCoins } from "react-icons/gi"
import {
  LuChevronLeft,
  LuChevronRight,
  LuLock,
  LuRefreshCw,
  LuSearchX,
  LuStore,
  LuTag,
} from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type Rarity } from "@/card/types"
import {
  ApiError,
  buyMarketListing,
  fetchMarketHistory,
  fetchMarketPage,
  fetchOwnListings,
  toFace,
  unlistMarketCard,
  type MarketCardType,
  type MarketListing,
  type MarketSort,
  type OwnMarketListing,
} from "@/desk/session/api"
import { jobName } from "@/i18n/labels"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import { CardSearch, useCardPageSize, useCardSearch } from "../cards/CardPages"
import { useFlat } from "../context"
import { Link } from "../Link"
import { refreshQuests } from "../quests/store"
import { FLAT_ROUTES, OWN_LISTINGS_PATH, useRouteSearch } from "../router"
import { FlatDialog } from "../ui/FlatDialog"
import { FlatSelect } from "../ui/FlatSelect"
import { RefetchWhenDue } from "../ui/time"
import { useResource } from "../ui/useResource"
import "./market.css"

const COINS = new Intl.NumberFormat("en-US")
const EXPIRY: Record<Locale, Intl.DateTimeFormat> = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
}
const SELL_PATH = `${FLAT_ROUTES.album}?mode=list`
/** 文案表里还没有「刷新」，先写在这里 */
const REFRESH: Record<Locale, string> = { zh: "刷新", en: "Refresh" }

type Selection =
  | { kind: "public"; listing: MarketListing }
  | { kind: "own"; listing: OwnMarketListing }
type TradeError = { text: string; gone: boolean }

/**
 * 市场：高密度街机卡牌展架。页名在顶栏面包屑（绿色），这里不放大标题。
 * 游客只读浏览：能看、能查成交参考，不能买
 */
export function MarketPage() {
  const { user, progress, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const view =
    new URLSearchParams(useRouteSearch()).get("view") === "own"
      ? "own"
      : "public"
  const lock = featureLockHint("market", progress)
  const lockTag = featureLockTag("market", progress)
  const [search, setSearch] = useState("")
  const [rarity, setRarity] = useState<Rarity | "">("")
  const [type, setType] = useState<MarketCardType | "">("")
  const [sort, setSort] = useState<MarketSort>("new")
  const [selected, setSelected] = useState<Selection | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TradeError | null>(null)
  const inFlight = useRef(false)
  const resultsRef = useRef<HTMLHeadingElement>(null)
  // 宽屏一排六张、三排正好一页
  const limit = useCardPageSize(18, 8)
  const q = useCardSearch(search)
  const settling = search.trim() !== q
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
      }),
    [q, rarity, type, sort, limit, page]
  )
  const loadOwn = useCallback(
    (signal: AbortSignal) => fetchOwnListings(user.id, signal),
    [user.id]
  )
  const listed = useResource(view === "public" && !settling ? loadPublic : null)
  // 我的挂单一直取：分段舱上的角标要用它的条数
  const own = useResource(loadOwn)
  const { reload: reloadPublic } = listed
  const { reload: reloadOwn } = own
  const current = view === "public" ? listed : own
  const visible = view === "public" ? listed.data?.rows : own.data
  const total = view === "public" ? listed.data?.total : own.data?.length
  const pageCount = Math.max(1, Math.ceil((listed.data?.total ?? 0) / limit))
  // 公开页和我的挂单各自按最早到期时间重取：角标常驻在分段舱上，不能只在「我的挂单」视图里才对账
  const publicExpiry =
    view === "public" ? earliestExpiry(listed.data?.rows) : Infinity
  const ownExpiry = earliestExpiry(own.data)
  // 公开页手动刷新或到期结算时，个人挂单可能也被结算了，一起重取；改搜索 / 筛选不走这里，不会多拉 own
  const refreshPublic = useCallback(() => {
    reloadPublic()
    reloadOwn()
  }, [reloadPublic, reloadOwn])
  const reloadCurrent = view === "public" ? refreshPublic : reloadOwn
  const resetPage = () => setPaging({ page: 0, limit })
  // 只要有任意一项筛选或搜索词生效，就在筛选舱上给「清空筛选」（与卡册 / 图鉴同一规则）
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

  // 「我的挂单」的查询也会处理到期退押金，钱包随后对账。
  useEffect(() => {
    if (own.data) refreshUser()
  }, [own.data, refreshUser])

  function inspect(selection: Selection) {
    setError(null)
    setSelected(selection)
  }

  async function transact(selection: Selection) {
    if (inFlight.current || error?.gone) return
    const { listing } = selection
    if (
      selection.kind === "public" &&
      (lock ||
        selection.listing.sellerId === user.id ||
        user.coins < listing.price)
    )
      return
    inFlight.current = true
    setBusy(true)
    setError(null)
    let changed = false
    try {
      let message: string
      if (selection.kind === "own") {
        const result = await unlistMarketCard(user.id, listing.id)
        message = t("market.unlistedMsg", {
          name: listing.card.name,
          n: COINS.format(result.depositRefunded),
        })
      } else {
        const result = await buyMarketListing(user.id, listing.id)
        message = t("market.boughtMsg", {
          name: listing.card.name,
          n: COINS.format(result.price),
        })
        void refreshQuests()
      }
      changed = true
      setSelected(null)
      notify(message, "success")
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
      inFlight.current = false
      setBusy(false)
      if (changed) {
        reloadPublic()
        reloadOwn()
      }
      refreshUser()
    }
  }

  const ownCount = own.data?.length ?? 0

  return (
    <section
      className="arc-page arc-page--wide market-page"
      aria-label={t("nav.market")}
    >
      <div className="arc-toolbar">
        <nav className="arc-seg" aria-label={t("market.viewsAria")}>
          <Link
            to={FLAT_ROUTES.market}
            className="arc-seg__item"
            aria-current={view === "public" ? "page" : undefined}
          >
            <LuStore aria-hidden />
            {t("market.viewOnSale")}
          </Link>
          <Link
            to={OWN_LISTINGS_PATH}
            className="arc-seg__item"
            aria-current={view === "own" ? "page" : undefined}
          >
            <LuTag aria-hidden />
            {t("market.viewOwn")}
            {ownCount > 0 && (
              <span className="arc-seg__badge">{COINS.format(ownCount)}</span>
            )}
          </Link>
        </nav>
        <span className="arc-toolbar__spacer" />
        <div className="arc-toolbar__group">
          {total !== undefined && (
            <span className="arc-pill arc-pill--good">
              {view === "public"
                ? t("market.resultsOnSale")
                : t("market.resultsOwn")}
              <b className="arc-num">
                {t("market.count", { n: COINS.format(total) })}
              </b>
            </span>
          )}
          {lock ? (
            <>
              <span className="arc-pill market-lock" title={lock}>
                <LuLock aria-hidden />
                <span className="market-lock__text">{lock}</span>
              </span>
              {!progress.linkedAccount && (
                <a className="arc-btn arc-btn--sm" href="/home?panel=account">
                  {t("market.bind")}
                  <LuChevronRight aria-hidden />
                </a>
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

      {view === "public" && (
        <div className="arc-well market-filters">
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
            className="arc-btn arc-btn--icon arc-btn--sm"
            aria-label={REFRESH[locale]}
            title={REFRESH[locale]}
            onClick={refreshPublic}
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

      <section
        className="market-results"
        aria-labelledby="market-results"
        aria-busy={!current.data && !current.error}
      >
        <h2
          id="market-results"
          className="arc-sr-only"
          ref={resultsRef}
          tabIndex={-1}
        >
          {view === "public"
            ? t("market.resultsOnSale")
            : t("market.resultsOwn")}
          {total !== undefined &&
            ` · ${t("market.count", { n: COINS.format(total) })}`}
        </h2>
        {current.error ? (
          <div className="arc-empty" role="alert">
            <p className="arc-empty__title">{current.error}</p>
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
        ) : !visible ? (
          <div className="arc-empty" role="status">
            <span className="arc-empty__icon" aria-hidden>
              <LuStore />
            </span>
            <p className="arc-empty__text">{t("market.loadingListings")}</p>
          </div>
        ) : !visible.length ? (
          <div className="arc-empty market-empty" role="status">
            <span className="arc-empty__icon" aria-hidden>
              {filtered && view === "public" ? <LuSearchX /> : <LuStore />}
            </span>
            <p className="arc-empty__title">
              {view === "own"
                ? t("market.emptyOwn")
                : filtered
                  ? t("market.emptyFiltered")
                  : t("market.emptyPublic")}
            </p>
            {view === "public" && filtered ? (
              <div className="arc-empty__actions">
                <button
                  type="button"
                  className="arc-btn arc-btn--primary"
                  onClick={clearFilters}
                >
                  {t("cards.filter.clearAll")}
                </button>
              </div>
            ) : (
              view === "own" &&
              !lock && (
                <div className="arc-empty__actions">
                  <Link to={SELL_PATH} className="arc-btn arc-btn--primary">
                    {t("market.sellFromAlbum")}
                  </Link>
                </div>
              )
            )}
          </div>
        ) : view === "public" && listed.data ? (
          <div className="market-grid arc-stagger">
            {listed.data.rows.map((listing) => (
              <ListingTile
                key={listing.id}
                listing={listing}
                mine={listing.sellerId === user.id}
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
            ))}
          </div>
        ) : (
          own.data && (
            <div className="market-grid arc-stagger">
              {own.data.map((listing) => {
                const expiry = Date.parse(listing.expiresAt)
                return (
                  <ListingTile
                    key={listing.id}
                    listing={listing}
                    mine
                    cta={t("market.manage")}
                    ctaPrimary={false}
                    meta={
                      Number.isFinite(expiry)
                        ? EXPIRY[locale].format(expiry)
                        : ""
                    }
                    onOpen={() => inspect({ kind: "own", listing })}
                  />
                )
              })}
            </div>
          )
        )}
        {view === "public" && !!total && (
          <MarketPager
            page={page}
            pageCount={pageCount}
            onChange={(index) => {
              resultsRef.current?.focus()
              setPaging({ page: index, limit })
            }}
          />
        )}
        <RefetchWhenDue dueAt={publicExpiry} refetch={refreshPublic} />
        <RefetchWhenDue dueAt={ownExpiry} refetch={reloadOwn} />
      </section>
      {selected && (
        <ListingDialog
          selection={selected}
          busy={busy}
          lock={lock}
          error={error}
          onClose={() => setSelected(null)}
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

/** 分页：图标方键 + 等宽页码 */
function MarketPager({
  page,
  pageCount,
  onChange,
}: {
  page: number
  pageCount: number
  onChange: (next: number) => void
}) {
  const t = useT()
  const here = Math.min(page, Math.max(0, pageCount - 1))
  return (
    <nav className="market-pager" aria-label={t("cards.pager.aria")}>
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.prev")}
        disabled={here === 0}
        onClick={() => onChange(here - 1)}
      >
        <LuChevronLeft aria-hidden />
      </button>
      <span className="market-pager__label" aria-live="polite">
        {t("cards.pager.before")}
        <b className="arc-num">
          {COINS.format(here + 1)} / {COINS.format(Math.max(1, pageCount))}
        </b>
        {t("cards.pager.after")}
      </span>
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.next")}
        disabled={here + 1 >= pageCount}
        onClick={() => onChange(here + 1)}
      >
        <LuChevronRight aria-hidden />
      </button>
    </nav>
  )
}

/** 一张挂单：卡面完整露出，下面卡名、元信息、价格 + 动作三行 */
function ListingTile({
  listing,
  mine,
  cta,
  ctaPrimary,
  meta,
  onOpen,
}: {
  listing: MarketListing | OwnMarketListing
  mine: boolean
  cta: string
  ctaPrimary: boolean
  meta: string
  onOpen: () => void
}) {
  const { card } = listing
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
      aria-haspopup="dialog"
      aria-label={t("market.tileAria", {
        name: card.name,
        kind,
        price: COINS.format(listing.price),
      })}
      onClick={onOpen}
    >
      <span className="market-tile__face">
        <GameCardFace card={toFace(card)} />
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
  lock,
  error,
  onClose,
  onConfirm,
}: {
  selection: Selection
  busy: boolean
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
  const isMirror = card.id.startsWith("mirror-")
  const publicListing = selection.kind === "public" ? selection.listing : null
  const mine = publicListing?.sellerId === user.id
  const missing = price - user.coins
  const expiry = Date.parse(listing.expiresAt)
  const loadHistory = useCallback(
    (signal: AbortSignal) => fetchMarketHistory(card.id, signal),
    [card.id]
  )
  const history = useResource(loadHistory)
  const band = history.data?.priceBand

  return (
    <FlatDialog
      title={card.name}
      busy={busy}
      onClose={onClose}
      className="market-dialog"
    >
      <div className="market-trade">
        <div className="market-trade__face">
          <GameCardFace card={toFace(card)} />
        </div>
        <div className="market-trade__info">
          <p className="market-note">
            {t(isMirror ? "market.kind.mirror" : "market.kind.pool")} ·{" "}
            {rarityName(card.rarity, locale)} · {jobName(card.job, t)} · Lv.
            {card.level}
            {card.foil && ` · ${t("market.foil")}`}
          </p>
          <p className="market-price market-price--lg">
            <GiTwoCoins aria-hidden />
            <b className="arc-num">{COINS.format(price)}</b>
            <span>{t("market.coinsUnit")}</span>
          </p>
          {publicListing && (
            <p className="market-note">
              {t("market.seller", { name: publicListing.sellerName })}
              {publicListing.sellerPublicId !== null &&
                ` #${String(publicListing.sellerPublicId).padStart(6, "0")}`}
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
          {isMirror && <p className="market-note">{t("market.mirrorNote")}</p>}
        </div>
      </div>
      <section
        className="arc-well market-history"
        aria-label={t("market.refAria")}
      >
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
      {selection.kind === "own" ? (
        <p className="market-note">
          {t("market.unlistNote", {
            n: COINS.format(selection.listing.deposit),
          })}
        </p>
      ) : mine ? (
        <p className="market-note">{t("market.yourListing")}</p>
      ) : lock ? (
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
      <div className="market-trade__actions">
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
              disabled={busy}
              onClick={onConfirm}
            >
              {busy ? t("market.unlisting") : t("market.confirmUnlist")}
            </button>
          ) : mine ? (
            <Link className="arc-btn" to={OWN_LISTINGS_PATH} onClick={onClose}>
              {t("market.manage")}
            </Link>
          ) : (
            !lock && (
              <button
                type="button"
                className="arc-btn arc-btn--primary"
                disabled={busy || missing > 0}
                onClick={onConfirm}
              >
                {busy
                  ? t("market.buying")
                  : t("market.buyFor", { n: COINS.format(price) })}
              </button>
            )
          ))}
      </div>
    </FlatDialog>
  )
}
