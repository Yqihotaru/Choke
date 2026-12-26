import type { IconType } from "react-icons"
import {
  GiCardRandom,
  GiCrystalShine,
  GiCutDiamond,
  GiOpenTreasureChest,
  GiTwoCoins,
  GiUpgrade,
} from "react-icons/gi"

import type { ItemStack } from "@choke/shared/content"
import type { Reward } from "@choke/shared/expedition/content"
import { MOD_SYSTEM_ENABLED } from "@choke/shared/feature-flags"
import { ITEMS, isItemId } from "@choke/shared/items"
import type { MailAttachmentLine } from "@choke/shared/mail"

export const LINE_ICON: Record<MailAttachmentLine["kind"], IconType> = {
  coins: GiTwoCoins,
  essence: GiCutDiamond,
  playerExp: GiUpgrade,
  item: GiCrystalShine,
  pack: GiOpenTreasureChest,
  card: GiCardRandom,
}

/** 结算界面里各类奖励的颜色 */
export const LINE_COLOR: Record<MailAttachmentLine["kind"], string> = {
  coins: "#facc15",
  essence: "#7dd3fc",
  playerExp: "#34d399",
  item: "#63d6a5",
  pack: "#c9a2ff",
  card: "#ffb454",
}

export const count = (n: number) => n.toLocaleString("en-US")

export function itemRarity(id: string) {
  return isItemId(id) ? ITEMS[id].rarity : undefined
}

export function rewardText(lines: readonly MailAttachmentLine[], label: (line: MailAttachmentLine) => string, sep: string) {
  return lines.map((line) => `${label(line)} ×${count(line.count)}`).join(sep)
}

export function stackText(stacks: readonly ItemStack[], name: (id: string) => string, sep: string) {
  return stacks.map((stack) => `${name(stack.itemId)} ×${count(stack.count)}`).join(sep)
}

/**
 * 一份还没发到账上的奖励（远征路上攒下的那种）排成和服务端一样的奖励行，好交给 RewardChips。
 * 名字和服务端写的是同一批；卡牌的名字要查卡池，这里只说张数。
 */
export function rewardLines(reward: Reward, itemName: (id: string) => string, packName: (id: string) => string): MailAttachmentLine[] {
  const lines: MailAttachmentLine[] = []
  if (reward.coins) lines.push({ kind: "coins", label: "金币", count: reward.coins })
  if (reward.essence) lines.push({ kind: "essence", label: "闪卡精华", count: reward.essence })
  if (reward.playerExp) lines.push({ kind: "playerExp", label: "玩家经验", count: reward.playerExp })
  if (reward.cardExp) lines.push({ kind: "playerExp", label: "出战卡经验", count: reward.cardExp })
  if (reward.expPool) lines.push({ kind: "playerExp", label: "经验", count: reward.expPool })
  for (const stack of reward.items ?? []) {
    lines.push({ kind: "item", label: itemName(stack.itemId), count: stack.count })
  }
  for (const pack of reward.packs ?? []) {
    lines.push({ kind: "pack", label: packName(pack.pool), count: pack.count })
  }
  const cards = (reward.cards ?? []).reduce((sum, card) => sum + card.count, 0)
  if (cards > 0) lines.push({ kind: "card", label: "卡牌", count: cards })
  if (MOD_SYSTEM_ENABLED) {
    for (const chip of reward.modChips ?? []) {
      lines.push({ kind: "item", label: `${chip.stars}★ MOD 芯片`, count: chip.count })
    }
  }
  return lines
}
