import { and, eq, getTableColumns, isNull, lte, or, sql } from "drizzle-orm"

import {
  OSU_DAILY_SCORE_ORDER,
  isOsuDailyDay,
  osuDailyFor,
  type OsuDailyLeaderboard,
  type OsuDailyLeaderboardEntry,
} from "@choke/shared/osu-daily"
import { resetDayKey } from "@choke/shared/reset"

import { OSU_DAILY_CONTENT } from "./content"
import { db } from "./db/client"
import { cards, hiddenPlayers, osuDailyScores as scores, osuScoreClaims as claims, users } from "./db/schema"
import { scoreView } from "./osu-daily"
import { basicBeatmap } from "./osu-daily-beatmap"
import { TxAbort } from "./tx"

export async function getOsuDailyLeaderboard(
  userId: string, requestedDay?: string, now = Date.now(),
): Promise<OsuDailyLeaderboard> {
  const today = resetDayKey(now)
  const day = requestedDay ?? today
  if (!isOsuDailyDay(day) || day > today) throw new TxAbort(400, "invalid_day", "请选择今天或以前的有效日期")

  // 排除封存账号和后台隐藏的玩家后再编号。排序与 compareOsuDailyScores 一致。
  const order = sql.join(OSU_DAILY_SCORE_ORDER.map(([key, direction]) =>
    direction === "desc" ? sql`${scores[key]} desc nulls last` : sql`${scores[key]} asc`,
  ), sql`, `)
  const ranked = db.select({
    ...getTableColumns(scores),
    publicId: users.publicId,
    username: users.username,
    osuId: users.osuId,
    position: sql<number>`row_number() over (order by ${order})`.mapWith(Number).as("position"),
    total: sql<number>`count(*) over ()`.mapWith(Number).as("total"),
  }).from(scores)
    .innerJoin(users, eq(users.id, scores.userId))
    .leftJoin(hiddenPlayers, eq(hiddenPlayers.osuId, users.osuId))
    .where(and(eq(scores.dayKey, day), isNull(users.sealedAt), isNull(hiddenPlayers.osuId)))
    .as("ranked")

  // 先截取前 50 和本人，最多为 51 行按本体卡主键补国家。缺少本体卡不影响排名。
  const visible = db.select().from(ranked)
    .where(or(lte(ranked.position, 50), eq(ranked.userId, userId)))
    .limit(51)
    .as("visible")
  const hero = db.select({ id: cards.id, country: cards.country }).from(cards).as("hero")
  const rows = await db.select().from(visible)
    .leftJoin(hero, eq(hero.id, sql`'hero-' || ${visible.osuId}`))
    .orderBy(visible.position)
  const top: OsuDailyLeaderboardEntry[] = []
  let me: OsuDailyLeaderboardEntry | null = null
  for (const { visible: row, hero } of rows) {
    const { position, publicId, username, osuId } = row
    const item = { position, publicId, username, osuId, country: hero?.country ?? null, score: scoreView(row) }
    if (position <= 50) top.push(item)
    if (row.userId === userId) me = item
  }
  const first = rows[0]?.visible
  const beatmap = await boardBeatmap(day, first?.userId, userId)
  return { day, beatmap, top, me, total: first?.total ?? 0 }
}

/** 成绩记录的是实际难度。用玩家号和重置日查通过记录，才能还原当时推荐的谱面。 */
async function boardBeatmap(day: string, rankedUserId: string | undefined, viewerId: string) {
  if (!rankedUserId) {
    // 榜单可能没有公开成绩。按成绩表的日期索引找一人，否则尝试本人的旧通过记录。
    const [score] = await db.select({ userId: scores.userId }).from(scores).where(eq(scores.dayKey, day)).limit(1)
    rankedUserId = score?.userId ?? viewerId
  }
  const [record] = await db.select({ beatmapId: claims.beatmapId }).from(claims)
    .where(and(eq(claims.userId, rankedUserId), eq(claims.dayKey, day)))
    .orderBy(claims.createdAt, claims.scoreId)
    .limit(1)
  const entry = record
    ? OSU_DAILY_CONTENT.pool.find((e) => e.beatmapId === record.beatmapId)
      ?? { beatmapId: record.beatmapId, title: `谱面 #${record.beatmapId}` }
    : osuDailyFor(OSU_DAILY_CONTENT, day)
  return entry && basicBeatmap(entry)
}
