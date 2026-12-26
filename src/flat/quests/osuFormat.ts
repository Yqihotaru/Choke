import { getLocale } from "@/i18n/locale"
import {
  normalizeOsuRank,
  type OsuDailyMod,
  type OsuDailyView,
} from "@choke/shared/osu-daily"

export type DailyBeatmap = NonNullable<OsuDailyView["beatmap"]>

/** 曲名和艺术家：优先原文，其次罗马字；详情还没取到时只有一整串「艺术家 - 曲名」 */
export function songText(beatmap: DailyBeatmap): {
  title: string
  artist: string | null
} {
  const title = beatmap.titleUnicode || beatmap.titleRomanized
  return title
    ? { title, artist: beatmap.artistUnicode || beatmap.artist || null }
    : { title: beatmap.title, artist: null }
}

/** osu! 的单个难度页 */
export const beatmapUrl = (beatmapId: number) =>
  `https://osu.ppy.sh/beatmaps/${beatmapId}`

export const starText = (stars: number) => stars.toFixed(2)
export const accText = (accuracy: number) => `${accuracy.toFixed(2)}%`
export const ppNumber = (pp: number) =>
  pp.toLocaleString("en-US", { maximumFractionDigits: 1 })
/** 排行榜上固定一位小数，上下行的小数点才对得齐 */
export const ppFixed = (pp: number) =>
  pp.toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
export const rankText = (rank: string) => normalizeOsuRank(rank) ?? rank

/** 时长：3:05 */
export function lengthText(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

/** 变速 mod 不改设置时的倍率：和它一样就不用写出来 */
const DEFAULT_SPEED: Readonly<Record<string, number>> = {
  DT: 1.5,
  NC: 1.5,
  HT: 0.75,
  DC: 0.75,
}

/** 一个 mod；自定义倍速带上倍率，如 DT 1.3× */
export function modText({ acronym, settings }: OsuDailyMod): string {
  const speed = settings?.speed_change
  if (typeof speed !== "number" || speed === DEFAULT_SPEED[acronym])
    return acronym
  return `${acronym} ${Number(speed.toFixed(2))}×`
}

const HARDER = new Set("HR HD DT NC FL SD PF TC BL ST AC".split(" "))
const EASIER = new Set("EZ NF HT DC".split(" "))

/** mod 的类别，决定颜色：加难、减难、其他 */
export function modKind(acronym: string): "harder" | "easier" | "other" {
  if (HARDER.has(acronym)) return "harder"
  return EASIER.has(acronym) ? "easier" : "other"
}

/** 前一个重置日（YYYY-MM-DD） */
export const previousDay = (day: string) =>
  new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10)

/** 重置日（YYYY-MM-DD）写成「12月20日周日」/「Sun, Dec 20」 */
export function dayText(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return day
  return new Intl.DateTimeFormat(getLocale() === "en" ? "en-US" : "zh-CN", {
    month: "short",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  }).format(date)
}
