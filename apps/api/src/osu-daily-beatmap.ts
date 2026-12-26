import { songTitleOf, type OsuDailyEntry, type OsuDailyView } from "@choke/shared/osu-daily"

import { osuApi, type BeatmapDifficulty } from "./osu-api"

type Beatmap = NonNullable<OsuDailyView["beatmap"]>
type Cached = { value: Beatmap; retryAt: number; info?: Promise<void>; pending?: Promise<void> }

const cache = new Map<number, Cached>()
const RETRY_MS = 30_000

export function clearDailyBeatmaps() {
  cache.clear()
}

export function basicBeatmap(entry: OsuDailyEntry, beatmapsetId = entry.beatmapsetId): Beatmap {
  return {
    ...entry,
    title: songTitleOf(entry.title),
    url: `https://osu.ppy.sh/beatmaps/${entry.beatmapId}`,
    ...(beatmapsetId !== undefined && {
      beatmapsetId,
      url: `https://osu.ppy.sh/beatmapsets/${beatmapsetId}`,
      coverUrl: `https://assets.ppy.sh/beatmaps/${beatmapsetId}/covers/card@2x.jpg`,
    }),
  }
}

function difficultyStats(map: Partial<BeatmapDifficulty>) {
  return {
    ...(map.bpm != null && { bpm: map.bpm }),
    ...(map.total_length != null && { lengthSeconds: map.total_length }),
    ...(map.ar != null && { ar: map.ar }),
    ...(map.cs != null && { cs: map.cs }),
    ...(map.accuracy != null && { od: map.accuracy }),
    ...(map.drain != null && { hp: map.drain }),
    ...(map.max_combo != null && { maxCombo: map.max_combo }),
  }
}

async function loadInfo(entry: OsuDailyEntry, cached: Cached) {
  const info = await osuApi.getBeatmap?.(entry.beatmapId)
  if (!info) return
  const setId = entry.beatmapsetId ?? info.beatmapset_id
  const song = info.beatmapset
  // 先发布谱面集号，即使难度列表慢或失败，也能检查整首歌。
  cached.value = {
    ...basicBeatmap(entry, setId),
    titleRomanized: song?.title,
    titleUnicode: song?.title_unicode,
    artist: song?.artist,
    artistUnicode: song?.artist_unicode,
    creator: song?.creator,
    previewUrl: song?.preview_url?.replace(/^\/\//, "https://"),
    largeCoverUrl: song?.covers?.["cover@2x"] ?? song?.covers?.cover,
    version: info.version,
    stars: info.difficulty_rating,
    ...difficultyStats(info),
  }
}

async function loadDifficulties(cached: Cached) {
  const { beatmapsetId } = cached.value
  if (beatmapsetId === undefined) return
  const set = await osuApi.getBeatmapset?.(beatmapsetId)
  if (!set) return
  cached.value.difficulties = set.beatmaps
    .filter((map) => map.mode === "osu")
    .map((map) => ({
      beatmapId: map.id,
      version: map.version,
      stars: map.difficulty_rating,
      ...difficultyStats(map),
    }))
    .sort((a, b) => a.stars - b.stars || a.beatmapId - b.beatmapId)
  cached.retryAt = Infinity
}

/** 冷启动只短等详情，超时后继续在后台填充缓存。失败保留已拿到的字段。 */
export async function dailyBeatmap(entry: OsuDailyEntry, now: number, mode: "page" | "check" = "page"): Promise<Beatmap> {
  let cached = cache.get(entry.beatmapId)
  if (!cached) {
    if (cache.size >= 32) cache.delete(cache.keys().next().value!)
    cached = { value: basicBeatmap(entry), retryAt: 0 }
    cache.set(entry.beatmapId, cached)
  }
  // 检查成绩必须确认整首歌。只等谱面集号，跳过页面用的失败退避和短等待。
  if (mode === "check" && cached.value.beatmapsetId !== undefined) return cached.value
  if (!cached.pending && (mode === "check" || now >= cached.retryAt)) {
    cached.retryAt = now + RETRY_MS
    cached.info = loadInfo(entry, cached).catch(() => {})
    cached.pending = cached.info.then(() => loadDifficulties(cached)).catch(() => {}).finally(() => {
      cached.pending = undefined
    })
  }
  if (mode === "check") {
    await cached.info
  } else if (cached.pending) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([cached.pending, new Promise<void>((resolve) => { timer = setTimeout(resolve, 350) })])
    clearTimeout(timer)
  }
  return cached.value
}
