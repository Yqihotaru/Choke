import type { IconType } from "react-icons"
import {
  GiCardRandom,
  GiCrystalShine,
  GiCutDiamond,
  GiOpenTreasureChest,
  GiTwoCoins,
  GiUpgrade,
} from "react-icons/gi"

import type { MailAttachmentLine } from "@choke/shared/mail"

/** 奖励行的图标，和 Rewards.tsx 的小签同一套 */
const LINE_ICON: Record<MailAttachmentLine["kind"], IconType> = {
  coins: GiTwoCoins,
  essence: GiCutDiamond,
  playerExp: GiUpgrade,
  item: GiCrystalShine,
  pack: GiOpenTreasureChest,
  card: GiCardRandom,
}

/** 同一种奖励合成一行（几种卡包算一行「卡包 ×总数」），保持出现顺序 */
function lootRows(lines: readonly MailAttachmentLine[]) {
  const rows = new Map<MailAttachmentLine["kind"], number>()
  for (const line of lines)
    rows.set(line.kind, (rows.get(line.kind) ?? 0) + line.count)
  return [...rows].map(([kind, count]) => ({ kind, count }))
}

/**
 * 紧凑奖励读数：按种类合并成「图标 + 数量」，最多列 max 种，多出来的收成「+N」。
 * 纯视觉（aria-hidden）：完整清单由调用方写进 title 和读屏文字。
 * 签到格、打卡轨、成就行卡共用；样式在 quests.css 的 .loot（只在任务 / 成就页里生效）
 */
export function LootReadout({
  lines,
  max = 2,
  className,
}: {
  lines: readonly MailAttachmentLine[]
  max?: number
  className?: string
}) {
  const rows = lootRows(lines)
  if (rows.length === 0) return null
  const shown = rows.slice(0, max)
  return (
    <span className={["loot", className].filter(Boolean).join(" ")} aria-hidden>
      {shown.map(({ kind, count }) => {
        const Icon = LINE_ICON[kind]
        return (
          <span className="loot__item" data-kind={kind} key={kind}>
            <Icon />
            <b className="arc-num">{count.toLocaleString("en-US")}</b>
          </span>
        )
      })}
      {rows.length > shown.length && (
        <span className="loot__more arc-num">
          +{rows.length - shown.length}
        </span>
      )}
    </span>
  )
}
