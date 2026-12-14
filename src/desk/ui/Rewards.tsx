import type { CSSProperties } from "react"
import * as rewards from "@/ui/rewards"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { CONTENT, MYSTERY_PACK_ID, type ItemStack, type PackId } from "@choke/shared/content"
import type { Reward } from "@choke/shared/expedition/content"
import { ITEMS, isItemId } from "@choke/shared/items"
import type { MailAttachmentLine } from "@choke/shared/mail"

import "./rewards.css"

const { LINE_ICON, count } = rewards

/** 物品的名字；内容表里没有的 id 原样显示 */
export function itemName(itemId: string): string {
  return isItemId(itemId) ? ITEMS[itemId].name : itemId
}

/** 卡包的名字（普通卡包、挂机卡包、神秘卡包……）；内容表里没有的 id 原样显示 */
export function packName(pool: string): string {
  if (pool === MYSTERY_PACK_ID) return CONTENT.packs.mystery.name
  return Object.hasOwn(CONTENT.packs.packs, pool) ? CONTENT.packs.packs[pool as PackId].name : pool
}

/** 「金币 ×50、普通卡包 ×2」：提示条里写拿到了什么 */
export function rewardText(lines: readonly MailAttachmentLine[]): string {
  return rewards.rewardText(lines, (line) => line.label, "、")
}

/** 同上，给物品堆用（商店的产出） */
export function stackText(stacks: readonly ItemStack[]): string {
  return rewards.stackText(stacks, itemName, "、")
}

export function rewardLines(reward: Reward) {
  return rewards.rewardLines(reward, itemName, packName)
}

/**
 * 服务端解析好的奖励行排成一排小签。任务、活跃度宝箱、签到的奖励都是这个形状，
 * 名字已经在 label 里，这里只配图标。
 */
export function RewardChips({
  lines,
  className,
}: {
  lines: readonly MailAttachmentLine[]
  className?: string
}) {
  if (lines.length === 0) return null
  return (
    <span className={`fl-chips ${className ?? ""}`}>
      {lines.map((line, index) => {
        const Icon = LINE_ICON[line.kind]
        return (
          <span className="fl-chip" key={`${line.kind}-${line.label}-${index}`} style={{ "--i": index } as CSSProperties}>
            <Icon className="fl-chip__icon" aria-hidden />
            {line.foil ? `${line.label}（闪）` : line.label}
            <b>×{count(line.count)}</b>
          </span>
        )
      })}
    </span>
  )
}

/** 物品堆排成一排小签；碎片前面带它那个品质的色点。商店的价格和产出用 */
export function StackChips({
  stacks,
  className,
}: {
  stacks: readonly ItemStack[]
  className?: string
}) {
  if (stacks.length === 0) return null
  return (
    <span className={`fl-chips ${className ?? ""}`}>
      {stacks.map((stack) => {
        const rarity = rewards.itemRarity(stack.itemId)
        return (
          <span className="fl-chip" key={stack.itemId}>
            {rarity && <i style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties} aria-hidden />}
            {itemName(stack.itemId)}
            <b>×{count(stack.count)}</b>
          </span>
        )
      })}
    </span>
  )
}
