import { useEffect, useRef, useState, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"
import { startCardPointerDrag } from "@/desk/lib/drag"
import { POOL_META, RARITY_COLOR, RARITY_SHORT } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import type {
  ItemWallet,
  ShopBuyResult,
  ShopItemView,
  ShopReward,
  ShopSection,
} from "@/desk/session/api"
import { emitDeskData } from "@/desk/session/events"
import { DeskStage } from "@/desk/hud/DeskStage"
import { HudIcon, type HudIconName } from "@/desk/hud/HudIcon"
import { HudEmpty, HudReason, HudSection } from "@/desk/hud/HudParts"
import { percent } from "@/desk/panels/shop/GachaStage"
import { flyRewards } from "@/desk/panels/quests/flyRewards"
import type { Notify } from "@/flat/context"
import { MAX_PER_BUY, useShop } from "./useShop"
import { itemName, packName, stackText } from "@/desk/ui/Rewards"
import { RefetchWhenDue, formatLeft, useNow } from "@/flat/ui/time"
import { SHARD_ITEMS } from "@choke/shared/items"
import type { MailAttachmentLine } from "@choke/shared/mail"

import "./shop-stall.css"

/** 货架的顺序和标题。接口里没有商品的那一段整段不显示 */
const SHELVES: readonly { id: ShopSection; title: string }[] = [
  { id: "supply", title: "日常补给" },
  { id: "gamble", title: "碎片博弈" },
  { id: "pity", title: "碎片保底" },
]

type Period = ShopItemView["period"]

/** 限购什么时候重置（北京时间，服务端定的） */
const RESET_RULE: Record<Period, string> = {
  daily: "每天 4:00 重置",
  weekly: "每周一 4:00 重置",
  monthly: "每月 1 日 4:00 重置",
}
/** 限购前面的那个词：今日 1/2、本周 2/10 */
const PERIOD_WORD: Record<Period, string> = { daily: "今日", weekly: "本周", monthly: "本月" }

/** 「L 碎片 ×2、普通卡包 ×1」：这次买到了什么 */
function grantedText(granted: ShopBuyResult["granted"]): string {
  return [
    ...(granted.items.length > 0 ? [stackText(granted.items)] : []),
    ...granted.packs.map((pack) => `${packName(pack.pool)} ×${num(pack.count)}`),
  ].join("、")
}

const num = (value: number) => value.toLocaleString("en-US")

const SHELF_ICON: Record<string, HudIconName> = {
  supply: "packs",
  gamble: "box",
  pity: "shield",
}

/** 碎片的品质色；不是碎片就是 null */
function shardColor(itemId: string): string | null {
  const def = SHARD_ITEMS.find((each) => each.id === itemId)
  return def ? RARITY_COLOR[def.rarity] : null
}

/** 概率胶囊里写短名：碎片写「UC 碎片」，全名放在悬停提示里 */
function shortName(itemId: string): string {
  const def = SHARD_ITEMS.find((each) => each.id === itemId)
  return def ? `${RARITY_SHORT[def.rarity]} 碎片` : itemName(itemId)
}

const isPool = (pool: string): pool is PackPool => pool in POOL_META

/** 柜台上最多摆几笔；再早的挪走（东西早就在背包里了），底下留一条说明 */
const COUNTER_MAX = 12

const STALL_NOTE = "买到的都是绑定的，不进市场"

/** 买到的东西排成奖励行：飞进背包的纸条用 */
function linesOf(granted: ShopBuyResult["granted"]): MailAttachmentLine[] {
  return [
    ...granted.items.map((stack) => ({
      kind: "item" as const,
      label: itemName(stack.itemId),
      count: stack.count,
    })),
    ...granted.packs.map((pack) => ({
      kind: "pack" as const,
      label: packName(pack.pool),
      count: pack.count,
    })),
  ]
}

/** 递到柜台上的一笔：盲盒要自己拆，固定商品直接进背包，卡包可以拖到桌上 */
interface Handover {
  key: number
  item: ShopItemView
  result: ShopBuyResult
  /** 盲盒拆开了没有；固定商品一开始就是 true */
  opened: boolean
  /** 柜台上还剩几包没拖走（按卡池） */
  packs: Record<string, number>
}

/** 没拆的盲盒被挪走 / 摊位关掉时说一声开出了什么，不让玩家以为没了 */
function sealedNote(list: readonly Handover[]): string | null {
  const sealed = list.filter((each) => !each.opened)
  return sealed.length > 0
    ? `没拆的盒子已放进背包：${sealed.map((each) => grantedText(each.result.granted)).join("、")}`
    : null
}

/**
 * 商店小摊位：嵌在浮桌实体板里（DeskStage）。顶栏左边是徽标，右边是钱包胶囊和关闭。
 * 左台是带遮阳篷的货架摊（固定商品和碎片盲盒分开摆，价签上写价格和这一轮还能买几次），
 * 右台是收银托盘：买下的东西递到这里。盲盒合着递过来，要自己点开；卡包能直接拖到桌上撕。
 * 全部限购，买到的都是绑定的，不做解锁检查。
 */
export function ShopStall({
  userId,
  coins,
  notify,
}: {
  userId: string | null
  coins: number
  notify: Notify
}) {
  if (!userId) {
    return (
      <DeskStage tag="商店" en="SHOP" subtitle={STALL_NOTE}>
        <div className="ds-card">
          <HudEmpty icon="lock" title="登录后才能买东西">
            用 osu! 或游客身份登录后，货架上的补给和碎片盲盒都能买。
          </HudEmpty>
        </div>
      </DeskStage>
    )
  }
  return <Stall userId={userId} coins={coins} notify={notify} />
}

function Stall({
  userId,
  coins,
  notify,
}: {
  userId: string
  coins: number
  notify: Notify
}) {
  const { shop, buyingId, buy, reload, refetch, nextReset } = useShop({
    userId,
    notify,
    onCoins: () => emitDeskData("user"),
    onPacks: () => emitDeskData("packs"),
    loadError: "货架取不回来，请稍后再试",
    buyError: "出了点问题，请稍后再试",
  })
  const [counter, setCounterState] = useState<Handover[]>([])
  /** 柜台的最新一份：购买回包是异步的，挪走旧的那几笔要当场算清楚 */
  const counterRef = useRef<Handover[]>([])
  const setCounter = (update: (list: Handover[]) => Handover[]) => {
    counterRef.current = update(counterRef.current)
    setCounterState(counterRef.current)
  }
  /** 柜台摆满后挪走了几笔（收拾柜台时清零） */
  const [moved, setMoved] = useState(0)
  const seq = useRef(0)

  // 没拆的盲盒东西早就进背包了：关摊位时说一声开出了什么
  useEffect(
    () => () => {
      const note = sealedNote(counterRef.current)
      if (note) notify(note)
    },
    [notify]
  )

  const onBuy = async (item: ShopItemView, count: number, from: DOMRect) => {
    const result = await buy(item, count)
    if (!result) return
    playSfx("coin")
    const gamble = item.reward.kind === "gamble"
    if (!gamble) notify(`买到了：${grantedText(result.granted)}`, "success")
    if (!gamble) flyRewards(from, linesOf({ ...result.granted, packs: [] }))
    const packs: Record<string, number> = {}
    for (const pack of result.granted.packs)
      packs[pack.pool] = (packs[pack.pool] ?? 0) + pack.count
    seq.current += 1
    const next = [
      { key: seq.current, item, result, opened: !gamble, packs },
      ...counterRef.current,
    ]
    const dropped = next.slice(COUNTER_MAX)
    setCounter(() => next.slice(0, COUNTER_MAX))
    if (dropped.length > 0) {
      setMoved((count) => count + dropped.length)
      const note = sealedNote(dropped)
      if (note) notify(note)
    }
  }

  const open = (key: number, from: DOMRect) => {
    const entry = counterRef.current.find((each) => each.key === key)
    if (!entry || entry.opened) return
    playSfx("shine")
    notify(`开出：${grantedText(entry.result.granted)}`, "success")
    flyRewards(from, linesOf({ ...entry.result.granted, packs: [] }))
    setCounter((list) =>
      list.map((each) => (each.key === key ? { ...each, opened: true } : each))
    )
  }

  const takePack = (key: number, pool: string) =>
    setCounter((list) =>
      list.map((each) =>
        each.key === key
          ? {
              ...each,
              packs: {
                ...each.packs,
                [pool]: Math.max(0, (each.packs[pool] ?? 0) - 1),
              },
            }
          : each
      )
    )

  const items = shop.status === "ready" ? shop.items : []
  const shelves = SHELVES.map((shelf) => ({
    ...shelf,
    items: items.filter((item) => item.section === shelf.id),
  })).filter((shelf) => shelf.items.length > 0)

  const tidy = () => {
    setCounter((list) => list.filter((each) => !each.opened))
    setMoved(0)
  }

  return (
    <DeskStage
      tag="商店"
      en="SHOP"
      subtitle={STALL_NOTE}
      actions={
        shop.status === "ready" ? (
          <Wallet items={shop.items} wallet={shop.wallet} coins={coins} />
        ) : null
      }
    >
      {nextReset !== null && (
        <RefetchWhenDue dueAt={nextReset} refetch={refetch} />
      )}
      {/* 两张台面中间的缝能拖动整块板 */}
      <div className="ss" data-window-grip>
        <section className="ss-stall" aria-label="货架">
          <div className="ss-awning" aria-hidden />
          <div className="ss-shelves">
            {shop.status === "loading" && (
              <HudEmpty icon="shop" title="正在摆货架……" />
            )}
            {shop.status === "error" && (
              <HudEmpty icon="warn" title="货架取不回来">
                {shop.message}
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={reload}
                >
                  重试
                </button>
              </HudEmpty>
            )}
            {shop.status === "ready" && shelves.length === 0 && (
              <HudEmpty icon="shop" title="货架上现在没有东西" />
            )}
            {shop.status === "ready" &&
              shelves.map((shelf) => (
                <section className="ss-shelf" key={shelf.id}>
                  <HudSection
                    icon={SHELF_ICON[shelf.id] ?? "shop"}
                    title={shelf.title}
                    aside={<ResetNote item={shelf.items[0]} />}
                  />
                  <div className="ss-shelf__row">
                    {shelf.items.map((item) => (
                      <Goods
                        key={item.id}
                        item={item}
                        coins={coins}
                        wallet={shop.wallet}
                        buyingId={buyingId}
                        onBuy={onBuy}
                      />
                    ))}
                  </div>
                </section>
              ))}
          </div>
        </section>

        <aside className="ss-counter" aria-label="柜台">
          <header className="ss-counter__head">
            <span className="ss-counter__icon" aria-hidden>
              <HudIcon name="shop" />
            </span>
            <h3>柜台</h3>
            <span className="ss-counter__sub">买下的东西会递到这里</span>
            {(counter.some((each) => each.opened) || moved > 0) && (
              <button
                type="button"
                className="ss-counter__clear"
                onClick={tidy}
              >
                收拾柜台
              </button>
            )}
          </header>
          <div className="ss-counter__well">
            {counter.length === 0 ? (
              <HudEmpty icon="box" title="柜台上还空着">
                碎片盲盒合着递过来，要自己点开；卡包能直接拖到桌上撕。
              </HudEmpty>
            ) : (
              <ul className="ss-counter__list">
                {counter.map((entry) => (
                  <Handed
                    key={entry.key}
                    entry={entry}
                    onOpen={open}
                    onTakePack={takePack}
                  />
                ))}
              </ul>
            )}
          </div>
          {moved > 0 && (
            <p className="ss-counter__moved" role="status">
              <HudIcon name="backpack" />
              较早的 {moved} 件已直接存入背包
            </p>
          )}
        </aside>
      </div>
    </DeskStage>
  )
}

/** 顶栏右边的钱包胶囊：手上的金币和买东西要用的碎片 */
function Wallet({
  items,
  wallet,
  coins,
}: {
  items: readonly ShopItemView[]
  wallet: ItemWallet
  coins: number
}) {
  const priced = new Set(
    items.flatMap((item) => item.cost.items ?? []).map((stack) => stack.itemId)
  )
  const held = SHARD_ITEMS.filter(
    (def) => (wallet[def.id] ?? 0) > 0 || priced.has(def.id)
  )
  return (
    <div className="ss-wallet" role="group" aria-label="手上的钱">
      <span className="ss-wallet__coin" aria-label={`金币 ${num(coins)}`}>
        <HudIcon name="coin" />
        <b>{num(coins)}</b>
        <small>金币</small>
      </span>
      {held.map((def) => (
        <span
          className="ss-wallet__shard"
          key={def.id}
          title={def.name}
          aria-label={`${def.name} ${num(wallet[def.id] ?? 0)}`}
        >
          <i
            style={{ "--c": RARITY_COLOR[def.rarity] } as CSSProperties}
            aria-hidden
          />
          <small>{RARITY_SHORT[def.rarity]}</small>
          <b>{num(wallet[def.id] ?? 0)}</b>
        </span>
      ))}
    </div>
  )
}

/** 货架标题右边：什么时候补货、还有多久 */
function ResetNote({ item }: { item: ShopItemView }) {
  const now = useNow(1000)
  const left = item.nextResetAt - now
  return (
    <span>
      {RESET_RULE[item.period]} ·{" "}
      {left >= 1000 ? `还有 ${formatLeft(left)}` : "正在补货"}
    </span>
  )
}

/** 货架上的一件商品：左边货品，中间说明和会开出什么，右边价签和购买 */
function Goods({
  item,
  coins,
  wallet,
  buyingId,
  onBuy,
}: {
  item: ShopItemView
  coins: number
  wallet: ItemWallet
  buyingId: string | null
  onBuy: (item: ShopItemView, count: number, from: DOMRect) => void
}) {
  const [picked, setPicked] = useState(1)
  // 买完或补货之后 remaining 会变：每次渲染把数量夹回买得到的范围
  const max = Math.min(MAX_PER_BUY, item.remaining)
  const count = Math.max(1, Math.min(picked, max))
  const soldOut = item.remaining <= 0
  const gamble = item.reward.kind === "gamble"

  const coinCost = (item.cost.coins ?? 0) * count
  const itemCosts = (item.cost.items ?? []).map((stack) => ({
    ...stack,
    count: stack.count * count,
  }))
  const lacking = itemCosts.find(
    (stack) => (wallet[stack.itemId] ?? 0) < stack.count
  )
  // 买不了的原因：只说第一条，一行写完还差多少、去哪拿
  const blocked = soldOut
    ? `${PERIOD_WORD[item.period]}的买完了，${RESET_RULE[item.period].replace(" 重置", "")}补货`
    : coins < coinCost
      ? `金币还差 ${num(coinCost - coins)}`
      : lacking
        ? `还差 ${num(lacking.count - (wallet[lacking.itemId] ?? 0))} ${itemName(lacking.itemId)} · 分解卡牌可得`
        : null

  return (
    <article
      className={`ss-goods ${soldOut ? "is-sold-out" : ""}`}
      data-kind={gamble ? "gamble" : "fixed"}
    >
      <GoodsArt reward={item.reward} />
      <div className="ss-goods__body">
        <h4>{item.name}</h4>
        <p className="ss-goods__summary">{item.summary}</p>
        {item.reward.kind === "gamble" ? (
          <Odds pool={item.reward.pool} />
        ) : (
          <ul className="ss-gets" aria-label="买到">
            {item.reward.items?.map((stack) => (
              <Stack
                key={stack.itemId}
                itemId={stack.itemId}
                count={stack.count}
              />
            ))}
            {item.reward.packs?.map((pack) => (
              <li key={pack.pool}>
                <HudIcon name="packs" />
                {packName(pack.pool)}
                <b>×{num(pack.count)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ss-goods__side">
        <div className="ss-tag">
          <span className="ss-tag__price">
            {coinCost > 0 && (
              <span>
                <HudIcon name="coin" />
                {num(coinCost)}
              </span>
            )}
            {itemCosts.map((stack) => (
              <span key={stack.itemId}>
                <i
                  className="ss-dot"
                  style={
                    {
                      "--c": shardColor(stack.itemId) ?? "var(--hud-dim)",
                    } as CSSProperties
                  }
                  aria-hidden
                />
                {itemName(stack.itemId)} ×{num(stack.count)}
              </span>
            ))}
          </span>
          <span className="ss-tag__limit">
            <small>{PERIOD_WORD[item.period]}还能买</small>
            <span>
              <b>{num(Math.max(0, item.remaining))}</b> / {num(item.limit)}
            </span>
          </span>
        </div>
        {!soldOut && (
          <div className="ss-buy">
            {max > 1 && (
              <div className="ss-qty" role="group" aria-label="购买数量">
                <button
                  type="button"
                  aria-label="少买一个"
                  disabled={count <= 1}
                  onClick={() => setPicked(count - 1)}
                >
                  <HudIcon name="minus" />
                </button>
                <b aria-live="polite">{count}</b>
                <button
                  type="button"
                  aria-label="多买一个"
                  disabled={count >= max}
                  onClick={() => setPicked(count + 1)}
                >
                  <HudIcon name="plus" />
                </button>
              </div>
            )}
            <button
              type="button"
              className="hud-btn hud-btn--primary"
              disabled={buyingId !== null || blocked !== null}
              onClick={(event) =>
                onBuy(item, count, event.currentTarget.getBoundingClientRect())
              }
            >
              {buyingId === item.id
                ? "付钱中…"
                : count > 1
                  ? `买 ${count} 个`
                  : "买下"}
            </button>
          </div>
        )}
        {blocked && <HudReason>{blocked}</HudReason>}
      </div>
    </article>
  )
}

/** 货品的样子：盲盒是一个合着的盒子，有卡包的画卡包，碎片画一颗宝石 */
function GoodsArt({ reward }: { reward: ShopReward }) {
  if (reward.kind === "gamble") {
    return (
      <div className="ss-art ss-art--box" aria-hidden>
        <HudIcon name="box" />
      </div>
    )
  }
  const pack = reward.packs?.find((each) => isPool(each.pool))
  if (pack && isPool(pack.pool)) {
    return (
      <div className="ss-art" aria-hidden>
        <div className="ss-art__pack">
          <PackArt pool={pack.pool} />
        </div>
      </div>
    )
  }
  const shard = reward.items?.[0]
  return (
    <div
      className="ss-art"
      style={
        {
          "--c": (shard && shardColor(shard.itemId)) ?? "var(--hud-pink)",
        } as CSSProperties
      }
      aria-hidden
    >
      <HudIcon name="gem" />
    </div>
  )
}

function Stack({ itemId, count }: { itemId: string; count: number }) {
  return (
    <li>
      <i
        className="ss-dot"
        style={
          { "--c": shardColor(itemId) ?? "var(--hud-dim)" } as CSSProperties
        }
        aria-hidden
      />
      {itemName(itemId)}
      <b>×{num(count)}</b>
    </li>
  )
}

/** 盲盒会开出什么：每一项一颗小胶囊，带概率 */
function Odds({
  pool,
}: {
  pool: Extract<ShopReward, { kind: "gamble" }>["pool"]
}) {
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0)
  return (
    <ul className="ss-odds" aria-label="随机开出其中一项">
      {pool.map((entry, index) => {
        const first = entry.items[0]
        return (
          <li
            key={index}
            title={entry.items
              .map((stack) => `${itemName(stack.itemId)} ×${stack.count}`)
              .join(" + ")}
          >
            <i
              className="ss-dot"
              style={
                {
                  "--c":
                    (first && shardColor(first.itemId)) ?? "var(--hud-dim)",
                } as CSSProperties
              }
              aria-hidden
            />
            {entry.items
              .map((stack) => `${shortName(stack.itemId)} ×${stack.count}`)
              .join(" + ")}
            <b>{total > 0 ? percent((entry.weight / total) * 100) : "—"}</b>
          </li>
        )
      })}
    </ul>
  )
}

/** 柜台上的一笔：合着的盲盒（点开）、开出 / 买到的东西、能拖走的卡包 */
function Handed({
  entry,
  onOpen,
  onTakePack,
}: {
  entry: Handover
  onOpen: (key: number, from: DOMRect) => void
  onTakePack: (key: number, pool: string) => void
}) {
  const [shaking, setShaking] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const { item, result } = entry

  if (!entry.opened) {
    return (
      <li className="ss-handed">
        <button
          type="button"
          className={`ss-sealed ${shaking ? "is-shaking" : ""}`}
          disabled={shaking}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            playSfx("charge")
            setShaking(true)
            timer.current = window.setTimeout(
              () => onOpen(entry.key, rect),
              650
            )
          }}
        >
          <span className="ss-sealed__box" aria-hidden>
            <HudIcon name="box" />
          </span>
          <span className="ss-sealed__text">
            <b>{item.name}</b>
            <span>{shaking ? "拆开中…" : "点一下拆开"}</span>
          </span>
        </button>
      </li>
    )
  }

  const packs = Object.entries(entry.packs).filter(
    ([pool, left]) => left > 0 && isPool(pool)
  )
  return (
    <li className="ss-handed is-open" data-kind={item.reward.kind}>
      <div className="ss-handed__head">
        <b>{item.name}</b>
        <span>{item.reward.kind === "gamble" ? "开出" : "买到"}</span>
      </div>
      <ul className="ss-gets">
        {result.granted.items.map((stack) => (
          <Stack key={stack.itemId} itemId={stack.itemId} count={stack.count} />
        ))}
      </ul>
      {packs.length > 0 && (
        <div className="ss-handed__packs">
          {packs.map(([pool, left]) => (
            <div
              key={pool}
              className="ss-pack"
              data-drag-face
              data-draggable
              title="拖到桌上撕"
              onPointerDown={(event) =>
                startCardPointerDrag(
                  event,
                  { pack: { pool: pool as PackPool } },
                  { onDrop: () => onTakePack(entry.key, pool) }
                )
              }
            >
              <PackArt pool={pool as PackPool} />
              <b>×{left}</b>
            </div>
          ))}
          <span className="ss-handed__note">拖到桌上撕，不拿就留在背包里</span>
        </div>
      )}
      {result.granted.items.length > 0 && (
        <span className="ss-handed__note">
          <HudIcon name="backpack" />
          碎片已放进背包
        </span>
      )}
    </li>
  )
}
