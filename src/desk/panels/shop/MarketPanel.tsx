import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type Rarity } from "@/card/types"

import {
  ApiError,
  buyMarketListing,
  fetchMarketListings,
  fetchMe,
  fetchOwnListings,
  toFace,
  unlistMarketCard,
  type MarketListing,
  type OwnMarketListing,
} from "@/desk/session/api"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import {
  emitDeskData,
  MARKET_OFFER_EVENT,
  type MarketOfferDetail,
} from "@/desk/session/events"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudTitle, usePanel } from "@/desk/hud/HudPanel"
import { HudSelect, type HudOption } from "@/desk/hud/HudSelect"
import {
  HudEmpty,
  HudReason,
  HudSection,
  HudStat,
  HudStats,
} from "@/desk/hud/HudParts"
import { ListingDesk } from "@/desk/panels/shop/ListingDesk"
import { useTutorialProgress } from "@/tutorial/store"
import { isModuleUnlocked, lockHintOf } from "@/tutorial/unlocks"
import "@/desk/panels/shop/market-panel.css"

/** 接口一次返回全部在售（服务端上限内），分页只在前端：每次多显示一批 */
const PAGE_SIZE = 24

type MarketSort = "new" | "asc" | "desc"
type MarketKindFilter = "all" | "normal" | "mirror"

const KIND_OPTIONS: HudOption<MarketKindFilter>[] = [
  { value: "all", label: "全部类型" },
  { value: "normal", label: "普通卡" },
  { value: "mirror", label: "只看镜像" },
]
const RARITY_OPTIONS: HudOption<Rarity | "">[] = [
  { value: "", label: "全部品质" },
  ...RARITIES.map((item) => ({ value: item, label: rarityName(item, getLocale()) })),
]
const SORT_OPTIONS: HudOption<MarketSort>[] = [
  { value: "new", label: "最新上架" },
  { value: "asc", label: "价格从低到高" },
  { value: "desc", label: "价格从高到低" },
]

const isMirrorCard = (card: { id: string; cardType?: string }) =>
  card.cardType === "mirror" || card.id.startsWith("mirror-")

const num = (value: number) => value.toLocaleString("en-US")

interface Notice {
  text: string
  error?: boolean
}

/** 从桌上拿来的卡不卖了：放回桌上 */
const returnOffer = (offer: MarketOfferDetail | null) => {
  if (offer?.from === "desk") emitDeskData("cards", [offer.card])
}

/**
 * 市场：左边是货架（筛选、排序、在售的卡挂着价签，买之前底下弹确认条）；
 * 右边是钱包、上架台（桌上或卡册里的卡拖进来就能上架）和我的上架。没登录也能逛。
 */
export function MarketPanel({ userId }: { userId: string | null }) {
  const panel = usePanel()
  const [listings, setListings] = useState<MarketListing[]>([])
  const [own, setOwn] = useState<OwnMarketListing[]>([])
  const [coins, setCoins] = useState<number | null>(null)
  const progress = useTutorialProgress(userId)
  /** 能看不能买：游客、邮箱号（没绑 osu!）、没完成引导的账号；规则在 content/unlocks.json，服务端同一份 */
  const tradeLocked = userId != null && !isModuleUnlocked("market", progress)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [pendingBuy, setPendingBuy] = useState<MarketListing | null>(null)
  const [sort, setSort] = useState<MarketSort>("new")
  const [rarity, setRarity] = useState<Rarity | "">("")
  const [kindFilter, setKindFilter] = useState<MarketKindFilter>("all")
  const [search, setSearch] = useState("")
  const [shown, setShown] = useState(PAGE_SIZE)
  /** 上架台上放着的卡 */
  const [offer, setOffer] = useState<MarketOfferDetail | null>(null)
  const offerRef = useRef<MarketOfferDetail | null>(null)
  const updateOffer = useCallback((next: MarketOfferDetail | null) => {
    const previous = offerRef.current
    offerRef.current = next
    setOffer(next)
    return previous
  }, [])
  /** 新的卡放上上架台：原来那张从桌上来的先放回去 */
  const takeOffer = useCallback(
    (next: MarketOfferDetail) => {
      returnOffer(updateOffer(next))
      playSfx("pick")
    },
    [updateOffer]
  )
  useEffect(() => {
    if (!userId || tradeLocked) return
    const onOffer = (event: Event) => {
      if (event.defaultPrevented || offerRef.current) return
      event.preventDefault()
      takeOffer((event as CustomEvent<MarketOfferDetail>).detail)
    }
    window.addEventListener(MARKET_OFFER_EVENT, onOffer)
    return () => window.removeEventListener(MARKET_OFFER_EVENT, onOffer)
  }, [takeOffer, tradeLocked, userId])
  // 关掉市场时上架台上还有桌上来的卡：放回桌上，别弄丢
  useEffect(() => () => returnOffer(offerRef.current), [])

  const requestKey = `${userId ?? ""}|${refresh}|${panel.revision}`
  const loaded = loadedKey !== null
  const refreshing = loaded && loadedKey !== requestKey

  useEffect(() => {
    const controller = new AbortController()
    const tasks: Promise<unknown>[] = [
      fetchMarketListings(controller.signal).then((data) => setListings(data)),
    ]
    if (userId) {
      tasks.push(
        fetchMe(controller.signal)
          .then((data) => {
            if (!controller.signal.aborted) setCoins(data.coins)
          })
          .catch(() => {})
      )
      tasks.push(
        fetchOwnListings(userId, controller.signal).then((data) => setOwn(data))
      )
    }
    Promise.all(tasks)
      .then(() => {
        if (!controller.signal.aborted) setLoadError(null)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setLoadError(reason instanceof Error ? reason.message : "加载市场失败")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(requestKey)
      })
    return () => controller.abort()
  }, [userId, requestKey])

  const reload = () => setRefresh((value) => value + 1)

  const buy = async (listing: MarketListing) => {
    if (!userId || busy !== null) return
    setPendingBuy(null)
    setBusy(listing.id)
    setNotice(null)
    try {
      const result = await buyMarketListing(userId, listing.id)
      playSfx("coin")
      emitDeskData("user")
      setCoins(result.coins)
      setNotice({
        text: `买到了 ${result.card.name} · 花费 ${result.price} 金币`,
      })
    } catch (reason) {
      playSfx("error")
      const code = reason instanceof ApiError ? reason.code : undefined
      if (code === "not_enough_coins") {
        emitDeskData("user")
      }
      let text: string
      if (code === "feature_locked") {
        text = reason instanceof ApiError ? reason.message : "市场交易暂未解锁"
      } else if (code === "not_enough_coins") {
        text = "金币不足，已刷新列表"
      } else if (
        code === "not_found" ||
        code === "already_sold" ||
        code === "listing_not_active"
      ) {
        text = "该挂单已被买走或下架，已刷新列表"
      } else {
        text = `${reason instanceof Error ? reason.message : "购买失败"}，已刷新列表`
      }
      setNotice({ text, error: true })
    } finally {
      setBusy(null)
      reload()
    }
  }

  const unlist = async (listing: OwnMarketListing) => {
    if (!userId || busy !== null) return
    setBusy(listing.id)
    setNotice(null)
    try {
      const result = await unlistMarketCard(userId, listing.id)
      if (result.coins != null) setCoins(result.coins)
      emitDeskData("user")
      playSfx("pick")
      setNotice({ text: `${listing.card.name} 已下架` })
    } catch (reason) {
      playSfx("error")
      const code = reason instanceof ApiError ? reason.code : undefined
      const text =
        code === "not_found" || code === "listing_not_active"
          ? "该挂单已不在架上，已刷新列表"
          : reason instanceof Error
            ? reason.message
            : "下架失败"
      setNotice({ text, error: true })
    } finally {
      setBusy(null)
      reload()
    }
  }

  const ownListings = userId ? own : []

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = listings.filter((listing) => {
      if (rarity && listing.card.rarity !== rarity) return false
      const mirror = isMirrorCard(listing.card)
      if (kindFilter === "mirror" && !mirror) return false
      if (kindFilter === "normal" && mirror) return false
      if (q && !listing.card.name.toLowerCase().includes(q)) return false
      return true
    })
    if (sort === "new") return [...filtered].sort((a, b) => b.id - a.id)
    const dir = sort === "asc" ? 1 : -1
    return [...filtered].sort(
      (a, b) => (a.price - b.price) * dir || b.id - a.id
    )
  }, [listings, rarity, kindFilter, search, sort])
  const page = visible.slice(0, shown)
  const filtered = !!(rarity || kindFilter !== "all" || search.trim())

  const canAfford = (listing: MarketListing) =>
    coins == null || coins >= listing.price
  const pendingFace = pendingBuy?.card

  const status = !loaded
    ? "读取中"
    : `正在出售 ${filtered ? `${visible.length} / ${listings.length}` : listings.length}${refreshing ? " · 刷新中…" : ""}`

  return (
    <>
      <HudTitle icon="market" name="市场" status={status} />

      <div className="mk">
        <section className="mk-browse" aria-label="在售的卡">
          <div className="mk-tools">
            <label className="hud-search mk-tools__search">
              <HudIcon name="search" />
              <input
                className="hud-input"
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setShown(PAGE_SIZE)
                }}
                placeholder="搜卡名"
                aria-label="搜索市场卡牌名称"
              />
            </label>
            <HudSelect
              label="按类型筛选"
              minWidth={140}
              value={kindFilter}
              options={KIND_OPTIONS}
              onChange={(next) => {
                setKindFilter(next)
                setShown(PAGE_SIZE)
              }}
            />
            <HudSelect
              label="按品质筛选"
              minWidth={140}
              value={rarity}
              options={RARITY_OPTIONS}
              onChange={(next) => {
                setRarity(next)
                setShown(PAGE_SIZE)
              }}
            />
            <HudSelect
              label="排序"
              minWidth={160}
              value={sort}
              options={SORT_OPTIONS}
              onChange={(next) => {
                setSort(next)
                setShown(PAGE_SIZE)
              }}
            />
            <span className="mk-tools__gap" />
            <button
              type="button"
              className="hud-icon-btn hud-icon-btn--sm"
              aria-label="刷新列表"
              title="刷新列表"
              disabled={refreshing || !loaded}
              onClick={reload}
            >
              <HudIcon name="refresh" />
            </button>
          </div>

          <div className="mk-case" aria-busy={refreshing}>
            {loadError && (
              <div className="mk-case__error" role="alert">
                <HudIcon name="warn" />
                <span>{loadError}</span>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={reload}
                  disabled={refreshing || !loaded}
                >
                  重试
                </button>
              </div>
            )}
            {!loaded ? (
              <HudEmpty icon="market" title="正在摆货……" />
            ) : listings.length === 0 ? (
              !loadError && (
                <HudEmpty icon="market" title="货架还是空的">
                  <p>还没有人上架。把卡拖到右边的上架台，你就是第一个。</p>
                </HudEmpty>
              )
            ) : visible.length === 0 ? (
              <HudEmpty icon="filter" title="没有符合筛选的卡">
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={() => {
                    setSearch("")
                    setRarity("")
                    setKindFilter("all")
                  }}
                >
                  清空筛选
                </button>
              </HudEmpty>
            ) : (
              <div className="mk-shelf">
                {page.map((listing, index) => {
                  const mine = listing.sellerId === userId
                  const afford = canAfford(listing)
                  const mirror = isMirrorCard(listing.card)
                  return (
                    <article
                      className={`mk-item ${pendingBuy?.id === listing.id ? "is-pending" : ""}`}
                      key={listing.id}
                      style={{ "--mk-i": Math.min(index, 12) } as CSSProperties}
                    >
                      <div className="mk-item__stand">
                        <div className="mk-item__face">
                          <GameCardFace card={toFace(listing.card)} />
                        </div>
                        <span className="mk-item__tag hud-num">
                          <HudIcon name="coin" />
                          {num(listing.price)}
                        </span>
                      </div>
                      <b className="mk-item__name">{listing.card.name}</b>
                      <span className="mk-item__meta">
                        {mirror ? "镜像 · " : ""}
                        {rarityName(listing.card.rarity, getLocale())}
                        {listing.card.foil ? " · 闪" : ""} · Lv.
                        {listing.card.level}
                      </span>
                      <span className="mk-item__meta">
                        {listing.sellerName}
                        {listing.sellerPublicId != null
                          ? ` #${String(listing.sellerPublicId).padStart(6, "0")}`
                          : ""}
                      </span>
                      {mine ? (
                        <span className="mk-item__mine">自己挂的</span>
                      ) : (
                        <button
                          type="button"
                          className="hud-btn hud-btn--sm hud-btn--block mk-item__buy"
                          onClick={() => setPendingBuy(listing)}
                          disabled={
                            busy !== null ||
                            refreshing ||
                            !userId ||
                            tradeLocked ||
                            !afford
                          }
                          title={
                            !userId
                              ? "登录后才能买"
                              : tradeLocked
                                ? lockHintOf("market", progress)
                                : !afford
                                  ? `金币不足：${coins} / ${listing.price}`
                                  : undefined
                          }
                        >
                          {busy === listing.id
                            ? "购买中…"
                            : tradeLocked
                              ? "未解锁交易"
                              : !afford
                                ? `还差 ${num(listing.price - (coins ?? 0))}`
                                : "购买"}
                        </button>
                      )}
                    </article>
                  )
                })}
                {visible.length > page.length && (
                  <button
                    type="button"
                    className="hud-btn hud-btn--ghost mk-shelf__more"
                    onClick={() => setShown((value) => value + PAGE_SIZE)}
                  >
                    显示更多（{page.length} / {visible.length}）
                  </button>
                )}
              </div>
            )}
          </div>

          {pendingBuy && pendingFace && (
            <div className="mk-buybar">
              <ConfirmBar
                confirmLabel={`花 ${num(pendingBuy.price)} 金币买下`}
                confirmDisabled={!canAfford(pendingBuy)}
                onCancel={() => setPendingBuy(null)}
                onConfirm={() => void buy(pendingBuy)}
                message={
                  <>
                    买下 {isMirrorCard(pendingFace) ? "【镜像】" : ""}
                    {pendingFace.name}（{rarityName(pendingFace.rarity, getLocale())}
                    {pendingFace.foil ? " · 闪" : ""} · Lv.{pendingFace.level}
                    ）？将花费{" "}
                    <b className="hud-num">{num(pendingBuy.price)}</b> 金币
                    {coins != null && (
                      <>
                        ，余额 <span className="hud-num">{num(coins)}</span> →{" "}
                        <span className="hud-num">
                          {num(coins - pendingBuy.price)}
                        </span>
                      </>
                    )}
                    。买下后不能退款。
                  </>
                }
              />
            </div>
          )}
        </section>

        <aside className="mk-aside" aria-label="钱包、上架台和我的上架">
          <div data-tutorial-id="market-wallet">
            <HudStats>
              <HudStat icon="coin" label="我的金币" tone="gold">
                {coins == null ? "—" : num(coins)}
              </HudStat>
              <HudStat icon="tag" label="我在卖">
                {userId ? ownListings.length : "—"}
              </HudStat>
            </HudStats>
          </div>

          {userId ? (
            <ListingDesk
              userId={userId}
              coins={coins}
              offer={offer}
              locked={tradeLocked ? lockHintOf("market", progress) : null}
              onOffer={takeOffer}
              onClear={() => returnOffer(updateOffer(null))}
              onListed={(text, left) => {
                updateOffer(null)
                setCoins(left)
                setNotice({ text })
                emitDeskData("user")
                reload()
              }}
              onOpenAlbum={() => panel.open("album")}
            />
          ) : (
            <HudReason>登录后才能买卖，现在可以先逛逛。</HudReason>
          )}

          {notice && (
            <p
              className={`mk-aside__msg ${notice.error ? "is-error" : "is-ok"}`}
              role={notice.error ? "alert" : "status"}
            >
              <HudIcon name={notice.error ? "warn" : "check"} />
              <span>{notice.text}</span>
            </p>
          )}

          {userId && (
            <section className="mk-own" aria-label="我的上架">
              <HudSection
                icon="market"
                title="我的上架"
                aside={
                  <>
                    <b>{ownListings.length}</b> 张
                  </>
                }
              />
              {ownListings.length === 0 ? (
                <p className="mk-aside__note">
                  还没有在卖的卡。挂单 7 天没人买会自动下架、退押金。
                </p>
              ) : (
                <ul className="mk-own__list">
                  {ownListings.map((listing) => (
                    <li className="mk-own__row" key={listing.id}>
                      <div className="mk-own__face">
                        <GameCardFace card={toFace(listing.card)} />
                      </div>
                      <div className="mk-own__text">
                        <b>
                          {isMirrorCard(listing.card) ? "【镜像】" : ""}
                          {listing.card.name}
                        </b>
                        <span className="hud-num">
                          {num(listing.price)} 金币
                        </span>
                      </div>
                      <button
                        type="button"
                        className="hud-btn hud-btn--sm"
                        onClick={() => void unlist(listing)}
                        disabled={busy !== null}
                      >
                        {busy === listing.id ? "下架中…" : "下架"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </aside>
      </div>
    </>
  )
}
