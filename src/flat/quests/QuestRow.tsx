import type { CSSProperties } from "react"
import { GiTrophyCup } from "react-icons/gi"
import {
  LuCalendarCheck,
  LuCheck,
  LuChevronRight,
  LuClock,
  LuTrophy,
} from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES, type FlatRouteId } from "@/flat/router"
import { RewardChips } from "@/flat/ui/Rewards"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questDesc, questName } from "@/i18n/quests"
import type { QuestEvent, QuestView } from "@choke/shared/quests"

import type { QuestActions } from "./actions"

import "./quests.css"

const num = (value: number) => value.toLocaleString("en-US")

/**
 * 签到和推荐谱面外面那层容器的 id：「前往」留在本页时滚到这里。
 * 任务页和首页都有这两样，各自把容器标上这两个 id。
 */
export const SIGN_IN_SLOT = "quests-slot-sign-in"
export const OSU_DAILY_SLOT = "quests-slot-osu-daily"

/**
 * 「前往」：route 是壳内换页，href 是整页跳到原来的桌面或远征页，
 * slot 是留在本页、滚到那张卡；null = 没有专门的去处，不给「前往」。
 */
type QuestGoal =
  { route: FlatRouteId } | { href: string } | { slot: string } | null

const PACKS: QuestGoal = { route: "packs" }
const ALBUM: QuestGoal = { route: "album" }
const MARKET: QuestGoal = { route: "market" }
const EXPEDITION: QuestGoal = { route: "expedition" }

/** 每种事件都要写一行：服务端加了新事件而这里漏了，编译就过不去 */
const QUEST_GOAL: Record<QuestEvent, QuestGoal> = {
  "sign-in": { slot: SIGN_IN_SLOT },
  "pack-open": PACKS,
  fuse: ALBUM,
  dismantle: ALBUM,
  "market-buy": MARKET,
  "market-sell": MARKET,
  "expedition-win": EXPEDITION,
  "expedition-clear": EXPEDITION,
  "expedition-perfect": EXPEDITION,
  "expedition-tier": EXPEDITION,
  "card-obtain": PACKS,
  "card-level": ALBUM,
  constellation: ALBUM,
  "player-level": null,
  "osu-daily-pass": { slot: OSU_DAILY_SLOT },
}

/** 可领的排最前，其次是进行中的（离完成越近越靠前），已领的沉底；同一档里保持服务端给的顺序 */
export function compareQuests(a: QuestView, b: QuestView): number {
  const rankA = a.claimable ? 0 : a.claimed ? 2 : 1
  const rankB = b.claimable ? 0 : b.claimed ? 2 : 1
  if (rankA !== rankB) return rankA - rankB
  return rankA === 1 ? b.progress / b.target - a.progress / a.target : 0
}

/** 「前往」留在本页的那两种：滚到签到或推荐谱面那张卡，并闪一下边框和聚焦按钮 */
export function useSlotJump(): (slotId: string) => void {
  const { notify } = useFlat()
  const t = useT()
  return (slotId) => {
    const slot = document.getElementById(slotId)
    // 推荐谱面卡没东西可画时（今天没有谱面，或者没取回来）容器是空的，滚过去也没东西可看
    if (!slot || slot.childElementCount === 0) {
      notify(t("quests.noSpot"))
      return
    }
    // 系统开了「减少动态效果」就直接跳过去，不滑
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    slot.scrollIntoView({
      behavior: still ? "auto" : "smooth",
      block: "center",
    })
    // 已经在视口内时给一次脉冲高亮，避免看起来毫无反应
    slot.classList.remove("is-slot-ping")
    void slot.offsetWidth
    slot.classList.add("is-slot-ping")
    window.setTimeout(() => slot.classList.remove("is-slot-ping"), 1100)
    const action = slot.querySelector<HTMLButtonElement>(
      "button:not(:disabled)"
    )
    if (action) action.focus({ preventScroll: true })
  }
}

/**
 * 任务 ⇄ 成就的分段导航：两页顶栏左侧同一个组件，当前页用 aria-current 点亮；
 * 有可领成就时「成就」挂绿色角标
 */
export function QuestsNav({
  current,
  claimable = 0,
}: {
  current: "quests" | "achievements"
  claimable?: number
}) {
  const t = useT()
  return (
    <nav className="arc-seg quests-nav" aria-label={t("home.today.allQuests")}>
      <Link
        className="arc-seg__item"
        to={FLAT_ROUTES.quests}
        aria-current={current === "quests" ? "page" : undefined}
      >
        <LuCalendarCheck aria-hidden />
        {t("nav.quests")}
      </Link>
      <Link
        className="arc-seg__item"
        to={FLAT_ROUTES.achievements}
        aria-current={current === "achievements" ? "page" : undefined}
      >
        <LuTrophy aria-hidden />
        {t("nav.achievements")}
        {claimable > 0 && (
          <span className="arc-seg__badge arc-seg__badge--good">
            {num(claimable)}
          </span>
        )}
      </Link>
    </nav>
  )
}

/**
 * 一条成就做成一张荣誉徽章卡：左边奖杯座，中间名字、说明、发光进度槽和奖励胶囊，右边领取 / 前往 / 已领。
 * 可领的整张卡换翠绿描边和顶光。compact（首页「今日」卡）只留名字、进度和右边的动作，说明放悬停提示里。
 */
export function QuestRow({
  quest,
  actions,
  onJump,
  compact = false,
  signedToday = false,
}: {
  quest: QuestView
  actions: QuestActions
  onJump: (slotId: string) => void
  compact?: boolean
  /** 今天是否已经签到：已签时 sign-in 成就不再给误导性的「前往」，改显「明日 4:00 可签」 */
  signedToday?: boolean
}) {
  const goal = QUEST_GOAL[quest.event]
  const t = useT()
  const locale = useLocale()
  const name = questName(quest.id, quest.name, locale)
  const desc = questDesc(quest.id, quest.desc, locale)
  const waitNextSignIn = quest.event === "sign-in" && signedToday
  const done = quest.claimable || quest.claimed
  const pct = Math.min(100, (quest.progress / quest.target) * 100)
  const goAria = t("quests.goAria", { name })

  const className = [
    "quest-card",
    compact ? "arc-well quest-card--compact" : "arc-panel",
    quest.claimable && !compact && "arc-panel--accent",
    quest.claimable && "is-claimable",
    quest.claimed && "is-claimed",
  ]
    .filter(Boolean)
    .join(" ")

  const action = quest.claimable ? (
    <button
      type="button"
      className="arc-btn arc-btn--claim arc-btn--sm"
      disabled={actions.busy !== null}
      aria-label={t("quests.claimAria", { name })}
      onClick={() => void actions.claimQuest(quest.id)}
    >
      {actions.busy === `quest:${quest.id}`
        ? t("common.claiming")
        : t("quests.claim")}
    </button>
  ) : quest.claimed ? (
    <span className="arc-pill arc-pill--good quest-card__done">
      {t("quests.claimed")}
    </span>
  ) : waitNextSignIn ? (
    <span className="arc-pill quest-card__wait">
      <LuClock aria-hidden />
      {t("quests.waitSignIn")}
    </span>
  ) : goal === null ? null : "route" in goal ? (
    <Link
      className="arc-btn arc-btn--ghost arc-btn--sm"
      to={FLAT_ROUTES[goal.route]}
      aria-label={goAria}
    >
      {t("quests.go")}
      <LuChevronRight aria-hidden />
    </Link>
  ) : "href" in goal ? (
    <a
      className="arc-btn arc-btn--ghost arc-btn--sm"
      href={goal.href}
      aria-label={goAria}
    >
      {t("quests.go")}
      <LuChevronRight aria-hidden />
    </a>
  ) : (
    <button
      type="button"
      className="arc-btn arc-btn--ghost arc-btn--sm"
      aria-label={goAria}
      onClick={() => onJump(goal.slot)}
    >
      {t("quests.go")}
      <LuChevronRight aria-hidden />
    </button>
  )

  return (
    <li
      className={className}
      style={
        quest.claimable
          ? ({ "--panel-accent": "var(--arc-good)" } as CSSProperties)
          : undefined
      }
    >
      {!compact && (
        <span className="quest-card__seat" aria-hidden>
          {quest.claimed ? <LuCheck /> : <GiTrophyCup />}
        </span>
      )}
      <div className="quest-card__body">
        <b className="quest-card__name" title={compact ? desc : undefined}>
          {name}
        </b>
        {!compact && <p className="quest-card__desc">{desc}</p>}
        <div className="quest-card__progress">
          <div
            className={[
              "arc-meter",
              done ? "arc-meter--good" : "arc-meter--amber",
            ].join(" ")}
            role="progressbar"
            aria-label={name}
            aria-valuemin={0}
            aria-valuemax={quest.target}
            aria-valuenow={Math.min(quest.progress, quest.target)}
            style={{ "--meter": `${pct}%` } as CSSProperties}
          >
            <span className="arc-meter__fill" />
          </div>
          <span className="quest-card__count arc-num">
            {num(quest.progress)}/{num(quest.target)}
          </span>
        </div>
        {!compact && (
          <RewardChips lines={quest.rewards} className="quest-rewards" />
        )}
      </div>
      {action && <div className="quest-card__act">{action}</div>}
    </li>
  )
}
