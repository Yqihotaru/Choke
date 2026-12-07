import type { MapKind } from "@choke/shared/expedition/content"

import type { MapListing } from "@/flat/expedition/api"

export type WaveformVariant =
  | "mp"
  | "metronome"
  | "sv"
  | "choke"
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
  "placeholder-ch3": "CH.03",
  "placeholder-ch4": "CH.04",
  "placeholder-ch5": "CH.05",
  "placeholder-ch6": "CH.06",
  "test-daily": "FARM",
  "test-patrol": "PATROL",
  "test-threat": "THREAT",
  "test-trial": "TRIAL",
}

const CODE_BY_ID: Record<string, string> = {
  "story-prologue": "CH.00",
  "story-ch1": "CH.01",
  "story-ch2": "CH.02",
  "placeholder-ch3": "CH.03",
  "placeholder-ch4": "CH.04",
  "placeholder-ch5": "CH.05",
  "placeholder-ch6": "CH.06",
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

export function getMapWatermark(mapId: string, fallback = ""): string {
  return WATERMARK_BY_ID[mapId] ?? fallback
}

export function getChapterVisual(map: MapListing, indexInKind: number): ChapterVisual {
  const preset = PRESETS[map.id] ?? KIND_FALLBACK[map.kind]
  const pad = String(indexInKind + 1).padStart(2, "0")
  const code = CODE_BY_ID[map.id] ?? `${KIND_CODE_PREFIX[map.kind]}.${pad}`
  const watermark = WATERMARK_BY_ID[map.id] ?? code

  return {
    code,
    shortTitle: extractShortTitle(map.name),
    watermark,
    accentHex: preset.accentHex,
    accentSoft: `rgb(${preset.accentRgb} / 0.16)`,
    accentBorder: `rgb(${preset.accentRgb} / 0.48)`,
    ambientPrimary: `rgb(${preset.accentRgb} / 0.22)`,
    ambientSecondary: `rgb(${preset.secondaryRgb} / 0.18)`,
    waveformVariant: preset.waveformVariant,
  }
}
