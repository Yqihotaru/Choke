import { useCallback, useRef, useState } from "react"
import { GiTwoCoins } from "react-icons/gi"

import { GameCardFace } from "@/card/GameCardFace"
import { fetchMarketHistory, listMarketCard, toFace } from "@/desk/session/api"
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
  marketListingFees,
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
}: {
  card: ApiUserCard
  onClose: () => void
  onListed: () => void
}) {
  const { user, progress, notify } = useFlat()
  const t = useT()
  const locale = useLocale()
  const label = FEE_LABEL[locale]
  const lock = featureLockHint("market", progress)
  const loadHistory = useCallback(
    (signal: AbortSignal) => fetchMarketHistory(card.id, signal),
    [card.id]
  )
  const history = useResource(lock ? null : loadHistory)
  const band = history.data?.priceBand
  const [price, setPrice] = useState("30")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inFlight = useRef(false)
  const value = Number(price)
  const valid =
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MARKET_MAX_PRICE &&
    (!band || (value >= band.minPrice && value <= band.maxPrice))
  const fees = valid ? marketListingFees(value) : null
  const canList = !lock && fees !== null && user.coins >= fees.upfrontTotal
  // 和服务端成交结算同一个舍入：成交税向下取整
  const net = valid ? value - Math.floor(value * MARKET_TRADE_TAX_RATE) : null
  const short = fees !== null && user.coins < fees.upfrontTotal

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
      history.reload()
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
      className="market-dialog"
    >
      {lock ? (
        <div className="arc-lock" role="status">
          <p className="arc-empty__text">{lock}</p>
        </div>
      ) : (
        <div className="market-list">
          <div className="market-trade">
            <div className="market-trade__face">
              <GameCardFace card={toFace(card)} />
            </div>
            <div className="market-trade__info">
              <p className="market-note">
                {rarityName(card.rarity, locale)} · Lv.{card.level}
              </p>
              <span className="arc-pill arc-pill--gold">
                <GiTwoCoins aria-hidden />
                {t("topbar.gold")}
                <b className="arc-num">{COINS.format(user.coins)}</b>
              </span>
              <p className="market-note">
                {t("market.listIntro", { n: COINS.format(user.coins) })}
              </p>
              {band && (
                <p className="market-note">
                  {t("market.listBand", {
                    avg: band.avgPrice,
                    min: band.minPrice,
                    max: band.maxPrice,
                  })}
                </p>
              )}
              {history.error && (
                <p className="market-note">
                  {t("market.refFail")}{" "}
                  <button
                    type="button"
                    className="arc-btn arc-btn--ghost arc-btn--sm"
                    onClick={history.reload}
                  >
                    {t("common.retry")}
                  </button>
                </p>
              )}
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
                  min={band?.minPrice ?? 1}
                  max={band?.maxPrice ?? MARKET_MAX_PRICE}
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
          </form>
        </div>
      )}
    </FlatDialog>
  )
}
