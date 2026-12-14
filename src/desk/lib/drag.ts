import type { PointerEvent as ReactPointerEvent } from "react"
import type { CardFaceData } from "@/card/types"

import type { CardData, PackPool } from "@/desk/lib/types"

/** 事件名统一定义在 events.ts，这里转出以保持既有 import 不变。 */
export {
  CARD_POINTER_DROP_EVENT,
  CARD_POINTER_START_EVENT,
  DESK_DATA_CHANGED_EVENT,
  DESK_HOVER_EVENT,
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

/** 复用已排好的卡面，连同静态头像的像素一起复制，抬卡时不用再解码图片。 */
export function cloneDragFace(face: HTMLElement, signal: AbortSignal) {
  const clone = face.cloneNode(true) as HTMLElement
  // cloneNode 只复制 canvas 标签，不会带走画布内容。
  const originals = face.querySelectorAll("canvas")
  clone.querySelectorAll("canvas").forEach((canvas, index) => {
    const source = originals[index]
    if (!source?.width || !source.height) return
    const copy = () => canvas.getContext("2d", { willReadFrequently: true })?.drawImage(source, 0, 0)
    if (!source.hasAttribute("data-ready") && source.closest(".cfb2__avatar")) {
      // 图片还在路上时，等原卡首次画好再补到拖影；松手即停止观察。
      const observer = new MutationObserver(() => {
        if (!source.hasAttribute("data-ready")) return
        copy()
        canvas.dataset.ready = ""
        observer.disconnect()
      })
      observer.observe(source, { attributes: true, attributeFilter: ["data-ready"] })
      signal.addEventListener("abort", () => observer.disconnect(), { once: true })
    } else {
      copy()
    }
  })
  Object.assign(clone.style, { width: "100%", height: "100%", margin: "0", opacity: "1" })
  return clone
}

/** 普通移动可能被合并到下一帧。只在等鼠标越过起拖阈值时接收原始位移，抬卡后立即退回普通移动。 */
export function listenForCardMoves(
  onMove: (event: PointerEvent) => void,
  signal: AbortSignal,
) {
  const earlyMove = (event: Event) => {
    if (event instanceof PointerEvent && event.pointerType === "mouse" && (event.buttons & 1))
      onMove(event)
  }
  window.addEventListener("pointermove", onMove, { signal })
  window.addEventListener("pointerrawupdate", earlyMove, { signal, passive: true })
  return () => window.removeEventListener("pointerrawupdate", earlyMove)
}

/** 取消抬卡不等于松手；屏蔽独立于来源和飞回动画，直到这次手势结束。 */
export function suppressCardDragClick(pointerId: number) {
  let timer = 0
  let disposed = false
  const cleanup = () => {
    if (disposed) return
    disposed = true
    window.clearTimeout(timer)
    window.removeEventListener("click", onClick, true)
    window.removeEventListener("pointerup", onUp, true)
    window.removeEventListener("pointermove", onMove, true)
    window.removeEventListener("pointerdown", cleanup, true)
  }
  const released = () => {
    if (disposed || timer) return
    // 真正的 pointerup 后还会发 click；没有 click 也要在本轮事件后清理。
    timer = window.setTimeout(cleanup, 0)
  }
  const onClick = (event: MouseEvent) => {
    if (event.detail === 0) return
    if (event instanceof PointerEvent && event.pointerId !== pointerId) return
    event.preventDefault()
    event.stopImmediatePropagation()
    cleanup()
  }
  const onUp = (event: PointerEvent) => {
    if (event.pointerId === pointerId) released()
  }
  const onMove = (event: PointerEvent) => {
    if (event.pointerId === pointerId && event.buttons === 0) cleanup()
  }
  window.addEventListener("click", onClick, true)
  window.addEventListener("pointerup", onUp, true)
  window.addEventListener("pointermove", onMove, true)
  // blur / pointercancel 后可能收不到松手；新一次按下不再属于旧手势。
  window.addEventListener("pointerdown", cleanup, true)
  return released
}

export interface CardDragPayload {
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
  event: ReactPointerEvent<HTMLElement>,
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
