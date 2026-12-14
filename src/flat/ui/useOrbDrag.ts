import { useRef, useState, type PointerEvent, type MouseEvent } from "react"

type Point = { x: number; y: number }

/** 轻点统一由 click 激活。触摸松手时提前卸载球，会让合成点击落在底下的卡片上。 */
export function useOrbDrag(
  origin: Point,
  move: (point: Point, end: boolean) => void,
  activate: () => void
) {
  const gesture = useRef<{
    id: number
    x: number
    y: number
    origin: Point
  } | null>(null)
  const moved = useRef(false)
  const [dragging, setDragging] = useState(false)
  function track(e: PointerEvent, end = false) {
    const start = gesture.current
    if (!start || start.id !== e.pointerId) return
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y
    if (!moved.current && Math.hypot(dx, dy) > 5) moved.current = true
    if (moved.current) {
      setDragging(!end)
      move({ x: start.origin.x + dx, y: start.origin.y + dy }, end)
    }
    if (end) gesture.current = null
  }
  function cancel(e: PointerEvent) {
    if (gesture.current?.id !== e.pointerId) return
    gesture.current = null
    setDragging(false)
  }
  return {
    dragging,
    handlers: {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0) return
        moved.current = false
        gesture.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          origin,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove: (e: PointerEvent) => track(e),
      onPointerUp: (e: PointerEvent) => track(e, true),
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClick(e: MouseEvent) {
        if (e.detail && moved.current) return
        activate()
      },
    },
  }
}
