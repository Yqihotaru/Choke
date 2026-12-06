import type { Locale } from "./locale"

/**
 * 商店货架的英文版。商品名和说明来自 content/shop.json（只有中文），这里按 id 对照；
 * 没有对照的 id 原样显示服务端给的中文。
 */
const SHOP_EN: Record<string, { name: string; summary: string }> = {
  "shard-box-low": {
    name: "Low-Tier Shard Blind Box",
    summary: "Spend idle COMMON shards and a few coins to draw UNCOMMON / RARE / EPIC shards at random, with a small chance at LEGENDARY / MYTHIC shards",
  },
  "shard-box-high": {
    name: "High-Tier Shard Gamble Box",
    summary: "Spend EPIC shards and coins to chase high-rarity shards. Guaranteed at least 4 LEGENDARY shards, with a chance at PRISMATIC shards",
  },
  "shard-l-pity": {
    name: "Limited LEGENDARY Shard Pack",
    summary: "Exchange a fixed amount for 2 LEGENDARY shards each week (2 per week), a steady way to fill breakthrough and skill-reroll gaps",
  },
}

export function shopName(id: string, zh: string, locale: Locale): string {
  return locale === "en" && SHOP_EN[id] ? SHOP_EN[id].name : zh
}

export function shopSummary(id: string, zh: string, locale: Locale): string {
  return locale === "en" && SHOP_EN[id] ? SHOP_EN[id].summary : zh
}
