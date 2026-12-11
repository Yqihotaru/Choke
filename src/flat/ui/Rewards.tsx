import type { CSSProperties } from "react"
import type { IconType } from "react-icons"
import {
  GiCardRandom,
  GiCrystalShine,
  GiCutDiamond,
  GiOpenTreasureChest,
  GiTwoCoins,
  GiUpgrade,
} from "react-icons/gi"

import { RARITY_COLOR } from "@/desk/lib/rarity"
import { shardName } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { translate } from "@/i18n/messages"
import { POOL_NAME_EN } from "@/i18n/pools"
import { CONTENT, MYSTERY_PACK_ID, type ItemStack, type PackId } from "@choke/shared/content"
import type { Reward } from "@choke/shared/expedition/content"
import { ITEMS, isItemId } from "@choke/shared/items"
import type { MailAttachmentLine } from "@choke/shared/mail"

const LINE_ICON: Record<MailAttachmentLine["kind"], IconType> = {
  coins: GiTwoCoins,
  essence: GiCutDiamond,
  playerExp: GiUpgrade,
  item: GiCrystalShine,
  pack: GiOpenTreasureChest,
  card: GiCardRandom,
}

const count = (n: number) => n.toLocaleString("en-US")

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
  经验池: "EXP pool",
  卡牌: "Cards",
}

/** 奖励行的名字：英文模式下，类别按表翻，物品和卡包按中文名反查 id 再取英文名 */
function lineLabel(line: MailAttachmentLine): string {
  if (getLocale() !== "en") return line.label
  if (line.label.endsWith("MOD 胚子")) return line.label.replace("MOD 胚子", "MOD Chip")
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
  return lines.map((line) => `${lineLabel(line)} ×${count(line.count)}`).join(listSep())
}

/** 同上，给物品堆用（商店的产出） */
export function stackText(stacks: readonly ItemStack[]): string {
  return stacks.map((stack) => `${itemName(stack.itemId)} ×${count(stack.count)}`).join(listSep())
}

/**
 * 一份还没发到账上的奖励（远征路上攒下的那种）排成和服务端一样的奖励行，好交给 RewardChips。
 * 名字和服务端写的是同一批；卡牌的名字要查卡池，这里只说张数。
 */
export function rewardLines(reward: Reward): MailAttachmentLine[] {
  const lines: MailAttachmentLine[] = []
  if (reward.coins) lines.push({ kind: "coins", label: "金币", count: reward.coins })
  if (reward.essence) lines.push({ kind: "essence", label: "闪卡精华", count: reward.essence })
  if (reward.playerExp) lines.push({ kind: "playerExp", label: "玩家经验", count: reward.playerExp })
  if (reward.cardExp) lines.push({ kind: "playerExp", label: "出战卡经验", count: reward.cardExp })
  if (reward.expPool) lines.push({ kind: "playerExp", label: "经验池", count: reward.expPool })
  for (const stack of reward.items ?? []) {
    lines.push({ kind: "item", label: itemName(stack.itemId), count: stack.count })
  }
  for (const pack of reward.packs ?? []) {
    lines.push({ kind: "pack", label: packName(pack.pool), count: pack.count })
  }
  const cards = (reward.cards ?? []).reduce((sum, card) => sum + card.count, 0)
  if (cards > 0) lines.push({ kind: "card", label: "卡牌", count: cards })
  for (const chip of reward.modChips ?? []) {
    lines.push({ kind: "item", label: `${chip.stars}★ MOD 胚子`, count: chip.count })
  }
  return lines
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
        const rarity = isItemId(stack.itemId) ? ITEMS[stack.itemId].rarity : undefined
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
