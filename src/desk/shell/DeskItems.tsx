import { memo, type CSSProperties, type ReactNode } from "react"

import { tiltOf } from "@/desk/lib/desk-page-model"
import type { DeskObjectId } from "@/desk/lib/objects"
import type { DeskItem } from "@/desk/lib/types"
import { sizeOf } from "@/desk/session/store"
import { canOpenModule, type UnlockProgress } from "@/tutorial/unlocks"

/** 只订阅物件的显示状态。开关窗口、提示和卡牌详情不需要重画桌上的物件。 */
export const DeskItems = memo(function DeskItems({
  items, stageSize, collecting, quickTargets, liftedId, settling, awaiting,
  receiving, progress, labelOf, renderItem,
}: {
  items: DeskItem[]
  stageSize: { w: number; h: number }
  collecting: { id: string; left: number; top: number } | null
  quickTargets: Record<string, unknown> | null
  liftedId: string | null
  settling: string | null
  awaiting: DeskObjectId | null
  receiving: DeskObjectId | null
  progress: UnlockProgress
  labelOf: (item: DeskItem) => string
  renderItem: (item: DeskItem) => ReactNode
}) {
  return items.map((item, index) => {
    const size = sizeOf(item)
    const isCollecting = collecting?.id === item.id
    const flying = isCollecting || !!quickTargets?.[item.id]
    // 市场只差绑定时能打开只读浏览，不画成锁住、读屏也不报不可用
    const locked = item.kind === "object" && !!item.object && !canOpenModule(item.object, progress)
    const dealX = stageSize.w / 2 - (item.x * stageSize.w + size.w / 2)
    const style = {
      left: isCollecting ? collecting.left : item.x * stageSize.w,
      top: isCollecting ? collecting.top : item.y * stageSize.h,
      width: size.w,
      height: size.h,
      zIndex: flying ? 100000 : item.z,
      transform: isCollecting ? "none" : `rotate(${tiltOf(item.id)}deg)`,
      pointerEvents: flying ? "none" : undefined,
      "--deal-x": `${dealX}px`,
      animationDelay: `${index * 40}ms`,
    } as CSSProperties
    const classes = [
      "desk-item",
      (liftedId === item.id || isCollecting) && "is-lifted",
      item.stowed && "is-stowed",
      settling === item.id && "is-settling",
      flying && "is-collecting",
      locked && "is-level-locked",
      awaiting != null && awaiting === item.object && "is-opening",
      receiving != null && receiving === item.object && "is-receiving",
    ].filter(Boolean).join(" ")
    return (
      <div
        key={item.id}
        className={classes}
        style={style}
        data-id={item.id}
        data-object={item.object}
        data-tutorial-id={item.kind === "object" && item.object
          ? `${item.object}-entry` : item.kind === "pack" ? "desk-pack" : undefined}
        data-locked={locked || undefined}
        aria-disabled={locked || undefined}
        tabIndex={!item.stowed && !flying ? 0 : undefined}
        role={item.kind === "card" || item.object === "button" ? "group" : "button"}
        aria-label={labelOf(item)}
        aria-hidden={item.stowed || undefined}
      >
        {/* 收进抽屉只留空壳，取回时不重播落桌动画。 */}
        <div className="desk-body">{item.stowed ? null : renderItem(item)}</div>
      </div>
    )
  })
})
