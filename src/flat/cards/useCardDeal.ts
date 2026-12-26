import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"

import { prefersReducedMotion } from "@/flat/ui/motion"

import "./card-deal.css"

/** 最多错峰发 28 张（和 card-deal.css 的 20ms 间隔、240ms 单张对应） */
const DEAL_MAX = 28

/**
 * 卡片出场：卡册、图鉴、配队卡册共用。只在进入页面时放一次：先让页框滑入，再一张一张弹出当前可见的卡。
 * 进场时的条件一变（翻页、筛选、搜索、排序）就直接结束；点卡、滚动等由页面调 finishDeal。
 * 结束后不挂 data-deal、不带 --deal-i。
 */
export function useCardDeal({
  skip,
  rows,
  visible,
  conditions,
}: {
  /** 从详情返回的恢复路径：不放 */
  skip: boolean
  /** 还没到是 undefined */
  rows: readonly unknown[] | undefined
  /** 首屏看得见的张数，只决定动画放多久 */
  visible: number
  /** 翻页、筛选、搜索、排序这些值；和进场时不一样就结束 */
  conditions: readonly unknown[]
}) {
  const [phase, setPhase] = useState<"waiting" | "dealing" | "done">(
    () => (skip || prefersReducedMotion() ? "done" : "waiting")
  )
  const mountTimeRef = useRef(0)
  useEffect(() => {
    mountTimeRef.current = performance.now()
  }, [])

  const [entry] = useState(() => conditions)
  if (
    phase !== "done" &&
    conditions.some((value, i) => !Object.is(value, entry[i]))
  ) {
    setPhase("done")
  }

  const count = Math.min(visible, DEAL_MAX)
  useEffect(() => {
    if (phase === "done") return
    if (prefersReducedMotion()) {
      const t = window.setTimeout(() => setPhase("done"), 0)
      return () => window.clearTimeout(t)
    }
    if (phase === "waiting") {
      if (!rows) return
      if (rows.length === 0) {
        const t = window.setTimeout(() => setPhase("done"), 0)
        return () => window.clearTimeout(t)
      }
      const elapsed = mountTimeRef.current
        ? performance.now() - mountTimeRef.current
        : 0
      const waitMs = Math.max(0, 210 - elapsed)
      const timer = window.setTimeout(() => setPhase("dealing"), waitMs)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => setPhase("done"), count * 20 + 280)
    return () => window.clearTimeout(timer)
  }, [phase, rows, count])

  const finishDeal = useCallback(() => setPhase("done"), [])

  return {
    /** 挂在网格上的 data-deal */
    deal: phase === "done" ? undefined : phase,
    /** 第 i 张卡的发牌序号；不在发牌中或超过 28 张没有 */
    dealIndexOf: (i: number) =>
      phase === "dealing" && i < DEAL_MAX ? i : undefined,
    finishDeal,
  }
}

export function dealStyle(index: number | undefined) {
  return index === undefined
    ? undefined
    : ({ "--deal-i": index } as CSSProperties)
}
