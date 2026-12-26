import type { CSSProperties } from "react"
import * as rewards from "@/ui/rewards"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { shardName } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { translate } from "@/i18n/messages"
import { POOL_NAME_EN } from "@/i18n/pools"
import { CONTENT, MYSTERY_PACK_ID, type ItemStack, type PackId } from "@choke/shared/content"
import type { Reward } from "@choke/shared/expedition/content"
import { ITEMS, isItemId } from "@choke/shared/items"
import type { MailAttachmentLine } from "@choke/shared/mail"

const { LINE_ICON, count } = rewards

/** 物品的名字；内容表里没有的 id 原样显示。英文模式按品质生成（碎片） */
export function itemName(itemId: string): string {
  if (!isItemId(itemId)) return itemId
  const def = ITEMS[itemId]
  return shardName(def.rarity, def.name, getLocale())
}

/** 服务端奖励行里的类别名是中文，英文模式按这张表对回去 */
const REWARD_LABEL_EN: Record<string, string> = {
  金币: "Coins",
  闪卡精华: "Foil Essence",
  玩家经验: "Player EXP",
  出战卡经验: "Card EXP",
  经验池: "EXP",
  经验: "EXP",
  卡牌: "Cards",
}

/** 奖励行的名字：英文模式下，类别按表翻，物品和卡包按中文名反查 id 再取英文名 */
export function lineLabel(line: MailAttachmentLine): string {
  if (getLocale() !== "en") return line.label
  if (line.label.endsWith("MOD 芯片")) return line.label.replace("MOD 芯片", "MOD Chip")
  if (Object.hasOwn(REWARD_LABEL_EN, line.label)) return REWARD_LABEL_EN[line.label]!
  if (line.kind === "item") {
    const hit = Object.entries(ITEMS).find(([, def]) => def.name === line.label)
    if (hit) return itemName(hit[0])
  }
  if (line.kind === "pack") {
    if (line.label === CONTENT.packs.mystery.name) return packName(MYSTERY_PACK_ID)
    const hit = Object.entries(CONTENT.packs.packs).find(([, def]) => def.name === line.label)
    if (hit) return packName(hit[0])
  }
  return line.label
}

const listSep = () => translate(getLocale(), "common.listSep")

/** 卡包的名字（普通卡包、补给卡包、神秘卡包……）；英文模式用 POOL_NAME_EN，内容表里没有的 id 原样显示 */
export function packName(pool: string): string {
  const en = getLocale() === "en"
  if (pool === MYSTERY_PACK_ID) return en ? POOL_NAME_EN.mystery : CONTENT.packs.mystery.name
  if (en && Object.hasOwn(POOL_NAME_EN, pool)) return POOL_NAME_EN[pool as keyof typeof POOL_NAME_EN]
  return Object.hasOwn(CONTENT.packs.packs, pool) ? CONTENT.packs.packs[pool as PackId].name : pool
}

/** 「金币 ×50、普通卡包 ×2」：提示条里写拿到了什么 */
export function rewardText(lines: readonly MailAttachmentLine[]): string {
  return rewards.rewardText(lines, lineLabel, listSep())
}

/** 同上，给物品堆用（商店的产出） */
export function stackText(stacks: readonly ItemStack[]): string {
  return rewards.stackText(stacks, itemName, listSep())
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
          <span className="fl-chip" key={`${line.kind}-${line.label}-${index}`}>
            <Icon className="fl-chip__icon" aria-hidden />
            {line.foil ? `${lineLabel(line)}${translate(getLocale(), "rewards.foil")}` : lineLabel(line)}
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
