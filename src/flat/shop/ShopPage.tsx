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
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { cue, revealSfx } from "@/flat/ui/cue"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import {
  prefersReducedMotion,
  restartAttr,
  useReducedMotion,
} from "@/flat/ui/motion"
import { itemName, packName } from "@/flat/ui/Rewards"
import { RefetchWhenDue, formatLeft, useNow } from "@/flat/ui/time"
import { HitBurst, WbHead } from "@/flat/ui/Workbench"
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

/** 焦点栏「重置情报」按这个顺序一个周期一行 */
const PERIODS: readonly Period[] = ["daily", "weekly", "monthly"]

/* 开盒编排（毫秒，回包时刻 R 为 0）：格子 120 + i×90 起跳，再 300ms 落定，落定时发命中光环 + pop；
   ≥传说时光束在 900ms 起再脉冲两次，同时补一声 shine */
const REVEAL_POP_MAX = 6
const BEAM_PULSE_AT = 900
const cellLandMs = (index: number) =>
  120 + Math.min(index, REVEAL_POP_MAX) * 90 + 300
/** 售罄章的落定点（ui-stamp-in 约 60% 处），光环和 stamp 音对在这一刻 */
const STAMP_LAND_MS = 300
/** 货架之间的错峰（封顶 3 个货架） */
const SHELF_GAP_MS = 80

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

/**
 * 开盒音效：回包那一刻整串排进音频时钟（cue 用毫秒），不靠 setTimeout 串。
 * open → 最高稀有度的揭示音 → 每格落定一声 pop（≤6 声）→ ≥传说补一声 shine。
 * 减弱动效时只留一声揭示音：声音不属于 motion，玩家照样听得出开到了什么档
 */
function revealCues(granted: ShopBuyResult["granted"]) {
  const top = rarityRange(granted.items).high ?? "C"
  if (prefersReducedMotion()) {
    cue(revealSfx(top))
    return
  }
  cue("open")
  cue(revealSfx(top), 120)
  const pops = Math.min(
    granted.items.length + granted.packs.length,
    REVEAL_POP_MAX
  )
  for (let index = 0; index < pops; index++) cue("pop", cellLandMs(index))
  if (rarityRank(top) >= rarityRank("L"))
    cue("shine", Math.max(BEAM_PULSE_AT, cellLandMs(pops - 1) + 160))
}

/**
 * 购买回包里的 granted 补齐成两个数组：服务端（routes/shop.ts）现在只回 items、不带 packs，
 * 类型却把 packs 写成必填，直接读 .length 会抛错，钱扣了却弹不出开盒窗。进页面这一处补齐，后面都不用再判空
 */
function normalizeGranted(
  granted: Partial<ShopBuyResult["granted"]>
): ShopBuyResult["granted"] {
  return { items: granted.items ?? [], packs: granted.packs ?? [] }
}

/** 这一笔前后数量变了的碎片（花掉的、开到的），按品质从低到高 */
function changedShards(before: ItemWallet, after: ItemWallet): string[] {
  return SHARD_ITEMS.filter(
    (def) => (before[def.id] ?? 0) !== (after[def.id] ?? 0)
  ).map((def) => def.id)
}

/** 值在挂载之后变了几次：拿来当 key 重挂一个小元素，让「变了」的 bump 重放；首次挂载是 0，不演 */
function useChangeCount(value: number) {
  const [seen, setSeen] = useState({ value, count: 0 })
  if (seen.value !== value) {
    const next = { value, count: seen.count + 1 }
    setSeen(next)
    return next.count
  }
  return seen.count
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
  /** 回包里的金币余额：外壳 refreshUser 回来之前先用它，焦点栏在回包那一刻就滚下去 */
  const [paid, setPaid] = useState<{ coins: number; before: number } | null>(
    null
  )
  const coins = paid && paid.before === user.coins ? paid.coins : user.coins
  /** 这一笔数量变了的碎片胶囊：换 seq 重挂，依次 bump */
  const [bump, setBump] = useState<{ ids: string[]; seq: number }>({
    ids: [],
    seq: 0,
  })
  /** 这一笔买空了的商品：开盒窗开着时章先藏着（pending），关窗回到货架那一刻再落印（stamp） */
  const [soldOutFx, setSoldOutFx] = useState<{
    id: string
    phase: "pending" | "stamp"
  } | null>(null)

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

  const buy = (item: ShopItemView, count: number, button: HTMLElement) => {
    if (purchasing.current) return
    purchasing.current = true
    // 第一拍（同步）：按钮闪光 + 金币音。同步出过声，全局兜底的点击音会自动让位
    restartAttr(button, "data-flash")
    cue("coin")
    setBuyingId(item.id)
    const coinsBefore = user.coins
    const walletBefore = shop.status === "ready" ? shop.wallet : {}
    buyShopItem(userId, item.id, count)
      .then(
        ({
          used,
          remaining,
          coins: coinsAfter,
          items: wallet,
          granted: rawGranted,
        }) => {
          const granted = normalizeGranted(rawGranted)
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
          // 第二拍：焦点栏金币滚落、变了的碎片胶囊依次 bump；买空了就把售罄章先藏到关窗
          setPaid({ coins: coinsAfter, before: coinsBefore })
          setBump((last) => ({
            ids: changedShards(walletBefore, wallet),
            seq: last.seq + 1,
          }))
          if (remaining <= 0) setSoldOutFx({ id: item.id, phase: "pending" })
          // 第三拍：开盒
          setReveal({ item, granted })
          revealCues(granted)
          // 这时要是还有一次读取没回来，它多半是在这笔购买入账之前算的：作废，重新取
          if (inFlight.current) load()
        }
      )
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

  /** 关开盒窗回到货架：这一笔要是买空了，售罄章就在这一刻落下 */
  const closeReveal = () => {
    setReveal(null)
    if (soldOutFx?.phase !== "pending") return
    setSoldOutFx({ id: soldOutFx.id, phase: "stamp" })
    cue("stamp", prefersReducedMotion() ? 0 : STAMP_LAND_MS)
  }

  return (
    <section
      className="arc-page wb-page shop-page"
      data-wb="shop"
      aria-label={t("nav.shop")}
    >
      <h1 className="arc-sr-only">{t("nav.shop")}</h1>
      {/* 货架接口不带服务器时间，只能按本机的钟判断到没到点 */}
      {soonest && <RefetchWhenDue dueAt={soonest.nextResetAt} refetch={load} />}

      {shop.status === "loading" && (
        <div className="arc-empty" role="status" data-wb-slot="main">
          <span className="arc-empty__icon" aria-hidden>
            <LuPackage />
          </span>
          <p className="arc-empty__text">{t("shop.loading")}</p>
        </div>
      )}
      {shop.status === "error" && (
        <div className="arc-empty" role="alert" data-wb-slot="main">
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
      {shop.status === "ready" && (
        <div className="wb-split shop-stage">
          {/* 货架板：和补给 / 任务页同一套通高磨砂板，几个货架在板里并排，放不下再换行 */}
          <div className="wb-zone shop-board" data-wb-slot="main">
            {shelves.length === 0 && (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuPackage />
                </span>
                <p className="arc-empty__title">{t("shop.empty")}</p>
              </div>
            )}
            {shelves.map((shelf, index) => (
              <ShopShelf
                key={shelf.id}
                shelf={shelf}
                index={index}
                coins={coins}
                wallet={shop.wallet}
                buyingId={buyingId}
                soldOutFx={soldOutFx}
                onBuy={buy}
              />
            ))}
          </div>
          <ShopFocus
            items={shop.items}
            wallet={shop.wallet}
            coins={coins}
            bump={bump}
          />
        </div>
      )}
      {reveal && <RevealDialog reveal={reveal} onClose={closeReveal} />}
    </section>
  )
}

/**
 * 板里的一个货架：区头只留标题（重置规则交给焦点栏的「重置情报」，卡上的限购胶囊写了本周 / 今日），
 * 货架按自己的件数分宽度，几个货架并排；卡片按 36ms 逐张浮起
 */
function ShopShelf({
  shelf,
  index,
  coins,
  wallet,
  buyingId,
  soldOutFx,
  onBuy,
}: {
  shelf: { id: ShopSection; titleKey: MessageKey; items: ShopItemView[] }
  index: number
  coins: number
  wallet: ItemWallet
  buyingId: string | null
  soldOutFx: { id: string; phase: "pending" | "stamp" } | null
  onBuy: ItemCardProps["onBuy"]
}) {
  const t = useT()
  const headId = useId()
  return (
    <section
      className="shop-shelf"
      aria-labelledby={headId}
      style={{ "--shelf-n": shelf.items.length } as CSSProperties}
    >
      <WbHead id={headId} title={t(shelf.titleKey)} />
      <div
        className="shop-shelf__grid wb-stagger"
        style={
          {
            "--wb-stagger-at": `${140 + Math.min(index, 2) * SHELF_GAP_MS}ms`,
          } as CSSProperties
        }
      >
        {shelf.items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            coins={coins}
            wallet={wallet}
            buyingId={buyingId}
            stamp={soldOutFx?.id === item.id ? soldOutFx.phase : undefined}
            onBuy={onBuy}
          />
        ))}
      </div>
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

/**
 * 右侧通高焦点栏：钱包（金币滚动 + 七种碎片一列账本，没有的压暗）+ 重置情报（每个周期一行倒计时），
 * 限购绑定说明钉在栏底。主区只留货架
 */
function ShopFocus({
  items,
  wallet,
  coins,
  bump,
}: {
  items: readonly ShopItemView[]
  wallet: ItemWallet
  coins: number
  bump: { ids: string[]; seq: number }
}) {
  const t = useT()
  const locale = useLocale()
  const walletId = useId()
  const resetId = useId()
  // 每个周期各取最早到点的那一件：一行一个周期，不编造时间
  const resets = PERIODS.flatMap((period) => {
    const first = items
      .filter((item) => item.period === period)
      .reduce<ShopItemView | null>(
        (best, item) =>
          best === null || item.nextResetAt < best.nextResetAt ? item : best,
        null
      )
    return first ? [first] : []
  })
  return (
    <aside
      className="wb-focus shop-focus"
      data-wb-slot="focus"
      aria-label={t("shop.focus.aria")}
    >
      <section className="shop-focus__block" aria-labelledby={walletId}>
        <WbHead large id={walletId} title={t("shop.focus.wallet")} />
        <p className="shop-focus__coins">
          <GiTwoCoins aria-hidden />
          {t("shop.coins")}
          <AnimatedNumber value={coins} className="shop-focus__coin-num" />
        </p>
        <ul className="shop-focus__shards" aria-label={t("shop.shardsOnHand")}>
          {SHARD_ITEMS.map((def) => {
            const at = bump.ids.indexOf(def.id)
            const have = wallet[def.id] ?? 0
            return (
              <li
                // 换 key 重挂：这一笔变了的那几行依次 bump（间隔 40ms）
                key={at >= 0 ? `${def.id}-${bump.seq}` : def.id}
                className="shop-wallet__shard"
                data-rarity={def.rarity}
                data-empty={have <= 0 || undefined}
                data-bump={at >= 0 ? "" : undefined}
                style={
                  {
                    "--rarity": RARITY_COLOR[def.rarity],
                    "--bump-delay": `${Math.max(at, 0) * 40}ms`,
                  } as CSSProperties
                }
              >
                <i className="arc-rarity-pill__dot" aria-hidden />
                {shardLabel(def.id, locale)}
                <b className="arc-num">×{num(have)}</b>
              </li>
            )
          })}
        </ul>
      </section>
      <section className="shop-focus__block" aria-labelledby={resetId}>
        <WbHead large id={resetId} title={t("shop.focus.reset")} />
        {resets.length > 0 && (
          <ul className="shop-focus__resets">
            {resets.map((item) => (
              <li key={item.period}>
                <LuTimer aria-hidden />
                <ResetNote item={item} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {/* 限购绑定说明钉在栏底 */}
      <p className="shop-focus__note">
        <LuLock aria-hidden />
        {t("shop.note")}
      </p>
    </aside>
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
  /** 售罄章的演出：pending = 开盒窗还开着、章先藏起来；stamp = 关窗那一刻落印 */
  stamp?: "pending" | "stamp"
  onBuy: (item: ShopItemView, count: number, button: HTMLElement) => void
}

function ItemCard({
  item,
  coins,
  wallet,
  buyingId,
  stamp,
  onBuy,
}: ItemCardProps) {
  const nameId = useId()
  const t = useT()
  const locale = useLocale()
  const [picked, setPicked] = useState(1)
  /** 数量是往上加还是往下减：数字从下方 / 上方滚进来 */
  const [stepDir, setStepDir] = useState<"up" | "down" | null>(null)
  // 买完或重置之后 remaining 会变：每次渲染把数量夹回买得到的范围，不另外同步 state
  const max = Math.min(MAX_PER_BUY, item.remaining)
  const count = Math.max(1, Math.min(picked, max))
  const soldOut = item.remaining <= 0
  const busy = buyingId === item.id
  const limitBump = useChangeCount(item.remaining)
  const { reward } = item

  const step = (delta: 1 | -1) => {
    const next = count + delta
    setPicked(next)
    setStepDir(delta > 0 ? "up" : "down")
    // 数量越多音越高
    cue("tick", 0, { rate: 1 + next * 0.04 })
  }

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
      {/* 卡头：小主图 + 名称 + 限购胶囊 */}
      <div className="shop-item__head">
        <div className="arc-well shop-item__hero">
          <ShopArt reward={reward} />
        </div>
        <div className="shop-item__title">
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
            {/* 限购数变了（买完、到点重置）就重挂这一格，bump 一下 */}
            <b key={limitBump} data-bump={limitBump > 0 ? "" : undefined}>
              {limitText(
                locale,
                t(PERIOD_WORD[item.period]),
                item.remaining,
                item.limit
              )}
            </b>
          </span>
        </div>
      </div>

      <p className="shop-item__summary">
        {localText(shopSummary(item.id, item.summary, locale), locale)}
      </p>
      {reward.kind === "fixed" ? (
        <div className="shop-item__reward">
          {reward.items?.map((stack) => (
            <RarityStack key={stack.itemId} stack={stack} full />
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

      {/* 价格 + 操作压在卡底：同一排卡片的价格栏对齐 */}
      <div className="shop-item__bar">
        <div className="shop-item__price">
          {coinCost > 0 && (
            <span
              className={["shop-item__coins", coinsShort && "is-short"]
                .filter(Boolean)
                .join(" ")}
            >
              <GiTwoCoins aria-hidden />
              <b>
                <AnimatedNumber value={coinCost} duration={240} />
              </b>
              <span className="arc-sr-only">{t("shop.coins")}</span>
            </span>
          )}
          {itemCosts.map((stack) => (
            <RarityStack
              key={stack.itemId}
              stack={stack}
              full
              animate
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
                  onClick={() => step(-1)}
                >
                  <LuMinus aria-hidden />
                </button>
                <span className="shop-qty__count" aria-live="polite">
                  <span
                    key={count}
                    className="arc-num shop-qty__digit"
                    data-dir={stepDir ?? undefined}
                  >
                    {count}
                  </span>
                </span>
                <button
                  type="button"
                  className="arc-btn arc-btn--icon arc-btn--sm"
                  aria-label={t("shop.qtyMore")}
                  disabled={count >= max}
                  onClick={() => step(1)}
                >
                  <LuPlus aria-hidden />
                </button>
              </div>
            )}
            {/* 在途的这一颗不用 disabled（会被压到半透明），改成 aria-busy + aria-disabled：蓄能流光看得清。
                买不了时按钮上直接写原因（金币不够 / 史诗碎片 不够），不再在下面另起一行红字 */}
            <button
              type="button"
              className="arc-btn arc-btn--primary shop-item__buy-btn"
              aria-describedby={nameId}
              aria-busy={busy || undefined}
              aria-disabled={busy || undefined}
              disabled={!busy && (buyingId !== null || blocked !== null)}
              onClick={(event) => {
                if (!busy) onBuy(item, count, event.currentTarget)
              }}
            >
              {busy ? t("shop.buying") : (blocked ?? t("shop.buy"))}
            </button>
          </div>
        )}
      </div>
      {/* 播报区一直留在页面上：原因是后来才冒出来的，读屏靠它念（看得见的那份写在按钮上） */}
      <div className="arc-sr-only" aria-live="polite">
        {blocked}
      </div>

      {/* 售罄章：真实文字 + 描边框，斜压在整张卡中间；主图灰掉，字保持全对比度 */}
      {soldOut && (
        <span
          className="shop-item__stamp"
          data-stamp={stamp === "stamp" ? "" : undefined}
          data-pending={stamp === "pending" ? "" : undefined}
        >
          {t("shop.soldOut")}
        </span>
      )}
      {soldOut && stamp === "stamp" && (
        <HitBurst
          className="shop-item__stamp-burst"
          color="var(--arc-dim)"
          size={96}
        />
      )}
    </article>
  )
}

/**
 * 一堆碎片写成品质胶囊：「非凡 ×4」；full 写全名「史诗碎片 ×24」，short 时描红。
 * animate：价格栏里的碎片花费跟着数量加减滚动，和金币价格同一个 240ms 节奏
 */
function RarityStack({
  stack,
  full = false,
  short = false,
  animate = false,
}: {
  stack: ItemStack
  full?: boolean
  short?: boolean
  animate?: boolean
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
      <b className="arc-num">
        ×
        {animate ? (
          <AnimatedNumber value={stack.count} duration={240} />
        ) : (
          num(stack.count)
        )}
      </b>
    </span>
  )
}

/**
 * 博弈商品的概率：上面一根按权重分段的概率条（一眼看出大头在哪），下面两列图例写全「品质 ×数量 · 概率」。
 * 概率按权重现算，条目顺序照接口给的
 */
function Odds({
  pool,
}: {
  pool: Extract<ShopReward, { kind: "gamble" }>["pool"]
}) {
  const t = useT()
  const locale = useLocale()
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0)
  const entries = pool.map((entry) => {
    const { high } = rarityRange(entry.items)
    return {
      high,
      weight: entry.weight,
      color: high ? RARITY_COLOR[high] : "var(--arc-dim)",
      name: entry.items
        .map((stack) => {
          const rarity = stackRarity(stack.itemId)
          const name = rarity
            ? rarityName(rarity, locale)
            : itemName(stack.itemId)
          return `${name} ×${num(stack.count)}`
        })
        .join(t("common.listSep")),
      pct: ((entry.weight / total) * 100).toFixed(1),
    }
  })
  return (
    <div className="shop-odds">
      <p className="shop-odds__hint">{t("shop.oddsHint")}</p>
      <div className="shop-odds__bar" aria-hidden>
        {entries.map((entry, index) => (
          <span
            key={index}
            data-rarity={entry.high}
            style={
              {
                "--rarity": entry.color,
                flexGrow: entry.weight,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <ul className="shop-odds__list">
        {entries.map((entry, index) => (
          <li
            key={index}
            className="shop-odds__item"
            data-rarity={entry.high}
            style={{ "--rarity": entry.color } as CSSProperties}
          >
            <i className="arc-rarity-pill__dot" aria-hidden />
            <span className="shop-odds__name">{entry.name}</span>
            <b className="arc-num">{entry.pct}%</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * 开盒收获展台：开出来的每一样东西一格，依次弹出来。展台里一道最高稀有度色的光束从中线展开、
 * 一圈径向迸发；每格落定时发一枚命中光环。≥传说光束再脉冲两次，棱彩换成彩虹锥形渐变转一圈。
 * 光效全在 <dialog> 的 top-layer 里，音效在回包时已经排好（revealCues）
 */
function RevealDialog({
  reveal,
  onClose,
}: {
  reveal: Reveal
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const reduced = useReducedMotion()
  const { item, granted } = reveal
  const { high } = rarityRange(granted.items)
  const tier =
    high === "Prismatic"
      ? "prismatic"
      : high && rarityRank(high) >= rarityRank("L")
        ? "high"
        : undefined
  const stageStyle = {
    "--rarity": high ? RARITY_COLOR[high] : "var(--arc-amber)",
  } as CSSProperties
  const cellCount = granted.items.length + granted.packs.length
  /** 已经落定的格数：落一格发一枚光环（和 pop 音同一刻） */
  const [landed, setLanded] = useState(0)
  useEffect(() => {
    if (reduced) return
    const timers = Array.from({ length: cellCount }, (_, index) =>
      window.setTimeout(
        () => setLanded((n) => Math.max(n, index + 1)),
        cellLandMs(index)
      )
    )
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [cellCount, reduced])

  const cells = [
    ...granted.items.map((stack) => {
      const rarity = stackRarity(stack.itemId)
      return {
        key: stack.itemId,
        color: rarity ? RARITY_COLOR[rarity] : "var(--arc-amber)",
        art: rarity ? <ShardGem rarity={rarity} /> : <LuPackage />,
        name: shardLabel(stack.itemId, locale),
        count: stack.count,
      }
    }),
    ...granted.packs.map((pack) => {
      const known = Object.hasOwn(POOL_META, pack.pool)
      return {
        key: pack.pool,
        color: known
          ? POOL_META[pack.pool as PackPool].color
          : "var(--arc-amber)",
        art: known ? (
          <span className="shop-art__pack">
            <PackArt pool={pack.pool as PackPool} />
          </span>
        ) : (
          <LuPackage />
        ),
        name: packName(pack.pool),
        count: pack.count,
      }
    }),
  ]

  return (
    <FlatDialog
      title={itemTitle(item, locale)}
      onClose={onClose}
      className="shop-reveal-dialog"
    >
      <div className="shop-reveal" data-tier={tier} style={stageStyle}>
        <ul className="shop-reveal__loot">
          {cells.map((cell, index) => (
            <li
              key={cell.key}
              className="shop-reveal__cell"
              style={{ "--rarity": cell.color, "--i": index } as CSSProperties}
            >
              <span className="shop-reveal__art">
                {cell.art}
                {index < landed && <HitBurst color={cell.color} size={96} />}
              </span>
              <span className="shop-reveal__name">{cell.name}</span>
              <b className="shop-reveal__count arc-num">×{num(cell.count)}</b>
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
