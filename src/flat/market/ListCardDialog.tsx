import { useCallback, useRef, useState } from "react"

import { fetchMarketHistory, listMarketCard } from "@/desk/session/api"
import type { ApiUserCard } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useResource } from "@/flat/ui/useResource"
import { useT } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"
import { MARKET_MAX_PRICE, marketListingFees } from "@choke/shared/economy"

export function ListCardDialog({ card, onClose, onListed }: {
  card: ApiUserCard
  onClose: () => void
  onListed: () => void
}) {
  const { user, progress, notify } = useFlat()
  const t = useT()
  const lock = featureLockHint("market", progress)
  const loadHistory = useCallback((signal: AbortSignal) => fetchMarketHistory(card.id, signal), [card.id])
  const history = useResource(lock ? null : loadHistory)
  const band = history.data?.priceBand
  const [price, setPrice] = useState("30")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inFlight = useRef(false)
  const value = Number(price)
  const valid = Number.isInteger(value) && value >= 1 && value <= MARKET_MAX_PRICE
    && (!band || (value >= band.minPrice && value <= band.maxPrice))
  const fees = valid ? marketListingFees(value) : null
  const canList = !lock && fees !== null && user.coins >= fees.upfrontTotal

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
    <FlatDialog title={t("market.listTitle", { name: card.name })} onClose={onClose} busy={busy}>
      {lock ? <p>{lock}</p> : <>
        <p>{t("market.listIntro", { n: user.coins })}</p>
        {band && <p>{t("market.listBand", { avg: band.avgPrice, min: band.minPrice, max: band.maxPrice })}</p>}
        {history.error && <p>{t("market.refFail")}。 <button type="button" className="bk-btn" onClick={history.reload}>{t("common.retry")}</button></p>}
        <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <label>{t("market.listPrice")} <input className="bk-input" type="number" min={band?.minPrice ?? 1} max={band?.maxPrice ?? MARKET_MAX_PRICE} step={1} required value={price} disabled={busy} onChange={(event) => { setPrice(event.target.value); setConfirming(false); setError("") }} /></label>
          {fees && <p>{t("market.listFees", { up: fees.upfrontTotal, tax: fees.listTax, deposit: fees.deposit })}</p>}
          {fees && user.coins < fees.upfrontTotal && <p>{t("market.listNotEnough")}</p>}
          {error && <p role="alert">{error}</p>}
          <button className="bk-btn bk-btn--main" type="submit" disabled={!canList || busy}>{busy ? t("market.listing") : confirming ? t("market.confirmList", { n: value }) : t("market.previewList")}</button>
        </form>
      </>}
    </FlatDialog>
  )
}
