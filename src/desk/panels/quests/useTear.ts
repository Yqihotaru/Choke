import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"

/** 达到此距离后松手即可揭下告示。 */
const TEAR_AT = 56
/** 挪动不到这么多算点了一下：点一下也撕 */
const CLICK_SLOP = 6

/**
 * 轻点或按键直接领取。拖动只预览，松手时仍过线才领取。
 */
export function useTear(enabled: boolean, onTear: () => void) {
  const [pull, setPull] = useState(0)
  const start = useRef<{ x: number; y: number; dragged: boolean } | null>(null)

  const end = () => {
    start.current = null
    setPull(0)
  }

  return {
    pull,
    ready: pull >= TEAR_AT,
    handlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || !event.isPrimary || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, y: event.clientY, dragged: false }
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const from = start.current
        if (!from || !event.isPrimary) return
        const dx = event.clientX - from.x
        const dy = event.clientY - from.y
        if (Math.hypot(dx, dy) >= CLICK_SLOP) from.dragged = true
        setPull(Math.min(TEAR_AT + 8, Math.max(0, dy)))
      },
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
        const from = start.current
        if (!event.isPrimary) return
        end()
        if (!from || !enabled) return
        const dx = event.clientX - from.x
        const dy = event.clientY - from.y
        const tap = !from.dragged && Math.hypot(dx, dy) < CLICK_SLOP
        if (tap || dy >= TEAR_AT) onTear()
      },
      onPointerCancel: end,
      onLostPointerCapture: end,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (
          !enabled ||
          event.repeat ||
          (event.key !== "Enter" && event.key !== " ")
        )
          return
        event.preventDefault()
        onTear()
      },
    },
  }
}

/** 拽住时纸被拉长一点、跟着往下走一点 */
export function pullStyle(pull: number) {
  return pull > 0
    ? {
        translate: `0 ${pull}px`,
        rotate: `${pull / 28}deg`,
      }
    : undefined
}
