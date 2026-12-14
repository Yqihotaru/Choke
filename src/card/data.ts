import { makeCard } from "@choke/shared/card-def"
import { battlePowerOf } from "@choke/shared/battle/types"
import { CONSTELLATION_BONUS, RARITY_BASE } from "@choke/shared/config"
import { JOB_ORDER, cardSkillsFromRefs, hashOf, skillsFor } from "@choke/shared/skills"
import { ELEMENT_LABEL as SHARED_ELEMENT_LABEL } from "@choke/shared/types"

export { CONSTELLATION_BONUS, JOB_ORDER, RARITY_BASE, hashOf, skillsFor }
import type { CardFaceData, Mod, Rarity, StarState } from "./types"

/** 七种 MOD 芯片（osu! Mod 缩写）；卡面只显示装备上的芯片，多余的收进 +N */
export const MOD_LIST: Mod[] = ["DT", "HD", "HR", "EZ", "NF", "SD", "FL"]

export const MOD_COLOR: Record<Mod, string> = {
  DT: "#9b78de",
  HD: "#d4a64a",
  HR: "#d4574a",
  EZ: "#4fa86a",
  NF: "#8a8f98",
  SD: "#b33a3a",
  FL: "#5b6ee1",
}

/** 卡名越长字号越小；8 字符以内保持 8.2cqw */
export function nameSizeOf(name: string): number {
  const len = name.length
  if (len <= 8) return 8.2
  if (len <= 12) return 7.2
  if (len <= 16) return 6.4
  if (len <= 20) return 5.6
  return 5
}

export function flagUrl(code: string | undefined): string | null {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return null
  return `https://flagcdn.com/${code.toLowerCase()}.svg`
}

/** osu! 预设背景不算个人 banner：卡面改用稀有度底纹，避免多数卡长一个样 */
export function isCustomBanner(url: string | undefined): url is string {
  return !!url && !/user-cover-presets|\/images\/headers\/profile-covers\//.test(url)
}


export const RARITY_LABEL: Record<Rarity, string> = {
  C: "COMMON",
  UC: "UNCOMMON",
  R: "RARE",
  E: "EPIC",
  L: "LEGENDARY",
  Mythic: "MYTHIC",
  Prismatic: "PRISMATIC",
}

export const ELEMENT_LABEL: Record<string, string> = SHARED_ELEMENT_LABEL

export const ELEMENT_COLOR: Record<string, string> = {
  metal: "#B49744",
  wood: "#4C8F55",
  earth: "#9B7147",
  ice: "#6FAFD6",
  fire: "#C94F3B",
  thunder: "#C9A62F",
  light: "#D8C979",
  dark: "#7A63A8",
  physical: "#8A9099",
}

/** 元素色背景上的高对比度文字颜色。 */
export const ELEMENT_INK: Record<string, string> = {
  metal: "#1c1216",
  wood: "#1c1216",
  earth: "#ffffff",
  ice: "#1c1216",
  fire: "#ffffff",
  thunder: "#1c1216",
  light: "#1c1216",
  dark: "#ffffff",
  physical: "#1c1216",
}

export const JOB_LABEL: Record<string, string> = {
  tank: "坦克",
  warrior: "战士",
  mage: "法师",
  support: "辅助",
}

export const JOB_COLOR: Record<string, string> = {
  tank: "#5E7A8C",
  warrior: "#B23F35",
  mage: "#7B5AA6",
  support: "#3A8C8C",
}

const BP_TIER = [
  { min: 2000, color: "#8A5BC0" },
  { min: 1700, color: "#3E62AE" },
  { min: 1400, color: "#2C8A9E" },
  { min: 1100, color: "#3C8552" },
  { min: 800, color: "#B39227" },
  { min: 500, color: "#BC7327" },
  { min: 0, color: "#B34733" },
]

export function bpColor(bp: number): string {
  const tier = BP_TIER.find((t) => bp >= t.min) ?? BP_TIER[BP_TIER.length - 1]
  return tier.color
}

/** 战力（BP）：单张卡自己的基础强度 × 芯片与特质加成，见 battlePowerOf；不看队友状态 */
export function battlePower(card: CardFaceData): number {
  return battlePowerOf(card)
}

/** 六颗星；本体卡每颗两档（铜 → 虹彩） */
export function starStates(card: Pick<CardFaceData, "isHero" | "constellation">): StarState[] {
  if (card.isHero) {
    const lv = Math.min(card.constellation, 12)
    return Array.from({ length: 6 }, (_, i) => {
      const step = lv - i * 2
      return step >= 2 ? "prism" : step >= 1 ? "copper" : "empty"
    })
  }
  return Array.from({ length: 6 }, (_, i) =>
    i < Math.min(card.constellation, 6) ? "copper" : "empty"
  )
}

export function formatNo(no: number, total: number): string {
  const width = String(total).length
  return `${String(no).padStart(width, "0")}/${total}`
}

/** 特殊发行序号样式等级：#1、#2~3、前10、豹子号(>=100)、整百(>=100) */
export function serialTierClass(serial: number): string {
  if (serial === 1) return "is-s1"
  if (serial === 2 || serial === 3) return "is-s23"
  if (serial >= 4 && serial <= 10) return "is-top10"
  if (serial >= 100 && /^(\d)\1+$/.test(String(serial))) return "is-repunit"
  if (serial >= 100 && serial % 100 === 0) return "is-hundred"
  return ""
}

export { makeCard }

/** 样卡用：直接按技能 id 取卡面技能 */
function demoSkills(...ids: string[]) {
  return cardSkillsFromRefs(ids.map((skillId) => ({ skillId })))
}

export const DEMO_CARDS: CardFaceData[] = [
  makeCard({
    id: "demo-common",
    name: "Cookiezi",
    country: "KR",
    globalRank: 104,
    pp: 18670,
    profileUrl: "https://osu.ppy.sh/users/124493",
    art: "https://a.ppy.sh/124493",
    banner:
      "https://assets.ppy.sh/user-cover-presets/6/a7d51a05cb3c08a43531dfa8dc99c2fc7fe0d8cfce2756c340f11b3683b5d3bf.jpeg",
    rarity: "C",
    job: "tank",
    level: 12,
    mods: [],
    constellation: 0,
    no: 12,
    serial: 3,
    pulled: 41,
    skills: demoSkills("bulwark_guard", "bulwark_thorns"),
  }),
  makeCard({
    id: "demo-uncommon",
    name: "Vaxei",
    country: "US",
    globalRank: 115,
    pp: 18594,
    profileUrl: "https://osu.ppy.sh/users/4787150",
    art: "https://a.ppy.sh/4787150",
    banner:
      "https://assets.ppy.sh/user-cover-presets/7/4a0ccb7b7fdd5c4238b11f0e7c686760fe2c99c6472b19400e82d1a8ff503e31.jpeg",
    rarity: "UC",
    job: "support",
    level: 24,
    mods: [],
    constellation: 1,
    no: 208,
    serial: 17,
    pulled: 17,
    skills: demoSkills("healer_heal", "healer_plus"),
  }),
  makeCard({
    id: "demo-rare",
    name: "Rafis",
    country: "PL",
    globalRank: 240,
    pp: 16388,
    profileUrl: "https://osu.ppy.sh/users/2558286",
    art: "https://a.ppy.sh/2558286",
    banner:
      "https://assets.ppy.sh/user-profile-covers/2558286/96b3a5d690f24889e4c3adb3b8eb1bde1df3a60de0f2866f6d19629d255b8dc6.jpeg",
    rarity: "R",
    job: "warrior",
    level: 40,
    mods: [],
    constellation: 2,
    no: 1471,
    serial: 128,
    pulled: 302,
    skills: demoSkills("berserker_cleave", "berserker_wind", "berserker_blood"),
  }),
  makeCard({
    id: "demo-epic",
    name: "WhiteCat",
    country: "DE",
    globalRank: 53,
    pp: 20212,
    profileUrl: "https://osu.ppy.sh/users/4504101",
    art: "https://a.ppy.sh/4504101",
    banner:
      "https://assets.ppy.sh/user-profile-covers/4504101/1072f8933a2ca39f2eec43fbc9bcbdeeec11dd7288a5679c55a5c6b61b470eb8.png",
    rarity: "E",
    job: "mage",
    level: 56,
    mods: [],
    constellation: 3,
    no: 8320,
    serial: 1,
    pulled: 9,
    skills: demoSkills("warlock_frost", "warlock_starfire", "binder_charm"),
  }),
  makeCard({
    id: "demo-legendary",
    name: "Mrekk",
    country: "AU",
    globalRank: 1,
    pp: 32269,
    profileUrl: "https://osu.ppy.sh/users/7562902",
    art: "https://a.ppy.sh/7562902",
    banner:
      "https://assets.ppy.sh/user-cover-presets/3/32ddb3eb261e38a82067f9ef4ea96c12f6abf8bd228e6413330f9d351420301b.jpeg",
    rarity: "L",
    job: "warrior",
    level: 68,
    mods: [],
    constellation: 4,
    no: 20155,
    serial: 2,
    pulled: 5,
    skills: demoSkills("berserker_cleave", "berserker_wind", "berserker_blood"),
  }),
  makeCard({
    id: "demo-mythic",
    name: "Sotarks",
    country: "FR",
    globalRank: 50458,
    pp: 6512,
    profileUrl: "https://osu.ppy.sh/users/4452992",
    art: "https://a.ppy.sh/4452992",
    banner:
      "https://assets.ppy.sh/user-profile-covers/4452992/6930dde80f0cbe68e142f403e551493b83c74f1f58e3e35f81cfc3944d24fd65.jpeg",
    rarity: "Mythic",
    job: "support",
    level: 74,
    mods: [],
    constellation: 5,
    no: 48207,
    serial: 1,
    pulled: 1,
    skills: demoSkills("healer_heal", "bard_ward", "bard_aura"),
  }),
  makeCard({
    id: "demo-prismatic",
    name: "Toke",
    country: "JP",
    globalRank: 12000,
    pp: 9800,
    profileUrl: "https://osu.ppy.sh/users/13211727",
    art: "https://a.ppy.sh/13211727",
    banner:
      "https://assets.ppy.sh/user-profile-covers/13211727/ec423b7ed5525d44df091c164f2f3546943ae68ec5a8febd2a463c3479ab7018.png",
    rarity: "Prismatic",
    job: "mage",
    level: 80,
    mods: [],
    constellation: 6,
    no: 99999,
    skills: demoSkills("warlock_frost", "warlock_starfire", "binder_charm"),
  }),
]
