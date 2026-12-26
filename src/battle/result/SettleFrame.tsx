import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { JobGlyph } from "@/card/CardFace"
import { StaticCardArt } from "@/card/StaticCardArt"
import type { CardFaceData } from "@choke/shared/types"
import "./settle.css"

/**
 * 战斗结算和远征总结算共用的外框：挂到 body 上铺满视口（战斗舞台是 CSS 容器，fixed 放在里面会被它困住），
 * 管背景图、依次亮起、点一下或按键立刻全部显示，以及焦点落到主按钮（带 data-primary 的那个）。
 */
export function SettleFrame({
  className,
  tone,
  skin,
  labelledBy,
  image,
  fallback,
  focusKey,
  onCovered,
  children,
}: {
  className: string
  /** 只给 CSS 用：标题和背景的颜色 */
  tone: string
  skin?: "flat" | "desk"
  labelledBy: string
  /** public/battle-bg/ 里的图名；没有或加载失败时用 fallback */
  image?: string | null
  fallback?: ReactNode
  /** 变化时重新找一次主按钮：等服务端确认期间主按钮是禁用的，拿不到焦点 */
  focusKey?: unknown
  /** 淡入盖满或跳过演出后才隐藏下面的舞台 */
  onCovered?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [shown, setShown] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute("data-settlement-open", "")
    return () => root.removeAttribute("data-settlement-open")
  }, [])

  useEffect(() => {
    if (!onCovered) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const cover = () => {
      if (shown || motion.matches) onCovered()
    }
    cover()
    motion.addEventListener("change", cover)
    return () => motion.removeEventListener("change", cover)
  }, [shown, onCovered])

  useEffect(() => {
    const reveal = () => setShown(true)
    const onKey = (event: KeyboardEvent) => {
      setShown(true)
      const target = event.target
      if (target !== document.body && !(target instanceof Node && ref.current?.contains(target))) return
      // Esc 只用来跳过动画，别让底下的桌面面板跟着关掉；按住不放的回车也别顺手点掉主按钮
      if (event.key === "Escape" || (event.repeat && (event.key === "Enter" || event.key === " "))) event.preventDefault()
    }
    window.addEventListener("pointerdown", reveal, true)
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.removeEventListener("pointerdown", reveal, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [])

  useEffect(() => {
    // 等一拍：桌面面板打开时也会把焦点抢到自己身上
    const timer = window.setTimeout(() => {
      const root = ref.current
      if (!root) return
      const active = document.activeElement
      if (active !== root && root.contains(active) && !active?.matches(":disabled")) return
      const primary = root.querySelector<HTMLElement>("[data-primary]:not(:disabled)")
      ;(primary ?? root).focus({ preventScroll: true })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [focusKey])

  return createPortal(
    <section
      ref={ref}
      className="st"
      data-tone={tone}
      data-skin={skin}
      data-shown={shown || undefined}
      tabIndex={-1}
      aria-labelledby={labelledBy}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === "st-fade") onCovered?.()
      }}
    >
      <div className="st-bg" aria-hidden>
        {image && broken !== image ? (
          <img
            src={`/battle-bg/${image}.webp`}
            alt=""
            draggable={false}
            decoding="async"
            onError={() => setBroken(image)}
          />
        ) : (
          fallback
        )}
      </div>
      <div className={`st-in ${className}`}>{children}</div>
    </section>,
    document.body,
  )
}

/** 小头像：只画一帧，动图也不会动；没有图时画职业图标 */
export function SettleAvatar({ face }: { face: CardFaceData }) {
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span className="st-av" aria-hidden>
      {face.art && broken !== face.art ? (
        <StaticCardArt src={face.art} eager onError={setBroken} />
      ) : (
        <JobGlyph job={face.job} />
      )}
    </span>
  )
}
