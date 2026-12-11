import { useEffect, useRef, useState } from "react"

import { restartAttr, useReducedMotion } from "./motion"

const defaultFormat = (value: number) => value.toLocaleString("en-US")

interface Props {
  value: number
  /** 挂载时从这个数滚到 value（不传则直接显示 value） */
  from?: number
  duration?: number
  format?: (value: number) => string
  className?: string
}

/**
 * 数字滚动：rAF + easeOutCubic，等宽数字滚动时不左右抖。
 * 读屏只读终值（过渡值 aria-hidden）；挂载后数值变大时字色亮一下主题小字色 600ms；
 * 减弱动效时直接显示终值。
 */
export function AnimatedNumber({
  value,
  from,
  duration = 480,
  format = defaultFormat,
  className,
}: Props) {
  const reduced = useReducedMotion()
  const [display, setDisplay] = useState(from ?? value)
  const shownRef = useRef(from ?? value)
  // 挂载时的「从 from 滚上来」不算增加，不闪色；之后在位变大才闪
  const settledRef = useRef(from === undefined || from === value)
  const spanRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const start = shownRef.current
    if (start === value) return
    if (settledRef.current && value > start)
      restartAttr(spanRef.current, "data-up")
    settledRef.current = true
    const began = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t =
        reduced || duration <= 0 ? 1 : Math.min(1, (now - began) / duration)
      const eased = 1 - (1 - t) ** 3
      const next = t >= 1 ? value : Math.round(start + (value - start) * eased)
      shownRef.current = next
      setDisplay(next)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, duration, reduced])

  return (
    <span
      ref={spanRef}
      className={["wb-num arc-num", className].filter(Boolean).join(" ")}
    >
      <span aria-hidden>{format(display)}</span>
      <span className="arc-sr-only">{format(value)}</span>
    </span>
  )
}
