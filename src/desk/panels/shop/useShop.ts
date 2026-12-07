import { useCallback, useEffect, useRef, useState } from "react"

import {
  ApiError,
  buyShopItem,
  fetchMe,
  fetchShop,
  type ItemWallet,
  type ShopBuyResult,
  type ShopItemView,
  type ShopSection,
} from "@/desk/session/api"
import type { Notify } from "@/flat/context"
import { packName, stackText } from "@/desk/ui/Rewards"

/** 货架的顺序和标题。接口里没有商品的那一段整段不显示 */
export const SHELVES: readonly { id: ShopSection; title: string }[] = [
  { id: "supply", title: "日常补给" },
  { id: "gamble", title: "碎片博弈" },
  { id: "pity", title: "碎片保底" },
]

export type Period = ShopItemView["period"]

/** 限购什么时候重置（北京时间，服务端定的） */
export const RESET_RULE: Record<Period, string> = {
  daily: "每天 4:00 重置",
  weekly: "每周一 4:00 重置",
  monthly: "每月 1 日 4:00 重置",
}
/** 限购前面的那个词：今日 1/2、本周 2/10 */
export const PERIOD_WORD: Record<Period, string> = { daily: "今日", weekly: "本周", monthly: "本月" }

/** 购买接口一次最多收 10 件 */
export const MAX_PER_BUY = 10

/** 服务端回这几种错，说明页面上的货架、限购、金币或碎片已经和它对不上了 */
const STALE_CODES: readonly string[] = [
  "shop_limit_reached",
  "not_enough_coins",
  "not_enough_items",
  "unknown_shop_item",
]

const num = (value: number) => value.toLocaleString("en-US")

export type ShopState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: ShopItemView[]; wallet: ItemWallet }

export const LOADING: ShopState = { status: "loading" }

/** 「L 碎片 ×2、普通卡包 ×1」：这次买到了什么 */
export function grantedText(granted: ShopBuyResult["granted"]): string {
  return [
    ...(granted.items.length > 0 ? [stackText(granted.items)] : []),
    ...granted.packs.map((pack) => `${packName(pack.pool)} ×${num(pack.count)}`),
  ].join("、")
}

export interface ShopEnv {
  userId: string
  notify: Notify
  /** 金币变了（买成了，或者服务端说钱不够）：顶栏的数字对一次 */
  onCoins: () => void
  /** 买到了卡包 */
  onPacks: () => void
  /** 买成时要不要用提示条说买到了什么；桌面的开箱要等玩家自己打开再说 */
  announce?: (item: ShopItemView) => boolean
}

export interface Shop {
  shop: ShopState
  /** 正在买的商品 id；同一时间只放一笔购买出去 */
  buyingId: string | null
  /** 买成返回回包，没买成返回 null（原因已经用提示条说过了） */
  buy: (item: ShopItemView, count: number) => Promise<ShopBuyResult | null>
  /** 整个重来：先显示"正在读取"（取货架失败后的重试） */
  reload: () => void
  /** 悄悄重取：手上的货架先留着（到点重置时） */
  refetch: () => void
  /** 最早到点重置的那一件的时间；到了点要重新取 */
  nextReset: number | null
}

/**
 * 商店的货架和购买：扁平界面的商店页和桌上的小摊位共用。全部限购，买到的都是绑定的，不做解锁检查。
 * 货架和物品钱包一起取；买成后直接用回包里的限购和钱包，不重新取。
 */
export function useShop({ userId, notify, onCoins, onPacks, announce }: ShopEnv): Shop {
  const [shop, setShop] = useState<ShopState>(LOADING)
  const [buyingId, setBuyingId] = useState<string | null>(null)
  /** 页面还在不在：购买的回包可能在人离开之后才到 */
  const alive = useRef(false)
  /** buyingId 要到下一次渲染才看得到新值；拦连点用当场生效的 ref */
  const purchasing = useRef(false)
  /** 还没回来的那次读取 */
  const inFlight = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    // 上一次还没回来就作废：晚到的旧数据不能盖住新的
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    Promise.all([fetchShop(userId, controller.signal), fetchMe(controller.signal)])
      .then(([{ items }, me]) => {
        if (controller.signal.aborted) return
        setShop({ status: "ready", items, wallet: me.items ?? {} })
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        const message = reason instanceof Error ? reason.message : "货架取不回来，请稍后再试"
        // 手上已经有货架时（到点重取、对账重取）取不回来就先留着旧的，不把整页换成报错
        setShop((current) => (current.status === "ready" ? current : { status: "error", message }))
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

  const reload = useCallback(() => {
    setShop(LOADING)
    load()
  }, [load])

  const buy = (item: ShopItemView, count: number): Promise<ShopBuyResult | null> => {
    if (purchasing.current) return Promise.resolve(null)
    purchasing.current = true
    setBuyingId(item.id)
    return buyShopItem(userId, item.id, count)
      .then((result) => {
        const { used, remaining, items: wallet, granted } = result
        // 钱已经花了：就算人离开了，提示和顶栏的数字也要跟上
        if (announce?.(item) ?? true) notify(`买到了：${grantedText(granted)}`, "success")
        onCoins()
        if (granted.packs.length > 0) onPacks()
        if (alive.current) {
          // 回包里就是最新的限购和钱包，直接换上，不重新取货架
          setShop((current) =>
            current.status === "ready"
              ? {
                  ...current,
                  items: current.items.map((each) => (each.id === item.id ? { ...each, used, remaining } : each)),
                  wallet,
                }
              : current,
          )
          // 这时要是还有一次读取没回来，它多半是在这笔购买入账之前算的：作废，重新取
          if (inFlight.current) load()
        }
        return result
      })
      .catch((reason: unknown) => {
        notify(reason instanceof Error ? reason.message : "出了点问题，请稍后再试", "error")
        const code = reason instanceof ApiError ? reason.code : undefined
        // 服务端说钱不够，而页面还让点：手里的数字过期了，对一次
        if (code === "not_enough_coins") onCoins()
        if (alive.current && code && STALE_CODES.includes(code)) load()
        return null
      })
      .finally(() => {
        purchasing.current = false
        if (alive.current) setBuyingId(null)
      })
  }

  const items = shop.status === "ready" ? shop.items : []
  const nextReset = items.length > 0 ? Math.min(...items.map((item) => item.nextResetAt)) : null

  return { shop, buyingId, buy, reload, refetch: load, nextReset }
}
