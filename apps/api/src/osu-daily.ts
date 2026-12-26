import { and, eq, inArray } from "drizzle-orm"

import {
  OSU_CHECK_COOLDOWN_SECONDS,
  compareOsuDailyScores,
  dayWindow,
  judgeScore,
  osuDailyFor,
  type OsuDailyScore,
  type OsuScore,
  type OsuDailyCheckResult,
  type OsuDailyView,
} from "@choke/shared/osu-daily"
import { nextReset, resetDayKey } from "@choke/shared/reset"

import { OSU_DAILY_CONTENT } from "./content"
import { db } from "./db/client"
import { osuDailyScores as scoresTable, osuScoreClaims, users } from "./db/schema"
import { clearDailyBeatmaps, dailyBeatmap } from "./osu-daily-beatmap"
import { osuApi } from "./osu-api"
import { recordQuestEvent } from "./quest-events"
import { TxAbort, type Tx } from "./tx"

/** 全服每分钟最多向 osu! 发多少次成绩请求（官方限频约 60 次，留出余量） */
const API_BUDGET_PER_MINUTE = 40

/** 每个玩家上次点「检查」的时间；只在内存里，重启后清空也无妨 */
const lastCheck = new Map<string, number>()
let apiCalls: number[] = []

/** 测试用：清空冷却和限频记录 */
export function resetOsuDailyState(): void {
  lastCheck.clear()
  clearDailyBeatmaps()
  apiCalls = []
}

function cooldownLeft(userId: string, now: number): number {
  const last = lastCheck.get(userId)
  if (last === undefined) return 0
  return Math.max(0, Math.ceil((last + OSU_CHECK_COOLDOWN_SECONDS * 1000 - now) / 1000))
}

function dailyRecord(userId: string, day: string, exec: Pick<typeof db, "select"> = db) {
  return exec
    .select({ score: scoresTable })
    .from(osuScoreClaims)
    .leftJoin(scoresTable, and(eq(scoresTable.userId, osuScoreClaims.userId), eq(scoresTable.dayKey, osuScoreClaims.dayKey)))
    .where(and(eq(osuScoreClaims.userId, userId), eq(osuScoreClaims.dayKey, day)))
    .limit(1)
}

export function scoreView(row: typeof scoresTable.$inferSelect): OsuDailyScore {
  const { scoreId, beatmapId, version, stars, accuracy, rank, pp, maxCombo, totalScore, statistics, perfectCombo, mods, endedAt } = row
  return {
    scoreId, beatmapId, version, stars, accuracy, rank, pp, maxCombo, totalScore,
    statistics, perfectCombo, mods, endedAt: endedAt.toISOString(),
  }
}

function candidate(
  score: OsuScore,
  map: NonNullable<OsuDailyView["beatmap"]>,
  best: OsuDailyScore | null,
): OsuDailyScore {
  const previous = score.id === best?.scoreId ? best : undefined
  const beatmapId = score.beatmap?.id ?? score.beatmap_id ?? previous?.beatmapId ?? map.beatmapId
  const difficulty = beatmapId === map.beatmapId ? map : map.difficulties?.find((d) => d.beatmapId === beatmapId)
  const stats = score.statistics
  return {
    scoreId: score.id,
    beatmapId,
    version: score.beatmap?.version ?? previous?.version ?? difficulty?.version ?? null,
    stars: score.beatmap?.difficulty_rating ?? previous?.stars ?? difficulty?.stars ?? null,
    accuracy: score.accuracy * 100,
    rank: score.rank,
    pp: score.pp ?? previous?.pp ?? null,
    maxCombo: score.max_combo ?? previous?.maxCombo ?? null,
    totalScore: score.total_score ?? previous?.totalScore ?? null,
    statistics: stats == null ? previous?.statistics ?? null : {
      great: stats.great ?? 0,
      ok: stats.ok ?? 0,
      meh: stats.meh ?? 0,
      miss: stats.miss ?? 0,
    },
    perfectCombo: score.is_perfect_combo ?? previous?.perfectCombo ?? null,
    mods: score.mods ?? previous?.mods ?? [],
    endedAt: new Date(score.ended_at).toISOString(),
  }
}

const rounded = (percent: number) => Math.round(percent * 100) / 100

export async function getOsuDaily(userId: string, now = Date.now()): Promise<OsuDailyView> {
  const day = resetDayKey(now)
  const entry = osuDailyFor(OSU_DAILY_CONTENT, day)
  const [beatmap, [record]] = await Promise.all([entry && dailyBeatmap(entry, now), dailyRecord(userId, day)])
  const best = record?.score
  return {
    day,
    beatmap,
    passed: !!record,
    ...(best && { bestAccuracy: rounded(best.accuracy), bestRank: best.rank, bestScoreToday: scoreView(best) }),
    cooldownSeconds: cooldownLeft(userId, now),
    resetsAt: new Date(nextReset("daily", now)).toISOString(),
  }
}

/** 保留所有已采用成绩的唯一占用记录，避免账号解绑后重复使用。老记录允许原玩家补齐详情。 */
async function reserveBestScore(
  tx: Tx, userId: string, day: string, beatmapId: number, candidates: OsuDailyScore[],
): Promise<OsuDailyScore | undefined> {
  if (!candidates.length) return
  const claims = await tx.select().from(osuScoreClaims)
    .where(inArray(osuScoreClaims.scoreId, candidates.map((score) => score.scoreId)))
  const taken = new Map(claims.map((claim) => [claim.scoreId, claim]))
  for (const score of candidates) {
    const claim = taken.get(score.scoreId)
    if (claim) {
      if (claim.userId === userId && claim.dayKey === day) return score
      continue
    }
    const inserted = await tx.insert(osuScoreClaims)
      .values({ scoreId: score.scoreId, userId, beatmapId, dayKey: day })
      .onConflictDoNothing()
      .returning({ scoreId: osuScoreClaims.scoreId })
    if (inserted.length) return score
  }
}

/** 每次都允许刷新成绩，只有当天第一次通过才推进成就。 */
export async function checkOsuDaily(userId: string, now = Date.now()): Promise<OsuDailyCheckResult> {
  const day = resetDayKey(now)
  const entry = osuDailyFor(OSU_DAILY_CONTENT, day)
  if (!entry) throw new TxAbort(404, "no_osu_daily", "今天没有推荐谱面")

  const binding = { osuId: users.osuId, sealedAt: users.sealedAt }
  const [user] = await db.select(binding).from(users).where(eq(users.id, userId)).limit(1)
  if (!user || user.sealedAt) throw new TxAbort(404, "not_found", "没有这个玩家")
  if (user.osuId == null) throw new TxAbort(400, "osu_not_linked", "需要用 osu! 账号登录才能检查成绩")

  const left = cooldownLeft(userId, now)
  if (left > 0) throw new TxAbort(429, "cooldown", `请 ${left} 秒后再检查`, { cooldownSeconds: left })
  apiCalls = apiCalls.filter((at) => at > now - 60_000)
  if (apiCalls.length >= API_BUDGET_PER_MINUTE) {
    throw new TxAbort(429, "osu_busy", "查询的人太多了，请稍后再试", { cooldownSeconds: 10 })
  }
  apiCalls.push(now)
  for (const [id, at] of lastCheck) {
    if (now - at >= OSU_CHECK_COOLDOWN_SECONDS * 1000) lastCheck.delete(id)
  }
  lastCheck.set(userId, now)

  function releaseCooldown() {
    if (lastCheck.get(userId) === now) lastCheck.delete(userId)
  }
  function unavailable(): never {
    releaseCooldown()
    throw new TxAbort(503, "osu_unavailable", "暂时连不上 osu!，请稍后再试")
  }
  const map = await dailyBeatmap(entry, now, "check").catch(unavailable)
  const { beatmapsetId } = map
  let scores
  try {
    const recent = beatmapsetId !== undefined ? await osuApi.userRecentScores?.(user.osuId) : null
    if (recent) {
      scores = recent.filter((s) => (s.beatmapset?.id ?? s.beatmap?.beatmapset_id) === beatmapsetId)
    } else {
      scores = await osuApi.userScoresOnBeatmap(entry.beatmapId, user.osuId)
    }
  } catch {
    return unavailable()
  }

  const window = dayWindow(now)
  const verdicts = scores.map((score) => ({ score, verdict: judgeScore(score, entry, window) }))
  const found = verdicts.filter(({ verdict }) => ["ok", "low-accuracy", "low-rank"].includes(verdict)).length
  const good = verdicts.filter(({ verdict }) => verdict === "ok")

  // 单难度有合格成绩可以通过，查空则无法排除玩家打过同一首歌的其他难度。
  if (beatmapsetId === undefined && !good.length) return unavailable()

  return db.transaction(async (tx): Promise<OsuDailyCheckResult> => {
    // 与绑定流程锁同一行，在锁内核对请求所属账号，再占用成绩。
    const [current] = await tx.select(binding).from(users).where(eq(users.id, userId)).for("update")
    if (!current || current.sealedAt || current.osuId !== user.osuId) {
      throw new TxAbort(409, "bind_stale", "账号绑定已变更，请刷新后再检查成绩")
    }
    const [existing] = await dailyRecord(userId, day, tx)
    const best = existing?.score ? scoreView(existing.score) : null
    // 旧最佳可能被重新计算。只有它不在本次结果里时，才用库里的旧值筛选。
    const refreshed = good.some(({ score }) => score.id === best?.scoreId)
    const candidates = good.map(({ score }) => candidate(score, map, best))
      .filter((score) => !best || refreshed || compareOsuDailyScores(score, best) < 0)
      .sort(compareOsuDailyScores)
    const score = await reserveBestScore(tx, userId, day, entry.beatmapId, candidates)
    if (score) {
      const values = { ...score, endedAt: new Date(score.endedAt), updatedAt: new Date(now) }
      await tx.insert(scoresTable).values({ ...values, userId, dayKey: day })
        .onConflictDoUpdate({ target: [scoresTable.dayKey, scoresTable.userId], set: values })
      // 已通过时前端根据 accuracy 判断是否刷新纪录，同一成绩补详情不触发提升提示。
      if (best?.scoreId === score.scoreId) return { passed: true, alreadyPassed: true }
      if (!existing) await recordQuestEvent(tx, userId, "osu-daily-pass", { now })
      return { passed: true, alreadyPassed: !!existing, accuracy: rounded(score.accuracy), rank: score.rank }
    }
    if (existing) return { passed: true, alreadyPassed: true }
    if (beatmapsetId === undefined) return unavailable()
    return { passed: false, reason: found > 0 ? "not-good-enough" : "no-score", found }
  }).catch((error: unknown) => {
    releaseCooldown()
    throw error
  })
}
