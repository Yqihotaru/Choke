import { useEffect, useId, useState, type CSSProperties } from "react"
import { GiCheckMark } from "react-icons/gi"
import {
  LuCalendarCheck,
  LuCalendarDays,
  LuCheck,
  LuChevronRight,
  LuStar,
} from "react-icons/lu"

import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { cue } from "@/flat/ui/cue"
import { prefersReducedMotion, restartAttr } from "@/flat/ui/motion"
import { RewardChips, rewardText } from "@/flat/ui/Rewards"
import { HitBurst, WbHead } from "@/flat/ui/Workbench"
import type { Translate } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questName } from "@/i18n/quests"
import type { QuestView, SignInDayView } from "@choke/shared/quests"

import type { QuestActions } from "./actions"
import { useDailyBoard } from "./DailyHead"
import { queueQuestJump } from "./jump"
import { LootReadout } from "./loot"
import { useQuests } from "./store"

import "./quests.css"

/** 打卡轨放几天、今天前面留几天：前三天、今天、后三天；月初月底不够就顺着往另一头挪 */
const TRACK_DAYS = 7
const TRACK_BEFORE = 3

/* 落印签到的编排（毫秒，R = 签到回包、总览刷新回来、今日格变成已签的那一刻）：
   今日格 ui-stamp-in 520ms；R+300 勾章落定，炸命中光环 + stamp 音；R+360 起冲击波推开今天之后的格子，
   明日格描边亮起；R+400 底栏换成「已签」浮现；R+480 claim 音。放完摘掉编排用的属性。
   整月上是二维涟漪：按和今日格的切比雪夫距离（行列差取大）每圈晚 40ms；七格轨上是一维，每格晚 30ms */
const STAMP_LAND_MS = 300
const QUAKE_AT_MS = 360
const QUAKE_GAP_MS = 30
const RIPPLE_GAP_MS = 40
const CLAIM_SFX_MS = 480
const STAMP_CLEAR_MS = 1200

/**
 * 这一格的状态类。签过的不管是不是特别日子都是绿勾；今天还没签的最显眼；
 * 其余的里面，金框（特别奖励）和压暗（已经漏签）可以叠在一起。
 */
function dayClass(day: SignInDayView, today: number): string {
  if (day.signed) return "is-signed"
  if (day.day === today) return "is-today"
  return [day.special && "is-special", day.day < today && "is-missed"]
    .filter(Boolean)
    .join(" ")
}

/** 读屏用：把颜色和勾说的那件事换成字 */
function dayStatus(day: SignInDayView, today: number, t: Translate): string {
  if (day.signed) return t("signin.stSigned")
  if (day.day === today) return t("signin.stToday")
  return day.day < today ? t("signin.stMissed") : t("signin.stFuture")
}

/** 一格完整的读屏文字：几号、状态、特别日、奖励清单 */
function dayLabel(day: SignInDayView, today: number, t: Translate): string {
  const rewards = rewardText(day.rewards)
  return `${t("signin.dayAria", {
    day: day.day,
    status: dayStatus(day, today, t),
    special: day.special ? t("signin.special") : "",
  })}${rewards ? `${t("common.listSep")}${rewards}` : ""}`
}

/** 整月小格。首页「今日」卡的那一排也用它 */
export function SignInDay({
  day,
  today,
  inTodayRow = false,
}: {
  day: SignInDayView
  /** 今天是本月第几天 */
  today: number
  /** 和今天在同一行 */
  inTodayRow?: boolean
}) {
  const t = useT()
  return (
    <li
      className={[
        "quests-signin__day",
        dayClass(day, today),
        inTodayRow && "is-today-row",
      ]
        .filter(Boolean)
        .join(" ")}
      title={t("signin.dayTitle", {
        day: day.day,
        rewards: rewardText(day.rewards),
      })}
      aria-label={t("signin.dayAria", {
        day: day.day,
        status: dayStatus(day, today, t),
        special: day.special ? t("signin.special") : "",
      })}
    >
      {day.signed ? (
        <GiCheckMark aria-hidden />
      ) : day.day === today ? (
        t("signin.todayMark")
      ) : (
        day.day
      )}
    </li>
  )
}

/** 落印那一刻今日格上的命中光环：特别日炸金色，平日炸翠绿 */
function StampBurst({
  seq,
  special,
  size,
}: {
  seq: number
  special: boolean
  size: number
}) {
  return (
    <HitBurst
      key={seq}
      className="signin-burst"
      color={special ? "var(--arc-gold)" : "var(--arc-good)"}
      size={size}
      delay={STAMP_LAND_MS}
    />
  )
}

/** 七格打卡轨上的一大格（窄屏 / 矮屏用）：日期 + 按种类合并的奖励小行，签过的右上角挂绿勾 */
function TrackDay({
  day,
  today,
  stampSeq,
  quake,
  next = false,
}: {
  day: SignInDayView
  today: number
  /** 刚签完的今日格：这一轮落印的序号（换序号重放光环）；其余格不传 */
  stampSeq?: number
  /** 落印时排在今日之后的第几格：冲击波按它错开；不在冲击波里不传 */
  quake?: number
  /** 今天已签时的明日格：描边亮成主题色 */
  next?: boolean
}) {
  const t = useT()
  return (
    <li
      className={["signin-track__day", dayClass(day, today), next && "is-next"]
        .filter(Boolean)
        .join(" ")}
      data-stamp={stampSeq !== undefined ? "" : undefined}
      data-quake={quake !== undefined ? "" : undefined}
      style={
        quake !== undefined
          ? ({
              "--quake-delay": `${QUAKE_AT_MS + quake * QUAKE_GAP_MS}ms`,
            } as CSSProperties)
          : undefined
      }
      title={t("signin.dayTitle", {
        day: day.day,
        rewards: rewardText(day.rewards),
      })}
      aria-label={dayLabel(day, today, t)}
    >
      <span className="signin-track__date arc-num" aria-hidden>
        {day.day === today && !day.signed ? t("signin.todayMark") : day.day}
      </span>
      <LootReadout lines={day.rewards} className="signin-track__loot" />
      {day.signed ? (
        <span className="signin-track__tick" aria-hidden>
          <LuCheck />
        </span>
      ) : (
        day.special && (
          <span className="signin-track__star" aria-hidden>
            <LuStar />
          </span>
        )
      )}
      {stampSeq !== undefined && (
        <StampBurst seq={stampSeq} special={day.special} size={96} />
      )}
    </li>
  )
}

/**
 * 整月上的一格：左上日期，右上状态章（已签绿勾 / 今 / 特别日星），底下合并后的奖励读数。
 * 今天没签的那格外面套一圈粉色接近圈游标环；过去漏签的只压暗，不挂角标、不用红色
 */
function MonthDay({
  day,
  today,
  stampSeq,
  ripple,
  next = false,
}: {
  day: SignInDayView
  today: number
  stampSeq?: number
  /** 落印涟漪：延迟和往外推的方向（只给今天之后的格子） */
  ripple?: { delay: number; x: number; y: number }
  next?: boolean
}) {
  const t = useT()
  const now = day.day === today && !day.signed
  return (
    <li
      className={[
        "signin-month__day",
        dayClass(day, today),
        day.special && "has-special",
        next && "is-next",
      ]
        .filter(Boolean)
        .join(" ")}
      data-stamp={stampSeq !== undefined ? "" : undefined}
      data-quake={ripple ? "" : undefined}
      style={
        ripple
          ? ({
              "--quake-delay": `${ripple.delay}ms`,
              "--qx": `${ripple.x * 3}px`,
              "--qy": `${ripple.y * 3}px`,
            } as CSSProperties)
          : undefined
      }
      title={t("signin.dayTitle", {
        day: day.day,
        rewards: rewardText(day.rewards),
      })}
      aria-label={dayLabel(day, today, t)}
      aria-current={day.day === today ? "date" : undefined}
    >
      <span className="signin-month__date arc-num" aria-hidden>
        {day.day}
      </span>
      <span className="signin-month__mark" aria-hidden>
        {day.signed ? (
          <LuCheck />
        ) : now ? (
          t("signin.todayMark")
        ) : day.special ? (
          <LuStar />
        ) : null}
      </span>
      <LootReadout lines={day.rewards} className="signin-month__loot" />
      {stampSeq !== undefined && (
        <StampBurst seq={stampSeq} special={day.special} size={88} />
      )}
    </li>
  )
}

/** 周一开头的整月网格：1 号前面补空格，行数（5 或 6）交给 CSS 平分可用高度 */
function SignInMonth({
  id,
  monthKey,
  today,
  days,
  signedToday,
  stamp,
}: {
  id?: string
  monthKey: string
  today: number
  days: readonly SignInDayView[]
  signedToday: boolean
  stamp: { seq: number; on: boolean }
}) {
  const t = useT()
  const [year, month] = monthKey.split("-").map(Number)
  // 1 号是周几（周一为 0），前面补空格
  const lead = (new Date(year!, month! - 1, 1).getDay() + 6) % 7
  const rows = Math.ceil((lead + days.length) / 7)
  const at = (dayNumber: number) => {
    const index = lead + dayNumber - 1
    return { row: Math.floor(index / 7), col: index % 7 }
  }
  const origin = at(today)
  return (
    <div
      id={id}
      className="signin-month"
      style={{ "--rows": rows } as CSSProperties}
    >
      <ol className="signin-month__week" aria-hidden>
        {t("signin.week")
          .split(" ")
          .map((name) => (
            <li key={name}>{name}</li>
          ))}
      </ol>
      <ol className="signin-month__grid">
        {Array.from({ length: lead }, (_, index) => (
          <li
            className="signin-month__blank"
            key={`blank-${index}`}
            aria-hidden
          />
        ))}
        {days.map((day) => {
          let ripple: { delay: number; x: number; y: number } | undefined
          if (stamp.on && day.day > today) {
            const { row, col } = at(day.day)
            const dx = col - origin.col
            const dy = row - origin.row
            ripple = {
              delay:
                QUAKE_AT_MS +
                Math.max(Math.abs(dx), Math.abs(dy)) * RIPPLE_GAP_MS,
              x: Math.sign(dx),
              y: Math.sign(dy),
            }
          }
          return (
            <MonthDay
              key={day.day}
              day={day}
              today={today}
              stampSeq={
                stamp.on && day.day === today && day.signed
                  ? stamp.seq
                  : undefined
              }
              ripple={ripple}
              next={signedToday && day.day === today + 1}
            />
          )
        })}
      </ol>
    </div>
  )
}

/** 区头右边的签到里程碑直链：取第一条可领、没有就取第一条没领的签到成就；点了去成就页并定位到那张卡 */
function SignInMilestone({ quests }: { quests: readonly QuestView[] }) {
  const t = useT()
  const locale = useLocale()
  const open = quests.filter((q) => q.event === "sign-in" && !q.claimed)
  const mile = open.find((q) => q.claimable) ?? open[0]
  if (!mile) return null
  const name = questName(mile.id, mile.name, locale)
  const progress = Math.min(mile.progress, mile.target)
  return (
    <Link
      className="signin-mile"
      data-ready={mile.claimable ? "" : undefined}
      to={FLAT_ROUTES.achievements}
      data-sfx="tab"
      aria-label={t("signin.mileAria", {
        name,
        progress,
        target: mile.target,
      })}
      onClick={() => queueQuestJump(mile.id)}
    >
      <span className="signin-mile__name">{name}</span>
      <span className="signin-mile__count arc-num">
        {mile.claimable ? t("signin.mileReady") : `${progress}/${mile.target}`}
      </span>
      <LuChevronRight aria-hidden />
    </Link>
  )
}

/**
 * 签到舞台：斜杠区头（标题 + 已签天数 + 下个特别日 + 签到里程碑直链）、整月日历、今天的奖励与签到键；签完收成一行轻量状态。
 * 定高双栏时整月直接铺在舞台上；窄屏 / 矮屏退回七格打卡轨（今天居中），「展开整月」原地换成整月。
 * 签到成功（今日格由没签变成已签）时页面亲自演落印：今日格盖章、光环、月历涟漪、底栏换状态，音效按毫秒预排。
 * 首次进来就已经签过的，什么都不演。actions 由页面传进来，和页面上别的领取按钮共用一个「正在进行」的状态。
 */
export function SignInCard({ actions }: { actions: QuestActions }) {
  const { data } = useQuests()
  const t = useT()
  const board = useDailyBoard()
  const [expanded, setExpanded] = useState(false)
  const titleId = useId()
  const monthId = useId()

  // 认「没签 → 签了」这一下：seen 起始就是挂载时的状态，所以进来时已签不会演
  const signedNow = data ? data.signIn.signedToday : null
  const [seen, setSeen] = useState(signedNow)
  const [stamp, setStamp] = useState({ seq: 0, on: false })
  if (signedNow !== null && signedNow !== seen) {
    setSeen(signedNow)
    if (seen === false && signedNow)
      setStamp((s) => ({ seq: s.seq + 1, on: true }))
  }

  // 落印的音效在回包那一刻一次排好（cue 走音频时钟）；减弱动效只留一声 claim。放完摘掉编排属性
  useEffect(() => {
    if (!stamp.on) return
    if (prefersReducedMotion()) cue("claim")
    else {
      cue("stamp", STAMP_LAND_MS)
      cue("claim", CLAIM_SFX_MS)
    }
    const timer = window.setTimeout(
      () => setStamp((s) => ({ ...s, on: false })),
      STAMP_CLEAR_MS
    )
    return () => window.clearTimeout(timer)
  }, [stamp.on, stamp.seq])

  if (!data) return null

  const { monthKey, today, signedToday, signedDays, days } = data.signIn
  const todayIndex = days.findIndex((day) => day.day === today)
  const todayView = todayIndex >= 0 ? days[todayIndex] : null
  const tomorrow = todayIndex >= 0 ? days[todayIndex + 1] : undefined
  const trackStart = Math.max(
    0,
    Math.min(Math.max(0, todayIndex) - TRACK_BEFORE, days.length - TRACK_DAYS)
  )
  const track = days.slice(trackStart, trackStart + TRACK_DAYS)
  const nextSpecial = days.find((day) => day.special && day.day > today)
  const month = Number(monthKey.slice(-2))
  const signing = actions.busy === "sign-in"
  const showMonth = board || expanded

  return (
    <section
      className="wb-zone quests-signin"
      data-mode={showMonth ? "month" : "track"}
      aria-labelledby={titleId}
    >
      <WbHead
        id={titleId}
        title={t("signin.title", { month })}
        count={
          <>
            {t("signin.signedBefore")}{" "}
            <b>
              <AnimatedNumber value={signedDays} />
            </b>{" "}
            {t("signin.signedAfter")}
          </>
        }
      >
        {nextSpecial && (
          <span
            className="signin-next arc-num"
            title={rewardText(nextSpecial.rewards)}
          >
            <LuStar aria-hidden />
            {t("signin.nextSpecial", { day: nextSpecial.day })}
          </span>
        )}
        <SignInMilestone quests={data.quests} />
        {!board && (
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm signin-expand"
            aria-expanded={expanded}
            aria-controls={monthId}
            data-sfx="toggle"
            onClick={() => setExpanded((open) => !open)}
          >
            <LuCalendarDays aria-hidden />
            {expanded ? t("signin.collapseMonth") : t("signin.expandMonth")}
          </button>
        )}
      </WbHead>

      {showMonth ? (
        <SignInMonth
          id={monthId}
          monthKey={monthKey}
          today={today}
          days={days}
          signedToday={signedToday}
          stamp={stamp}
        />
      ) : (
        <ol className="signin-track" id={monthId}>
          {track.map((day) => {
            const after = day.day - today - 1
            return (
              <TrackDay
                key={day.day}
                day={day}
                today={today}
                stampSeq={
                  stamp.on && day.day === today && day.signed
                    ? stamp.seq
                    : undefined
                }
                quake={stamp.on && after >= 0 ? after : undefined}
                next={signedToday && day.day === today + 1}
              />
            )
          })}
        </ol>
      )}

      {signedToday ? (
        <div
          className="quests-signin__done"
          role="status"
          data-rise={stamp.on ? "" : undefined}
        >
          <span className="quests-signin__state">
            <LuCheck aria-hidden />
            {tomorrow ? t("signin.doneShort") : t("signin.signedToday")}
          </span>
          {tomorrow && (
            <RewardChips lines={tomorrow.rewards} className="quest-rewards" />
          )}
        </div>
      ) : (
        <div className="quests-signin__foot">
          {todayView && (
            <div className="quests-signin__today">
              <span className="quests-signin__label">{t("signin.today")}</span>
              <RewardChips
                lines={todayView.rewards}
                className="quest-rewards"
              />
            </div>
          )}
          {/* 在途时不用 disabled（会压到半透明），改成 aria-busy + aria-disabled，让蓄能流光看得见 */}
          <button
            type="button"
            className="arc-btn arc-btn--claim arc-btn--lg quests-signin__go"
            disabled={actions.busy !== null && !signing}
            aria-busy={signing || undefined}
            aria-disabled={signing || undefined}
            onClick={(event) => {
              if (actions.busy !== null) return
              restartAttr(event.currentTarget, "data-flash")
              void actions.signIn()
            }}
          >
            <LuCalendarCheck aria-hidden />
            {signing ? t("common.signingIn") : t("common.signIn")}
          </button>
        </div>
      )}
    </section>
  )
}
