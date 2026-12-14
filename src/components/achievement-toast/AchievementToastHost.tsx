import { useEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { LuSparkles, LuTrophy } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { useT } from "@/i18n/messages"

import {
  finishAchievementToast,
  getToastTiming,
  useCurrentAchievementToast,
  type AchievementToastItem,
} from "./store"
import "./achievement-toast.css"

// 仅开发模式：挂上 window.__previewAchievementToast 等调试方法，正式版打包时整段摘掉
if (import.meta.env.DEV) void import("./dev-preview")

/** in 飞入 → hold 停稳并亮一下 → out 飞出 */
type Phase = "in" | "hold" | "out"

function ToastCard({ item }: { item: AchievementToastItem }) {
  const t = useT()
  const [phase, setPhase] = useState<Phase>("in")
  const [timing] = useState(getToastTiming)
  const played = useRef(false)

  useEffect(() => {
    if (played.current) return
    played.current = true
    playSfx("success")
  }, [])

  useEffect(() => {
    if (phase === "out") {
      const id = window.setTimeout(() => finishAchievementToast(item.id), timing.out)
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(
      () => setPhase(phase === "in" ? "hold" : "out"),
      phase === "in" ? timing.in : timing.hold,
    )
    return () => window.clearTimeout(id)
  }, [phase, item.id, timing])

  const style = {
    "--at-in": `${timing.in}ms`,
    "--at-out": `${timing.out}ms`,
  } as CSSProperties

  return (
    <button
      type="button"
      className={`at-card at-card--${item.isHidden ? "hidden" : "normal"} is-${phase}`}
      style={style}
      // 飞入途中点不收起（动画会从半路跳走），停稳之后点一下提前收起
      onClick={() => setPhase((p) => (p === "hold" ? "out" : p))}
    >
      <span className="at-card__halo" aria-hidden />
      <span className="at-card__icon" aria-hidden>
        {item.isHidden ? <LuSparkles /> : <LuTrophy />}
      </span>
      <span className="at-card__text">
        <span className="at-card__label">
          {item.isHidden && <span aria-hidden>✦ </span>}
          {t(item.isHidden ? "achievementToast.hiddenUnlocked" : "achievementToast.unlocked")}
        </span>
        <span className="at-card__title">{item.name}</span>
      </span>
      <span className="at-card__sheen" aria-hidden />
    </button>
  )
}

/** 挂在应用根上，一次只展示队列里的第一条；用 Portal 放进 body，不受页面层叠和裁剪影响 */
export function AchievementToastHost() {
  const current = useCurrentAchievementToast()
  return createPortal(
    <div className="at-host" role="status" aria-live="polite">
      {current && <ToastCard key={current.id} item={current} />}
    </div>,
    document.body,
  )
}
