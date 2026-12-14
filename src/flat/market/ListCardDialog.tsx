import { useCallback, useRef, useState } from "react"
import { GiTwoCoins } from "react-icons/gi"

import { GameCardFace } from "@/card/GameCardFace"
import {
  ApiError,
  fetchMarketBidSummary,
  fetchMarketHistory,
  fetchMarketPage,
  fillMarketBid,
  listMarketCard,
  toFace,
} from "@/desk/session/api"
import type { ApiUserCard } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { featureLockHint } from "@/tutorial/unlocks"
import {
  MARKET_MAX_PRICE,
  MARKET_TRADE_TAX_RATE,
  defaultListingPrice,
  marketListingFees,
  marketTradeTax,
} from "@choke/shared/economy"

import "./market.css"

const COINS = new Intl.NumberFormat("en-US")

/** 费用拆分的几个小标签。文案表里只有整句版（market.listFees），拆开显示的叫法先写在这里 */
const FEE_LABEL: Record<
  Locale,
  {
    tax: string
    deposit: string
    upfront: string
    net: string
    netNote: (rate: string) => string
  }
> = {
  zh: {
    tax: "上架税（不退）",
    deposit: "押金（会退回）",
    upfront: "现在预扣",
    net: "成交后到手",
    netNote: (rate) => `已扣 ${rate} 成交税，押金另退`,
  },
  en: {
    tax: "Listing tax (kept)",
    deposit: "Deposit (refunded)",
    upfront: "Charged now",
    net: "You get on sale",
    netNote: (rate) =>
      `After the ${rate} trade tax; deposit refunded separately`,
  },
}

export function ListCardDialog({
  card,
  onClose,
  onListed,
  onSold,
}: {
  card: ApiUserCard
  onClose: () => void
  onListed: () => void
  /** 直接卖给求购单后：这张卡已经易主，调用方要刷新卡册 */
  onSold?: () => void
}) {
  const { user, progress, notify, refreshUser } = useFlat()
  const t = useT()
  const locale = useLocale()
  const label = FEE_LABEL[locale]
  const lock = featureLockHint("market", progress)
  const loadMarketData = useCallback(
    async (signal: AbortSignal) => {
      const [historyRes, listingsRes, bidsRes] = await Promise.all([
        fetchMarketHistory(card.id, signal, card.rarity),
        fetchMarketPage({
          q: "",
          rarity: card.rarity,
          type: "",
          sort: "asc",
          limit: 60,
          offset: 0,
          signal,
        }),
        fetchMarketBidSummary(card.id, signal),
      ])
      return { history: historyRes, listings: listingsRes, bids: bidsRes }
    },
    [card.id, card.rarity]
  )
  const marketData = useResource(lock ? null : loadMarketData)
  const historyData = marketData.data?.history
  const listingsData = marketData.data?.listings
  const bidsData = marketData.data?.bids
  // 自己的求购单不能卖给自己：挑最高的别人的求购
  const topBid = bidsData?.card.bids.find((b) => b.buyerId !== user.id) ?? null
  const topBidProceeds = topBid
    ? Math.max(0, topBid.price - marketTradeTax(topBid.price))
    : 0
  const band = historyData?.priceBand
  const rarityBand = historyData?.rarityBand ?? null
  const rarityLabel = rarityName(card.rarity, locale)

  const rarityRows = listingsData?.rows ?? []
  const sameCardListings = rarityRows.filter((l) => l.card.id === card.id)
  const rarityListingMin = rarityRows[0]?.price ?? null
  const rarityListingMax =
    rarityRows.length > 0 ? rarityRows[rarityRows.length - 1]!.price : null
  const rarityListingAvg =
    rarityRows.length > 0
      ? Math.round(
          rarityRows.reduce((sum, item) => sum + item.price, 0) /
            rarityRows.length
        )
      : null
  const sameCardListingMin = sameCardListings[0]?.price ?? null

  const [price, setPrice] = useState(() => String(defaultListingPrice(card.rarity)))
  const [confirming, setConfirming] = useState(false)
  const [sellConfirming, setSellConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inFlight = useRef(false)
  const value = Number(price)
  const valid =
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MARKET_MAX_PRICE
  const fees = valid ? marketListingFees(value) : null
  const canList = !lock && fees !== null && user.coins >= fees.upfrontTotal
  // 和服务端成交结算同一个舍入：成交税向下取整
  const net = valid ? value - marketTradeTax(value) : null
  const short = fees !== null && user.coins < fees.upfrontTotal

  const pctDiff = (target: number, base: number) => {
    if (base <= 0) return null
    const diff = target - base
    const pct = Math.round((diff / base) * 100)
    if (diff === 0) return "与均价持平"
    return diff > 0
      ? `高 ${COINS.format(diff)} 金币（+${pct}%）`
      : `低 ${COINS.format(-diff)} 金币（${pct}%）`
  }

  async function submit() {
    if (!canList || inFlight.current) return
    if (!confirming) {
      setConfirming(true)
      return
    }
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      await listMarketCard(user.id, card.userCardId, value)
      notify(t("market.listedMsg", { name: card.name, n: value }), "success")
      onListed()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("market.listFail"))
      setConfirming(false)
      marketData.reload()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function sellToTopBid() {
    if (!topBid || inFlight.current) return
    if (!sellConfirming) {
      setSellConfirming(true)
      return
    }
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      const result = await fillMarketBid(user.id, topBid.id, card.userCardId)
      notify(
        t("market.bid.sell.done", {
          name: result.cardName,
          n: COINS.format(result.proceeds),
        }),
        "success"
      )
      refreshUser()
      ;(onSold ?? onListed)()
    } catch (reason) {
      const gone =
        reason instanceof ApiError &&
        (reason.code === "not_found" || reason.code === "bid_expired")
      setError(reason instanceof Error ? reason.message : t("market.tradeFail"))
      setSellConfirming(false)
      if (gone) marketData.reload()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <FlatDialog
      title={t("market.listTitle", { name: card.name })}
      onClose={onClose}
      busy={busy}
      className="market-dialog market-dialog--list"
    >
      {lock ? (
        <div className="arc-lock" role="status">
          <p className="arc-empty__text">{lock}</p>
        </div>
      ) : (
        <div className="market-list">
          <div className="market-trade">
            <div className="market-trade__face">
              <GameCardFace card={toFace({ ...card, chips: [] })} />
            </div>
            <div className="market-trade__info">
              <p className="market-note">
                {rarityLabel} · Lv.{card.level}
              </p>
              <span className="arc-pill arc-pill--gold">
                <GiTwoCoins aria-hidden />
                {t("topbar.gold")}
                <b className="arc-num">{COINS.format(user.coins)}</b>
              </span>
              <p className="market-note">
                {t("market.listIntro", { n: COINS.format(user.coins) })}
              </p>
              {!!card.chips?.length && <p className="market-note">{t("market.chipsStay")}</p>}
              {band && (
                <p className="market-note">
                  {t("market.listBand", {
                    avg: band.avgPrice,
                    min: band.minPrice,
                    max: band.maxPrice,
                  })}
                </p>
              )}
              {marketData.error && (
                <p className="market-note">
                  {t("market.refFail")}{" "}
                  <button
                    type="button"
                    className="arc-btn arc-btn--ghost arc-btn--sm"
                    onClick={marketData.reload}
                  >
                    {t("common.retry")}
                  </button>
                </p>
              )}
            </div>
          </div>

          <div className="market-intel">
            <div className="market-intel__card">
              <div className="market-intel__head">
                <b>同品质成交浮动（{rarityLabel}）</b>
                <span>
                  {rarityBand
                    ? `近 ${rarityBand.sampleCount} 笔成交`
                    : marketData.loading
                      ? "读取中…"
                      : "暂无成交"}
                </span>
              </div>
              {rarityBand ? (
                <>
                  <div className="market-intel__stats arc-num">
                    <div>
                      <span>均价</span>
                      <b>{COINS.format(rarityBand.avgPrice)}</b>
                    </div>
                    <div>
                      <span>中位价</span>
                      <b>{COINS.format(rarityBand.medianPrice)}</b>
                    </div>
                    <div>
                      <span>浮动区间</span>
                      <b>
                        {COINS.format(rarityBand.minPrice)} ~{" "}
                        {COINS.format(rarityBand.maxPrice)}
                      </b>
                    </div>
                  </div>
                  {(historyData?.raritySales?.length ?? 0) > 0 && (
                    <div className="market-intel__chips">
                      {historyData!.raritySales!.slice(0, 6).map((s) => (
                        <span
                          key={s.id}
                          className={`market-intel__chip${s.cardId === card.id ? " is-self" : ""}`}
                        >
                          {s.cardName ?? s.cardId} · {COINS.format(s.price)}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="market-note">该品质暂无历史成交记录。</p>
              )}
            </div>

            <div className="market-intel__card">
              <div className="market-intel__head">
                <b>同品质已挂单（当前在售）</b>
                <span>
                  {listingsData
                    ? `同品质 ${listingsData.total} 单 · 同卡 ${sameCardListings.length} 单`
                    : marketData.loading
                      ? "读取中…"
                      : "—"}
                </span>
              </div>
              {rarityRows.length > 0 ? (
                <>
                  <div className="market-intel__stats arc-num">
                    <div>
                      <span>地板价</span>
                      <b>{COINS.format(rarityListingMin!)}</b>
                    </div>
                    <div>
                      <span>在售均价</span>
                      <b>{COINS.format(rarityListingAvg!)}</b>
                    </div>
                    <div>
                      <span>同卡最低</span>
                      <b>
                        {sameCardListingMin != null
                          ? COINS.format(sameCardListingMin)
                          : "暂无在售"}
                      </b>
                    </div>
                  </div>
                  <div className="market-intel__chips">
                    {rarityRows.slice(0, 5).map((item) => (
                      <span
                        key={item.id}
                        className={`market-intel__chip${item.card.id === card.id ? " is-self" : ""}`}
                      >
                        {item.card.name} Lv.{item.card.level} ·{" "}
                        {COINS.format(item.price)}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="market-note">当前市场暂无同品质在售挂单。</p>
              )}
            </div>

            <div className="market-intel__card">
              <div className="market-intel__head">
                <b>挂单价与成交价分析</b>
                {Number.isInteger(value) && value >= 1 && (
                  <span className="arc-num">当前报价 {COINS.format(value)}</span>
                )}
              </div>
              <ul className="market-intel__analysis">
                <li>
                  <span>同卡近 20 笔成交均价：</span>
                  <b>
                    {band
                      ? `${COINS.format(band.avgPrice)} 金币${Number.isInteger(value) && value >= 1 ? `（${pctDiff(value, band.avgPrice)}）` : ""}`
                      : "暂无同卡成交样本（可自由首单定价）"}
                  </b>
                </li>
                <li>
                  <span>同品质成交 vs 在售地板：</span>
                  <b>
                    {rarityBand && rarityListingMin != null
                      ? `成交均价 ${COINS.format(rarityBand.avgPrice)} / 挂单最低 ${COINS.format(rarityListingMin)}（${rarityListingMin <= rarityBand.avgPrice ? "在售压价竞争" : "在售高于成交均值"}）`
                      : rarityListingMin != null
                        ? `在售最低 ${COINS.format(rarityListingMin)} ~ 最高 ${COINS.format(rarityListingMax!)}`
                        : "暂无足够对比样本"}
                  </b>
                </li>
                {Number.isInteger(value) &&
                  value >= 1 &&
                  rarityListingMin != null && (
                    <li>
                      <span>相对同品质地板挂单：</span>
                      <b>{pctDiff(value, rarityListingMin)}</b>
                    </li>
                  )}
                <li>
                  <span>{t("market.bid.label")}</span>
                  <b className={bidsData?.card.count ? undefined : "is-dim"}>
                    {!bidsData
                      ? marketData.loading
                        ? "…"
                        : "—"
                      : bidsData.card.highest !== null
                        ? t("market.bid.intel.top", {
                            n: COINS.format(bidsData.card.highest),
                            count: bidsData.card.count,
                          })
                        : t("market.bid.intel.none")}
                  </b>
                </li>
                {bidsData && bidsData.rarity.count > 0 && (
                  <li>
                    <span>{rarityLabel}</span>
                    <b>
                      {t("market.bid.intel.rarity", {
                        max: COINS.format(bidsData.rarity.highest ?? 0),
                        avg: COINS.format(bidsData.rarity.average ?? 0),
                        count: bidsData.rarity.count,
                      })}
                    </b>
                  </li>
                )}
              </ul>
            </div>
          </div>
          <form
            className="market-list__form"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <label className="arc-well market-list__price">
              <span className="market-list__label">
                {t("market.listPrice")}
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
                  value={price}
                  disabled={busy}
                  aria-invalid={!valid || undefined}
                  onChange={(event) => {
                    setPrice(event.target.value)
                    setConfirming(false)
                    setError("")
                  }}
                />
              </span>
            </label>
            {fees && net !== null && (
              <dl className="market-fees">
                <div>
                  <dt>{label.tax}</dt>
                  <dd className="arc-num">{COINS.format(fees.listTax)}</dd>
                </div>
                <div>
                  <dt>{label.deposit}</dt>
                  <dd className="arc-num">{COINS.format(fees.deposit)}</dd>
                </div>
                <div className={short ? "is-bad" : undefined}>
                  <dt>{label.upfront}</dt>
                  <dd className="arc-num">{COINS.format(fees.upfrontTotal)}</dd>
                </div>
                <div className="is-net">
                  <dt>{label.net}</dt>
                  <dd className="arc-num">{COINS.format(net)}</dd>
                </div>
              </dl>
            )}
            {fees && (
              <p className="market-note">
                {label.netNote(`${MARKET_TRADE_TAX_RATE * 100}%`)}
              </p>
            )}
            {short && <p className="market-bad">{t("market.listNotEnough")}</p>}
            {error && (
              <p className="market-bad" role="alert">
                {error}
              </p>
            )}
            <button
              className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
              type="submit"
              disabled={!canList || busy}
            >
              {busy
                ? t("market.listing")
                : confirming
                  ? t("market.confirmList", { n: value })
                  : t("market.previewList")}
            </button>
            {topBid && (
              <button
                className="arc-btn arc-btn--lg arc-btn--block"
                type="button"
                aria-busy={busy || undefined}
                disabled={busy}
                onClick={() => void sellToTopBid()}
              >
                {busy
                  ? t("market.bid.sellNowBusy")
                  : sellConfirming
                    ? t("market.bid.sell.confirm", {
                        n: COINS.format(topBidProceeds),
                      })
                    : t("market.bid.sellNow", {
                        n: COINS.format(topBidProceeds),
                      })}
              </button>
            )}
          </form>
        </div>
      )}
    </FlatDialog>
  )
}
