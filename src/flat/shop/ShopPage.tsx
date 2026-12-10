import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { GiTwoCoins } from "react-icons/gi"
import { LuLock, LuMinus, LuPackage, LuPlus, LuTimer } from "react-icons/lu"

import { RARITIES, type Rarity } from "@/card/types"
import { ShardGem } from "@/desk/hud/ItemArt"
import { POOL_META, RARITY_COLOR } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import {
  ApiError,
  buyShopItem,
  fetchMe,
  fetchShop,
  type ItemWallet,
  type ShopBuyResult,
  type ShopItemView,
  type ShopReward,
  type ShopSection,
} from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { itemName, packName } from "@/flat/ui/Rewards"
import { RefetchWhenDue, formatLeft, useNow } from "@/flat/ui/time"
import { getLocale, useLocale, type Locale } from "@/i18n/locale"
import { translate, useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { shopName, shopSummary } from "@/i18n/shop"
import type { ItemStack } from "@choke/shared/content"
import { ITEMS, SHARD_ITEMS, isItemId } from "@choke/shared/items"

import "./shop.css"

/** 货架的顺序和标题。接口里没有商品的那一段整段不显示 */
const SHELVES: readonly { id: ShopSection; titleKey: MessageKey }[] = [
  { id: "supply", titleKey: "shop.shelf.supply" },
  { id: "gamble", titleKey: "shop.shelf.gamble" },
  { id: "pity", titleKey: "shop.shelf.pity" },
]

type Period = ShopItemView["period"]

/** 限购什么时候重置（北京时间，服务端定的） */
const RESET_RULE: Record<Period, MessageKey> = {
  daily: "shop.reset.daily",
  weekly: "shop.reset.weekly",
  monthly: "shop.reset.monthly",
}
/** 限购前面的那个词：今日 / 本周 / 本月 */
const PERIOD_WORD: Record<Period, MessageKey> = {
  daily: "shop.period.daily",
  weekly: "shop.period.weekly",
  monthly: "shop.period.monthly",
}

/** 购买接口一次最多收 10 件 */
const MAX_PER_BUY = 10

/** 服务端回这几种错，说明页面上的货架、限购、金币或碎片已经和它对不上了 */
const STALE_CODES: readonly string[] = [
  "shop_limit_reached",
  "not_enough_coins",
  "not_enough_items",
  "unknown_shop_item",
]

const num = (value: number) => value.toLocaleString("en-US")

/** 限购角标「本周剩 3 / 10」。文案表里只有「本周」这个词，剩余的说法先写在这里 */
function limitText(locale: Locale, word: string, left: number, limit: number) {
  return locale === "en"
    ? `${word}: ${num(left)} / ${num(limit)} left`
    : `${word}剩 ${num(left)} / ${num(limit)}`
}

const rarityRank = (rarity: Rarity) => RARITIES.indexOf(rarity)
const stackRarity = (itemId: string): Rarity | undefined =>
  isItemId(itemId) ? ITEMS[itemId].rarity : undefined

/** 碎片的叫法：「史诗碎片」/「EPIC Shard」，不再出现内容表里的英文全大写名 */
function shardLabel(itemId: string, locale: Locale): string {
  const rarity = stackRarity(itemId)
  return rarity
    ? translate(locale, "backpack.shardName", {
        rarity: rarityName(rarity, locale),
      })
    : itemName(itemId)
}

/** 「非凡碎片 ×4、传说碎片 ×2」：购买提示和揭晓弹窗的文字版 */
function grantedText(
  granted: ShopBuyResult["granted"],
  locale: Locale
): string {
  return [
    ...granted.items.map(
      (stack) => `${shardLabel(stack.itemId, locale)} ×${num(stack.count)}`
    ),
    ...granted.packs.map(
      (pack) => `${packName(pack.pool)} ×${num(pack.count)}`
    ),
  ].join(translate(locale, "common.listSep"))
}

/**
 * 商品名和说明来自内容表，里面的品质写的是英文全大写（COMMON 碎片）。
 * 中文界面把它换成中文品质名；英文界面原样
 */
const EN_RARITY: Record<string, Rarity> = Object.fromEntries(
  RARITIES.map((rarity) => [rarityName(rarity, "en"), rarity])
)
const EN_RARITY_RE = new RegExp(
  `\\b(${Object.keys(EN_RARITY)
    .sort((a, b) => b.length - a.length)
    .join("|")})\\b( ?碎片)?`,
  "g"
)
function localText(text: string, locale: Locale): string {
  if (locale === "en") return text
  return (
    text
      .replace(
        EN_RARITY_RE,
        (_, word: string, shard?: string) =>
          `${rarityName(EN_RARITY[word]!, "zh")}${shard ? "碎片" : ""}`
      )
      // 英文词两边原来留的空格，换成中文以后夹在两个汉字中间就多余了
      .replace(/(?<=[\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, "")
  )
}

/** 商品名：中文界面同样把英文品质换掉（「限量 LEGENDARY 碎片包」→「限量传说碎片包」） */
const itemTitle = (item: ShopItemView, locale: Locale) =>
  localText(shopName(item.id, item.name, locale), locale)

/** 一组物品里最高 / 最低的品质 */
function rarityRange(stacks: readonly ItemStack[]) {
  const rarities = stacks
    .map((stack) => stackRarity(stack.itemId))
    .filter((rarity): rarity is Rarity => rarity !== undefined)
    .sort((a, b) => rarityRank(a) - rarityRank(b))
  return { low: rarities[0], high: rarities[rarities.length - 1] }
}

type ArtKind = "box" | "chest" | "gems" | "pack"

/**
 * 商品主图：固定产出碎片的画一堆宝石，固定产出卡包的画卡包；
 * 博弈箱按保底档位分：最低就到史诗以上的是赌箱，其余是盲盒。器身取最低档的颜色，底光取最高档
 */
function artOf(reward: ShopReward): {
  kind: ArtKind
  body: Rarity
  glow: Rarity
  pool?: PackPool
} {
  if (reward.kind === "gamble") {
    const { low, high } = rarityRange(reward.pool.flatMap((e) => e.items))
    const floor = low ?? "C"
    return {
      kind: rarityRank(floor) >= rarityRank("E") ? "chest" : "box",
      body: floor,
      glow: high ?? floor,
    }
  }
  const { high } = rarityRange(reward.items ?? [])
  if (high) return { kind: "gems", body: high, glow: high }
  const pool = reward.packs?.find((pack) => Object.hasOwn(POOL_META, pack.pool))
    ?.pool as PackPool | undefined
  return pool
    ? { kind: "pack", body: "C", glow: "C", pool }
    : { kind: "box", body: "C", glow: "C" }
}

type ShopState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: ShopItemView[]; wallet: ItemWallet }

const LOADING: ShopState = { status: "loading" }

interface Reveal {
  item: ShopItemView
  granted: ShopBuyResult["granted"]
}

/** 商店：街机盲盒补给橱窗。全部限购，买到的都是绑定的。不做解锁检查（对接清单 §9 的要求） */
export function ShopPage() {
  const { user, notify, refreshUser, refreshPacks } = useFlat()
  const t = useT()
  const userId = user.id
  const [shop, setShop] = useState<ShopState>(LOADING)
  /** 正在买的商品 id。同一时间只放一笔购买出去，期间全页的购买按钮都停用 */
  const [buyingId, setBuyingId] = useState<string | null>(null)
  /** 刚买成的那一笔：弹出开盒展台 */
  const [reveal, setReveal] = useState<Reveal | null>(null)

  /** 页面还在不在：购买的回包可能在人离开之后才到 */
  const alive = useRef(false)
  /** buyingId 要到下一次渲染才看得到新值；拦连点用当场生效的 ref */
  const purchasing = useRef(false)
  /** 还没回来的那次读取 */
  const inFlight = useRef<AbortController | null>(null)

  // 货架和物品钱包一起取。state 只在回包里改，所以 effect 里可以直接调
  const load = useCallback(() => {
    // 上一次还没回来就作废：晚到的旧数据不能盖住新的
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    Promise.all([
      fetchShop(userId, controller.signal),
      fetchMe(controller.signal),
    ])
      .then(([{ items }, me]) => {
        if (controller.signal.aborted) return
        setShop({ status: "ready", items, wallet: me.items ?? {} })
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        const message =
          reason instanceof Error
            ? reason.message
            : translate(getLocale(), "shop.loadFail")
        // 手上已经有货架时（到点重取、对账重取）取不回来就先留着旧的，不把整页换成报错
        setShop((current) =>
          current.status === "ready" ? current : { status: "error", message }
        )
      })
      .finally(() => {
        if (inFlight.current === controller) inFlight.current = null
      })
  }, [userId])

  useEffect(() => {
    alive.current = true
    load()
    return () => {
      alive.current = false
      inFlight.current?.abort()
    }
  }, [load])

  // 最早到点的那一件。到了点，服务端的限购就重置了，页面上的「已买几次」也就过期了
  const items = shop.status === "ready" ? shop.items : []
  const soonest = items.reduce<ShopItemView | null>(
    (best, item) =>
      best === null || item.nextResetAt < best.nextResetAt ? item : best,
    null
  )

  const buy = (item: ShopItemView, count: number) => {
    if (purchasing.current) return
    purchasing.current = true
    setBuyingId(item.id)
    buyShopItem(userId, item.id, count)
      .then(({ used, remaining, items: wallet, granted }) => {
        refreshUser()
        if (granted.packs.length > 0) refreshPacks()
        // 钱已经花了：人离开了这一页就用提示条告诉他买到了什么
        if (!alive.current) {
          notify(
            t("shop.bought", { text: grantedText(granted, getLocale()) }),
            "success"
          )
          return
        }
        // 回包里就是最新的限购和钱包，直接换上，不重新取货架
        setShop((current) =>
          current.status === "ready"
            ? {
                ...current,
                items: current.items.map((each) =>
                  each.id === item.id ? { ...each, used, remaining } : each
                ),
                wallet,
              }
            : current
        )
        setReveal({ item, granted })
        // 这时要是还有一次读取没回来，它多半是在这笔购买入账之前算的：作废，重新取
        if (inFlight.current) load()
      })
      .catch((reason: unknown) => {
        notify(
          reason instanceof Error ? reason.message : t("common.somethingWrong"),
          "error"
        )
        const code = reason instanceof ApiError ? reason.code : undefined
        // 服务端说钱不够，而页面还让点：外壳手里的数字过期了，对一次
        if (code === "not_enough_coins") refreshUser()
        if (!alive.current) return
        if (code && STALE_CODES.includes(code)) load()
      })
      .finally(() => {
        purchasing.current = false
        if (alive.current) setBuyingId(null)
      })
  }

  const shelves = SHELVES.map((shelf) => ({
    ...shelf,
    items: items.filter((item) => item.section === shelf.id),
  })).filter((shelf) => shelf.items.length > 0)

  return (
    <section className="arc-page shop-page" aria-label={t("nav.shop")}>
      {/* 货架接口不带服务器时间，只能按本机的钟判断到没到点 */}
      {soonest && <RefetchWhenDue dueAt={soonest.nextResetAt} refetch={load} />}
      <div className="arc-toolbar">
        <div className="arc-toolbar__group">
          <span className="arc-pill">
            <LuLock aria-hidden />
            {t("shop.note")}
          </span>
          {soonest && (
            <span className="arc-pill arc-pill--amber">
              <LuTimer aria-hidden />
              <ResetNote item={soonest} />
            </span>
          )}
        </div>
        <span className="arc-toolbar__spacer" />
        {shop.status === "ready" && (
          <WalletStrip
            items={shop.items}
            wallet={shop.wallet}
            coins={user.coins}
          />
        )}
      </div>

      {shop.status === "loading" && (
        <div className="arc-empty" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <LuPackage />
          </span>
          <p className="arc-empty__text">{t("shop.loading")}</p>
        </div>
      )}
      {shop.status === "error" && (
        <div className="arc-empty" role="alert">
          <p className="arc-empty__title">{shop.message}</p>
          <div className="arc-empty__actions">
            <button
              type="button"
              className="arc-btn arc-btn--primary"
              onClick={() => {
                setShop(LOADING)
                load()
              }}
            >
              {t("common.retry")}
            </button>
          </div>
        </div>
      )}
      {shop.status === "ready" && shelves.length === 0 && (
        <div className="arc-empty" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <LuPackage />
          </span>
          <p className="arc-empty__title">{t("shop.empty")}</p>
        </div>
      )}
      {shop.status === "ready" &&
        shelves.map((shelf) => (
          <section className="shop-shelf" key={shelf.id}>
            <div className="shop-shelf__head">
              <h2 className="shop-shelf__title">{t(shelf.titleKey)}</h2>
              {/* 和顶栏那条重置不是同一个周期时，才在货架头上另写一次 */}
              {soonest && shelf.items[0]!.period !== soonest.period && (
                <span className="shop-shelf__reset">
                  <ResetNote item={shelf.items[0]!} />
                </span>
              )}
            </div>
            <div className="shop-shelf__grid">
              {shelf.items.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  coins={user.coins}
                  wallet={shop.wallet}
                  buyingId={buyingId}
                  onBuy={buy}
                />
              ))}
            </div>
          </section>
        ))}
      {reveal && (
        <RevealDialog reveal={reveal} onClose={() => setReveal(null)} />
      )}
    </section>
  )
}

/**
 * 重置说明：「每周一 4:00 重置 · 还有 3 小时 12 分」。
 * 数字单独换成等宽字体：倒计时每秒在变，不换的话整行跟着左右抖。
 * 秒表在这里面走，整页不用跟着每秒重画
 */
function ResetNote({ item }: { item: ShopItemView }) {
  const now = useNow(1000)
  const t = useT()
  const left = item.nextResetAt - now
  // 到点了、新一轮还没取回来：写在换，不停在「还有 0 秒」
  const rule = t(RESET_RULE[item.period])
  const text =
    left >= 1000
      ? t("shop.resetLeft", { rule, left: formatLeft(left) })
      : t("shop.resetRolling", { rule })
  return (
    <span>
      {text.split(/(\d[\d:]*)/).map((part, index) =>
        index % 2 === 1 ? (
          <span className="arc-num shop-num" key={index}>
            {part}
          </span>
        ) : (
          part
        )
      )}
    </span>
  )
}

/** 顶栏右侧的钱包：金币 + 买东西会用到（或手上有）的碎片，品质写中文 */
function WalletStrip({
  items,
  wallet,
  coins,
}: {
  items: readonly ShopItemView[]
  wallet: ItemWallet
  coins: number
}) {
  const t = useT()
  const locale = useLocale()
  const priced = new Set(
    items.flatMap((item) => item.cost.items ?? []).map((stack) => stack.itemId)
  )
  const held = SHARD_ITEMS.filter(
    (def) => (wallet[def.id] ?? 0) > 0 || priced.has(def.id)
  )
  return (
    <div
      className="arc-toolbar__group"
      role="group"
      aria-label={t("shop.shardsOnHand")}
    >
      <span className="arc-pill arc-pill--gold arc-pill--lg">
        <GiTwoCoins aria-hidden />
        {t("shop.coins")}
        <b className="arc-num">{num(coins)}</b>
      </span>
      {held.map((def) => (
        <span
          className="arc-rarity-pill shop-wallet__shard"
          data-rarity={def.rarity}
          key={def.id}
          title={shardLabel(def.id, locale)}
          style={{ "--rarity": RARITY_COLOR[def.rarity] } as CSSProperties}
        >
          <i className="arc-rarity-pill__dot" aria-hidden />
          {rarityName(def.rarity, locale)}
          <b>×{num(wallet[def.id] ?? 0)}</b>
        </span>
      ))}
    </div>
  )
}

/** 商品主图：盲盒 / 赌箱 / 宝石堆 / 卡包，统一左上受光，颜色按品质 */
function ShopArt({ reward }: { reward: ShopReward }) {
  const art = artOf(reward)
  const style = {
    "--rarity": RARITY_COLOR[art.glow],
    "--body": RARITY_COLOR[art.body],
  } as CSSProperties
  if (art.kind === "pack" && art.pool) {
    return (
      <span className="shop-art shop-art--pack" style={style}>
        <span className="shop-art__pack">
          <PackArt pool={art.pool} />
        </span>
      </span>
    )
  }
  if (art.kind === "gems") {
    return (
      <span className="shop-art shop-art--gems" style={style}>
        <ShardGem rarity={art.body} className="shop-art__gem is-left" />
        <ShardGem rarity={art.body} className="shop-art__gem is-right" />
        <ShardGem rarity={art.body} className="shop-art__gem is-main" />
      </span>
    )
  }
  return (
    <span className={`shop-art shop-art--${art.kind}`} style={style}>
      {art.kind === "chest" ? <ChestSvg /> : <BoxSvg />}
    </span>
  )
}

/** 盲盒：等轴礼盒，盒身是品质色，丝带十字过顶，顶上一个蝴蝶结 */
function BoxSvg() {
  return (
    <svg className="shop-art__svg" viewBox="0 0 96 96" aria-hidden>
      {/* 盒身 */}
      <path d="M18 46 48 58v30L18 76Z" fill="currentColor" />
      <path d="M18 46 48 58v30L18 76Z" fill="rgb(0 0 0 / 0.28)" />
      <path d="M48 58 78 46v30L48 88Z" fill="currentColor" />
      <path d="M48 58 78 46v30L48 88Z" fill="rgb(0 0 0 / 0.08)" />
      {/* 盖子 */}
      <path d="M14 39 48 25l34 14-34 14Z" fill="currentColor" />
      <path d="M14 39 48 25l34 14-34 14Z" fill="rgb(255 255 255 / 0.28)" />
      <path d="M14 39 48 53v7L14 46Z" fill="currentColor" />
      <path d="M14 39 48 53v7L14 46Z" fill="rgb(0 0 0 / 0.2)" />
      <path d="M48 53 82 39v7L48 60Z" fill="currentColor" />
      <path
        d="M18 46v30l30 12 30-12V46M14 39 48 25l34 14v7L48 60 14 46Z"
        fill="none"
        stroke="rgb(0 0 0 / 0.35)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* 丝带 */}
      <path
        d="m31 32 34 14M65 32 31 46"
        stroke="rgb(255 255 255 / 0.9)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M30 51v28M66 51v28"
        stroke="rgb(255 255 255 / 0.85)"
        strokeWidth="5"
      />
      {/* 蝴蝶结 */}
      <path
        d="M48 39c-8-10-18-6-14 0 3 4 10 2 14 0Zm0 0c8-10 18-6 14 0-3 4-10 2-14 0Z"
        fill="#fff"
        stroke="rgb(0 0 0 / 0.25)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 赌箱：拱顶宝箱，箱体是品质色，金属包边，锁扣上嵌一颗发光的石头 */
function ChestSvg() {
  return (
    <svg className="shop-art__svg" viewBox="0 0 96 96" aria-hidden>
      {/* 箱体 */}
      <rect x="14" y="48" width="68" height="36" rx="5" fill="currentColor" />
      <rect
        x="14"
        y="48"
        width="68"
        height="36"
        rx="5"
        fill="rgb(0 0 0 / 0.22)"
      />
      {/* 拱顶 */}
      <path d="M14 48V38c0-14 14-22 34-22s34 8 34 22v10Z" fill="currentColor" />
      <path
        d="M14 48V38c0-14 14-22 34-22s34 8 34 22v10Z"
        fill="rgb(255 255 255 / 0.18)"
      />
      <path
        d="M22 30c6-7 15-9 26-9"
        stroke="rgb(255 255 255 / 0.55)"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      {/* 金属包边 */}
      <g fill="#e2bf63" stroke="#7a5512" strokeWidth="1.2">
        <rect x="12" y="45" width="72" height="6" rx="2" />
        <path d="M24 18.5c-3 3-6 8-6 14V84h7V33c0-6 2.4-10 5-13Z" />
        <path d="M72 18.5c3 3 6 8 6 14V84h-7V33c0-6-2.4-10-5-13Z" />
      </g>
      {/* 锁扣 */}
      <rect
        x="40"
        y="42"
        width="16"
        height="20"
        rx="3"
        fill="#e2bf63"
        stroke="#7a5512"
        strokeWidth="1.2"
      />
      <path
        d="M48 46 53 51 48 58 43 51Z"
        fill="var(--rarity)"
        stroke="rgb(0 0 0 / 0.35)"
        strokeWidth="1"
      />
      <path d="M48 46 50 51h-4Z" fill="rgb(255 255 255 / 0.6)" />
      {/* 外轮廓 */}
      <path
        d="M14 48V38c0-14 14-22 34-22s34 8 34 22v41a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5Z"
        fill="none"
        stroke="rgb(0 0 0 / 0.35)"
        strokeWidth="1.4"
      />
    </svg>
  )
}

interface ItemCardProps {
  item: ShopItemView
  coins: number
  wallet: ItemWallet
  /** 全页正在买的那件商品；null = 没有购买在路上 */
  buyingId: string | null
  onBuy: (item: ShopItemView, count: number) => void
}

function ItemCard({ item, coins, wallet, buyingId, onBuy }: ItemCardProps) {
  const nameId = useId()
  const t = useT()
  const locale = useLocale()
  const [picked, setPicked] = useState(1)
  // 买完或重置之后 remaining 会变：每次渲染把数量夹回买得到的范围，不另外同步 state
  const max = Math.min(MAX_PER_BUY, item.remaining)
  const count = Math.max(1, Math.min(picked, max))
  const soldOut = item.remaining <= 0
  const { reward } = item

  // 选了几件，价格就是几件的总价
  const coinCost = (item.cost.coins ?? 0) * count
  const itemCosts = (item.cost.items ?? []).map((stack) => ({
    ...stack,
    count: stack.count * count,
  }))
  const lacking = itemCosts.find(
    (stack) => (wallet[stack.itemId] ?? 0) < stack.count
  )
  const coinsShort = coinCost > coins
  // 买不了的原因：按这个顺序判断，只说第一条。售罄不在这里，它连按钮都不留
  const blocked = soldOut
    ? null
    : coinsShort
      ? t("shop.coinsShort")
      : lacking
        ? t("shop.itemShort", { name: shardLabel(lacking.itemId, locale) })
        : null

  return (
    <article
      className={[
        "arc-panel arc-panel--accent shop-item",
        soldOut && "is-sold-out",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-labelledby={nameId}
    >
      <div className="shop-item__top">
        <div className="arc-well shop-item__hero">
          <ShopArt reward={reward} />
        </div>
        <div className="shop-item__info">
          <div className="shop-item__head">
            <h3 className="shop-item__name" id={nameId}>
              {itemTitle(item, locale)}
            </h3>
            <span
              className={[
                "arc-pill shop-item__limit",
                soldOut ? "is-out" : "arc-pill--amber",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {soldOut ? (
                t("shop.soldOut")
              ) : (
                <b>
                  {limitText(
                    locale,
                    t(PERIOD_WORD[item.period]),
                    item.remaining,
                    item.limit
                  )}
                </b>
              )}
            </span>
          </div>
          <p className="shop-item__summary">
            {localText(shopSummary(item.id, item.summary, locale), locale)}
          </p>
          {reward.kind === "fixed" ? (
            <div className="shop-item__reward">
              {reward.items?.map((stack) => (
                <RarityStack key={stack.itemId} stack={stack} />
              ))}
              {reward.packs?.map((pack) => (
                <span className="arc-pill" key={pack.pool}>
                  {packName(pack.pool)}
                  <b className="arc-num">×{num(pack.count)}</b>
                </span>
              ))}
            </div>
          ) : (
            <Odds pool={reward.pool} />
          )}
        </div>
      </div>

      <div className="shop-item__bar">
        <div className="shop-item__price">
          {coinCost > 0 && (
            <span
              className={["shop-item__coins", coinsShort && "is-short"]
                .filter(Boolean)
                .join(" ")}
            >
              <GiTwoCoins aria-hidden />
              <b className="arc-num">{num(coinCost)}</b>
              <span className="arc-sr-only">{t("shop.coins")}</span>
            </span>
          )}
          {itemCosts.map((stack) => (
            <RarityStack
              key={stack.itemId}
              stack={stack}
              full
              short={stack === lacking}
            />
          ))}
        </div>
        {!soldOut && (
          <div className="shop-item__buy">
            {max > 1 && (
              <div
                className="shop-qty"
                role="group"
                aria-label={t("shop.qtyAria")}
              >
                <button
                  type="button"
                  className="arc-btn arc-btn--icon arc-btn--sm"
                  aria-label={t("shop.qtyLess")}
                  disabled={count <= 1}
                  onClick={() => setPicked(count - 1)}
                >
                  <LuMinus aria-hidden />
                </button>
                <span className="arc-num shop-qty__count" aria-live="polite">
                  {count}
                </span>
                <button
                  type="button"
                  className="arc-btn arc-btn--icon arc-btn--sm"
                  aria-label={t("shop.qtyMore")}
                  disabled={count >= max}
                  onClick={() => setPicked(count + 1)}
                >
                  <LuPlus aria-hidden />
                </button>
              </div>
            )}
            <button
              type="button"
              className="arc-btn arc-btn--primary shop-item__buy-btn"
              aria-describedby={nameId}
              disabled={buyingId !== null || blocked !== null}
              onClick={() => onBuy(item, count)}
            >
              {buyingId === item.id ? t("shop.buying") : t("shop.buy")}
            </button>
          </div>
        )}
      </div>
      {/* 播报区一直留在页面上：原因是后来才冒出来的，读屏靠它念 */}
      <div className="shop-item__why" aria-live="polite">
        {blocked && <p>{blocked}</p>}
      </div>
    </article>
  )
}

/** 一堆碎片写成品质胶囊：「非凡 ×4」；full 写全名「史诗碎片 ×24」，short 时描红 */
function RarityStack({
  stack,
  full = false,
  short = false,
}: {
  stack: ItemStack
  full?: boolean
  short?: boolean
}) {
  const locale = useLocale()
  const rarity = stackRarity(stack.itemId)
  return (
    <span
      className={["arc-rarity-pill shop-stack", short && "is-short"]
        .filter(Boolean)
        .join(" ")}
      data-rarity={rarity}
      style={
        rarity
          ? ({ "--rarity": RARITY_COLOR[rarity] } as CSSProperties)
          : undefined
      }
    >
      <i className="arc-rarity-pill__dot" aria-hidden />
      {full || !rarity
        ? shardLabel(stack.itemId, locale)
        : rarityName(rarity, locale)}
      <b className="arc-num">×{num(stack.count)}</b>
    </span>
  )
}

/** 博弈商品的概率表：每一项一枚品质胶囊，右边是概率。概率按权重现算，条目顺序照接口给的 */
function Odds({
  pool,
}: {
  pool: Extract<ShopReward, { kind: "gamble" }>["pool"]
}) {
  const t = useT()
  const locale = useLocale()
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0)
  return (
    <div className="shop-odds">
      <p className="shop-odds__hint">{t("shop.oddsHint")}</p>
      <ul className="shop-odds__list">
        {pool.map((entry, index) => {
          const { high } = rarityRange(entry.items)
          return (
            <li
              key={index}
              className="arc-rarity-pill shop-odds__item"
              data-rarity={high}
              style={
                high
                  ? ({ "--rarity": RARITY_COLOR[high] } as CSSProperties)
                  : undefined
              }
            >
              <i className="arc-rarity-pill__dot" aria-hidden />
              <span className="shop-odds__name">
                {entry.items
                  .map((stack) => {
                    const rarity = stackRarity(stack.itemId)
                    const name = rarity
                      ? rarityName(rarity, locale)
                      : itemName(stack.itemId)
                    return `${name} ×${num(stack.count)}`
                  })
                  .join(t("common.listSep"))}
              </span>
              <b className="arc-num">
                {((entry.weight / total) * 100).toFixed(1)}%
              </b>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** 开盒收获展台：开出来的每一样东西一格，宝石带品质色晕，依次弹出来 */
function RevealDialog({
  reveal,
  onClose,
}: {
  reveal: Reveal
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const { item, granted } = reveal
  const { high } = rarityRange(granted.items)
  const stageStyle = {
    "--rarity": high ? RARITY_COLOR[high] : "var(--arc-amber)",
  } as CSSProperties
  return (
    <FlatDialog
      title={itemTitle(item, locale)}
      onClose={onClose}
      className="shop-reveal-dialog"
    >
      <div className="shop-reveal" style={stageStyle}>
        <ul className="shop-reveal__loot">
          {granted.items.map((stack, index) => {
            const rarity = stackRarity(stack.itemId)
            return (
              <li
                key={stack.itemId}
                className="shop-reveal__cell"
                style={
                  {
                    "--rarity": rarity
                      ? RARITY_COLOR[rarity]
                      : "var(--arc-amber)",
                    "--i": index,
                  } as CSSProperties
                }
              >
                <span className="shop-reveal__art">
                  {rarity ? <ShardGem rarity={rarity} /> : <LuPackage />}
                </span>
                <span className="shop-reveal__name">
                  {shardLabel(stack.itemId, locale)}
                </span>
                <b className="shop-reveal__count arc-num">
                  ×{num(stack.count)}
                </b>
              </li>
            )
          })}
          {granted.packs.map((pack, index) => (
            <li
              key={pack.pool}
              className="shop-reveal__cell"
              style={
                {
                  "--rarity": Object.hasOwn(POOL_META, pack.pool)
                    ? POOL_META[pack.pool as PackPool].color
                    : "var(--arc-amber)",
                  "--i": granted.items.length + index,
                } as CSSProperties
              }
            >
              <span className="shop-reveal__art">
                {Object.hasOwn(POOL_META, pack.pool) ? (
                  <span className="shop-art__pack">
                    <PackArt pool={pack.pool as PackPool} />
                  </span>
                ) : (
                  <LuPackage />
                )}
              </span>
              <span className="shop-reveal__name">{packName(pack.pool)}</span>
              <b className="shop-reveal__count arc-num">×{num(pack.count)}</b>
            </li>
          ))}
        </ul>
        <p className="shop-reveal__text">
          {t("shop.gained", { text: grantedText(granted, locale) })}
        </p>
      </div>
      <div className="shop-reveal__actions">
        <button
          type="button"
          className="arc-btn arc-btn--primary arc-btn--lg"
          onClick={onClose}
        >
          {t("packs.haul.close")}
        </button>
      </div>
    </FlatDialog>
  )
}
