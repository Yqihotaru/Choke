import { useState, type ReactNode } from "react"
import { GiPodium } from "react-icons/gi"
import {
  LuChevronDown,
  LuChevronUp,
  LuExternalLink,
  LuStar,
  LuTriangleAlert,
} from "react-icons/lu"

import { flagUrl } from "@/card/data"
import { countryName } from "@/flat/cards/CardPages"
import { Avatar } from "@/flat/chat/parts"
import { formatAgo, useNow } from "@/flat/ui/time"
import { WbCount, WbHead } from "@/flat/ui/Workbench"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import type { ChatUserBrief } from "@choke/shared/chat"
import type {
  OsuDailyLeaderboard,
  OsuDailyLeaderboardEntry,
  OsuDailyMod,
} from "@choke/shared/osu-daily"

import { useDailyBoard } from "./DailyHead"
import {
  accText,
  dayText,
  modKind,
  modText,
  ppFixed,
  rankText,
  starText,
} from "./osuFormat"
import { OsuPlayerCard } from "./OsuPlayerCard"

/** 自然流里先列这么多名，其余点「展开」：手机上后面的内容不会被 50 行推得太远。定高时榜在自己框里滚，全部列出 */
const FOLDED_ROWS = 10
const GHOST_ROWS = Array.from({ length: FOLDED_ROWS }, (_, row) => row)

/** 四种判定，按从好到坏排；名字中英文都用 osu! 的原文 */
const HITS = ["great", "ok", "meh", "miss"] as const

/** 看哪天的榜。只分今天和昨天，具体日期由页面按服务端的今天去算 */
export type BoardPick = "today" | "yesterday"
const PICKS: readonly BoardPick[] = ["today", "yesterday"]

export function Stars({ stars }: { stars: number }) {
  const t = useT()
  const text = starText(stars)
  return (
    <span className="osu-star">
      <LuStar aria-hidden />
      <span className="arc-num" aria-hidden>
        {text}
      </span>
      <span className="arc-sr-only">{t("daily.starsAria", { n: text })}</span>
    </span>
  )
}

export function Mods({ mods }: { mods: readonly OsuDailyMod[] }) {
  return mods.map((mod) => (
    <span
      key={mod.acronym}
      className="osu-mod"
      data-kind={modKind(mod.acronym)}
    >
      {modText(mod)}
    </span>
  ))
}

/** 评级徽章：SS、S 是金色，带 HD / FL 打出来的（XH / SH）是银色 */
export function Grade({ rank }: { rank: string }) {
  return (
    <span className="osu-grade" data-rank={rank}>
      {rankText(rank)}
    </span>
  )
}

/** 「无 pp」：原因放在悬停提示和读屏文字里，不占版面 */
export function NoPp() {
  const t = useT()
  const why = t("daily.noPpNote")
  return (
    <span title={why}>
      {t("daily.noPp")}
      <span className="arc-sr-only"> {why}</span>
    </span>
  )
}

/** 排行榜：区头切「今天 / 昨天」。看昨天时在标题下写明是哪首歌 */
export function OsuBoard({
  which,
  canYesterday,
  board,
  error,
  refreshing,
  noSong,
  playUrl,
  onPick,
  onRetry,
}: {
  which: BoardPick
  /** 还不知道今天是哪天时，先不能切到昨天 */
  canYesterday: boolean
  board: OsuDailyLeaderboard | null
  error: string | null
  refreshing: boolean
  /** 今天没有推荐谱面，也就没有今日榜 */
  noSong: boolean
  /** 今天的谱面页，空榜时引导去打 */
  playUrl?: string
  onPick: (which: BoardPick) => void
  onRetry: () => void
}) {
  const t = useT()
  const past = which === "yesterday"
  return (
    <section
      className="wb-zone osu-page__board"
      data-wb-slot="aux"
      aria-label={t("daily.board")}
      aria-busy={refreshing || undefined}
    >
      <WbHead
        title={t("daily.board")}
        count={
          board && board.total > 0 ? (
            <WbCount
              text={t("daily.boardCount", { n: "{n}" })}
              n={
                <span className="arc-num">
                  {board.total.toLocaleString("en-US")}
                </span>
              }
            />
          ) : undefined
        }
      >
        <div
          className="arc-seg"
          role="group"
          aria-label={t("daily.boardPick")}
        >
          {PICKS.map((id) => (
            <button
              key={id}
              type="button"
              className="arc-seg__item"
              aria-pressed={id === which}
              disabled={id === "yesterday" && !canYesterday && !past}
              data-sfx="tab"
              onClick={() => onPick(id)}
            >
              {t(id === "today" ? "daily.today" : "daily.yesterday")}
            </button>
          ))}
        </div>
      </WbHead>
      {past && board?.beatmap && (
        <p className="osu-board__song">
          <time dateTime={board.day}>{dayText(board.day)}</time>
          <a
            href={board.beatmap.url}
            title={board.beatmap.title}
            target="_blank"
            rel="noreferrer"
          >
            {board.beatmap.title}
            <LuExternalLink aria-hidden />
          </a>
        </p>
      )}
      {/* 手上有榜、只是这次刷新没成：旧的照样显示，说一声 */}
      {board && error !== null && (
        <p className="osu-page__note" role="alert">
          {t("daily.boardStale")}{" "}
          <button type="button" className="osu-board__retry" onClick={onRetry}>
            {t("common.retry")}
          </button>
        </p>
      )}
      {!past && noSong ? (
        <BoardEmpty title={t("daily.boardNoSong")} />
      ) : board ? (
        board.top.length > 0 ? (
          <BoardRows key={board.day} board={board} />
        ) : (
          <BoardEmpty
            title={t(
              !past
                ? "daily.boardEmpty"
                : board.beatmap
                  ? "daily.boardEmptyPast"
                  : "daily.boardNoSongPast"
            )}
          >
            {!past && playUrl && (
              <div className="arc-empty__actions">
                <a
                  className="arc-btn"
                  href={playUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("osu.play")}
                </a>
              </div>
            )}
          </BoardEmpty>
        )
      ) : error !== null ? (
        <OsuLoadError
          title={t("daily.boardFail")}
          text={error}
          onRetry={onRetry}
        />
      ) : (
        <GhostRows label={t("daily.boardLoading")} />
      )}
    </section>
  )
}

function BoardEmpty({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className="arc-empty">
      <span className="arc-empty__icon" aria-hidden>
        <GiPodium />
      </span>
      <p className="arc-empty__title">{title}</p>
      {children}
    </div>
  )
}

/** 一块内容没取回来：说清是哪块，给「重试」 */
export function OsuLoadError({
  title,
  text,
  onRetry,
}: {
  title: string
  /** 具体原因；标题已经说清楚就不传 */
  text?: string
  onRetry: () => void
}) {
  const t = useT()
  return (
    <div className="arc-empty" role="alert">
      <span className="arc-empty__icon" aria-hidden>
        <LuTriangleAlert />
      </span>
      <p className="arc-empty__title">{title}</p>
      {text && <p className="arc-empty__text">{text}</p>}
      <div className="arc-empty__actions">
        <button type="button" className="arc-btn" onClick={onRetry}>
          {t("common.retry")}
        </button>
      </div>
    </div>
  )
}

/** 取数时的占位行：行高和真的行一样，静止的，不放流光 */
function GhostRows({ label }: { label: string }) {
  return (
    <div className="osu-board" role="status">
      <span className="arc-sr-only">{label}</span>
      <div className="osu-board__ghosts" aria-hidden>
        {GHOST_ROWS.map((row) => (
          <span key={row} className="osu-ghost" />
        ))}
      </div>
    </div>
  )
}

function BoardRows({ board }: { board: OsuDailyLeaderboard }) {
  const t = useT()
  const now = useNow(60_000)
  const [open, setOpen] = useState(false)
  const [player, setPlayer] = useState<ChatUserBrief | null>(null)
  const { top, me } = board
  const stage = useDailyBoard()
  const rows = stage || open ? top : top.slice(0, FOLDED_ROWS)
  // 自己不在列出来的这些行里（50 名以外，或者还没展开）：固定补在末尾
  const tail =
    me && !rows.some((entry) => entry.publicId === me.publicId) ? me : null
  return (
    <>
      <div className="osu-board">
        {/* 面板窄时样式把每行改排成两三行，浏览器会因此丢掉表格语义，所以 role 都写明 */}
        <table className="osu-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <Head col="pos">{t("daily.place")}</Head>
              <Head col="grade">{t("daily.rank")}</Head>
              <Head col="player">{t("daily.player")}</Head>
              <Head col="diff">{t("daily.diff")}</Head>
              <Head col="score">{t("daily.score")}</Head>
              <Head col="acc">{t("daily.accuracy")}</Head>
              <Head col="combo">{t("daily.combo")}</Head>
              {HITS.map((hit) => (
                <Head key={hit} col={hit}>
                  {hit.toUpperCase()}
                </Head>
              ))}
              <Head col="pp">PP</Head>
              <Head col="time">{t("daily.endedAt")}</Head>
              <Head col="mods">{t("daily.mods")}</Head>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((entry) => (
              <BoardRow
                key={entry.publicId}
                entry={entry}
                now={now}
                mine={entry.publicId === me?.publicId}
                onPlayer={setPlayer}
              />
            ))}
          </tbody>
          {tail && (
            <tbody role="rowgroup">
              <BoardRow entry={tail} now={now} mine onPlayer={setPlayer} />
            </tbody>
          )}
        </table>
      </div>
      {!stage && top.length > FOLDED_ROWS && (
        <button
          type="button"
          className="arc-btn arc-btn--sm osu-board__more"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <LuChevronUp aria-hidden /> : <LuChevronDown aria-hidden />}
          {open ? t("daily.collapse") : t("daily.expand", { n: top.length })}
        </button>
      )}
      {player && (
        <OsuPlayerCard
          key={player.publicId}
          player={player}
          onClose={() => setPlayer((current) => current?.publicId === player.publicId ? null : current)}
        />
      )}
    </>
  )
}

function Head({ col, children }: { col: string; children: ReactNode }) {
  return (
    <th role="columnheader" scope="col" data-col={col}>
      {children}
    </th>
  )
}

function Cell({
  col,
  mark,
  children,
}: {
  col: string
  /** 这一格要特别显示：full 是满分（准度 100%、全连），zero 是 0 个，none 是没有数据 */
  mark?: "full" | "zero" | "none"
  children: ReactNode
}) {
  return (
    <td role="cell" data-col={col} data-mark={mark}>
      {children}
    </td>
  )
}

function BoardRow({
  entry,
  now,
  mine,
  onPlayer,
}: {
  entry: OsuDailyLeaderboardEntry
  now: number
  mine: boolean
  onPlayer: (player: ChatUserBrief) => void
}) {
  const t = useT()
  const locale = useLocale()
  const { position, publicId, username, osuId, country, score } = entry
  const { accuracy, maxCombo, totalScore, statistics, pp, mods } = score
  const version = score.version ?? t("daily.unknownDiff")
  const endedAt = Date.parse(score.endedAt)
  return (
    <tr role="row" data-me={mine ? "" : undefined}>
      <Cell col="pos">
        <span
          className="osu-table__pos"
          data-top={position <= 3 ? "" : undefined}
        >
          {position}
        </span>
      </Cell>
      <Cell col="grade">
        <Grade rank={score.rank} />
      </Cell>
      <Cell col="player">
        <span className="osu-who">
          <Flag key={country} code={country} />
          <button
            type="button"
            className="osu-who__btn"
            title={t("daily.profileAria", { name: username })}
            onClick={() => onPlayer({ publicId, username, osuId })}
          >
            <Avatar name={username} osuId={osuId} />
            <b>{username}</b>
          </button>
          {mine && <span className="osu-tag">{t("daily.you")}</span>}
        </span>
      </Cell>
      <Cell col="diff">
        <span className="osu-table__diff">
          <span className="osu-diff-name" title={version}>
            {version}
          </span>
          {score.stars !== null && <Stars stars={score.stars} />}
        </span>
      </Cell>
      <Cell col="score" mark={totalScore === null ? "none" : undefined}>
        {totalScore === null ? "–" : totalScore.toLocaleString("en-US")}
      </Cell>
      <Cell col="acc" mark={accuracy >= 100 ? "full" : undefined}>
        {accText(accuracy)}
      </Cell>
      <Cell
        col="combo"
        mark={
          maxCombo === null ? "none" : score.perfectCombo ? "full" : undefined
        }
      >
        {maxCombo === null ? "–" : `${maxCombo.toLocaleString("en-US")}x`}
      </Cell>
      {HITS.map((hit) => (
        <Cell
          key={hit}
          col={hit}
          mark={
            !statistics ? "none" : statistics[hit] === 0 ? "zero" : undefined
          }
        >
          {statistics ? statistics[hit].toLocaleString("en-US") : "–"}
        </Cell>
      ))}
      <Cell col="pp" mark={pp === null ? "none" : undefined}>
        {pp === null ? (
          <NoPp />
        ) : (
          <>
            {ppFixed(pp)}
            {/* 有表头时单位写在表头里 */}
            <small className="osu-table__unit">pp</small>
          </>
        )}
      </Cell>
      <Cell col="time" mark={Number.isNaN(endedAt) ? "none" : undefined}>
        {Number.isNaN(endedAt) ? (
          "–"
        ) : (
          <time
            dateTime={score.endedAt}
            title={new Date(endedAt).toLocaleString(
              locale === "en" ? "en-US" : "zh-CN"
            )}
          >
            {formatAgo(now - endedAt)}
          </time>
        )}
      </Cell>
      <Cell col="mods" mark={mods.length === 0 ? "none" : undefined}>
        {mods.length === 0 ? (
          "–"
        ) : (
          <span className="osu-table__mods">
            <Mods mods={mods} />
          </span>
        )}
      </Cell>
    </tr>
  )
}

/** 国旗：没有国家或图片加载失败时留着空位，后面的名字仍然对齐 */
function Flag({ code }: { code: string | null }) {
  const locale = useLocale()
  const [failed, setFailed] = useState(false)
  const src = failed ? null : flagUrl(code ?? undefined)
  const name = code && src ? countryName(code.toUpperCase(), locale) : ""
  return (
    <span className="osu-flag">
      {src && (
        <img
          src={src}
          alt={name}
          title={name}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}
