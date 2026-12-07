import type { PointerEvent } from "react"
import type { CardFaceData } from "@/card/types"

import type { CardData, PackPool } from "@/desk/lib/types"

/** 事件名统一定义在 events.ts，这里转出以保持既有 import 不变。 */
export {
  CARD_POINTER_DROP_EVENT,
  CARD_POINTER_START_EVENT,
  DESK_DATA_CHANGED_EVENT,
  DESK_HOVER_EVENT,
  DECK_ASSIGN_EVENT,
  GACHA_OPEN_EVENT,
  type DeskDataScope,
  type DeskHoverDetail,
  type DeskHoverTarget,
} from "@/desk/session/events"

import { CARD_POINTER_START_EVENT } from "@/desk/session/events"

export interface GachaOpenDetail {
  /** 开包结果只属于发起请求时的账号；桌面必须拒绝其他账号的迟到事件 */
  userId: string
  pool: PackPool
  rect?: { left: number; top: number; width: number; height: number }
  /** 撕开卡包时才调用，由桌面发起请求；面板不提前请求，所以关掉开包层不会丢卡 */
  open: () => Promise<{
    packs?: Record<string, number>
    faces: Array<CardFaceData & { userCardId: number }>
  }>
}

export function toDeskCard(card: CardFaceData, userCardId?: number): CardData {
  return {
    cardId: card.id,
    userCardId,
    face: card,
    name: card.name,
    mapper: card.name,
    rarity: card.rarity,
    art: card.art,
    banner: card.banner,
    foil: card.foil,
    isHero: card.id.startsWith("hero-"),
  }
}

export interface CardDragPayload {
  userCardId?: number
  fromSlot?: number
  /** 带着卡面：能放到桌上（卡册、开包、抽卡） */
  card?: CardData
  /** 拿着背包里的一种卡包：放到桌上时桌面从背包取一个摆在落点 */
  pack?: { pool: PackPool }
  /**
   * 远征挑卡：只认同一个拖拽层里写了 data-card-drop="pick" 的落点，不会落到桌上。
   * from = 从哪一格拿起来的（-1 = 从卡池里拿的）
   */
  pick?: { id: number; from: number }
}

export interface CardPointerStart {
  source: HTMLElement
  pointerId: number
  x: number
  y: number
  payload: CardDragPayload
  onStart?: () => void
  onFinish?: () => void
  onDrop?: () => void
}

export interface CardPointerDrop {
  payload: CardDragPayload
  x: number
  y: number
  /** 松手时手里那张卡（卡面）的位置，接收方可以从这里把卡飞进去 */
  rect: { left: number; top: number; width: number; height: number }
}

/** 按下先记住来源，越过阈值才抬卡；普通点击仍交给原来的详情/选槽处理。 */
export function startCardPointerDrag(
  event: PointerEvent<HTMLElement>,
  payload: CardDragPayload,
  callbacks: Pick<CardPointerStart, "onStart" | "onFinish" | "onDrop"> = {},
) {
  if (event.button !== 0 || !event.isPrimary) return
  // 卡本身是按钮时照样能拖；按到卡里面的别的控件才让给控件
  const control = event.target instanceof Element ? event.target.closest("button, a, input, select, textarea") : null
  if (control && control !== event.currentTarget) return
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.dispatchEvent(new CustomEvent<CardPointerStart>(CARD_POINTER_START_EVENT, {
    bubbles: true,
    detail: {
      source: event.currentTarget,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      payload,
      ...callbacks,
    },
  }))
}
