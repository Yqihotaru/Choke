import { useCallback, useRef, useState, type CSSProperties } from "react"
import { GiTwoCoins } from "react-icons/gi"
import { LuPlus, LuStore } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type Rarity } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  ApiError,
  bidCardFace,
  cancelMarketBid,
  defToFace,
  fetchCodexPage,
  fetchMarketBidPage,
  fetchMarketBidSummary,
  fetchMarketHistory,
  fetchSellableCopies,
  fillMarketBid,
  placeMarketBid,
  type ApiCardDef,
  type MarketBid,
  type MarketSort,
} from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import {
  MARKET_MAX_PRICE,
  defaultListingPrice,
  marketTradeTax,
} from "@choke/shared/economy"

import { CardSearch, useCardPageSize, useCardSearch } from "../cards/CardPages"
import { useFlat } from "../context"
import { refreshQuests } from "../quests/store"
import { FlatDialog } from "../ui/FlatDialog"
import { FlatSelect } from "../ui/FlatSelect"
import { useStickyData, type SwitchPhase } from "../ui/motion"
import { useResource } from "../ui/useResource"
import { WbHead } from "../ui/Workbench"
import { EXPIRY, MarketPager, PageCount, RARITY_TIER } from "./MarketPager"
import "./market.css"

const COINS = new Intl.NumberFormat("en-US")
const GONE_CODES = new Set(["not_found", "bid_expired"])

type Dialog =
  | { kind: "sell"; bid: MarketBid }
  | { kind: "manage"; bid: MarketBid }
  | { kind: "place" }

interface OwnBids {
  data: MarketBid[] | null
  error: string | null
  reload: () => void
}

/**
 * 求购视图：我的求购（可撤单）+ 全服求购（卖家一键卖出）+ 发布求购。
 * 买家的金币在下单时就冻结，撤单 / 到期原额退回；成交税由卖家承担
 */
export function BidsView({
  lock,
  own,
  phase,
}: {
  lock: string | null
  own: OwnBids
  phase: SwitchPhase
}) {
  const { user } = useFlat()
  const t = useT()
  const locale = useLocale()
  const [search, setSearch] = useState("")
  const [rarity, setRarity] = useState<Rarity | "">("")
  const [sort, setSort] = useState<MarketSort>("new")
  const [page, setPage] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const limit = useCardPageSize(12, 6)
  const q = useCardSearch(search)
  const typing = search.trim() !== q

  const loadPublic = useCallback(
    (signal: AbortSignal) =>
      fetchMarketBidPage({
        q,
        rarity,
        type: "",
        sort,
        limit,
        offset: page * limit,
        signal,
      }),
    [q, rarity, sort, limit, page]
  )
  const listed = useResource(typing ? null : loadPublic)
  const { reload: reloadPublic } = listed
  const shelf = useStickyData(listed.data)
  const total = shelf.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / limit))
  const here = Math.min(page, pageCount - 1)
  const reloadAll = useCallback(() => {
    reloadPublic()
    own.reload()
  }, [reloadPublic, own])

  const filtered = Boolean(search.trim() || rarity)
  const resetPage = () => setPage(0)
  const ownBids = own.data ?? []
  const exiting = phase === "exiting" ? "exiting" : undefined

  const gradeOptions: readonly (readonly [Rarity | "", string])[] = [
    ["", t("market.rarity.all")],
    ...RARITIES.map((r) => [r, rarityName(r, locale)] as const),
  ]
  const sortOptions: readonly (readonly [MarketSort, string])[] = [
    ["new", t("market.sort.new")],
    ["asc", t("market.sort.asc")],
    ["desc", t("market.sort.desc")],
  ]

  function open(bid: MarketBid) {
    setDialog({ kind: bid.buyerId === user.id ? "manage" : "sell", bid })
  }

  let body
  if (listed.error && !shelf.data) {
    body = (
      <div className="arc-empty" role="alert" data-phase={exiting}>
        <p className="arc-empty__title">{listed.error}</p>
        <div className="arc-empty__actions">
          <button
            type="button"
            className="arc-btn arc-btn--primary"
            onClick={reloadPublic}
          >
            {t("common.retry")}
          </button>
        </div>
      </div>
    )
  } else if (!shelf.data) {
    body = (
      <div className="arc-empty" role="status" data-phase={exiting}>
        <span className="arc-empty__icon" aria-hidden>
          <LuStore />
        </span>
        <p className="arc-empty__text">{t("market.bid.loading")}</p>
      </div>
    )
  } else if (shelf.data.rows.length === 0) {
    body = (
      <div
        className="arc-empty market-empty"
        role="status"
        data-tone={filtered ? "filtered" : "public"}
        data-phase={exiting}
      >
        <span className="arc-empty__icon" aria-hidden>
          <LuStore />
        </span>
        <p className="arc-empty__title">
          {filtered ? t("market.emptyFiltered") : t("market.bid.emptyAll")}
        </p>
        <p className="arc-empty__text">
          {filtered ? t("market.emptyFilteredHint") : t("market.bid.emptyAllHint")}
        </p>
        {!filtered && !lock && (
          <div className="arc-empty__actions">
            <button
              type="button"
              className="arc-btn arc-btn--primary"
              onClick={() => setDialog({ kind: "place" })}
            >
              <LuPlus aria-hidden />
              {t("market.bid.new")}
            </button>
          </div>
        )}
      </div>
    )
  } else {
    body = (
      <div
        className="market-grid market-shelf"
        role="group"
        aria-label={t("market.resultsBids")}
        data-enter="switch"
        data-phase={exiting}
        data-stale={shelf.stale ? "" : undefined}
      >
        {shelf.data.rows.map((bid, index) => (
          <BidTile
            key={bid.id}
            bid={bid}
            index={index}
            mine={bid.buyerId === user.id}
            lock={!!lock}
            onOpen={() => open(bid)}
          />
        ))}
      </div>
    )
  }

  return (
    <>
      <div
        className="market-filters market-filters--bids"
        data-phase={exiting}
      >
        <CardSearch
          value={search}
          onChange={(next) => {
            if (next.trim() !== search.trim()) resetPage()
            setSearch(next)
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
          className="arc-btn arc-btn--primary arc-btn--sm"
          disabled={!!lock}
          title={lock ?? undefined}
          onClick={() => setDialog({ kind: "place" })}
        >
          <LuPlus aria-hidden />
          {t("market.bid.new")}
        </button>
      </div>

      {ownBids.length > 0 && (
        <section aria-labelledby="market-bids-mine" className="market-bids-mine">
          <WbHead
            id="market-bids-mine"
            title={t("market.bid.mine")}
            count={<b className="arc-num">{ownBids.length}</b>}
          />
          <div
            className="market-grid market-shelf"
            role="group"
            aria-label={t("market.bid.mine")}
            data-enter="switch"
            data-phase={exiting}
          >
            {ownBids.map((bid, index) => (
              <BidTile
                key={bid.id}
                bid={bid}
                index={index}
                mine
                lock={!!lock}
                onOpen={() => open(bid)}
              />
            ))}
          </div>
        </section>
      )}

      <WbHead
        id="market-results"
        title={t("market.resultsBids")}
        count={
          total > 0 ? <PageCount here={here} pageCount={pageCount} /> : undefined
        }
      />
      {body}
      {total > 0 && (
        <MarketPager
          page={here}
          pageCount={pageCount}
          phase={phase}
          onChange={setPage}
        />
      )}

      {dialog?.kind === "sell" && (
        <SellBidDialog
          bid={dialog.bid}
          onClose={() => setDialog(null)}
          onChanged={reloadAll}
        />
      )}
      {dialog?.kind === "manage" && (
        <CancelBidDialog
          bid={dialog.bid}
          onClose={() => setDialog(null)}
          onChanged={reloadAll}
        />
      )}
      {dialog?.kind === "place" && (
        <PlaceBidDialog
          onClose={() => setDialog(null)}
          onChanged={() => {
            setPage(0)
            reloadAll()
          }}
        />
      )}
    </>
  )
}

/** 一条求购单：卡面（求购的是这张卡，不限等级）+ 卡名 + 求购价 */
function BidTile({
  bid,
  index,
  mine,
  lock,
  onOpen,
}: {
  bid: MarketBid
  index: number
  mine: boolean
  lock: boolean
  onOpen: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const { card } = bid
  const kind = t(
    card.id.startsWith("mirror-") ? "market.kind.mirror" : "market.kind.pool"
  )
  const expiry = Date.parse(bid.expiresAt)
  const meta = mine
    ? Number.isFinite(expiry)
      ? EXPIRY[locale].format(expiry)
      : ""
    : bid.buyerName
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
      data-rarity={card.rarity}
      data-tier={RARITY_TIER[card.rarity]}
      aria-haspopup="dialog"
      aria-label={t("market.bid.tileAria", {
        name: card.name,
        kind,
        price: COINS.format(bid.price),
      })}
      onClick={onOpen}
    >
      <span className="market-tile__face">
        <GameCardFace card={bidCardFace(card)} />
      </span>
      <span className="market-tile__name" title={card.name}>
        {card.name}
      </span>
      <span className="market-tile__meta">
        {[kind, meta].filter(Boolean).join(" · ")}
      </span>
      <span className="market-tile__foot">
        <span className="market-price">
          <GiTwoCoins aria-hidden />
          <b className="arc-num">{COINS.format(bid.price)}</b>
        </span>
        <span
          className={[
            "arc-btn arc-btn--sm market-tile__cta",
            !mine && !lock && "arc-btn--primary",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-hidden
        >
          {mine ? t("market.bid.ctaManage") : t("market.bid.ctaSell")}
        </span>
      </span>
    </button>
  )
}

/** 卖家一键成交：从自己手里挑一张能卖的同卡，立刻拿到「求购价 − 成交税」 */
function SellBidDialog({
  bid,
  onClose,
  onChanged,
}: {
  bid: MarketBid
  onClose: () => void
  onChanged: () => void
}) {
  const { user, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const { card, price } = bid
  const loadCopies = useCallback(
    (signal: AbortSignal) => fetchSellableCopies(user.id, card.id, signal),
    [user.id, card.id]
  )
  const copies = useResource(loadCopies)
  const [chosen, setChosen] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; gone: boolean } | null>(
    null
  )
  const inFlight = useRef(false)
  const dirty = useRef(false)

  const eligible = copies.data?.eligible ?? []
  const owned = copies.data?.owned ?? 0
  const pick = eligible.some((c) => c.userCardId === chosen)
    ? chosen
    : (eligible[0]?.userCardId ?? null)
  const tax = marketTradeTax(price)
  const proceeds = Math.max(0, price - tax)

  function close() {
    if (dirty.current) onChanged()
    onClose()
  }

  async function sell() {
    if (pick === null || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await fillMarketBid(user.id, bid.id, pick)
      notify(
        t("market.bid.sell.done", {
          name: result.cardName,
          n: COINS.format(result.proceeds),
        }),
        "success"
      )
      void refreshQuests()
      refreshUser()
      onChanged()
      onClose()
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.code : undefined
      dirty.current = true
      setError({
        text: reason instanceof Error ? reason.message : t("market.tradeFail"),
        gone: code !== undefined && GONE_CODES.has(code),
      })
      refreshUser()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <FlatDialog
      title={t("market.bid.sell.title", { name: card.name })}
      busy={busy}
      onClose={close}
      className="market-dialog"
    >
      <div className="market-trade">
        <div className="market-trade__face">
          <GameCardFace card={bidCardFace(card)} />
        </div>
        <div className="market-trade__info">
          <p className="market-note">
            {rarityName(card.rarity, locale)}
            {" · "}
            {t("market.bid.buyer", { name: bid.buyerName })}
          </p>
          <p className="market-price market-price--lg">
            <GiTwoCoins aria-hidden />
            <b className="arc-num">{COINS.format(price)}</b>
            <span>{t("market.coinsUnit")}</span>
          </p>
          <p className="market-note">
            {t("market.bid.sell.proceeds", {
              n: COINS.format(proceeds),
              tax: COINS.format(tax),
            })}
          </p>
        </div>
      </div>

      {copies.error ? (
        <p className="market-bad" role="alert">
          {copies.error}{" "}
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            onClick={copies.reload}
          >
            {t("common.retry")}
          </button>
        </p>
      ) : !copies.data ? (
        <p className="market-note" role="status">
          {t("market.bid.sell.loading")}
        </p>
      ) : owned === 0 ? (
        <p className="market-bad">{t("market.bid.sell.none")}</p>
      ) : eligible.length === 0 ? (
        <p className="market-bad">{t("market.bid.sell.blocked", { n: owned })}</p>
      ) : (
        <fieldset className="market-copies" disabled={busy}>
          <legend>{t("market.bid.sell.pick")}</legend>
          {eligible.map((copy) => (
            <label
              key={copy.userCardId}
              className={[
                "market-copy",
                pick === copy.userCardId && "is-picked",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <input
                type="radio"
                name="market-bid-copy"
                checked={pick === copy.userCardId}
                onChange={() => setChosen(copy.userCardId)}
              />
              <span className="arc-num">
                Lv.{copy.level}
                {copy.constellation > 0 && ` · C${copy.constellation}`}
                {copy.foil && ` · ${t("market.foil")}`}
              </span>
            </label>
          ))}
          {owned > eligible.length && (
            <p className="market-note">
              {t("market.bid.sell.someBlocked", { n: owned - eligible.length })}
            </p>
          )}
        </fieldset>
      )}

      {error && (
        <p className="market-bad" role="alert">
          {error.text}
        </p>
      )}
      <div className="market-trade__actions">
        <button type="button" className="arc-btn" disabled={busy} onClick={close}>
          {t("common.close")}
        </button>
        {!error?.gone && pick !== null && (
          <button
            type="button"
            className="arc-btn arc-btn--primary"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={() => void sell()}
          >
            {busy
              ? t("market.bid.sell.busy")
              : t("market.bid.sell.confirm", { n: COINS.format(proceeds) })}
          </button>
        )}
      </div>
    </FlatDialog>
  )
}

/** 撤销自己的求购单：冻结的金币原额退回 */
function CancelBidDialog({
  bid,
  onClose,
  onChanged,
}: {
  bid: MarketBid
  onClose: () => void
  onChanged: () => void
}) {
  const { user, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const { card, price } = bid
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; gone: boolean } | null>(
    null
  )
  const inFlight = useRef(false)
  const expiry = Date.parse(bid.expiresAt)

  async function cancel() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await cancelMarketBid(user.id, bid.id)
      notify(
        t("market.bid.cancel.done", { n: COINS.format(result.refunded) }),
        "success"
      )
      refreshUser()
      onChanged()
      onClose()
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.code : undefined
      setError({
        text: reason instanceof Error ? reason.message : t("market.tradeFail"),
        gone: code !== undefined && GONE_CODES.has(code),
      })
      refreshUser()
      onChanged()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <FlatDialog
      title={t("market.bid.cancel.title")}
      busy={busy}
      onClose={onClose}
      className="market-dialog"
    >
      <div className="market-trade">
        <div className="market-trade__face">
          <GameCardFace card={bidCardFace(card)} />
        </div>
        <div className="market-trade__info">
          <p className="market-note">
            {card.name} · {rarityName(card.rarity, locale)}
          </p>
          <p className="market-price market-price--lg">
            <GiTwoCoins aria-hidden />
            <b className="arc-num">{COINS.format(price)}</b>
            <span>{t("market.coinsUnit")}</span>
          </p>
          {Number.isFinite(expiry) && (
            <p className="market-note">
              {t("market.expires")}
              <time dateTime={bid.expiresAt}>
                {EXPIRY[locale].format(expiry)}
              </time>
            </p>
          )}
          <p className="market-note">{t("market.bid.mineNote")}</p>
        </div>
      </div>
      <p className="market-note">
        {t("market.bid.cancel.note", { n: COINS.format(price) })}
      </p>
      {error && (
        <p className="market-bad" role="alert">
          {error.text}
        </p>
      )}
      <div className="market-trade__actions">
        <button type="button" className="arc-btn" disabled={busy} onClick={onClose}>
          {t("common.close")}
        </button>
        {!error?.gone && (
          <button
            type="button"
            className="arc-btn arc-btn--danger"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={() => void cancel()}
          >
            {busy
              ? t("market.bid.cancel.busy")
              : t("market.bid.cancel.confirm", { n: COINS.format(price) })}
          </button>
        )}
      </div>
    </FlatDialog>
  )
}

/** 发布求购：先搜卡名挑一张，再定价；确认时金币立刻冻结 */
function PlaceBidDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void
  onChanged: () => void
}) {
  const { user, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const [search, setSearch] = useState("")
  const q = useCardSearch(search)
  const [picked, setPicked] = useState<ApiCardDef | null>(null)
  const [price, setPrice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inFlight = useRef(false)

  const loadResults = useCallback(
    (signal: AbortSignal) => fetchCodexPage({ q, limit: 8, signal }),
    [q]
  )
  const results = useResource(!picked && q ? loadResults : null)
  const candidates = (results.data?.rows ?? []).filter(
    (row) => row.cardType !== "hero" && !row.id.startsWith("hero-")
  )

  const pickedId = picked?.id
  const loadRef = useCallback(
    (signal: AbortSignal) =>
      Promise.all([
        fetchMarketHistory(pickedId ?? "", signal),
        fetchMarketBidSummary(pickedId ?? "", signal),
      ]).then(([history, summary]) => ({ history, summary })),
    [pickedId]
  )
  const reference = useResource(pickedId ? loadRef : null)
  const band = reference.data?.history.priceBand ?? null
  const topBid = reference.data?.summary.card.highest ?? null

  const shown =
    price ??
    (picked ? String(band?.avgPrice ?? defaultListingPrice(picked.rarity)) : "")
  const value = Number(shown)
  const valid =
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MARKET_MAX_PRICE
  const short = valid && user.coins < value

  async function submit() {
    if (!picked || !valid || short || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      await placeMarketBid(user.id, picked.id, value)
      notify(
        t("market.bid.place.done", { name: picked.name, n: COINS.format(value) }),
        "success"
      )
      refreshUser()
      onChanged()
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t("market.tradeFail")
      )
      reference.reload()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <FlatDialog
      title={t("market.bid.place.title")}
      busy={busy}
      onClose={onClose}
      className="market-dialog market-dialog--list"
    >
      {!picked ? (
        <div className="market-list">
          <CardSearch
            value={search}
            placeholder={t("market.bid.place.search")}
            onChange={setSearch}
          />
          {results.error ? (
            <p className="market-bad" role="alert">
              {results.error}
            </p>
          ) : !q ? (
            <p className="market-note">{t("market.bid.place.hint")}</p>
          ) : !results.data || search.trim() !== q ? (
            <p className="market-note" role="status">
              {t("market.bid.place.searching")}
            </p>
          ) : candidates.length === 0 ? (
            <p className="market-note">{t("market.bid.place.noResult")}</p>
          ) : (
            <ul className="market-pick">
              {candidates.map((def) => (
                <li key={def.id}>
                  <button
                    type="button"
                    className="market-pick__row"
                    onClick={() => {
                      setPicked(def)
                      setPrice(null)
                      setError("")
                    }}
                  >
                    <span
                      className="market-pick__dot"
                      style={{ background: RARITY_COLOR[def.rarity] }}
                      aria-hidden
                    />
                    <span className="market-pick__name">{def.name}</span>
                    <span className="market-pick__rarity">
                      {rarityName(def.rarity, locale)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <form
          className="market-list"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="market-trade">
            <div className="market-trade__face">
              <GameCardFace card={defToFace(picked)} />
            </div>
            <div className="market-trade__info">
              <p className="market-note">
                {picked.name} · {rarityName(picked.rarity, locale)}
              </p>
              <span className="arc-pill arc-pill--gold">
                <GiTwoCoins aria-hidden />
                {t("topbar.gold")}
                <b className="arc-num">{COINS.format(user.coins)}</b>
              </span>
              {band && (
                <p className="market-note">
                  {t("market.bid.place.ref", { avg: band.avgPrice })}
                </p>
              )}
              {topBid !== null && (
                <p className="market-note">
                  {t("market.bid.place.top", { n: COINS.format(topBid) })}
                </p>
              )}
              {reference.error && (
                <p className="market-note">
                  {t("market.refFail")}{" "}
                  <button
                    type="button"
                    className="arc-btn arc-btn--ghost arc-btn--sm"
                    onClick={reference.reload}
                  >
                    {t("common.retry")}
                  </button>
                </p>
              )}
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                disabled={busy}
                onClick={() => setPicked(null)}
              >
                {t("market.bid.place.change")}
              </button>
            </div>
          </div>
          <label className="arc-well market-list__price">
            <span className="market-list__label">
              {t("market.bid.place.price")}
            </span>
            <span className="market-list__field">
              <GiTwoCoins aria-hidden />
              <input
                className="market-list__input arc-num"
                type="number"
                inputMode="numeric"
                min={1}
                max={MARKET_MAX_PRICE}
                step={1}
                required
                value={shown}
                disabled={busy}
                aria-invalid={!valid || undefined}
                onChange={(event) => {
                  setPrice(event.target.value)
                  setError("")
                }}
              />
            </span>
          </label>
          {valid && (
            <p className="market-note">
              {t("market.bid.place.escrow", { n: COINS.format(value) })}
            </p>
          )}
          {short && (
            <p className="market-bad">
              {t("market.bid.place.short", { n: COINS.format(value) })}
            </p>
          )}
          {error && (
            <p className="market-bad" role="alert">
              {error}
            </p>
          )}
          <button
            className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
            type="submit"
            aria-busy={busy || undefined}
            disabled={!valid || short || busy}
          >
            {busy
              ? t("market.bid.place.busy")
              : t("market.bid.place.confirm", {
                  n: valid ? COINS.format(value) : "—",
                })}
          </button>
        </form>
      )}
    </FlatDialog>
  )
}
