import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react"

import { playDropSfx, playLiftSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { CARD_POINTER_DROP_EVENT, startCardPointerDrag, type CardPointerDrop } from "@/desk/lib/drag"
import type { CardFaceData } from "@/card/types"

import { placeCard, removeCard, type CardSlots } from "./cardSlots"

import "./pick-board.css"

export interface PickCardInfo {
  id: number
  face: CardFaceData
  /** 卡下面的小字（BP / HP 贡献 / 属性），卡池和槽位都显示 */
  meta?: ReactNode
  /** 不能带的原因（权限不够 / 在售 / 出征中）；有原因就不能拿起来 */
  blocked?: string
}

/**
 * 槽位里的卡挪动时补间：记下每张槽里的卡（data-pick-id）上一帧的位置，换了地方就从旧位置滑过去。
 * 刚从手里放下的那张（landing）从松手的位置飞进槽里。系统开了「减少动态效果」时不动。
 * 卡池里的卡拿走后留在原位压暗，从不挪动，所以只量槽里的；第一次量只记位置，不播入场。
 */
function usePickFlip(
  root: RefObject<HTMLElement | null>,
  deps: readonly unknown[],
  landingRef: RefObject<{ id: number; rect: CardPointerDrop["rect"] } | null>,
) {
  const last = useRef<Map<string, DOMRect> | null>(null)
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    const els = host.querySelectorAll<HTMLElement>('[data-pick-zone="slot"][data-pick-id]')
    const prev = last.current
    const land = landingRef.current
    landingRef.current = null
    // 槽一直是空的：不碰布局（量位置会强制同步排版）
    if (els.length === 0 && (prev === null || prev.size === 0)) {
      last.current = new Map()
      return
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const next = new Map<string, DOMRect>()
    for (const el of els) {
      const key = el.dataset.pickId!
      const rect = el.getBoundingClientRect()
      next.set(key, rect)
      if (still || !prev) continue
      const fromLanding = land && Number(el.dataset.pickId) === land.id ? land.rect : null
      const before = fromLanding ?? prev.get(key)
      if (!before) {
        el.animate([{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], {
          duration: 200,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        })
        continue
      }
      const dx = before.left - rect.left
      const dy = before.top - rect.top
      const sx = before.width / Math.max(rect.width, 1)
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) continue
      el.animate(
        [
          { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx})` },
          { transformOrigin: "0 0", transform: "none" },
        ],
        { duration: fromLanding ? 260 : 300, easing: fromLanding ? "cubic-bezier(0.2, 0.9, 0.3, 1.15)" : "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      )
    }
    last.current = next
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在调用方给的依赖变化时量
  }, deps)
}

/** 别的窗口拖来的卡（卡册 → 配队）：放进去了返回 true，算接住不飞回 */
export type PickOffer = (userCardId: number, slot: number) => boolean

/**
 * 接住拖过来的卡。落点写 data-card-drop="pick" data-pick-slot={第几格 | -1 = 卡池}，
 * 拖拽层会把松手事件派到它上面，这里读出格子号交给 onDrop。
 * 传了 onOffer 时，没有 pick、但带 userCardId 的卡（落点写了 data-card-drop-any）交给它。
 */
function usePickDrop(
  root: RefObject<HTMLElement | null>,
  onDrop: (id: number, from: number, to: number, rect: CardPointerDrop["rect"]) => boolean,
  onOffer?: PickOffer,
) {
  const handler = useRef(onDrop)
  const offer = useRef(onOffer)
  useEffect(() => {
    handler.current = onDrop
    offer.current = onOffer
  })
  useEffect(() => {
    const host = root.current
    if (!host) return
    const listener = (event: Event) => {
      const zone = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-pick-slot]") : null
      const { payload, rect } = (event as CustomEvent<CardPointerDrop>).detail
      if (!zone) return
      const slot = Number(zone.dataset.pickSlot)
      if (!payload.pick) {
        const userCardId = payload.card?.userCardId
        if (userCardId != null && offer.current?.(userCardId, slot)) event.preventDefault()
        return
      }
      if (handler.current(payload.pick.id, payload.pick.from, slot, rect)) event.preventDefault()
    }
    host.addEventListener(CARD_POINTER_DROP_EVENT, listener)
    return () => host.removeEventListener(CARD_POINTER_DROP_EVENT, listener)
  }, [root])
}

/**
 * 桌面编队拖放：卡池 ↔ 槽位、槽位之间换位；移走卡只清空原格。
 */
export function usePickLineup(
  root: RefObject<HTMLElement | null>,
  picked: CardSlots,
  setPicked: Dispatch<SetStateAction<CardSlots>>,
  disabled = false,
  /** 别的窗口拖来的卡怎么放（卡册 → 配队）；不传就不接，远征准备页照旧 */
  onOffer?: PickOffer,
) {
  const landing = useRef<{ id: number; rect: CardPointerDrop["rect"] } | null>(null)
  usePickFlip(root, [picked], landing)
  usePickDrop(root, (id, from, to, rect) => {
    if (disabled) return false
    if (to === -1) {
      if (from === -1) return false
      setPicked((current) => removeCard(current, id))
      playDropSfx("tick")
      return true
    }
    if (to < 0 || to >= picked.length || picked[to] === id) return false
    landing.current = { id, rect }
    setPicked((current) => placeCard(current, id, to))
    playDropSfx("deal")
    return true
  }, onOffer)
}

/** 一张能拿起来的卡：点一下 onClick，按住拖走交给拖拽层 */
export function PickCard({
  card,
  zone,
  from,
  order,
  dim,
  label,
  onClick,
}: {
  card: PickCardInfo
  zone: "pool" | "slot"
  /** 拿起来时报给落点的来源格子；卡池里的卡是 -1 */
  from: number
  /** 在已选里排第几（从 1 开始），0 = 没选 */
  order?: number
  /** 选满了、这张又没选：压暗，点了也没用 */
  dim?: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="xp-pickcard"
      data-pick-id={card.id}
      data-pick-zone={zone}
      data-on={order ? "" : undefined}
      data-blocked={card.blocked && !order ? "" : undefined}
      data-dim={dim || undefined}
      aria-pressed={zone === "pool" ? Boolean(order) : undefined}
      aria-label={label}
      title={card.blocked}
      data-sfx="none"
      onPointerDown={(event) => {
        if (card.blocked && !order) return
        startCardPointerDrag(event, { pick: { id: card.id, from } }, { onStart: () => playLiftSfx("pick") })
      }}
      onClick={onClick}
    >
      <PickFace face={card.face} />
      {card.blocked && !order && <i className="xp-pickcard__tag">{card.blocked}</i>}
      {card.meta && <span className="xp-pickcard__meta bk-num">{card.meta}</span>}
    </button>
  )
}

/** 卡面单独 memo：选卡、换点数分配时 PickCard 会重渲，卡面数据没变就不重画几十张卡 */
const PickFace = memo(function PickFace({ face }: { face: CardFaceData }) {
  return <GameCardFace card={face} />
})

/** 带的卡每排放几格：5 格以内一排，更多就平均分两排（8 格 4+4、10 格 5+5），最多 6 列 */
export function pickCols(slots: number): number {
  return slots <= 5 ? slots : Math.min(6, Math.ceil(slots / 2))
}

/** 一排槽位：空槽是虚线框和格号，拖着卡悬停时亮起来 */
export function PickSlots({
  slots,
  cards,
  byId,
  marks,
  onTap,
  className,
  style,
  acceptCards,
}: {
  slots: number
  cards: readonly (number | null)[]
  byId: ReadonlyMap<number, PickCardInfo>
  /** 槽位下面的小字（「上场」、HP 贡献），按格子号 */
  marks?: (index: number) => ReactNode
  onTap: (id: number) => void
  className?: string
  style?: CSSProperties
  /** 卡格也接别的窗口拖来的卡（写 data-card-drop-any），要配合 usePickLineup 的 onOffer；默认不接 */
  acceptCards?: boolean
}) {
  return (
    <div className={`xp-pickslots ${className ?? ""}`} style={{ "--n": slots, ...style } as CSSProperties} data-no-light>
      {Array.from({ length: slots }, (_, index) => {
        const id = cards[index]
        const card = id == null ? undefined : byId.get(id)
        return (
          <div
            key={index}
            className="xp-pickslot"
            data-card-drop="pick"
            data-card-drop-any={acceptCards ? "" : undefined}
            data-pick-slot={index}
          >
            {card ? (
              <PickCard
                card={card}
                zone="slot"
                from={index}
                order={index + 1}
                label={`第 ${index + 1} 格：${card.face.name}。点一下拿下，拖到别的格子换位置`}
                onClick={() => onTap(card.id)}
              />
            ) : (
              <span className="xp-pickslot__empty bk-num" aria-label={`第 ${index + 1} 格，空`}>
                {index + 1}
              </span>
            )}
            {marks?.(index)}
          </div>
        )
      })}
    </div>
  )
}
