import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { GiTwoCoins } from "react-icons/gi"
import {
  LuArrowLeftRight,
  LuChevronLeft,
  LuChevronRight,
  LuPlus,
} from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  acceptPrivateTrade,
  cancelPrivateTrade,
  createPrivateTrade,
  fetchPrivateTradeCards,
  fetchPrivateTrades,
  rejectPrivateTrade,
  toFace,
  type PrivateTrade,
  type PrivateTradeCard,
  type PrivateTradeStatus,
} from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { formatPublicId } from "@/lib/publicId"
import { rarityName } from "@/i18n/rarity"
import {
  MARKET_MAX_PRICE,
  PRIVATE_TRADE_MAX_CARDS,
  PRIVATE_TRADE_NOTE_MAX,
  privateTradeFloorViolation,
  privateTradeInitiationFee,
} from "@choke/shared/economy"
import { TRADE_COINS_ENABLED } from "@choke/shared/feature-flags"

import { CardSearch, useCardSearch } from "../cards/CardPages"
import { useFlat } from "../context"
import { FlatDialog } from "../ui/FlatDialog"
import { useStickyData, type SwitchPhase } from "../ui/motion"
import { useResource } from "../ui/useResource"
import { WbHead } from "../ui/Workbench"
import { EXPIRY } from "./MarketPager"
import { applyTradeBadge, refreshTradeBadge } from "./trade-store"
import "./market.css"

const COINS = new Intl.NumberFormat("en-US")
const PICK_PAGE = 8

const STATUS_LABEL: Record<PrivateTradeStatus, MessageKey> = {
  pending: "market.trade.status.pending",
  completed: "market.trade.status.completed",
  rejected: "market.trade.status.rejected",
  cancelled: "market.trade.status.cancelled",
  expired: "market.trade.status.expired",
}

type Direction = "none" | "pay" | "get"

/**
 * 私下定向交易：指名一位玩家，双方各放 0–5 张卡，再加单向金币。
 * 发起方的卡和要付的金币在报价时就锁住 / 冻结，撤回、被拒、48 小时到期都原样退回；
 * 双方给出的价值都不能低于对方卡的底价（防倾销），也不能只转金币（防赠送洗钱）
 */
export function TradesView({
  lock,
  phase,
}: {
  lock: string | null
  phase: SwitchPhase
}) {
  const { user, notify, refreshUser } = useFlat()
  const t = useT()
  const [composing, setComposing] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [error, setError] = useState<{ id: number; text: string } | null>(null)
  const inFlight = useRef(false)

  const load = useCallback(
    (signal: AbortSignal) => fetchPrivateTrades(user.id, signal),
    [user.id]
  )
  const board = useResource(lock ? null : load)
  const shelf = useStickyData(board.data)
  const { reload } = board
  const data = shelf.data
  const exiting = phase === "exiting" ? "exiting" : undefined

  // 列表一到就把小红点对准，到期退款也在这次查询里结算，钱包随后对账
  useEffect(() => {
    if (!board.data) return
    applyTradeBadge(user.id, board.data.incoming.length)
    refreshUser()
  }, [board.data, user.id, refreshUser])

  async function act(trade: PrivateTrade, kind: "accept" | "reject" | "cancel") {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(trade.id)
    setError(null)
    try {
      if (kind === "accept") {
        const done = await acceptPrivateTrade(user.id, trade.id)
        notify(
          done.tradeTax > 0
            ? t("market.trade.acceptTax", { tax: COINS.format(done.tradeTax) })
            : t("market.trade.acceptDone"),
          "success"
        )
      } else if (kind === "reject") {
        await rejectPrivateTrade(user.id, trade.id)
        notify(t("market.trade.rejectDone"), "success")
      } else {
        await cancelPrivateTrade(user.id, trade.id)
        notify(t("market.trade.cancelDone"), "success")
      }
    } catch (reason) {
      setError({
        id: trade.id,
        text: reason instanceof Error ? reason.message : t("market.tradeFail"),
      })
    } finally {
      inFlight.current = false
      setBusy(null)
      setConfirming(null)
      refreshUser()
      reload()
      void refreshTradeBadge()
    }
  }

  const openCompose = (
    <button
      type="button"
      className="arc-btn arc-btn--primary arc-btn--sm"
      disabled={!!lock}
      title={lock ?? undefined}
      onClick={() => setComposing(true)}
    >
      <LuPlus aria-hidden />
      {t("market.trade.new")}
    </button>
  )

  let body
  if (lock) {
    body = (
      <div className="arc-empty market-empty" role="status" data-phase={exiting}>
        <span className="arc-empty__icon" aria-hidden>
          <LuArrowLeftRight />
        </span>
        <p className="arc-empty__title">{t("market.viewTrades")}</p>
        <p className="arc-empty__text">{lock}</p>
      </div>
    )
  } else if (board.error && !data) {
    body = (
      <div className="arc-empty" role="alert" data-phase={exiting}>
        <p className="arc-empty__title">{board.error}</p>
        <div className="arc-empty__actions">
          <button
            type="button"
            className="arc-btn arc-btn--primary"
            onClick={reload}
          >
            {t("common.retry")}
          </button>
        </div>
      </div>
    )
  } else if (!data) {
    body = (
      <div className="arc-empty" role="status" data-phase={exiting}>
        <span className="arc-empty__icon" aria-hidden>
          <LuArrowLeftRight />
        </span>
        <p className="arc-empty__text">{t("market.trade.loading")}</p>
      </div>
    )
  } else {
    const nothing =
      !data.incoming.length && !data.outgoing.length && !data.history.length
    const renderCard = (trade: PrivateTrade) => (
      <TradeCard
        key={trade.id}
        trade={trade}
        busy={busy === trade.id}
        locked={busy !== null}
        confirming={confirming === trade.id}
        error={error?.id === trade.id ? error.text : null}
        onAccept={() => {
          if (confirming === trade.id) void act(trade, "accept")
          else {
            setError(null)
            setConfirming(trade.id)
          }
        }}
        onReject={() => void act(trade, "reject")}
        onCancel={() => void act(trade, "cancel")}
      />
    )
    body = nothing ? (
      <div
        className="arc-empty market-empty"
        role="status"
        data-tone="public"
        data-phase={exiting}
      >
        <span className="arc-empty__icon" aria-hidden>
          <LuArrowLeftRight />
        </span>
        <p className="arc-empty__title">{t("market.trade.emptyTitle")}</p>
      </div>
    ) : (
      <div
        className="trade-board"
        data-phase={exiting}
        data-stale={shelf.stale ? "" : undefined}
      >
        {data.incoming.length > 0 && (
          <section aria-labelledby="trade-incoming" className="trade-section">
            <WbHead
              id="trade-incoming"
              title={t("market.trade.incoming")}
              count={<b className="arc-num">{data.incoming.length}</b>}
            />
            <div className="trade-list">{data.incoming.map(renderCard)}</div>
          </section>
        )}
        {data.outgoing.length > 0 && (
          <section aria-labelledby="trade-outgoing" className="trade-section">
            <WbHead
              id="trade-outgoing"
              title={t("market.trade.outgoing")}
              count={<b className="arc-num">{data.outgoing.length}</b>}
            />
            <div className="trade-list">{data.outgoing.map(renderCard)}</div>
          </section>
        )}
        {data.history.length > 0 && (
          <details className="trade-history">
            <summary>
              {t("market.trade.history")}
              <b className="arc-num">{data.history.length}</b>
            </summary>
            <div className="trade-list">{data.history.map(renderCard)}</div>
          </details>
        )}
      </div>
    )
  }

  return (
    <>
      <div className="market-filters market-filters--trades" data-phase={exiting}>
        <p className="trade-intro">{t("market.trade.intro")}</p>
        {openCompose}
      </div>
      {body}
      {composing && (
        <ComposeDialog
          onClose={() => setComposing(false)}
          onSent={() => {
            reload()
            void refreshTradeBadge()
          }}
        />
      )}
    </>
  )
}

function PlayerTag({ name, publicId }: { name: string; publicId: number }) {
  return (
    <span className="trade-who">
      <b>{name}</b>
      <small>#{formatPublicId(publicId)}</small>
    </span>
  )
}

function TradeFaces({ cards }: { cards: PrivateTradeCard[] }) {
  const t = useT()
  const locale = useLocale()
  if (!cards.length)
    return <p className="market-note trade-side__none">{t("market.trade.noCards")}</p>
  return (
    <ul className="trade-faces">
      {cards.map((card) => (
        <li
          key={card.userCardId}
          className="trade-face"
          data-rarity={card.rarity}
          style={{ "--tile-rarity": RARITY_COLOR[card.rarity] } as CSSProperties}
          title={t("market.trade.cardAria", {
            name: card.name,
            rarity: rarityName(card.rarity, locale),
            floor: COINS.format(card.floor),
          })}
        >
          <GameCardFace card={toFace(card)} />
          <span className="trade-face__name">{card.name}</span>
          <span className="trade-face__floor arc-num">
            {t("market.trade.floorLabel", { n: COINS.format(card.floor) })}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** 一笔交易：站在我的视角，左边我给出、右边我得到；待处理的带操作键，历史只读 */
function TradeCard({
  trade,
  busy,
  locked,
  confirming,
  error,
  onAccept,
  onReject,
  onCancel,
}: {
  trade: PrivateTrade
  busy: boolean
  locked: boolean
  confirming: boolean
  error: string | null
  onAccept: () => void
  onReject: () => void
  onCancel: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const pending = trade.status === "pending"
  const incoming = trade.role === "recipient"
  const when = (iso: string | null) => {
    const at = iso ? Date.parse(iso) : NaN
    return Number.isFinite(at) ? EXPIRY[locale].format(at) : ""
  }
  const pays = Math.max(-trade.coins, 0)
  const gets = Math.max(trade.coins, 0)
  return (
    <article
      className="arc-panel trade-card"
      data-status={trade.status}
      data-role={trade.role}
      aria-busy={busy || undefined}
    >
      <header className="trade-card__head">
        <span className="trade-card__who">
          {incoming ? t("market.trade.from") : t("market.trade.to")}
          <PlayerTag
            name={trade.counterpart.username}
            publicId={trade.counterpart.publicId}
          />
        </span>
        <span className="trade-card__state">
          {pending ? (
            <span className="trade-card__due">
              {t("market.trade.expires", { time: when(trade.expiresAt) })}
            </span>
          ) : (
            <>
              <span className="trade-card__due">
                {t("market.trade.resolved", {
                  time: when(trade.resolvedAt ?? trade.expiresAt),
                })}
              </span>
              <span
                className={[
                  "arc-pill",
                  trade.status === "completed" && "arc-pill--good",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {t(STATUS_LABEL[trade.status])}
              </span>
            </>
          )}
        </span>
      </header>

      <div className="trade-card__sides">
        <section className="trade-side" aria-label={t("market.trade.give")}>
          <h4 className="trade-side__label">{t("market.trade.give")}</h4>
          <TradeFaces cards={trade.give} />
          {pays > 0 && (
            <p className="market-price trade-side__coins">
              <GiTwoCoins aria-hidden />
              <b className="arc-num">{COINS.format(pays)}</b>
              <span>
                {!incoming && pending
                  ? t("market.trade.coinsFrozen")
                  : t("market.trade.coinsPay")}
              </span>
            </p>
          )}
        </section>
        <span className="trade-card__swap" aria-hidden>
          <LuArrowLeftRight />
        </span>
        <section className="trade-side" aria-label={t("market.trade.receive")}>
          <h4 className="trade-side__label">{t("market.trade.receive")}</h4>
          <TradeFaces cards={trade.receive} />
          {gets > 0 && (
            <p className="market-price trade-side__coins">
              <GiTwoCoins aria-hidden />
              <b className="arc-num">{COINS.format(gets)}</b>
              <span>
                {t("market.trade.coinsGet", { tax: COINS.format(trade.tradeTax) })}
              </span>
            </p>
          )}
        </section>
      </div>

      {trade.coins === 0 && (
        <p className="market-note trade-card__nocoin">{t("market.trade.coinsNone")}</p>
      )}
      {trade.note && (
        <p className="trade-card__note">
          {t("market.trade.note", { note: trade.note })}
        </p>
      )}
      {error && (
        <p className="market-bad" role="alert">
          {error}
        </p>
      )}

      {pending && (
        <footer className="trade-card__actions">
          {incoming ? (
            <>
              <button
                type="button"
                className="arc-btn"
                disabled={locked}
                onClick={onReject}
              >
                {t("market.trade.reject")}
              </button>
              <button
                type="button"
                className="arc-btn arc-btn--primary"
                disabled={locked}
                onClick={onAccept}
              >
                {busy
                  ? t("market.trade.busy")
                  : confirming
                    ? t("market.trade.acceptConfirm")
                    : t("market.trade.accept")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="arc-btn"
              disabled={locked}
              onClick={onCancel}
            >
              {busy ? t("market.trade.busy") : t("market.trade.cancel")}
            </button>
          )}
        </footer>
      )}
    </article>
  )
}

/** 挑卡：分页列出自己（不带 publicId）或对方（带 publicId）此刻能交易的卡，勾选后最多 5 张 */
function CardPicker({
  title,
  publicId,
  picked,
  onToggle,
  disabled,
}: {
  title: string
  publicId?: number
  picked: PrivateTradeCard[]
  onToggle: (card: PrivateTradeCard) => void
  disabled: boolean
}) {
  const { user } = useFlat()
  const t = useT()
  const locale = useLocale()
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const q = useCardSearch(search)
  const typing = search.trim() !== q
  const load = useCallback(
    (signal: AbortSignal) =>
      fetchPrivateTradeCards(user.id, {
        ...(publicId === undefined ? {} : { publicId }),
        q,
        limit: PICK_PAGE,
        offset: page * PICK_PAGE,
        signal,
      }),
    [user.id, publicId, q, page]
  )
  const res = useResource(typing ? null : load)
  const shelf = useStickyData(res.data)
  const total = shelf.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PICK_PAGE))
  const here = Math.min(page, pageCount - 1)
  const full = picked.length >= PRIVATE_TRADE_MAX_CARDS
  const floorSum = picked.reduce((sum, card) => sum + card.floor, 0)

  return (
    <section className="trade-pick" aria-label={title}>
      <header className="trade-pick__head">
        <h3>{title}</h3>
        <span className="market-note arc-num">
          {t("market.trade.pickCount", {
            n: picked.length,
            max: PRIVATE_TRADE_MAX_CARDS,
            floor: COINS.format(floorSum),
          })}
        </span>
      </header>
      <CardSearch
        value={search}
        placeholder={t("market.trade.pickSearch")}
        onChange={(next) => {
          if (next.trim() !== search.trim()) setPage(0)
          setSearch(next)
        }}
      />
      {res.error && !shelf.data ? (
        <p className="market-bad" role="alert">
          {res.error}{" "}
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm"
            onClick={res.reload}
          >
            {t("common.retry")}
          </button>
        </p>
      ) : !shelf.data ? (
        <p className="market-note" role="status">
          {t("market.trade.pickLoading")}
        </p>
      ) : shelf.data.rows.length === 0 ? (
        <p className="market-note">{t("market.trade.pickEmpty")}</p>
      ) : (
        <ul
          className="trade-pick__list"
          data-stale={shelf.stale ? "" : undefined}
        >
          {shelf.data.rows.map((card) => {
            const on = picked.some((p) => p.userCardId === card.userCardId)
            return (
              <li key={card.userCardId}>
                <label
                  className={["market-copy", on && "is-picked"]
                    .filter(Boolean)
                    .join(" ")}
                  title={t("market.trade.pickRow", {
                    name: card.name,
                    rarity: rarityName(card.rarity, locale),
                    level: card.level,
                    floor: COINS.format(card.floor),
                  })}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={disabled || (!on && full)}
                    onChange={() => onToggle(card)}
                  />
                  <span
                    className="market-pick__dot"
                    style={{ background: RARITY_COLOR[card.rarity] }}
                    aria-hidden
                  />
                  <span className="market-pick__name">{card.name}</span>
                  <span className="market-pick__rarity">
                    {rarityName(card.rarity, locale)} · Lv.{card.level}
                    {card.foil && ` · ${t("market.foil")}`}
                  </span>
                  <span className="trade-pick__floor arc-num">
                    <GiTwoCoins aria-hidden />
                    {COINS.format(card.floor)}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      )}
      {total > PICK_PAGE && (
        <div className="trade-pick__pager">
          <button
            type="button"
            className="arc-btn arc-btn--icon arc-btn--sm"
            aria-label={t("cards.pager.prev")}
            disabled={here <= 0}
            onClick={() => setPage(here - 1)}
          >
            <LuChevronLeft aria-hidden />
          </button>
          <span className="arc-num">
            {here + 1} / {pageCount}
          </span>
          <button
            type="button"
            className="arc-btn arc-btn--icon arc-btn--sm"
            aria-label={t("cards.pager.next")}
            disabled={here >= pageCount - 1}
            onClick={() => setPage(here + 1)}
          >
            <LuChevronRight aria-hidden />
          </button>
        </div>
      )}
    </section>
  )
}

/** 发起报价：先按玩家 ID 找人，再挑双方的卡、选金币方向，实时按底价和手续费预检 */
function ComposeDialog({
  onClose,
  onSent,
}: {
  onClose: () => void
  onSent: () => void
}) {
  const { user, notify, refreshUser } = useFlat()
  const t = useT()
  const [idText, setIdText] = useState("")
  const [idError, setIdError] = useState("")
  const [target, setTarget] = useState<number | null>(null)
  const [mine, setMine] = useState<PrivateTradeCard[]>([])
  const [theirs, setTheirs] = useState<PrivateTradeCard[]>([])
  const [direction, setDirection] = useState<Direction>("none")
  const [amountText, setAmountText] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inFlight = useRef(false)

  const loadLookup = useCallback(
    (signal: AbortSignal) =>
      fetchPrivateTradeCards(user.id, {
        publicId: target ?? 0,
        limit: 1,
        offset: 0,
        signal,
      }),
    [user.id, target]
  )
  const lookup = useResource(target !== null ? loadLookup : null)
  const partner = lookup.data?.owner ?? null

  function find() {
    const digits = idText.replace(/\D/g, "")
    const id = Number(digits)
    if (!digits || !Number.isSafeInteger(id) || id < 1) {
      setIdError(t("market.trade.find.invalid"))
      return
    }
    setIdError("")
    setTheirs([])
    setTarget(id)
  }

  function toggle(
    list: PrivateTradeCard[],
    set: (next: PrivateTradeCard[]) => void,
    card: PrivateTradeCard
  ) {
    setError("")
    set(
      list.some((c) => c.userCardId === card.userCardId)
        ? list.filter((c) => c.userCardId !== card.userCardId)
        : list.length < PRIVATE_TRADE_MAX_CARDS
          ? [...list, card]
          : list
    )
  }

  const giveValue = mine.reduce((sum, card) => sum + card.floor, 0)
  const wantValue = theirs.reduce((sum, card) => sum + card.floor, 0)
  const cardCount = mine.length + theirs.length
  const amount = Number(amountText)
  const amountValid =
    direction === "none" ||
    (Number.isInteger(amount) && amount >= 1 && amount <= MARKET_MAX_PRICE)
  const coins =
    direction === "none" || !amountValid
      ? 0
      : direction === "pay"
        ? amount
        : -amount
  const violation =
    cardCount > 0 && amountValid
      ? privateTradeFloorViolation(giveValue, wantValue, coins)
      : null
  const fee = privateTradeInitiationFee(coins)
  const escrow = Math.max(coins, 0)
  const need = fee + escrow
  const short = user.coins < need
  const canSubmit =
    !!partner && cardCount > 0 && amountValid && !violation && !short && !busy

  function fillFloor() {
    if (!violation) return
    if (violation.side === "initiator") {
      setDirection("pay")
      setAmountText(String(Math.max(coins, 0) + violation.shortBy))
    } else {
      setDirection("get")
      setAmountText(String(Math.max(-coins, 0) + violation.shortBy))
    }
    setError("")
  }

  async function submit() {
    if (!partner || !canSubmit || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      const text = note.trim()
      await createPrivateTrade(user.id, {
        recipientPublicId: partner.publicId,
        giveCardIds: mine.map((card) => card.userCardId),
        wantCardIds: theirs.map((card) => card.userCardId),
        coins,
        ...(text ? { note: text } : {}),
      })
      notify(t("market.trade.sent", { name: partner.username }), "success")
      refreshUser()
      onSent()
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("market.tradeFail"))
      refreshUser()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const directions: readonly (readonly [Direction, MessageKey])[] = [
    ["none", "market.trade.coins.none"],
    ["pay", "market.trade.coins.pay"],
    ["get", "market.trade.coins.get"],
  ]

  return (
    <FlatDialog
      title={t("market.trade.new.title")}
      busy={busy}
      onClose={onClose}
      className="market-dialog market-dialog--list trade-dialog"
    >
      <div className="market-list">
        {!partner ? (
          <form
            className="trade-find"
            onSubmit={(event) => {
              event.preventDefault()
              find()
            }}
          >
            <label className="arc-well market-list__price">
              <span className="market-list__label">
                {t("market.trade.find.label")}
              </span>
              <span className="market-list__field">
                <span className="trade-find__hash" aria-hidden>
                  #
                </span>
                <input
                  className="market-list__input arc-num"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={idText}
                  aria-invalid={!!idError || !!lookup.error || undefined}
                  onChange={(event) => {
                    setIdText(event.target.value)
                    setIdError("")
                  }}
                />
              </span>
            </label>
            <p className="market-note">{t("market.trade.find.hint")}</p>
            {(idError || lookup.error) && (
              <p className="market-bad" role="alert">
                {idError || lookup.error}
              </p>
            )}
            <button
              type="submit"
              className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
              disabled={!idText.trim() || (target !== null && lookup.loading)}
            >
              {target !== null && lookup.loading
                ? t("market.trade.find.busy")
                : t("market.trade.find.go")}
            </button>
          </form>
        ) : (
          <>
            <div className="trade-partner">
              <p>
                {t("market.trade.find.found", {
                  name: partner.username,
                  id: partner.publicId,
                })}
              </p>
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                disabled={busy}
                onClick={() => {
                  setTarget(null)
                  setTheirs([])
                }}
              >
                {t("market.trade.find.change")}
              </button>
            </div>
            <p className="market-note">{t(TRADE_COINS_ENABLED ? "market.trade.rule" : "market.trade.swapRule")}</p>

            <div className="trade-picks">
              <CardPicker
                title={t("market.trade.pickMine")}
                picked={mine}
                disabled={busy}
                onToggle={(card) => toggle(mine, setMine, card)}
              />
              <CardPicker
                key={partner.publicId}
                title={t("market.trade.pickTheirs")}
                publicId={partner.publicId}
                picked={theirs}
                disabled={busy}
                onToggle={(card) => toggle(theirs, setTheirs, card)}
              />
            </div>

            {TRADE_COINS_ENABLED && (
            <fieldset className="trade-coins" disabled={busy}>
              <legend>{t("market.trade.coins.label")}</legend>
              <div className="trade-coins__dir">
                {directions.map(([value, label]) => (
                  <label
                    key={value}
                    className={[
                      "market-copy",
                      direction === value && "is-picked",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <input
                      type="radio"
                      name="trade-direction"
                      checked={direction === value}
                      onChange={() => {
                        setDirection(value)
                        setError("")
                      }}
                    />
                    <span>{t(label)}</span>
                  </label>
                ))}
              </div>
              {direction !== "none" && (
                <label className="arc-well market-list__price">
                  <span className="market-list__label">
                    {t("market.trade.coins.amount")}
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
                      value={amountText}
                      aria-invalid={!amountValid || undefined}
                      onChange={(event) => {
                        setAmountText(event.target.value)
                        setError("")
                      }}
                    />
                  </span>
                </label>
              )}
            </fieldset>
            )}

            <label className="trade-note">
              <span className="market-list__label">
                {t("market.trade.note.label")}
              </span>
              <input
                className="bk-input"
                type="text"
                maxLength={PRIVATE_TRADE_NOTE_MAX}
                placeholder={t("market.trade.note.placeholder")}
                value={note}
                disabled={busy}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>

            {cardCount === 0 && (
              <p className="market-note">{t("market.trade.needCards")}</p>
            )}
            {violation && (
              <p className="market-bad" role="status">
                {t(
                  violation.side === "initiator"
                    ? TRADE_COINS_ENABLED
                      ? "market.trade.floorMine"
                      : "market.trade.swapShortMine"
                    : TRADE_COINS_ENABLED
                      ? "market.trade.floorTheirs"
                      : "market.trade.swapShortTheirs",
                  { n: COINS.format(violation.shortBy) }
                )}{" "}
                {TRADE_COINS_ENABLED && (
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm"
                  onClick={fillFloor}
                >
                  {t("market.trade.fillFloor", {
                    n: COINS.format(
                      violation.side === "initiator"
                        ? Math.max(coins, 0) + violation.shortBy
                        : Math.max(-coins, 0) + violation.shortBy
                    ),
                  })}
                </button>
                )}
              </p>
            )}
            {cardCount > 0 && amountValid && (
              <>
                <p className="market-note">
                  {t("market.trade.fees", { fee: COINS.format(fee) })}
                  {escrow > 0 &&
                    ` ${t("market.trade.escrow", { n: COINS.format(escrow) })}`}
                </p>
                {short && (
                  <p className="market-bad">
                    {t("market.trade.short", { n: COINS.format(need) })}
                  </p>
                )}
              </>
            )}
            {error && (
              <p className="market-bad" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {busy ? t("market.trade.submitting") : t("market.trade.submit")}
            </button>
          </>
        )}
      </div>
    </FlatDialog>
  )
}
