import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useCallback, useEffect, useState } from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { MARKET_MAX_PRICE, marketListingFees } from "@choke/shared/economy"

import {
  fetchMarketHistory,
  listMarketCard,
  type MarketPriceBand,
} from "@/desk/session/api"
import { CARD_POINTER_DROP_EVENT, type CardPointerDrop } from "@/desk/lib/drag"
import { onDeskHover, type MarketOfferDetail } from "@/desk/session/events"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudReason, HudSection } from "@/desk/hud/HudParts"

const num = (value: number) => value.toLocaleString("en-US")

/**
 * 市场的上架台：把桌上的卡、卡册里的卡拖进来，填价格、看清预扣多少，再点两下上架。
 * 空着的时候整块就是落点；有卡时显示卡、参考价、可挂区间、上架税和押金。
 */
export function ListingDesk({
  userId,
  coins,
  offer,
  locked,
  onOffer,
  onClear,
  onListed,
  onOpenAlbum,
}: {
  userId: string
  coins: number | null
  offer: MarketOfferDetail | null
  /** 不能交易时的原因（未解锁），有值时上架台只显示原因 */
  locked: string | null
  onOffer: (offer: MarketOfferDetail) => void
  /** 退回：从桌上来的卡由外面放回桌上 */
  onClear: () => void
  onListed: (text: string, coins: number) => void
  onOpenAlbum: () => void
}) {
  const [hover, setHover] = useState(false)

  useEffect(() => onDeskHover("market", setHover), [])

  // 空落点每次重新出现时，都要在新节点接收卡册拖来的卡。
  const bindDropZone = useCallback(
    (zone: HTMLDivElement | null) => {
      if (!zone) return
      const onDrop = (event: Event) => {
        const { payload } = (event as CustomEvent<CardPointerDrop>).detail
        if (!payload.card) return
        event.preventDefault()
        onOffer({ card: payload.card, from: "book" })
      }
      zone.addEventListener(CARD_POINTER_DROP_EVENT, onDrop)
      return () => zone.removeEventListener(CARD_POINTER_DROP_EVENT, onDrop)
    },
    [onOffer]
  )

  return (
    <section className="mk-list" aria-label="上架台">
      <HudSection icon="tag" title="上架台" />
      {locked ? (
        <HudReason>{locked}。现在只能浏览。</HudReason>
      ) : offer ? (
        <ListingForm
          key={offer.card.userCardId ?? offer.card.cardId}
          userId={userId}
          coins={coins}
          offer={offer}
          onClear={onClear}
          onListed={onListed}
        />
      ) : (
        <div
          ref={bindDropZone}
          className={`mk-list__zone ${hover ? "is-card-drop" : ""}`}
          data-card-drop="list"
          data-card-drop-any
        >
          <HudIcon name="tag" />
          <b>把卡拖到这里上架</b>
          <span>桌上的卡、卡册里的卡都行</span>
          <button
            type="button"
            className="hud-btn hud-btn--sm hud-btn--ghost"
            onClick={onOpenAlbum}
          >
            <HudIcon name="album" />
            打开卡册
          </button>
        </div>
      )}
    </section>
  )
}

function ListingForm({
  userId,
  coins,
  offer,
  onClear,
  onListed,
}: {
  userId: string
  coins: number | null
  offer: MarketOfferDetail
  onClear: () => void
  onListed: (text: string, coins: number) => void
}) {
  const card = offer.card
  const [band, setBand] = useState<MarketPriceBand | null>(null)
  const [bandError, setBandError] = useState(false)
  const [chosenPrice, setChosenPrice] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bandSeq, setBandSeq] = useState(0)

  useEffect(() => {
    if (!card.cardId) return
    const controller = new AbortController()
    fetchMarketHistory(card.cardId, controller.signal)
      .then((history) => {
        if (controller.signal.aborted) return
        setBand(history.priceBand)
        setBandError(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setBandError(true)
      })
    return () => controller.abort()
  }, [card.cardId, bandSeq])

  const price = chosenPrice ?? String(band?.avgPrice ?? 30)
  const value = Number(price)
  const inRange =
    Number.isInteger(value) && value >= 1 && value <= MARKET_MAX_PRICE
  const inBand = !band || (value >= band.minPrice && value <= band.maxPrice)
  const fees = inRange && inBand ? marketListingFees(value) : null
  const short = fees && coins != null && coins < fees.upfrontTotal
  const hero = card.isHero
  /** 旧存档、本地原型卡没有服务端 id，卖不了 */
  const orphan = card.userCardId == null || !card.cardId
  const canList = !hero && !orphan && !!fees && !short

  const submit = async () => {
    if (!canList || busy || card.userCardId == null) return
    if (!confirming) {
      playSfx("tick")
      // 第一次确认时锁住所见价格，迟来的参考价只更新提示和区间。
      setChosenPrice(price)
      setConfirming(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await listMarketCard(userId, card.userCardId, value)
      playSfx("coin")
      onListed(`${card.name} 已上架 · ${num(result.price)} 金币`, result.coins)
    } catch (reason) {
      playSfx("error")
      // 服务端的报错已经是给玩家看的中文（已在市场里、远征中、价格超出区间……）
      setError(reason instanceof Error ? reason.message : "上架失败")
      setConfirming(false)
      setBandSeq((seq) => seq + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mk-list__form">
      <div className="mk-list__card">
        <div className="mk-list__face">
          {card.face ? (
            <GameCardFace card={card.face} />
          ) : (
            <span className="mk-list__blank">{card.name}</span>
          )}
        </div>
        <div className="mk-list__info">
          <b>{card.name}</b>
          <span>
            {rarityName(card.rarity, getLocale())}
            {card.foil ? " · 闪" : ""} · Lv.{card.face?.level ?? 1}
          </span>
          <button
            type="button"
            className="hud-btn hud-btn--sm"
            onClick={onClear}
            disabled={busy}
          >
            {offer.from === "desk" ? "放回桌上" : "不卖了"}
          </button>
        </div>
      </div>

      {hero ? (
        <HudReason tone="bad">本体卡绑定在你的账号上，不能上架</HudReason>
      ) : orphan ? (
        <HudReason tone="bad">
          这张是本地的旧卡，不在账号的卡册里，卖不了
        </HudReason>
      ) : (
        <>
          <p className="mk-list__band">
            {band ? (
              <>
                参考均价 <b>{num(band.avgPrice)}</b>，可挂{" "}
                <b>
                  {num(band.minPrice)}–{num(band.maxPrice)}
                </b>
              </>
            ) : bandError ? (
              <>
                参考价读取失败{" "}
                <button
                  type="button"
                  className="mk-list__link"
                  onClick={() => setBandSeq((seq) => seq + 1)}
                >
                  重试
                </button>
              </>
            ) : (
              "还没有成交记录，价格自己定"
            )}
          </p>
          <label className="mk-list__price">
            <HudIcon name="coin" />
            <input
              className="hud-input"
              type="number"
              inputMode="numeric"
              min={band?.minPrice ?? 1}
              max={band?.maxPrice ?? MARKET_MAX_PRICE}
              step={1}
              value={price}
              disabled={busy}
              aria-label="上架价格（金币）"
              onChange={(event) => {
                setChosenPrice(event.target.value)
                setConfirming(false)
                setError(null)
              }}
            />
            <span>金币</span>
          </label>
          {fees ? (
            <p className="mk-list__fees">
              预扣 <b>{num(fees.upfrontTotal)}</b> 金币：上架税{" "}
              {num(fees.listTax)}（不退）· 押金 {num(fees.deposit)}
              （成交、下架或 7 天到期时退回）。成交时另扣 5% 成交税。
            </p>
          ) : (
            <HudReason>
              {!inRange
                ? `价格要在 1–${num(MARKET_MAX_PRICE)} 金币之间`
                : `这张卡现在只能挂 ${num(band!.minPrice)}–${num(band!.maxPrice)} 金币`}
            </HudReason>
          )}
          {short && fees && (
            <HudReason>
              金币不够付预扣：还差 {num(fees.upfrontTotal - (coins ?? 0))}
            </HudReason>
          )}
          {error && <HudReason tone="bad">{error}</HudReason>}
          <button
            type="button"
            className="hud-btn hud-btn--primary hud-btn--block"
            disabled={!canList || busy}
            onClick={() => void submit()}
          >
            {busy
              ? "上架中…"
              : confirming
                ? `再点一次：以 ${num(value)} 金币上架`
                : "上架"}
          </button>
        </>
      )}
    </div>
  )
}
