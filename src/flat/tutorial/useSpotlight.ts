import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"

import { prefersReducedMotion } from "../ui/motion"

/**
 * 页面内聚光：按顺序找页面上第一个看得见的 [data-tutorial-id]，量出它在视口里的位置，
 * 给引导卡画描边（FlatTutorialGuide）、挑不压住它的停靠位（useGuidePlacement）。
 *
 * 找不到（页面还没加载完、被筛选掉了、被弹窗盖着）就返回 null：不画描边，引导卡照常显示。
 * 滚动、缩放时下一帧跟上；换页、列表加载、抽屉开合这类内容变化靠定时复查，不挂 MutationObserver，
 * 免得页面动画一直改属性时反复触发。
 * 窄屏上目标第一次被找到却不在可视区（顶栏下沿到引导卡上沿之间）时，先自动滚过去。
 */

export interface SpotRect {
  x: number
  y: number
  w: number
  h: number
}

export interface Spotlight {
  /** 找到的是哪一个 id */
  id: string
  rect: SpotRect
  /** 目标自己的圆角，描边按它往外扩 */
  radius: number
}

/** 定时复查间隔：目标出现 / 消失 / 被挪走 */
const POLL_MS = 400

function isShown(el: HTMLElement): boolean {
  if (el.closest('[inert], [aria-hidden="true"]')) return false
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return false
  return typeof el.checkVisibility === "function"
    ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    : getComputedStyle(el).visibility !== "hidden"
}

/** 按 id 顺序，取第一个看得见的目标 */
function findTarget(
  ids: readonly string[]
): { id: string; el: HTMLElement } | null {
  for (const id of ids) {
    const list = document.querySelectorAll<HTMLElement>(
      `[data-tutorial-id="${CSS.escape(id)}"]`
    )
    for (const el of list) if (isShown(el)) return { id, el }
  }
  return null
}

function sameSpot(a: Spotlight | null, b: Spotlight | null): boolean {
  if (a === b) return true
  if (!a || !b || a.id !== b.id || a.radius !== b.radius) return false
  return (
    Math.abs(a.rect.x - b.rect.x) < 0.5 &&
    Math.abs(a.rect.y - b.rect.y) < 0.5 &&
    Math.abs(a.rect.w - b.rect.w) < 0.5 &&
    Math.abs(a.rect.h - b.rect.h) < 0.5
  )
}

export function useSpotlight({
  ids,
  stepKey,
  targetRef,
  visibleBand,
}: {
  /** 要找的 id，按优先顺序；空数组就是这一步不点亮 */
  ids: readonly string[]
  /** 步骤变了就重新允许自动滚动一次 */
  stepKey: string
  /** 找到的目标元素写到这里（点击检测、停靠避让用） */
  targetRef: RefObject<HTMLElement | null>
  /** 窄屏可视区（视口坐标的上下沿）；宽屏返回 null，不自动滚 */
  visibleBand: () => { top: number; bottom: number } | null
}): Spotlight | null {
  const [spot, setSpot] = useState<Spotlight | null>(null)
  const bandRef = useRef(visibleBand)
  useEffect(() => {
    bandRef.current = visibleBand
  })
  const idsKey = ids.join("|")

  // 布局阶段量：换步骤时不会先画出上一步的描边
  useLayoutEffect(() => {
    const list = idsKey ? idsKey.split("|") : []
    /** 这一步已经替玩家滚过的目标：只滚一次，之后玩家自己滚走了不再拉回来 */
    const scrolled = new Set<string>()
    let frame = 0

    const update = () => {
      frame = 0
      const found = list.length > 0 ? findTarget(list) : null
      targetRef.current = found?.el ?? null
      if (!found) {
        setSpot(null)
        return
      }
      let r = found.el.getBoundingClientRect()
      const band = bandRef.current()
      const key = `${stepKey}|${found.id}`
      if (band && !scrolled.has(key)) {
        scrolled.add(key)
        if (r.top < band.top || r.bottom > band.bottom) {
          // 用 scroll-margin 把顶栏和引导卡让出来，再按「最近」滚：只滚到刚好露出来
          const style = found.el.style
          style.scrollMarginTop = `${Math.max(0, band.top)}px`
          style.scrollMarginBottom = `${Math.max(0, window.innerHeight - band.bottom)}px`
          found.el.scrollIntoView({
            block: "nearest",
            inline: "nearest",
            behavior: prefersReducedMotion() ? "auto" : "smooth",
          })
          style.scrollMarginTop = ""
          style.scrollMarginBottom = ""
          r = found.el.getBoundingClientRect()
        }
      }
      const next: Spotlight = {
        id: found.id,
        rect: { x: r.left, y: r.top, w: r.width, h: r.height },
        radius: parseFloat(getComputedStyle(found.el).borderTopLeftRadius) || 0,
      }
      setSpot((prev) => (sameSpot(prev, next) ? prev : next))
    }

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    // 后台标签页里 rAF 会停，定时复查用 setInterval 兜底
    const poll = window.setInterval(update, POLL_MS)
    window.addEventListener("resize", schedule)
    window.addEventListener("scroll", schedule, { capture: true, passive: true })
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearInterval(poll)
      window.removeEventListener("resize", schedule)
      window.removeEventListener("scroll", schedule, { capture: true })
      targetRef.current = null
    }
  }, [idsKey, stepKey, targetRef])

  return spot
}
