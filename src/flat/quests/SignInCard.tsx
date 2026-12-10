import { useId, useState, type CSSProperties } from "react"
import type { IconType } from "react-icons"
import {
  GiCardRandom,
  GiCheckMark,
  GiCrystalShine,
  GiCutDiamond,
  GiOpenTreasureChest,
  GiTwoCoins,
  GiUpgrade,
} from "react-icons/gi"
import {
  LuCalendarCheck,
  LuCalendarDays,
  LuCheck,
  LuStar,
} from "react-icons/lu"

import { FlatDialog } from "@/flat/ui/FlatDialog"
import { RewardChips, rewardText } from "@/flat/ui/Rewards"
import type { Translate } from "@/i18n/labels"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import type { MailAttachmentLine } from "@choke/shared/mail"
import type { SignInDayView } from "@choke/shared/quests"

import type { QuestActions } from "./actions"
import { useQuests } from "./store"

import "./quests.css"

/** 打卡轨放几天、今天前面留几天：前三天、今天、后三天；月初月底不够就顺着往另一头挪 */
const TRACK_DAYS = 7
const TRACK_BEFORE = 3

/** 漏签格角上的小标识：只说「这天过去了」，不渲染失败感；文案表里还没有，先写在这里 */
const PAST: Record<Locale, string> = { zh: "已过", en: "Past" }

/** 奖励行的图标，和 Rewards.tsx 的小签同一套 */
const LINE_ICON: Record<MailAttachmentLine["kind"], IconType> = {
  coins: GiTwoCoins,
  essence: GiCutDiamond,
  playerExp: GiUpgrade,
  item: GiCrystalShine,
  pack: GiOpenTreasureChest,
  card: GiCardRandom,
}

/**
 * 这一格的状态类。签过的不管是不是特别日子都是绿勾；今天还没签的最显眼；
 * 其余的里面，金框（特别奖励）和调暗（已经漏签）可以叠在一起。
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

/** 一格里最多列几种奖励；更多的收成「+N」，完整清单在悬停提示和读屏文字里 */
const TRACK_KINDS = 2

/** 同一种奖励合成一行（几种卡包算一行「卡包 ×总数」），保持出现顺序 */
function lootRows(lines: readonly MailAttachmentLine[]) {
  const rows = new Map<MailAttachmentLine["kind"], number>()
  for (const line of lines)
    rows.set(line.kind, (rows.get(line.kind) ?? 0) + line.count)
  return [...rows].map(([kind, count]) => ({ kind, count }))
}

/** 打卡轨上的一大格：日期 + 按种类合并的奖励小行（金币、卡包…），签过的右上角挂绿勾 */
function TrackDay({ day, today }: { day: SignInDayView; today: number }) {
  const t = useT()
  const locale = useLocale()
  const missed = !day.signed && day.day < today
  const rows = lootRows(day.rewards)
  const shown = rows.slice(0, TRACK_KINDS)
  const rewards = rewardText(day.rewards)
  return (
    <li
      className={["signin-track__day", dayClass(day, today)]
        .filter(Boolean)
        .join(" ")}
      title={t("signin.dayTitle", { day: day.day, rewards })}
      aria-label={`${t("signin.dayAria", {
        day: day.day,
        status: dayStatus(day, today, t),
        special: day.special ? t("signin.special") : "",
      })}${rewards ? `${t("common.listSep")}${rewards}` : ""}`}
    >
      <span className="signin-track__date arc-num" aria-hidden>
        {day.day === today && !day.signed ? t("signin.todayMark") : day.day}
      </span>
      <span className="signin-track__loot" aria-hidden>
        {shown.map(({ kind, count }) => {
          const Icon = LINE_ICON[kind]
          return (
            <span className="signin-track__item" data-kind={kind} key={kind}>
              <Icon />
              <b className="arc-num">{count.toLocaleString("en-US")}</b>
            </span>
          )
        })}
        {rows.length > shown.length && (
          <span className="signin-track__more arc-num">
            +{rows.length - shown.length}
          </span>
        )}
      </span>
      {day.signed && (
        <span className="signin-track__tick" aria-hidden>
          <LuCheck />
        </span>
      )}
      {missed ? (
        <span className="signin-track__past" aria-hidden>
          {PAST[locale]}
        </span>
      ) : (
        day.special &&
        !day.signed && (
          <span className="signin-track__star" aria-hidden>
            <LuStar />
          </span>
        )
      )}
    </li>
  )
}

/** 月历弹窗里的一格：日期 + 状态标记；奖励在悬停提示里 */
function CalendarDay({ day, today }: { day: SignInDayView; today: number }) {
  const t = useT()
  const locale = useLocale()
  const missed = !day.signed && day.day < today
  return (
    <li
      className={[
        "signin-cal__day",
        dayClass(day, today),
        day.special && "has-special",
      ]
        .filter(Boolean)
        .join(" ")}
      title={t("signin.dayTitle", {
        day: day.day,
        rewards: rewardText(day.rewards),
      })}
      aria-label={`${t("signin.dayAria", {
        day: day.day,
        status: dayStatus(day, today, t),
        special: day.special ? t("signin.special") : "",
      })}${t("common.listSep")}${rewardText(day.rewards)}`}
    >
      <span className="signin-cal__num arc-num" aria-hidden>
        {day.day}
      </span>
      <span className="signin-cal__mark" aria-hidden>
        {day.signed ? (
          <LuCheck />
        ) : day.day === today ? (
          t("signin.todayMark")
        ) : missed ? (
          PAST[locale]
        ) : day.special ? (
          <LuStar />
        ) : null}
      </span>
    </li>
  )
}

/** 整月日历：周一开头的月历，签 / 漏 / 特别日 / 今天各有标记，底下一行图例 */
function SignInCalendar({
  monthKey,
  today,
  days,
  onClose,
}: {
  monthKey: string
  today: number
  days: readonly SignInDayView[]
  onClose: () => void
}) {
  const t = useT()
  const [year, month] = monthKey.split("-").map(Number)
  // 1 号是周几（周一为 0），前面补空格
  const lead = (new Date(year!, month! - 1, 1).getDay() + 6) % 7
  return (
    <FlatDialog
      title={t("signin.calendarTitle", { month: month! })}
      onClose={onClose}
    >
      <div className="signin-cal">
        <ol className="signin-cal__week" aria-hidden>
          {t("signin.week")
            .split(" ")
            .map((name) => (
              <li key={name}>{name}</li>
            ))}
        </ol>
        <ol className="signin-cal__grid">
          {Array.from({ length: lead }, (_, index) => (
            <li
              className="signin-cal__blank"
              key={`blank-${index}`}
              aria-hidden
            />
          ))}
          {days.map((day) => (
            <CalendarDay key={day.day} day={day} today={today} />
          ))}
        </ol>
        <ul className="signin-cal__legend">
          <li className="is-signed">{t("signin.stSigned")}</li>
          <li className="is-today">{t("signin.legendToday")}</li>
          <li className="is-special">{t("signin.legendSpecial")}</li>
          <li className="is-missed">{t("signin.stMissed")}</li>
        </ul>
        <p className="signin-cal__note">{t("signin.note")}</p>
      </div>
    </FlatDialog>
  )
}

/**
 * 签到卡：七格奖励轨（今天居中）+ 今天的奖励与签到键；签完收成一行轻量状态。
 * 整月日历在标题栏右边的按钮里，用弹窗打开。
 * actions 由页面传进来，和页面上别的领取按钮共用一个「正在进行」的状态。
 */
export function SignInCard({ actions }: { actions: QuestActions }) {
  const { data } = useQuests()
  const t = useT()
  const [calendar, setCalendar] = useState(false)
  const titleId = useId()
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

  return (
    <section
      className="arc-panel arc-panel--accent quests-signin"
      style={{ "--panel-accent": "var(--arc-purple)" } as CSSProperties}
      aria-labelledby={titleId}
    >
      <div className="quests-signin__head">
        <span className="quests-card__seat" aria-hidden>
          <LuCalendarCheck />
        </span>
        <h2 className="arc-panel__title" id={titleId}>
          {t("signin.title", { month })}
        </h2>
        <span className="arc-pill arc-pill--purple" aria-live="polite">
          {t("signin.signedBefore")}
          <b className="arc-num">{signedDays}</b>
          {t("signin.signedAfter")}
        </span>
        <button
          type="button"
          className="arc-btn arc-btn--ghost arc-btn--sm quests-signin__cal-btn"
          aria-haspopup="dialog"
          data-sfx="toggle"
          onClick={() => setCalendar(true)}
        >
          <LuCalendarDays aria-hidden />
          {t("signin.calendar")}
        </button>
      </div>

      <ol className="signin-track">
        {track.map((day) => (
          <TrackDay key={day.day} day={day} today={today} />
        ))}
      </ol>

      {nextSpecial && (
        <p
          className="quests-signin__special arc-num"
          title={rewardText(nextSpecial.rewards)}
        >
          <LuStar aria-hidden />
          {t("signin.nextSpecialShort", { day: nextSpecial.day })}
          <span className="quests-signin__special-loot">
            {rewardText(nextSpecial.rewards)}
          </span>
        </p>
      )}

      {signedToday ? (
        <div className="quests-signin__done" role="status">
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
          <button
            type="button"
            className="arc-btn arc-btn--claim arc-btn--lg quests-signin__go"
            disabled={actions.busy !== null}
            onClick={() => void actions.signIn()}
          >
            <LuCalendarCheck aria-hidden />
            {actions.busy === "sign-in"
              ? t("common.signingIn")
              : t("common.signIn")}
          </button>
        </div>
      )}

      {calendar && (
        <SignInCalendar
          monthKey={monthKey}
          today={today}
          days={days}
          onClose={() => setCalendar(false)}
        />
      )}
    </section>
  )
}
