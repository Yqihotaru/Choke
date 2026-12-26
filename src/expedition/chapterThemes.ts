import type { MapKind } from "@choke/shared/expedition/content"

import { mapName } from "@/i18n/maps"
import type { MessageKey } from "@/i18n/messages"

import type { MapListing } from "@/expedition/api"

export type WaveformVariant =
  | "mp"
  | "metronome"
  | "sv"
  | "tech"
  | "choke"
  | "stream"
  | "sanctuary"
  | "farm"
  | "concert"
  | "sakura"
  | "boss"

export interface ChapterVisual {
  code: string
  shortTitle: string
  watermark: string
  accentHex: string
  accentSoft: string
  accentBorder: string
  ambientPrimary: string
  ambientSecondary: string
  waveformVariant: WaveformVariant
  difficultyTier: 0 | 1 | 2
  /** 词典 key，渲染时 t() */
  difficultyTip: MessageKey
  squadTip: MessageKey
  squadVars: Record<string, number>
}

interface ThemePreset {
  accentHex: string
  accentRgb: string
  secondaryRgb: string
  waveformVariant: WaveformVariant
}

const PRESETS: Record<string, ThemePreset> = {
  "story-prologue": {
    accentHex: "#38bdf8",
    accentRgb: "56 189 248",
    secondaryRgb: "99 102 241",
    waveformVariant: "mp",
  },
  "story-ch1": {
    accentHex: "#f59e0b",
    accentRgb: "245 158 11",
    secondaryRgb: "235 47 119",
    waveformVariant: "metronome",
  },
  "story-ch2": {
    accentHex: "#2dd4bf",
    accentRgb: "45 212 191",
    secondaryRgb: "14 165 233",
    waveformVariant: "sv",
  },
  "story-ch3": {
    accentHex: "#a78bfa",
    accentRgb: "167 139 250",
    secondaryRgb: "99 102 241",
    waveformVariant: "tech",
  },
  "story-ch4": {
    accentHex: "#fb7185",
    accentRgb: "251 113 133",
    secondaryRgb: "245 158 11",
    waveformVariant: "choke",
  },
  "story-ch5": {
    accentHex: "#60a5fa",
    accentRgb: "96 165 250",
    secondaryRgb: "56 189 248",
    waveformVariant: "stream",
  },
  "story-ch6": {
    accentHex: "#f472b6",
    accentRgb: "244 114 182",
    secondaryRgb: "56 189 248",
    waveformVariant: "concert",
  },
  "story-ch7": {
    accentHex: "#facc15",
    accentRgb: "250 204 21",
    secondaryRgb: "245 158 11",
    waveformVariant: "sanctuary",
  },
  "story-ch8": {
    accentHex: "#eb2f77",
    accentRgb: "235 47 119",
    secondaryRgb: "168 85 247",
    waveformVariant: "boss",
  },
  "placeholder-ch3": {
    accentHex: "#a78bfa",
    accentRgb: "167 139 250",
    secondaryRgb: "99 102 241",
    waveformVariant: "concert",
  },
  "placeholder-ch4": {
    accentHex: "#fb7185",
    accentRgb: "251 113 133",
    secondaryRgb: "245 158 11",
    waveformVariant: "choke",
  },
  "placeholder-ch5": {
    accentHex: "#60a5fa",
    accentRgb: "96 165 250",
    secondaryRgb: "56 189 248",
    waveformVariant: "sanctuary",
  },
  "placeholder-ch6": {
    accentHex: "#f472b6",
    accentRgb: "244 114 182",
    secondaryRgb: "168 85 247",
    waveformVariant: "sakura",
  },
  "placeholder-d2": {
    accentHex: "#38bdf8",
    accentRgb: "56 189 248",
    secondaryRgb: "52 211 153",
    waveformVariant: "farm",
  },
  "placeholder-d3": {
    accentHex: "#2dd4bf",
    accentRgb: "45 212 191",
    secondaryRgb: "14 165 233",
    waveformVariant: "sv",
  },
  "placeholder-d4": {
    accentHex: "#a78bfa",
    accentRgb: "167 139 250",
    secondaryRgb: "56 189 248",
    waveformVariant: "sanctuary",
  },
  "placeholder-w2": {
    accentHex: "#fb7185",
    accentRgb: "251 113 133",
    secondaryRgb: "245 158 11",
    waveformVariant: "boss",
  },
  "placeholder-w3": {
    accentHex: "#f59e0b",
    accentRgb: "245 158 11",
    secondaryRgb: "235 47 119",
    waveformVariant: "metronome",
  },
  "placeholder-w4": {
    accentHex: "#f472b6",
    accentRgb: "244 114 182",
    secondaryRgb: "168 85 247",
    waveformVariant: "concert",
  },
  "test-daily": {
    accentHex: "#34d399",
    accentRgb: "52 211 153",
    secondaryRgb: "56 189 248",
    waveformVariant: "farm",
  },
  "test-patrol": {
    accentHex: "#a78bfa",
    accentRgb: "167 139 250",
    secondaryRgb: "235 47 119",
    waveformVariant: "concert",
  },
  "test-threat": {
    accentHex: "#fb7185",
    accentRgb: "251 113 133",
    secondaryRgb: "245 158 11",
    waveformVariant: "choke",
  },
  "test-trial": {
    accentHex: "#f472b6",
    accentRgb: "244 114 182",
    secondaryRgb: "168 85 247",
    waveformVariant: "sakura",
  },
}

const KIND_FALLBACK: Record<MapKind, ThemePreset> = {
  main: {
    accentHex: "#38bdf8",
    accentRgb: "56 189 248",
    secondaryRgb: "99 102 241",
    waveformVariant: "sanctuary",
  },
  daily: {
    accentHex: "#34d399",
    accentRgb: "52 211 153",
    secondaryRgb: "56 189 248",
    waveformVariant: "farm",
  },
  weekly: {
    accentHex: "#eb2f77",
    accentRgb: "235 47 119",
    secondaryRgb: "168 85 247",
    waveformVariant: "boss",
  },
  season: {
    accentHex: "#facc15",
    accentRgb: "250 204 21",
    secondaryRgb: "235 47 119",
    waveformVariant: "sakura",
  },
}

const KIND_CODE_PREFIX: Record<MapKind, string> = {
  main: "CH",
  daily: "D",
  weekly: "W",
  season: "S",
}

const WATERMARK_BY_ID: Record<string, string> = {
  "story-prologue": "MP",
  "story-ch1": "727",
  "story-ch2": "SV",
  "story-ch3": "CH.03",
  "story-ch4": "CH.04",
  "story-ch5": "CH.05",
  "story-ch6": "CH.06",
  "story-ch7": "CH.07",
  "story-ch8": "CH.08",
  "placeholder-ch3": "CH.03",
  "placeholder-ch4": "CH.04",
  "placeholder-ch5": "CH.05",
  "placeholder-ch6": "CH.06",
  "placeholder-d2": "D.02",
  "placeholder-d3": "D.03",
  "placeholder-d4": "D.04",
  "placeholder-w2": "W.02",
  "placeholder-w3": "W.03",
  "placeholder-w4": "W.04",
  "test-daily": "FARM",
  "test-patrol": "PATROL",
  "test-threat": "THREAT",
  "test-trial": "TRIAL",
}

const CODE_BY_ID: Record<string, string> = {
  "story-prologue": "CH.00",
  "story-ch1": "CH.01",
  "story-ch2": "CH.02",
  "story-ch3": "CH.03",
  "story-ch4": "CH.04",
  "story-ch5": "CH.05",
  "story-ch6": "CH.06",
  "story-ch7": "CH.07",
  "story-ch8": "CH.08",
  "placeholder-ch3": "CH.03",
  "placeholder-ch4": "CH.04",
  "placeholder-ch5": "CH.05",
  "placeholder-ch6": "CH.06",
  "placeholder-d2": "D.02",
  "placeholder-d3": "D.03",
  "placeholder-d4": "D.04",
  "placeholder-w2": "W.02",
  "placeholder-w3": "W.03",
  "placeholder-w4": "W.04",
}

/** 从地图名里提取适合竖条展示的短标题（去掉「第 X 章 · 」等前缀） */
function extractShortTitle(name: string): string {
  const dotIdx = name.indexOf("·")
  if (dotIdx >= 0) {
    const tail = name.slice(dotIdx + 1).trim()
    if (tail.length > 0) return tail
  }
  return name.trim()
}

const TACTICAL_TIPS: Record<string, { difficultyTier: 0 | 1 | 2; difficultyTip: MessageKey; squadTip: MessageKey }> = {
  "story-prologue": { difficultyTier: 0, difficultyTip: "exp.tip.intro", squadTip: "exp.tip.squad.prologue" },
  "story-ch1": { difficultyTier: 1, difficultyTip: "exp.tip.ch1", squadTip: "exp.tip.squad.ch1" },
  "story-ch2": { difficultyTier: 2, difficultyTip: "exp.tip.ch2", squadTip: "exp.tip.squad.ch2" },
  "test-daily": { difficultyTier: 1, difficultyTip: "exp.tip.farm", squadTip: "exp.tip.squad.daily" },
  "test-patrol": { difficultyTier: 2, difficultyTip: "exp.tip.weeklyHard", squadTip: "exp.tip.squad.patrol" },
  "test-threat": { difficultyTier: 2, difficultyTip: "exp.tip.hard", squadTip: "exp.tip.squad.threat" },
  "test-trial": { difficultyTier: 2, difficultyTip: "exp.tip.trial", squadTip: "exp.tip.squad.trial" },
}

export function getMapWatermark(mapId: string, fallback = ""): string {
  return WATERMARK_BY_ID[mapId] ?? fallback
}

/** 章节背景纹理的样式和主色；只有地图 id 和类型时用（结算画面） */
export function chapterBackdropOf(mapId: string, kind: MapKind): { variant: WaveformVariant; accentHex: string } {
  const preset = PRESETS[mapId] ?? KIND_FALLBACK[kind]
  return { variant: preset.waveformVariant, accentHex: preset.accentHex }
}

export function getChapterVisual(map: MapListing, indexInKind: number): ChapterVisual {
  const preset = PRESETS[map.id] ?? KIND_FALLBACK[map.kind]
  const pad = String(indexInKind + 1).padStart(2, "0")
  const code = CODE_BY_ID[map.id] ?? `${KIND_CODE_PREFIX[map.kind]}.${pad}`
  const watermark = WATERMARK_BY_ID[map.id] ?? code
  const tips = TACTICAL_TIPS[map.id] ?? {
    difficultyTier: map.kind === "weekly" ? 2 : map.kind === "daily" ? 1 : 1,
    difficultyTip: map.kind === "weekly" ? "exp.tip.hard" : map.kind === "daily" ? "exp.tip.rotation" : "exp.tip.standard",
    squadTip: "exp.tip.squad.generic",
  }
  const squadVars = { main: map.maxSlots, bench: Math.max(0, map.deckSize - map.maxSlots) }

  return {
    code,
    shortTitle: extractShortTitle(mapName(map.id, map.name)),
    watermark,
    accentHex: preset.accentHex,
    accentSoft: `rgb(${preset.accentRgb} / 0.16)`,
    accentBorder: `rgb(${preset.accentRgb} / 0.48)`,
    ambientPrimary: `rgb(${preset.accentRgb} / 0.22)`,
    ambientSecondary: `rgb(${preset.secondaryRgb} / 0.18)`,
    waveformVariant: preset.waveformVariant,
    difficultyTier: tips.difficultyTier,
    difficultyTip: tips.difficultyTip,
    squadTip: tips.squadTip,
    squadVars,
  }
}
