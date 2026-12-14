import type { Locale } from "./locale"

/**
 * 任务和成就的英文版。名字、说明、分组来自 content/quests.json（只有中文），这里按 id 对照；
 * 没有对照的 id 原样显示服务端给的中文。
 */
const QUEST_EN: Record<string, { name: string; desc: string }> = {
  "ach-level-10": { name: "Finding Your Feet", desc: "Reach player level 10" },
  "ach-level-20": { name: "Making a Name", desc: "Reach player level 20" },
  "ach-level-30": { name: "Gaining Momentum", desc: "Reach player level 30" },
  "ach-level-40": { name: "Standing Tall", desc: "Reach player level 40" },
  "ach-level-50": { name: "Famous Locally", desc: "Reach player level 50" },
  "ach-level-60": { name: "Peak of Mastery", desc: "Reach player level 60 (max level)" },
  "ach-obtain-100": { name: "Album Started", desc: "Obtain 100 cards in total" },
  "ach-obtain-500": { name: "Full Album", desc: "Obtain 500 cards in total" },
  "ach-obtain-2000": { name: "Endless Sea of Cards", desc: "Obtain 2000 cards in total" },
  "ach-legend-1": { name: "Legend Arrives", desc: "Obtain 1 card of Legendary rarity or higher" },
  "ach-legend-10": { name: "A Crowd of Legends", desc: "Obtain 10 cards of Legendary rarity or higher in total" },
  "ach-mythic-1": { name: "Moonlight", desc: "Obtain 1 card of Mythic rarity or higher" },
  "ach-prismatic-1": { name: "Prismatic Aura", desc: "Obtain 1 card of Prismatic rarity" },
  "ach-card-level-20": { name: "First Edge", desc: "Raise a card to level 20" },
  "ach-card-level-40": { name: "Forged in Fire", desc: "Raise a card to level 40" },
  "ach-card-level-60": { name: "Masterwork", desc: "Raise a card to level 60" },
  "ach-card-level-80": { name: "Peak Card", desc: "Raise a card to level 80 (max level)" },
  "ach-constellation-3": { name: "Three Stars Aligned", desc: "Fuse a card up to constellation 3" },
  "ach-constellation-6": { name: "Six Stars Complete", desc: "Fuse a card up to constellation 6 (full)" },
  "ach-fuse-50": { name: "Fusion Apprentice", desc: "Fuse cards 50 times in total" },
  "ach-dismantle-200": { name: "Disassembly Expert", desc: "Dismantle 200 cards in total" },
  "ach-win-50": { name: "Hundred Battles Begin", desc: "Win 50 expedition battles in total" },
  "ach-win-500": { name: "Veteran of the Field", desc: "Win 500 expedition battles in total" },
  "ach-main-1": { name: "Beginning of the Story", desc: "Clear the main map once" },
  "ach-main-10": { name: "The Journey Continues", desc: "Clear the main map 10 times in total" },
  "ach-patrol-10": { name: "Patrol Captain", desc: "Clear the weekly map 10 times in total" },
  "ach-daily-30": { name: "A Good Deed a Day", desc: "Clear the daily map 30 times in total" },
  "ach-perfect-10": { name: "Perfectionist", desc: "Clear at the highest star rating 10 times in total" },
  "ach-tier-3": { name: "Fearless in Rough Waters", desc: "Clear a difficulty tier 3 or higher once" },
  "ach-tier-5": { name: "Face the Abyss", desc: "Clear difficulty tier 5 (highest) once" },
  "ach-open-100": { name: "Pack Rookie", desc: "Open 100 packs in total" },
  "ach-open-1000": { name: "Pack Maniac", desc: "Open 1000 packs in total" },
  "ach-starter-1": { name: "Starter Supply · Day 1", desc: "Check in 1 day in total" },
  "ach-starter-2": { name: "Starter Supply · Day 2", desc: "Check in 2 days in total" },
  "ach-starter-3": { name: "Starter Supply · Day 3", desc: "Check in 3 days in total" },
  "ach-starter-4": { name: "Starter Supply · Day 4", desc: "Check in 4 days in total" },
  "ach-starter-5": { name: "Starter Supply · Day 5", desc: "Check in 5 days in total" },
  "ach-starter-6": { name: "Starter Supply · Day 6", desc: "Check in 6 days in total" },
  "ach-starter-7": { name: "Starter Supply · Day 7", desc: "Check in 7 days in total" },
  "ach-sign-7": { name: "One-Week Pledge", desc: "Check in 7 days in total" },
  "ach-sign-30": { name: "Monthly Companion", desc: "Check in 30 days in total" },
  "ach-sign-100": { name: "Hundred Days Unbroken", desc: "Check in 100 days in total" },
  "ach-market-buy-10": { name: "First Fortune", desc: "Buy 10 cards on the market in total" },
  "ach-market-sell-10": { name: "Little Merchant", desc: "Sell 10 cards on the market in total" },
  "ach-osu-daily-1": { name: "Warm-Up Run", desc: "Complete today's beatmap challenge once" },
  "ach-osu-daily-7": { name: "Regular on the Charts", desc: "Complete today's beatmap challenge 7 times in total" },
  "ach-osu-daily-30": { name: "Full Attendance", desc: "Complete today's beatmap challenge 30 times in total" },
  "ach-hidden-1": { name: "Can't Decide", desc: "Switch one card's sub-job 10 times within a minute" },
  "ach-hidden-2": { name: "The Invitation You Can't Toss", desc: "Toss the invitation off the desk; it crawls back anyway" },
}

const GROUP_EN: Record<string, string> = {
  成长: "Growth",
  收集: "Collection",
  养成: "Cultivation",
  远征: "Expedition",
  日常: "Daily",
  新手: "Starter",
  隐藏: "Hidden",
  其他: "Other",
}

export function questName(id: string, zh: string, locale: Locale): string {
  return locale === "en" && QUEST_EN[id] ? QUEST_EN[id].name : zh
}

export function questDesc(id: string, zh: string, locale: Locale): string {
  return locale === "en" && QUEST_EN[id] ? QUEST_EN[id].desc : zh
}

export function questGroup(zh: string, locale: Locale): string {
  return locale === "en" ? (GROUP_EN[zh] ?? zh) : zh
}
