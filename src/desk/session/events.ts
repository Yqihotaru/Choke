/**
 * 桌面事件总线：所有跨组件的 window 事件名只在这里定义。
 *
 * 领域划分：
 * - drag：卡片指针拖拽
 * - desk：悬停反馈（卡册 / 背包）
 * - data：数据变化（卡包库存、桌面卡）
 * - flow：面板间流程（抽卡 → 桌面开包动画）
 */

import type { CardData } from "@/desk/lib/types"

/** 卡片指针拖拽开始（书页、开包层、桌面共用） */
export const CARD_POINTER_START_EVENT = "choke:card-pointer-start"
/** 卡片指针拖拽落点 */
export const CARD_POINTER_DROP_EVENT = "choke:card-pointer-drop"

/** 桌面上的卡拖到某个目标上时的悬停反馈 */
export const DESK_HOVER_EVENT = "choke:desk-hover"

/** 桌面数据变化：卡包库存 / 新增卡 / 桌面卡 id 列表 */
export const DESK_DATA_CHANGED_EVENT = "choke:desk-data"

/** 抽卡面板开出卡后交给桌面播放开包动画 */
export const GACHA_OPEN_EVENT = "choke:gacha-open"

/** 桌上的卡飞到上架台；接收方面板取消事件的默认动作，表示已接住。 */
export const MARKET_OFFER_EVENT = "choke:market-offer"

/** 桌上的卡拖进配队或出征准备页：实体卡留在桌上，按落点配进队伍。 */
export const EXPEDITION_OFFER_EVENT = "choke:expedition-offer"

export interface ExpeditionOfferDetail {
  userCardId: number
  /** 卡槽序号；-1 = 卡池，补到下一个空槽 */
  slot: number
}

export interface MarketOfferDetail {
  card: CardData
  /** 从桌上来的卡，取消上架时放回桌上；从卡册来的卡就留在卡册 */
  from: "desk" | "book"
}

export function offerMarketCard(zone: HTMLElement, card: CardData): boolean {
  return !zone.dispatchEvent(
    new CustomEvent<MarketOfferDetail>(MARKET_OFFER_EVENT, {
      bubbles: true,
      cancelable: true,
      detail: { card, from: "desk" },
    })
  )
}

export type DeskDataScope = "packs" | "cards" | "items" | "user"

export interface DeskDataDetail<T = unknown> {
  scope: DeskDataScope
  payload?: T
}

export function emitDeskData<T = unknown>(scope: DeskDataScope, payload?: T) {
  window.dispatchEvent(
    new CustomEvent<DeskDataDetail<T>>(DESK_DATA_CHANGED_EVENT, {
      detail: { scope, payload },
    }),
  )
}

/** 订阅某一类数据变化；scope 省略表示订阅全部。返回取消函数。 */
export function onDeskData<T = unknown>(
  scope: DeskDataScope | null,
  handler: (payload: T, scope: DeskDataScope) => void,
): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<DeskDataDetail<T>>).detail
    if (!detail) return
    if (scope === null || detail.scope === scope) {
      handler(detail.payload as T, detail.scope)
    }
  }
  window.addEventListener(DESK_DATA_CHANGED_EVENT, listener)
  return () => window.removeEventListener(DESK_DATA_CHANGED_EVENT, listener)
}

/** 悬停目标：卡册 / 背包 / 市场上架台 */
export type DeskHoverTarget = "album" | "backpack" | "market"

export interface DeskHoverDetail {
  target: DeskHoverTarget
  value: boolean
}

export function emitDeskHover(target: DeskHoverTarget, value: boolean) {
  window.dispatchEvent(
    new CustomEvent<DeskHoverDetail>(DESK_HOVER_EVENT, { detail: { target, value } }),
  )
}

export function onDeskHover(
  target: DeskHoverTarget,
  handler: (value: boolean) => void,
): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<DeskHoverDetail>).detail
    if (detail?.target === target) handler(detail.value)
  }
  window.addEventListener(DESK_HOVER_EVENT, listener)
  return () => window.removeEventListener(DESK_HOVER_EVENT, listener)
}
