import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react"

import type { FaceSrc } from "./faces"

/**
 * 什么时候放动图：
 * - "in-view"：滚进视口才换成动图，滚出去不切回（消息正文、贴表情、快捷贴表情条）
 * - true / false：由外面控制（表情面板里悬停或键盘聚焦的那一格才放）
 */
export type FacePlay = "in-view" | boolean

// 所有表情共用一个观察器，长列表里不必每张图各建一个
const onVisible = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | null = null

function watch(el: Element, callback: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    callback()
    return () => {}
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      observer?.unobserve(entry.target)
      onVisible.get(entry.target)?.()
      onVisible.delete(entry.target)
    }
  })
  onVisible.set(el, callback)
  observer.observe(el)
  return () => {
    observer?.unobserve(el)
    onVisible.delete(el)
  }
}

/**
 * 一个表情图。没有动图，或者还没轮到放动图时只加载静态图；
 * 放动图时用 <picture> 加一条只在「没开减少动态效果」时生效的 <source>，开了的人仍只看静态图。
 * 靠 CSS 动的（src.motion，osu! 表情）始终带 data-motion（浅色主题的描边按它加），
 * 轮到播放时再加 data-play；动效和「减少动态效果」时静止都写在 chat.css 里。
 * 其余属性（className、alt、title、loading 等）原样给 <img>。
 */
export function FaceImage({
  src,
  play = "in-view",
  ...img
}: {
  src: FaceSrc
  play?: FacePlay
} & Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet">) {
  const ref = useRef<HTMLImageElement>(null)
  const [seen, setSeen] = useState(false)
  const moves = !!src.anim || !!src.motion
  const watching = play === "in-view" && moves && !seen

  useEffect(() => {
    if (!watching || !ref.current) return
    return watch(ref.current, () => setSeen(true))
  }, [watching])

  const animate = moves && (play === "in-view" ? seen : play)
  return (
    <picture className="chat-face-pic">
      {animate && src.anim && (
        <source
          media="(prefers-reduced-motion: no-preference)"
          srcSet={src.anim}
        />
      )}
      <img
        ref={ref}
        src={src.still}
        draggable={false}
        data-motion={src.motion}
        data-play={animate && src.motion ? "" : undefined}
        {...img}
      />
    </picture>
  )
}
