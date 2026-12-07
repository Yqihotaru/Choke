import type { Rarity } from "@choke/shared/types"

import type { Locale } from "./locale"

/** 品质全称：下拉框这类地方用。中文用常见叫法，英文用卡面上的全大写名 */
const FULL_NAME: Record<Locale, Record<Rarity, string>> = {
  zh: { C: "普通", UC: "非凡", R: "稀有", E: "史诗", L: "传说", Mythic: "神话", Prismatic: "棱彩" },
  en: { C: "COMMON", UC: "UNCOMMON", R: "RARE", E: "EPIC", L: "LEGENDARY", Mythic: "MYTHIC", Prismatic: "PRISMATIC" },
}

export function rarityName(rarity: Rarity, locale: Locale): string {
  return FULL_NAME[locale][rarity]
}

/** 账本可能保留旧稀有度值，未知值仍显示原文。 */
export function ledgerRarityName(rarity: string, locale: Locale): string {
  return Object.hasOwn(FULL_NAME[locale], rarity)
    ? rarityName(rarity as Rarity, locale)
    : rarity
}

/** 小滑块、小按钮用的短叫法：中文用全称（两个字够短），英文用首字母 */
export function rarityBadge(rarity: Rarity, locale: Locale): string {
  return locale === "zh" ? FULL_NAME.zh[rarity] : rarity === "Mythic" ? "M" : rarity === "Prismatic" ? "P" : rarity.slice(0, 1)
}
