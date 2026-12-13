import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react"
import { LuRotateCw } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import type { CardFaceData } from "@/card/types"

import "./interactive-card-stage.css"

interface Props {
  cardIdKey: number | string
  face: CardFaceData
  flipped?: boolean
  onFlipChange?: (flipped: boolean) => void
  className?: string
  showFlipHint?: boolean
}

/**
 * 统一的 3D 交互卡面展台（卡册弹出窗 & 完整详情页共用）：
 * - 悬停轻抬 + 光标跟随 3D 倾斜（rAF 写 CSS 变量，零 React 重渲染）
 * - 指针反光高光（叠加 GameCardFace 的全息受光）
 * - 点击卡面或外部按钮 180° 翻面，背面套用抽卡同款品牌卡背
 */
export function InteractiveCardStage({
  cardIdKey,
  face,
  flipped: controlledFlipped,
  onFlipChange,
  className,
  showFlipHint = true,
}: Props) {
  const [internalFlipped, setInternalFlipped] = useState(false)
  const flipped = controlledFlipped ?? internalFlipped
  const setFlipped = (next: boolean) => {
    if (controlledFlipped === undefined) setInternalFlipped(next)
    onFlipChange?.(next)
  }

  // 切换查看另一张卡时自动翻回正面
  const prevCardIdRef = useRef(cardIdKey)
  useEffect(() => {
    if (prevCardIdRef.current !== cardIdKey) {
      prevCardIdRef.current = cardIdKey
      if (controlledFlipped === undefined) {
        const t = window.setTimeout(() => setInternalFlipped(false), 0)
        return () => window.clearTimeout(t)
      }
      onFlipChange?.(false)
    }
  }, [cardIdKey, controlledFlipped, onFlipChange])

  const boxRef = useRef<HTMLButtonElement>(null)
  const rafRef = useRef(0)
  const lastEventRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => () => window.cancelAnimationFrame(rafRef.current), [])

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    lastEventRef.current = { x: e.clientX, y: e.clientY }
    if (rafRef.current) return
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0
      const box = boxRef.current
      const pt = lastEventRef.current
      if (!box || !pt) return
      const rect = box.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const x = Math.max(0, Math.min(1, (pt.x - rect.left) / rect.width))
      const y = Math.max(0, Math.min(1, (pt.y - rect.top) / rect.height))
      const rx = ((0.5 - y) * 14).toFixed(2)
      const ry = ((x - 0.5) * 14).toFixed(2)
      box.dataset.hover = "true"
      box.style.setProperty("--rx", `${rx}deg`)
      box.style.setProperty("--ry", `${ry}deg`)
      box.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`)
      box.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`)
    })
  }

  const handlePointerLeave = () => {
    window.cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    lastEventRef.current = null
    const box = boxRef.current
    if (!box) return
    delete box.dataset.hover
    box.style.removeProperty("--rx")
    box.style.removeProperty("--ry")
  }

  return (
    <div className={className ? `ics-wrap ${className}` : "ics-wrap"}>
      <button
        ref={boxRef}
        type="button"
        className="ics-box"
        data-flipped={flipped || undefined}
        aria-label={flipped ? "翻回卡面正面" : "点击卡面翻看卡背"}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={() => {
          playSfx("pick")
          setFlipped(!flipped)
        }}
      >
        <div className="ics-tilt">
          <div className="ics-flip">
            <div className="ics-face ics-face--front">
              <GameCardFace card={face} eager />
              <i className="ics-glare" aria-hidden />
            </div>

            <div className="ics-face ics-face--back" aria-hidden>
              <div className="cb">
                <i className="cb__frame" />
                <img className="cb__mark" src="/brand/choke-icon.svg" alt="" draggable={false} />
                <span className="cb__word">CHOKE!</span>
              </div>
            </div>
          </div>
        </div>
      </button>

      {showFlipHint && (
        <span className="ics-flip-hint">
          <LuRotateCw aria-hidden />
          {flipped ? "点击卡面翻回正面" : "悬停倾斜受光 · 点击翻面"}
        </span>
      )}
    </div>
  )
}
