import { getLocale } from "./locale"
import { translate } from "./messages"

/**
 * 远征地图的英文版（名字和简介），按 id 对照。没收录的图回退服务端中文。
 * zh 只用来认服务端的锁定文案「先通关《…》」里的图名，不用来显示。
 */
const MAPS_EN: Readonly<Record<string, { zh: string; name: string; summary: string }>> = {
  "story-prologue": {
    zh: "序章 · 鼠标萌新与神秘 MP 房",
    name: "Prologue · Mouse Newbie and the Mystery MP Room",
    summary:
      "Just installed osu! and already dragged into MP Room 1 to get beaten up? Put together your 8-person starting Projection squad (4 on the field, 4 on the bench). Learn AP, skills, weaknesses and defense at A-Quan's tactics board, then come back and take down that 5★ Slider Wraith.",
  },
  "story-ch1": {
    zh: "第 1 章 · 农场与手汗的试炼",
    name: "Chapter 1 · Farm and Sweaty Hands Trial",
    summary:
      "Say goodbye to the 2★ newbie phase! Run the farm sprint line and the fundamentals trial, hold off 727 and the group's toxic cheering, and defeat the Colossus Metronome at the end. The two routes give different rewards, and higher threat means better drops. Recommended: main team at Lv.30+, with counter skills equipped before taking on elites and the boss.",
  },
  "story-ch2": {
    zh: "第 2 章 · 变速迷雾与社区淘金",
    name: "Chapter 2 · Tempo Fog and Community Gold Rush",
    summary:
      "SV tempo changes meet community bounties! Hold off the double team of Frost Dancer and Ember Scribe, and defeat Tempo Eclipse during the eclipse.",
  },
}

/** 地图的名字；英文模式下没收录的图原样显示中文 */
export function mapName(id: string, fallback: string): string {
  return getLocale() === "en" ? (MAPS_EN[id]?.name ?? fallback) : fallback
}

/** 地图的简介；同上 */
export function mapSummary(id: string, fallback: string): string {
  return getLocale() === "en" ? (MAPS_EN[id]?.summary ?? fallback) : fallback
}

/** 服务端给的锁定原因。目前只认「先通关《图名》」这一种句子，别的原样返回 */
export function localizeLockReason(reason: string): string {
  const locale = getLocale()
  if (locale === "zh") return reason
  const match = /^先通关《(.+)》$/.exec(reason)
  if (!match) return reason
  const hit = Object.values(MAPS_EN).find((entry) => entry.zh === match[1])
  return hit ? translate(locale, "exp.lock.clearFirst", { name: hit.name }) : reason
}
