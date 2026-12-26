import { useLayoutEffect, useRef, type CSSProperties } from "react"

import {
  TRIANGLE_AMBIENT,
  TRIANGLE_OPACITY,
  TRIANGLE_SIZE,
  usePercent,
  useTriangleCount,
} from "@/quality"

import { pickTriangles, triangleTiming } from "./bgTriangles"

/** 个数越多，三角形整体越大：16 个起放大到 1.7 倍，28 个起放大到 2.6 倍，50 个时能大面积盖住背景 */
function triangleScale(count: number) {
  return count >= 28 ? 2.6 : count >= 16 ? 1.7 : 1
}

/** 把 percent% 的位置均匀地标成氛围色，而不是挤在前面 */
function isAmbientSlot(idx: number, percent: number) {
  return (
    Math.floor(((idx + 1) * percent) / 100) > Math.floor((idx * percent) / 100)
  )
}

/**
 * 扁平界面共用的背景三角形，每页都飘。
 * 一趟的步数 = 秒数 x 每秒次数，起点也对齐到整步，所有三角形就在同一拍上动：
 * 各动各的会凑成几乎每帧都有变化，整页跟着每帧重新合成。
 */
export function BackgroundTriangles() {
  const boxRef = useRef<HTMLDivElement>(null)
  const count = useTriangleCount()
  const sizePercent = usePercent(TRIANGLE_SIZE)
  const opacityPercent = usePercent(TRIANGLE_OPACITY)
  const ambientPercent = usePercent(TRIANGLE_AMBIENT)

  // 调多个数时，新加的三角形晚开始，拍子会错开：统一到第一个的进度（弹窗里动画是暂停的，也管用）
  useLayoutEffect(() => {
    const rises = [...(boxRef.current?.children ?? [])].flatMap((tri) =>
      tri.getAnimations()
    )
    const now = rises[0]?.currentTime
    if (now == null) return
    for (const rise of rises.slice(1)) rise.currentTime = now
  }, [count])

  return (
    <div
      ref={boxRef}
      className="arcade-lobby__bg-tris"
      style={
        {
          "--tri-scale": (triangleScale(count) * sizePercent) / 100,
        } as CSSProperties
      }
      aria-hidden
    >
      {pickTriangles(count).map((tri, idx) => (
        <svg
          key={tri.id}
          className={[
            "arcade-bg-tri",
            tri.pink && "is-pink",
            isAmbientSlot(idx, ambientPercent) && "is-ambient",
          ]
            .filter(Boolean)
            .join(" ")}
          viewBox="0 0 100 100"
          fill="none"
          style={
            {
              "--tri-x": `${tri.x}%`,
              "--tri-size": `${tri.size}px`,
              ...triangleTiming(tri),
            } as CSSProperties
          }
        >
          <polygon
            points="50,6 96,90 4,90"
            fill="currentColor"
            fillOpacity={Math.min(0.9, (tri.opacity * opacityPercent) / 100)}
          />
        </svg>
      ))}
    </div>
  )
}
