import { useEffect, useState, useSyncExternalStore } from "react"

import { FLAT_ROUTES } from "@/flat/router"
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { prefersReducedMotion } from "@/flat/ui/motion"
import { tabArrivalFrom, WbTabs } from "@/flat/ui/Workbench"
import { useT } from "@/i18n/messages"

/** 任务 ⇄ 成就两页的大字页签同一组：跨路由时页签从上一页的状态补间过来 */
const DAILY_GROUP = "daily"

export type DailyRoute = "quests" | "achievements"

/**
 * 定高工作台的生效条件：宽 ≥900 且高 ≥640 时两页铺成通高齐平的双栏；
 * 否则退回自然流整页滚动（签到退回七格打卡轨 +「展开整月」）。和 quests.css 的媒体查询逐字相同
 */
const DAILY_BOARD_QUERY = "(min-width: 900px) and (min-height: 640px)"

function subscribeBoard(onChange: () => void) {
  const query = window.matchMedia?.(DAILY_BOARD_QUERY)
  if (!query) return () => undefined
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

const boardMatches = () =>
  window.matchMedia?.(DAILY_BOARD_QUERY).matches ?? true

/** 现在是不是定高双栏（跟着窗口尺寸实时变化） */
export function useDailyBoard(): boolean {
  return useSyncExternalStore(subscribeBoard, boardMatches, () => true)
}

/**
 * 这一页是不是刚从配对页（任务 ⇄ 成就）切过来：是的话页签行原地不动（不演进场），
 * 只让大字页签补间；中间隔着别的页、或开了减弱动效就照常进场。
 * 只在挂载那一刻判断一次。
 */
export function useDailyHandoff(current: DailyRoute): boolean {
  const [hold] = useState(
    () =>
      !prefersReducedMotion() && tabArrivalFrom(DAILY_GROUP, current) !== null
  )
  return hold
}

/**
 * 任务页和成就页同位同形的页签行：无框、居中，浮在氛围双光晕上（远征大厅同款）。
 * 「任务」后面不挂数字；「成就」后面挂可领数——全屏的可领总数只在这里和一键领取键上出现。
 * 两页的页签行一样高、在同一个位置，互切时原地不动，只有字号补间
 */
export function DailyTabs({
  current,
  claimable,
  hold,
}: {
  current: DailyRoute
  /** 可领成就数：挂在「成就」页签后面的小计数，0 不显示 */
  claimable: number
  /** useDailyHandoff 的结果 */
  hold: boolean
}) {
  const t = useT()
  // 挂载即预热配对页 chunk（含低配设备），让同一会话首次冷切「任务 ⇄ 成就」时页签行也不触发 Suspense 闪烁
  useEffect(() => {
    const warm =
      current === "quests"
        ? import("./AchievementsPage")
        : import("./QuestsPage")
    void warm.catch(() => undefined)
  }, [current])

  return (
    <div
      className="daily-tabs"
      data-wb-slot="head"
      data-wb-hold={hold ? "" : undefined}
    >
      <WbTabs
        as="link"
        group={DAILY_GROUP}
        current={current}
        label={t("home.today.allQuests")}
        items={[
          { id: "quests", label: t("nav.quests"), to: FLAT_ROUTES.quests },
          {
            id: "achievements",
            label: t("nav.achievements"),
            to: FLAT_ROUTES.achievements,
            count:
              claimable > 0 ? (
                <>
                  <AnimatedNumber value={claimable} />
                  <span className="arc-sr-only">
                    {t("home.today.claimable")}
                  </span>
                </>
              ) : undefined,
          },
        ]}
      />
    </div>
  )
}
