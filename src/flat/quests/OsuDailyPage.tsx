import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { GiCompactDisc, GiPlayButton } from "react-icons/gi"
import {
  LuArrowLeft,
  LuCheck,
  LuClock,
  LuChevronLeft,
  LuChevronRight,
  LuLink,
  LuTarget,
} from "react-icons/lu"

import { fetchOsuDailyLeaderboard } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { useStickyData } from "@/flat/ui/motion"
import { formatLeft, useNow } from "@/flat/ui/time"
import { useResource } from "@/flat/ui/useResource"
import { WbHead } from "@/flat/ui/Workbench"
import { useT } from "@/i18n/messages"
import type {
  OsuDailyDifficulty,
  OsuDailyScore,
  OsuDailyView,
} from "@choke/shared/osu-daily"

import { useDailyBoard } from "./DailyHead"
import {
  Grade,
  Mods,
  NoPp,
  OsuBoard,
  OsuLoadError,
  Stars,
  type BoardPick,
} from "./OsuBoard"
import {
  accText,
  beatmapUrl,
  lengthText,
  ppNumber,
  previousDay,
  songText,
  type DailyBeatmap,
} from "./osuFormat"
import {
  OsuCheckButton,
  OsuClaimButton,
  OsuMiles,
  OsuMilesCount,
} from "./osuParts"
import { OsuPreview } from "./OsuPreview"
import { getOsuDaily, patchOsuDaily } from "./osuDailyStore"
import { refreshQuestsUnlessPending, useQuests } from "./store"
import {
  useOsuDaily,
  useOsuMilestones,
  type OsuDaily,
  type OsuMilestones,
} from "./useOsuDaily"

import "./quests.css"
import "./osu-daily-page.css"

/**
 * 推歌页（/daily）：任务下面的一页，从任务页的推歌卡和首页小条进来。
 * 宽 ≥900 且高 ≥640 时一屏看全，两行两列：今天的歌 | 全部难度，排行榜 | 打歌里程碑；榜和难度各自在框里滚。
 * 这时返回按钮压在封面左上角，换歌倒计时和条件排一行。
 * 其余尺寸按 DOM 顺序自然往下排：返回条、今天的歌、排行榜、全部难度、里程碑；定高时的位置只由样式里的区域名决定。
 * 没解锁任务时由外壳统一挡住，不会渲染到这里。
 */
export function OsuDailyPage() {
  const { user } = useFlat()
  const t = useT()
  // 进来时读一次就定下：退场那一小段地址已经换掉，返回按钮上的字不能跟着变
  const [fromHome] = useState(
    () => new URLSearchParams(window.location.search).get("from") === "home"
  )
  const osu = useOsuDaily({ fillDetails: true })
  const goals = useOsuMilestones()
  const stage = useDailyBoard()
  const quests = useQuests()
  const { view: dailyView, reload, scoreRev, expiredDay } = osu
  /** 点过「今天 / 昨天」的哪一个；没点过是 null。只记这个，不记日期：跨过 4 点「昨天」会跟着变 */
  const [pick, setPick] = useState<BoardPick | null>(null)

  // 今日榜一直留着：正看着昨天时，成绩变了照样刷新，切回来不用等
  const loadToday = useCallback(
    (signal: AbortSignal) => fetchOsuDailyLeaderboard(user.id, null, signal),
    [user.id]
  )
  const todayRes = useResource(loadToday)
  const todayLast = useStickyData(todayRes.data).data
  const reloadToday = todayRes.reload
  const boardDay = todayLast?.day ?? null
  // 换歌以后，昨天取的「今日榜」不能接着用
  const boardStale =
    boardDay !== null && (dailyView
      ? boardDay < dailyView.day
      : expiredDay !== null && boardDay <= expiredDay)
  const todayBoard = boardStale ? null : todayLast

  // 榜先换日时，主区也先撤下旧歌，避免显示新榜和旧成绩。
  const songStale = dailyView !== null && boardDay !== null && boardDay > dailyView.day
  const view = songStale ? null : dailyView
  // 今天是哪天只听服务端的：歌和今日榜里取较新的那个，都没有就是 null
  const songDay = view?.day ?? null
  const freshDay = todayBoard?.day ?? null
  const today =
    songDay !== null && (freshDay === null || songDay > freshDay)
      ? songDay
      : freshDay
  const yesterday = today === null ? null : previousDay(today)

  const noSong = todayBoard ? todayBoard.beatmap === null : view?.beatmap === null
  // 今天没有歌就没有今日榜，先给看昨天的
  const which: BoardPick = pick ?? (noSong ? "yesterday" : "today")

  // 换到别处或者日期变了，上一个请求会被取消；回来的榜还要对得上日期才显示
  const loadYesterday = useMemo(
    () =>
      which === "yesterday" && yesterday !== null
        ? (signal: AbortSignal) =>
            fetchOsuDailyLeaderboard(user.id, yesterday, signal)
        : null,
    [user.id, which, yesterday]
  )
  const pastRes = useResource(loadYesterday)
  const pastLast = useStickyData(pastRes.data).data
  const pastBoard =
    pastLast !== null && pastLast.day === yesterday ? pastLast : null

  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  // 撤下旧歌时就重取今日榜；新歌到了而榜还旧，再取一次（本机可能比服务端先过点）。
  useEffect(() => {
    if (boardStale) reloadToday()
  }, [boardStale, dailyView?.day, reloadToday])
  // 服务端先返回了新一天的榜时，其他页面共用的旧歌也要撤下。
  useEffect(() => {
    if (!songStale || boardDay === null) return
    const current = getOsuDaily(user.id).view
    if (!current || current.day >= boardDay) return
    patchOsuDaily(user.id, { view: null, expiredDay: current.day, failed: false })
    void reload()
  }, [boardDay, songStale, reload, user.id])

  // 跨 4 点才收到检查结果时，变动的成绩也可能出现在昨天榜。
  const seenRev = useRef(scoreRev)
  const reloadPast = pastRes.reload
  useEffect(() => {
    if (seenRev.current === scoreRev) return
    seenRev.current = scoreRev
    reloadToday()
    if (loadYesterday) reloadPast()
  }, [scoreRev, reloadToday, loadYesterday, reloadPast])

  /** 今天的歌重试时，今日榜要是也没取回来就一起重试 */
  const retryToday = () => {
    void reload()
    if (todayRes.error !== null) reloadToday()
  }

  const pickBoard = (next: BoardPick) => {
    if (next === which) return
    setPick(next)
    // 切回今天顺便取一次新的，别人可能又上榜了；取回来之前先显示手上的
    if (next === "today") reloadToday()
  }

  // 看着昨天、却连今天是哪天都还不知道（刚换歌又没取回来）：说的是今天那边的状态，重试也从那边来
  const boardRes =
    which === "yesterday" && yesterday !== null ? pastRes : todayRes

  const beatmap = view?.beatmap ?? null
  const diffs = beatmap?.difficulties ?? []
  const [choice, setChoice] = useState<{ day: string; id: number } | null>(null)
  const played = view?.bestScoreToday?.beatmapId
  const wanted = choice && choice.day === songDay ? choice.id : played
  const selected =
    diffs.find((d) => d.beatmapId === wanted) ??
    diffs.find((d) => d.beatmapId === beatmap?.beatmapId)
  const playUrl = selected ? beatmapUrl(selected.beatmapId) : beatmap?.url
  const selectDiff = (id: number) => {
    if (songDay) setChoice({ day: songDay, id })
  }
  // 定高时数据还在路上就先占住右边那一格，取回来时四块板不跳
  const diffsPending = stage && view === null && !osu.failed
  const milesPending = stage && quests.data === null && quests.error === null

  return (
    <section
      className="arc-page wb-page osu-page"
      data-wb="daily"
      data-diffs={diffs.length > 0 || diffsPending ? "" : undefined}
      data-miles={goals.miles.length > 0 || milesPending ? "" : undefined}
      aria-label={t("nav.daily")}
    >
      <h1 className="arc-sr-only">{t("nav.daily")}</h1>
      {/* 定高时它压在今天的歌上，跟着那块板一起进退场 */}
      <div className="osu-page__top" data-wb-slot={stage ? "main" : "head"}>
        <Link
          className="arc-btn arc-btn--sm"
          to={fromHome ? FLAT_ROUTES.home : FLAT_ROUTES.quests}
        >
          <LuArrowLeft aria-hidden />
          {t(fromHome ? "daily.backHome" : "daily.backQuests")}
        </Link>
        {!stage && view && <NextSong resetsAt={view.resetsAt} />}
      </div>
      {/* 今天的歌没取回来只影响这一块，下面的排行榜自己取自己的 */}
      {osu.failed ? (
        <div className="osu-page__today" data-wb-slot="main">
          <OsuLoadError title={t("daily.loadFail")} onRetry={retryToday} />
        </div>
      ) : view === null ? (
        <div
          className="wb-zone osu-page__today osu-page__hero"
          data-wb-slot="main"
          role="status"
        >
          <span className="arc-sr-only">{t("daily.loading")}</span>
          <span className="osu-ghost osu-page__cover" aria-hidden />
          <span className="osu-ghosts" aria-hidden>
            <span className="osu-ghost" />
            <span className="osu-ghost" />
            <span className="osu-ghost" />
          </span>
        </div>
      ) : beatmap ? (
        <TodaySong
          key={view.day}
          osu={osu}
          view={view}
          beatmap={beatmap}
          playUrl={playUrl ?? beatmap.url}
          stats={
            <SongStats
              beatmap={selected ?? beatmap}
              diffs={diffs}
              onSelect={selectDiff}
            />
          }
          next={stage && <NextSong resetsAt={view.resetsAt} />}
          goals={goals}
          onCheck={() => void osu.check()}
        />
      ) : (
        <div className="osu-page__today arc-empty" data-wb-slot="main">
          <span className="arc-empty__icon" aria-hidden>
            <GiCompactDisc />
          </span>
          {/* 播报只圈标题：倒计时一直在变，不能跟着念 */}
          <p className="arc-empty__title" role="status">
            {t("daily.empty")}
          </p>
          {stage && <NextSong resetsAt={view.resetsAt} />}
        </div>
      )}

      <div
        className="osu-page__grid"
        data-side={diffs.length > 0 ? "" : undefined}
      >
        <OsuBoard
          which={which}
          canYesterday={yesterday !== null}
          board={which === "today" ? todayBoard : pastBoard}
          error={boardRes.error}
          refreshing={boardRes.loading}
          noSong={noSong}
          playUrl={playUrl}
          onPick={pickBoard}
          onRetry={boardRes === pastRes ? pastRes.reload : retryToday}
        />
        {diffs.length > 0 && (
          <Difficulties
            diffs={diffs}
            played={played}
            selected={selected?.beatmapId}
            onSelect={selectDiff}
          />
        )}
        {diffsPending && <SideGhost className="osu-page__diffs" slot="focus" />}
      </div>
      {goals.miles.length > 0 && (
        <section className="wb-zone osu-page__miles" data-wb-slot="aux">
          <WbHead
            title={t("osu.milesTitle")}
            count={<OsuMilesCount passes={goals.passes} miles={goals.miles} />}
          />
          <OsuMiles {...goals} detailed />
        </section>
      )}
      {milesPending && <SideGhost className="osu-page__miles" slot="aux" />}
    </section>
  )
}

/** 右边两块板的占位，只在定高时用 */
function SideGhost({
  className,
  slot,
}: {
  className: string
  slot: "focus" | "aux"
}) {
  return (
    <div className={`wb-zone ${className}`} data-wb-slot={slot} aria-hidden>
      <span className="osu-ghosts">
        <span className="osu-ghost" />
        <span className="osu-ghost" />
        <span className="osu-ghost" />
      </span>
    </div>
  )
}

/** 换歌倒计时：秒表关在这个小组件里，整页不用跟着每秒重画 */
function NextSong({ resetsAt }: { resetsAt: string }) {
  const t = useT()
  const left = Date.parse(resetsAt) - useNow(1000)
  if (Number.isNaN(left)) return null
  return (
    <span className="osu-page__next arc-num">
      <LuClock aria-hidden />
      {left > 0
        ? t("daily.nextIn", { left: formatLeft(left) })
        : t("daily.changing")}
    </span>
  )
}

/** 今天的歌 + 该做什么 + 我今天的成绩 */
function TodaySong({
  osu,
  view,
  beatmap,
  playUrl,
  stats,
  next,
  goals,
  onCheck,
}: {
  osu: OsuDaily
  view: OsuDailyView
  beatmap: DailyBeatmap
  playUrl: string
  stats: ReactNode
  /** 换歌倒计时：只有定高时放在条件这一行 */
  next: ReactNode
  goals: OsuMilestones
  onCheck: () => void
}) {
  const { progress } = useFlat()
  const t = useT()
  const linked = progress.linkedAccount
  const { passed } = view
  const { title, artist } = songText(beatmap)

  const rules: string[] = []
  if (beatmap.minAccuracy !== undefined)
    rules.push(t("osu.ruleAcc", { n: beatmap.minAccuracy }))
  if (beatmap.minRank !== undefined)
    rules.push(t("osu.ruleRank", { rank: beatmap.minRank }))

  return (
    <section
      className="wb-zone osu-page__today osu-page__hero"
      data-wb-slot="main"
      aria-label={title}
    >
      <div className="osu-page__cover">
        <Cover beatmap={beatmap} />
        <span className="osu-page__scrim" aria-hidden />
        {passed && (
          <span className="osu-page__passed">
            <LuCheck aria-hidden />
            {t("osu.passedToday")}
          </span>
        )}
        <div className="osu-page__caption">
          <h2 className="osu-page__song" title={title}>
            {title}
          </h2>
          {artist && <p className="osu-page__artist">{artist}</p>}
          {beatmap.creator && (
            <p className="osu-page__mapper">
              {t("daily.mapper", { name: beatmap.creator })}
            </p>
          )}
          {beatmap.previewUrl && (
            <OsuPreview key={beatmap.previewUrl} url={beatmap.previewUrl} />
          )}
        </div>
      </div>

      <div className="osu-page__info">
        <div className="osu-page__todo">
          {stats}
          <div className="osu-page__rulebar">
            {!passed && (
              <p className="osu-page__rule">
                <LuTarget aria-hidden />
                {rules.length > 0
                  ? rules.join(t("common.listSep"))
                  : t("daily.rule")}
              </p>
            )}
            {next}
          </div>
          <div className="osu-page__actions">
            {goals.next?.claimable && (
              <OsuClaimButton osu={osu} quest={goals.next} />
            )}
            {!linked && (
              <Link
                className="arc-btn arc-btn--primary"
                to={FLAT_ROUTES.account}
              >
                <LuLink aria-hidden />
                {t("osu.bind")}
              </Link>
            )}
            <a
              className={
                linked && !passed ? "arc-btn arc-btn--primary" : "arc-btn"
              }
              href={playUrl}
              target="_blank"
              rel="noreferrer"
            >
              <GiPlayButton aria-hidden />
              {t("osu.play")}
            </a>
            {linked && <OsuCheckButton osu={osu} onCheck={onCheck} />}
          </div>
        </div>
        <MyScore
          passed={passed}
          score={view.bestScoreToday}
          linked={linked}
          beatmap={beatmap}
        />
      </div>
    </section>
  )
}

/** 先用大封面，加载失败退回小封面，再不行就是音盘底图 */
function Cover({ beatmap }: { beatmap: DailyBeatmap }) {
  const [broken, setBroken] = useState<readonly string[]>([])
  const src = [beatmap.largeCoverUrl, beatmap.coverUrl].find(
    (url): url is string => !!url && !broken.includes(url)
  )
  return src ? (
    <img
      className="osu-page__img"
      src={src}
      alt=""
      onError={() => setBroken((list) => [...list, src])}
    />
  ) : (
    <span className="osu-page__disc" aria-hidden>
      <GiCompactDisc />
    </span>
  )
}

/** 一个难度的名字、星级和它的数据，收成一组；没取到的那几项不列，一项都没有就整块不出现 */
function SongStats({
  beatmap,
  diffs,
  onSelect,
}: {
  beatmap: DailyBeatmap | OsuDailyDifficulty
  diffs: readonly OsuDailyDifficulty[]
  onSelect: (id: number) => void
}) {
  const index = diffs.findIndex((d) => d.beatmapId === beatmap.beatmapId)
  const prev = diffs[index - 1]
  const next = diffs[index + 1]
  const t = useT()
  const { version, stars, bpm, lengthSeconds, maxCombo, ar, cs, od, hp } =
    beatmap
  const stats: { label: string; value: string | undefined }[] = []
  const add = (
    label: string,
    value: number | undefined,
    format: (value: number) => string = (n) => String(Number(n.toFixed(1)))
  ) => {
    stats.push({
      label,
      value: value === undefined ? undefined : format(value),
    })
  }
  add("BPM", bpm)
  add(t("daily.length"), lengthSeconds, lengthText)
  add(t("daily.maxCombo"), maxCombo, (n) => `${n.toLocaleString("en-US")}x`)
  add("AR", ar)
  add("CS", cs)
  add("OD", od)
  add("HP", hp)
  const named = !!version || stars !== undefined
  const hasStats = stats.some((stat) => stat.value !== undefined)
  if (!named && !hasStats) return null
  return (
    <div className="osu-page__diff" id="daily-difficulty" tabIndex={-1}>
      {named && (
        <p className="osu-page__diff-name">
          {diffs.length > 1 && (
            <span className="osu-page__steps">
              <button
                type="button"
                aria-label={t("daily.prevDiff")}
                disabled={!prev}
                onClick={() => onSelect(prev.beatmapId)}
              >
                <LuChevronLeft aria-hidden />
              </button>
              <button
                type="button"
                aria-label={t("daily.nextDiff")}
                disabled={!next}
                onClick={() => onSelect(next.beatmapId)}
              >
                <LuChevronRight aria-hidden />
              </button>
            </span>
          )}
          {version && (
            <b title={version} aria-live="polite">
              {version}
            </b>
          )}
          {stars !== undefined && <Stars stars={stars} />}
        </p>
      )}
      {hasStats && (
        <dl
          className="osu-page__stats"
          aria-label={version || t("daily.stats")}
        >
          {stats.map(({ label, value }) =>
            value === undefined ? (
              <div key={label} aria-hidden />
            ) : (
              <Fact key={label} label={label}>
                {value}
              </Fact>
            )
          )}
        </dl>
      )}
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="arc-num">{children}</dd>
    </div>
  )
}

function MyScore({
  passed,
  score,
  linked,
  beatmap,
}: {
  passed: boolean
  /** 旧的通过记录可能没有详情 */
  score: OsuDailyScore | undefined
  linked: boolean
  beatmap: DailyBeatmap
}) {
  const t = useT()
  // 成绩始终对照实际打过的难度，不跟随上方选择
  const fullCombo =
    score?.beatmapId === beatmap.beatmapId
      ? beatmap.maxCombo
      : beatmap.difficulties?.find((d) => d.beatmapId === score?.beatmapId)
          ?.maxCombo
  return (
    <div className="osu-page__mine" data-passed={passed ? "" : undefined}>
      <h3>{t("daily.mine")}</h3>
      {score ? (
        <>
          <dl className="osu-page__stats">
            <Fact label="pp">
              {score.pp === null ? <NoPp /> : ppNumber(score.pp)}
            </Fact>
            <Fact label={t("daily.accuracy")}>{accText(score.accuracy)}</Fact>
            <Fact label={t("daily.rank")}>
              <Grade rank={score.rank} />
            </Fact>
            {score.maxCombo !== null && (
              <Fact label={t("daily.combo")}>
                {score.maxCombo.toLocaleString("en-US")}
                {fullCombo !== undefined &&
                  `/${fullCombo.toLocaleString("en-US")}`}
                x
              </Fact>
            )}
            {score.totalScore !== null && (
              <Fact label={t("daily.score")}>
                {score.totalScore.toLocaleString("en-US")}
              </Fact>
            )}
          </dl>
          <p className="osu-page__played">
            <span className="osu-diff-name">
              {score.version ?? t("daily.unknownDiff")}
            </span>
            {score.stars !== null && <Stars stars={score.stars} />}
            <Mods mods={score.mods} />
          </p>
        </>
      ) : (
        <p className="osu-page__note">
          {t(
            passed
              ? "daily.mineOld"
              : linked
                ? "daily.mineNone"
                : "daily.mineNoneUnlinked"
          )}
        </p>
      )}
    </div>
  )
}

/** 全部难度：服务端已经按星级从低到高排好 */
function Difficulties({
  diffs,
  played,
  selected,
  onSelect,
}: {
  diffs: readonly OsuDailyDifficulty[]
  selected: number | undefined
  onSelect: (id: number) => void
  played: number | undefined
}) {
  const t = useT()
  const list = useRef<HTMLUListElement>(null)
  // 定高时难度在自己框里滚：进来、换选中、框变矮，都让选中的那个露出来。只动这个列表，不带着外层滚
  useEffect(() => {
    const box = list.current
    if (!box) return
    const observer = new ResizeObserver(() => {
      const item = box.querySelector('[aria-pressed="true"]')
      if (!item || box.scrollHeight <= box.clientHeight) return
      const view = box.getBoundingClientRect()
      const { top, bottom } = item.getBoundingClientRect()
      if (top < view.top) box.scrollTop -= view.top - top
      else if (bottom > view.bottom) box.scrollTop += bottom - view.bottom
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [selected])
  return (
    <section className="wb-zone osu-page__diffs" data-wb-slot="focus">
      <WbHead
        title={t("daily.diffs")}
        count={t("daily.diffsCount", { n: diffs.length })}
      />
      <ul ref={list} className="osu-diffs">
        {diffs.map((diff) => (
          <li key={diff.beatmapId}>
            <button
              type="button"
              className="osu-diff"
              aria-pressed={diff.beatmapId === selected}
              onClick={() => {
                onSelect(diff.beatmapId)
                if (window.matchMedia("(min-width: 900px)").matches) return
                const target = document.getElementById("daily-difficulty")
                target?.focus({ preventScroll: true })
                target?.scrollIntoView({
                  block: "center",
                  behavior: window.matchMedia(
                    "(prefers-reduced-motion: reduce)"
                  ).matches
                    ? "instant"
                    : "smooth",
                })
              }}
            >
              <Stars stars={diff.stars} />
              <span className="osu-diff__name">{diff.version}</span>
              {diff.beatmapId === played && (
                <span className="osu-tag osu-tag--good">
                  <LuCheck aria-hidden />
                  {t("daily.tagPlayed")}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
