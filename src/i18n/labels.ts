import type { Job } from "@/card/types"
import type { NodeKind } from "@/flat/expedition/layout"
import type { Rarity } from "@choke/shared/types"

import { translate, type MessageKey } from "./messages"
import type { Locale } from "./locale"
import { rarityName } from "./rarity"

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string

const ELEMENT_KEY: Record<string, MessageKey> = {
  metal: "element.metal",
  wood: "element.wood",
  earth: "element.earth",
  ice: "element.ice",
  fire: "element.fire",
  thunder: "element.thunder",
  light: "element.light",
  dark: "element.dark",
  physical: "element.physical",
}

const JOB_KEY: Record<Job, MessageKey> = {
  tank: "job.tank",
  warrior: "job.warrior",
  mage: "job.mage",
  support: "job.support",
}

export function elementName(element: string, t: Translate): string {
  const key = ELEMENT_KEY[element]
  return key ? t(key) : element
}

export function jobName(job: Job | string, t: Translate): string {
  const key = JOB_KEY[job as Job]
  return key ? t(key) : job
}

const KIND_KEY: Record<NodeKind, MessageKey> = {
  battle: "node.kind.battle",
  danger: "node.kind.danger",
  boss: "node.kind.boss",
  story: "node.kind.story",
  event: "node.kind.event",
  rest: "node.kind.rest",
  treasure: "node.kind.treasure",
  branch: "node.kind.branch",
  empty: "node.kind.empty",
}

export function kindLabel(kind: NodeKind, t: Translate): string {
  return t(KIND_KEY[kind])
}

const ENEMY_TIER_KEY: Record<string, MessageKey> = {
  normal: "enemyTier.normal",
  elite: "enemyTier.elite",
  boss: "enemyTier.boss",
}

export function enemyTierName(tier: string, t: Translate): string {
  const key = ENEMY_TIER_KEY[tier]
  return key ? t(key) : tier
}

const SPEAKER_KEY: Record<string, MessageKey> = {
  阿圈: "speaker.aquan",
  老K: "speaker.oldk",
  小鱼: "speaker.xiaoyu",
  队长投影: "speaker.captain",
  队友投影: "speaker.teammate",
  房主: "speaker.host",
  农场主: "speaker.farmer",
  巨像节拍器: "speaker.metronome",
  折返滑条怨灵: "speaker.wraith",
  蚀拍日蚀: "speaker.eclipse",
  "727 的残影": "speaker.afterimage",
}

/** 群聊说话人名：内容里是中文名，英文界面按表翻译，表外的沿用原名 */
export function speakerName(name: string, t: Translate): string {
  const key = SPEAKER_KEY[name]
  return key ? t(key) : name
}

/** 碎片名：英文按「品质全称 + Shard」生成，中文沿用内容表里的名字 */
export function shardName(rarity: Rarity, zh: string, locale: Locale): string {
  return locale === "en" ? translate(locale, "backpack.shardName", { rarity: rarityName(rarity, locale) }) : zh
}
