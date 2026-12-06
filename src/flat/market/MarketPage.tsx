import { useCallback, useEffect, useRef, useState } from "react"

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
import { featureLockHint } from "@/tutorial/unlocks"

import { CardPager, CardSearch, useCardPageSize, useCardSearch } from "../cards/CardPages"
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
  zh: new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  en: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
}
const SELL_PATH = `${FLAT_ROUTES.album}?mode=list`

type Selection = { kind: "public"; listing: MarketListing } | { kind: "own"; listing: OwnMarketListing }
type TradeError = { text: string; gone: boolean }

export function MarketPage() {
  const { user, progress, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const view = new URLSearchParams(useRouteSearch()).get("view") === "own" ? "own" : "public"
  const lock = featureLockHint("market", progress)
  const [search, setSearch] = useState("")
  const [rarity, setRarity] = useState<Rarity | "">("")
  const [type, setType] = useState<MarketCardType | "">("")
  const [sort, setSort] = useState<MarketSort>("new")
  const [selected, setSelected] = useState<Selection | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<TradeError | null>(null)
  const inFlight = useRef(false)
  const resultsRef = useRef<HTMLHeadingElement>(null)
  const limit = useCardPageSize(16, 8)
  const q = useCardSearch(search)
  const settling = search.trim() !== q
  const [paging, setPaging] = useState({ page: 0, limit })
  const page = paging.limit === limit ? paging.page : 0
  const loadPublic = useCallback((signal: AbortSignal) => fetchMarketPage({ q, rarity, type, sort, limit, offset: page * limit, signal }), [q, rarity, type, sort, limit, page])
  const loadOwn = useCallback((signal: AbortSignal) => fetchOwnListings(user.id, signal), [user.id])
  const listed = useResource(view === "public" && !settling ? loadPublic : null)
  const own = useResource(view === "own" ? loadOwn : null)
  const { reload: reloadPublic } = listed
  const { reload: reloadOwn } = own
  const current = view === "public" ? listed : own
  const visible = view === "public" ? listed.data?.rows : own.data
  const total = view === "public" ? listed.data?.total : own.data?.length
  const pageCount = Math.max(1, Math.ceil((listed.data?.total ?? 0) / limit))
  const nextExpiry = visible?.reduce((next, listing) => Math.min(next, Date.parse(listing.expiresAt)), Infinity) ?? Infinity
  const reloadCurrent = view === "public" ? reloadPublic : reloadOwn
  const resetPage = () => setPaging({ page: 0, limit })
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
  else if (listed.data && page >= pageCount) setPaging({ page: pageCount - 1, limit })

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
    if (selection.kind === "public" && (lock || selection.listing.sellerId === user.id || user.coins < listing.price)) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    let changed = false
    try {
      let message: string
      if (selection.kind === "own") {
        const result = await unlistMarketCard(user.id, listing.id)
        message = t("market.unlistedMsg", { name: listing.card.name, n: COINS.format(result.depositRefunded) })
      } else {
        const result = await buyMarketListing(user.id, listing.id)
        message = t("market.boughtMsg", { name: listing.card.name, n: COINS.format(result.price) })
        void refreshQuests()
      }
      changed = true
      setSelected(null)
      notify(message, "success")
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.code : undefined
      const gone = code === "not_found" || code === "listing_expired" || code === "card_moved"
      changed = gone || code === "network" || code === "timeout" || code === "bad_response"
      setError({ text: reason instanceof Error ? reason.message : t("market.tradeFail"), gone })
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

  return (
    <div className="fl-page fl-market">
      <header className="fl-page__head">
        <h1 className="fl-page__title">{t("market.title")}</h1>
        <span className="fl-page__spacer" />
        {!lock && <Link to={SELL_PATH} className="bk-btn bk-btn--main">{t("market.sellFromAlbum")}</Link>}
      </header>
      {lock && <p className="fl-market__locked" role="status">{lock}{t("market.lockedBrowse")}{" "}
        {!progress.linkedAccount && <a className="fl-link" href="/home?panel=account">{t("market.bind")}</a>}
      </p>}
      <div className="bk-seg fl-market__views" role="group" aria-label={t("market.viewsAria")}>
        <Link to={FLAT_ROUTES.market} aria-current={view === "public" ? "page" : undefined}>{t("market.viewOnSale")}</Link>
        <Link to={OWN_LISTINGS_PATH} aria-current={view === "own" ? "page" : undefined}>{t("market.viewOwn")}</Link>
      </div>
      {view === "public" && <div className="fl-market__filters">
        <CardSearch value={search} onChange={(next) => { if (next.trim() !== search.trim()) resetPage(); setSearch(next) }} />
        <FlatSelect label={t("market.filter.kind")} value={type} options={kindOptions} onChange={(next) => { resetPage(); setType(next) }} />
        <FlatSelect label={t("market.filter.rarity")} value={rarity} options={gradeOptions} onChange={(next) => { resetPage(); setRarity(next) }} />
        <FlatSelect label={t("market.filter.sort")} value={sort} options={sortOptions} onChange={(next) => { resetPage(); setSort(next) }} />
      </div>}
      <section className="fl-market__results" aria-labelledby="market-results" aria-busy={!current.data && !current.error}>
        <h2 id="market-results" ref={resultsRef} tabIndex={-1}>
          {view === "public" ? t("market.resultsOnSale") : t("market.resultsOwn")}{total !== undefined && ` · ${t("market.count", { n: COINS.format(total) })}`}
        </h2>
        {current.error ? (
          <p className="bk-empty" role="alert">{current.error} <button type="button" className="bk-btn bk-btn--ghost" onClick={reloadCurrent}>{t("common.retry")}</button></p>
        ) : !visible ? <p className="bk-empty" role="status">{t("market.loadingListings")}</p> : !visible.length ? (
          <p className="bk-empty" role="status">{view === "own" ? t("market.emptyOwn") : q || rarity || type ? t("market.emptyFiltered") : t("market.emptyPublic")}</p>
        ) : view === "public" && listed.data ? (
          <div className="fl-market__grid">
            {listed.data.rows.map((listing) => (
              <ListingTile key={listing.id} listing={listing} mine={listing.sellerId === user.id} onOpen={() => inspect({ kind: "public", listing })} />
            ))}
          </div>
        ) : own.data && (
          <div className="fl-market__grid">
            {own.data.map((listing) => (
              <ListingTile key={listing.id} listing={listing} mine onOpen={() => inspect({ kind: "own", listing })} />
            ))}
          </div>
        )}
        {view === "public" && !!total && <CardPager page={page} pageCount={pageCount} onChange={(index) => {
          resultsRef.current?.focus()
          setPaging({ page: index, limit })
        }} />}
        <RefetchWhenDue dueAt={Number.isFinite(nextExpiry) ? nextExpiry : Infinity} refetch={reloadCurrent} />
      </section>
      {selected && <ListingDialog selection={selected} busy={busy} lock={lock} error={error} onClose={() => setSelected(null)} onConfirm={() => void transact(selected)} />}
    </div>
  )
}

function ListingTile({ listing, mine, onOpen }: { listing: MarketListing | OwnMarketListing; mine: boolean; onOpen: () => void }) {
  const { card } = listing
  const t = useT()
  const kind = t(card.id.startsWith("mirror-") ? "market.kind.mirror" : "market.kind.pool")
  return (
    <button type="button" className="fl-library-tile fl-market__tile" aria-haspopup="dialog" aria-label={t("market.tileAria", { name: card.name, kind, price: COINS.format(listing.price) })} onClick={onOpen}>
      <GameCardFace card={toFace(card)} />
      <span className="fl-market__tile-info">
        <strong title={card.name}>{card.name}</strong>
        <span className="fl-market__price"><b>{COINS.format(listing.price)}</b> {t("market.coinsUnit")}</span>
        <small>{kind}{mine && t("market.mineTag")}</small>
      </span>
    </button>
  )
}

function ListingDialog({ selection, busy, lock, error, onClose, onConfirm }: {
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
  const loadHistory = useCallback((signal: AbortSignal) => fetchMarketHistory(card.id, signal), [card.id])
  const history = useResource(loadHistory)
  const band = history.data?.priceBand

  return (
    <FlatDialog title={card.name} busy={busy} onClose={onClose}>
      <div className="fl-market-trade">
        <div className="fl-market-trade__face"><GameCardFace card={toFace(card)} /></div>
        <div className="fl-market-trade__info">
          <p className="bk-note">{t(isMirror ? "market.kind.mirror" : "market.kind.pool")} · {rarityName(card.rarity, locale)} · {jobName(card.job, t)} · Lv.{card.level}{card.foil && ` · ${t("market.foil")}`}</p>
          <p className="fl-market__price"><b>{COINS.format(price)}</b> {t("market.coinsUnit")}</p>
          {publicListing && <p className="bk-note">{t("market.seller", { name: publicListing.sellerName })}{publicListing.sellerPublicId !== null && ` #${String(publicListing.sellerPublicId).padStart(6, "0")}`}</p>}
          {Number.isFinite(expiry) && <p className="bk-note">{t("market.expires")}<time dateTime={listing.expiresAt}>{EXPIRY[locale].format(expiry)}</time></p>}
          {isMirror && <p className="bk-note">{t("market.mirrorNote")}</p>}
        </div>
      </div>
      <section className="fl-market-history" aria-label={t("market.refAria")}>
        {history.error ? <p className="bk-note" role="alert">{t("market.refFail")} <button type="button" className="bk-btn bk-btn--ghost" onClick={history.reload}>{t("common.retry")}</button></p>
          : !history.data ? <p className="bk-note" role="status">{t("market.refLoading")}</p>
          : band ? <>
            <p>{t("market.refAvg")} <b>{COINS.format(band.avgPrice)}</b> {t("market.coinsUnit")} <span className="bk-note">{t("market.refSamples", { n: band.sampleCount })}</span></p>
            <p className="bk-note">{t("market.bandLabel")}{COINS.format(band.minPrice)}–{COINS.format(band.maxPrice)} {t("market.coinsUnit")}</p>
            <details>
              <summary>{t("market.salesHistory")}</summary>
              <ul>{history.data.sales.map((sale) => <li key={sale.id}>{COINS.format(sale.price)} {t("market.coinsUnit")}</li>)}</ul>
            </details>
          </> : <p className="bk-note">{t("market.noSales")}</p>}
      </section>
      {error && <p className="bk-error" role="alert">{error.text}</p>}
      {selection.kind === "own" ? <p className="bk-note">{t("market.unlistNote", { n: COINS.format(selection.listing.deposit) })}</p>
        : mine ? <p className="bk-note">{t("market.yourListing")}</p>
          : lock ? <p className="bk-note">{lock}</p>
            : missing > 0 ? <p className="bk-error">{t("market.short", { n: COINS.format(missing) })}</p>
              : <p className="bk-note">{t("market.afterBuy", { n: COINS.format(user.coins - price) })}</p>}
      <div className="fl-market-trade__actions">
        <button type="button" className="bk-btn" disabled={busy} onClick={onClose}>{t("common.close")}</button>
        {!error?.gone && (selection.kind === "own" ? (
          <button type="button" className="bk-btn bk-btn--danger" disabled={busy} onClick={onConfirm}>{busy ? t("market.unlisting") : t("market.confirmUnlist")}</button>
        ) : mine ? (
          <Link className="bk-btn" to={OWN_LISTINGS_PATH} onClick={onClose}>{t("market.manage")}</Link>
        ) : !lock && (
          <button type="button" className="bk-btn bk-btn--main" disabled={busy || missing > 0} onClick={onConfirm}>
            {busy ? t("market.buying") : t("market.buyFor", { n: COINS.format(price) })}
          </button>
        ))}
      </div>
    </FlatDialog>
  )
}
