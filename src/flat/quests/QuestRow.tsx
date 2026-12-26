import type { CSSProperties } from "react"
import { GiTrophyCup } from "react-icons/gi"
import { LuCheck, LuChevronRight, LuClock } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES, type FlatRouteId } from "@/flat/router"
import { restartAttr } from "@/flat/ui/motion"
import { RewardChips, rewardText } from "@/flat/ui/Rewards"
import { HitBurst } from "@/flat/ui/Workbench"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questDesc, questGroup, questName } from "@/i18n/quests"
import { MARKET_ENABLED } from "@choke/shared/feature-flags"
import type { QuestEvent, QuestView } from "@choke/shared/quests"

import type { QuestActions } from "./actions"
import { LootReadout } from "./loot"

import "./quests.css"

const num = (value: number) => value.toLocaleString("en-US")

/** 「已领」章约在 ui-stamp-in 的 60% 处落定（420ms × 60%），命中光环在这一刻炸开 */
const STAMP_LAND_MS = 250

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
const MARKET: QuestGoal = MARKET_ENABLED ? { route: "market" } : null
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
  "sub-job-burst": ALBUM,
  "invite-toss": null,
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
 * 成就页分层徽章墙用的三种体量（首页和默认都是 "default"，DOM 与样式和原来一样）：
 * podium = 待领取的竖排奖杯台；row = 进行中的紧凑行卡；tile = 已达成的压暗小牌
 */
export type QuestRowVariant = "default" | "podium" | "row" | "tile"

/**
 * 一条成就做成一张荣誉徽章卡：左边奖杯座，中间名字、说明、发光进度槽和奖励胶囊，右边领取 / 前往 / 已领。
 * 可领的整张卡换翠绿描边和顶光。compact（首页「今日」卡）只留名字、进度和右边的动作，说明放悬停提示里。
 * variant 只给成就页的分层墙用；compact 优先于 variant。
 */
export function QuestRow({
  quest,
  actions,
  onJump,
  compact = false,
  variant = "default",
  signedToday = false,
  stampDelay,
  landing = false,
}: {
  quest: QuestView
  actions: QuestActions
  onJump: (slotId: string) => void
  compact?: boolean
  /** 今天是否已经签到：已签时 sign-in 成就不再给误导性的「前往」，改显「明日 4:00 可签」 */
  signedToday?: boolean
  /**
   * 只有成就页传：这张卡刚领完，「已领」章在 stampDelay 毫秒后落印，落定时炸一圈金色命中光环、卡片描边闪一下。
   * 不传（首页「今日」卡）就是静态已领态，DOM 与样式和原来一样
   */
  stampDelay?: number
  /** 分层墙的体量（见 QuestRowVariant）；不传就是原来的徽章卡 */
  variant?: QuestRowVariant
  /** tile：刚从待领取飞进奖杯柜，落地时淡入换成小牌 */
  landing?: boolean
}) {
  const goal = quest.secret ? null : QUEST_GOAL[quest.event]
  const t = useT()
  const locale = useLocale()
  // 没发现的隐藏成就：服务端给的就是「？？？？」，别按 id 翻译成英文，那样等于剧透
  const name = quest.secret ? quest.name : questName(quest.id, quest.name, locale)
  const desc = quest.secret ? quest.desc : questDesc(quest.id, quest.desc, locale)
  const count = quest.secret ? "？/？" : `${num(quest.progress)}/${num(quest.target)}`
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

  // 这张卡的领取请求在途：蓄能流光 + 「领取中…」（流光样式只在工作台页里生效）
  const pending = actions.busy === `quest:${quest.id}`
  const stamping = stampDelay !== undefined && quest.claimed

  const action = quest.claimable ? (
    <button
      type="button"
      className="arc-btn arc-btn--claim arc-btn--sm"
      disabled={actions.busy !== null}
      aria-busy={pending || undefined}
      aria-label={t("quests.claimAria", { name })}
      onClick={(event) => {
        // 小号闪光只给成就页的卡；首页 compact 行不挂任何新属性
        if (!compact) restartAttr(event.currentTarget, "data-flash")
        void actions.claimQuest(quest.id)
      }}
    >
      {pending ? t("common.claiming") : t("quests.claim")}
    </button>
  ) : quest.claimed ? (
    <span
      className="arc-pill arc-pill--good quest-card__done"
      data-stamp={stamping ? "" : undefined}
    >
      <LuCheck aria-hidden />
      {t("quests.claimed")}
      {stamping && (
        <HitBurst
          className="quest-card__burst"
          color="var(--arc-gold)"
          size={72}
          delay={stampDelay + STAMP_LAND_MS}
        />
      )}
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

  const cardStyle = quest.claimable
    ? ({ "--panel-accent": "var(--arc-good)" } as CSSProperties)
    : stamping
      ? ({ "--stamp-delay": `${stampDelay}ms` } as CSSProperties)
      : undefined

  const meter = (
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
  )

  if (!compact && variant !== "default") {
    const group = quest.group ? questGroup(quest.group, locale) : null
    const rewards = rewardText(quest.rewards)
    const variantClass = [
      "quest-card",
      `quest-card--${variant}`,
      variant === "tile" ? "arc-well" : "arc-panel",
      quest.claimable && "arc-panel--accent",
      quest.claimable && "is-claimable",
      quest.claimed && "is-claimed",
    ]
      .filter(Boolean)
      .join(" ")

    // 已达成小牌：勾、名字 + 一行说明、分类；说明全文与奖励放悬停提示
    if (variant === "tile")
      return (
        <li
          className={variantClass}
          data-quest-id={quest.id}
          data-landing={landing ? "" : undefined}
          title={rewards ? `${desc}${t("common.listSep")}${rewards}` : desc}
        >
          <span className="quest-card__seat" aria-hidden>
            <LuCheck />
          </span>
          <span className="quest-card__text">
            <b className="quest-card__name">{name}</b>
            <span className="quest-card__desc">{desc}</span>
          </span>
          {group && <span className="quest-card__group">{group}</span>}
          <span className="arc-sr-only">{t("quests.claimed")}</span>
        </li>
      )

    // 待领取奖杯台：竖排，奖杯座在上，领取键占满卡宽（刚领完、停顿期间这里换成「已领」章）
    if (variant === "podium")
      return (
        <li
          className={variantClass}
          data-quest-id={quest.id}
          data-stamped={stamping ? "" : undefined}
          style={cardStyle}
        >
          <span className="quest-card__seat" aria-hidden>
            {quest.claimed ? <LuCheck /> : <GiTrophyCup />}
          </span>
          <div className="quest-card__body">
            {group && <span className="quest-card__group">{group}</span>}
            <b className="quest-card__name">{name}</b>
            <p className="quest-card__desc">{desc}</p>
            <RewardChips lines={quest.rewards} className="quest-rewards" />
          </div>
          {action && <div className="quest-card__act">{action}</div>}
        </li>
      )

    // 进行中行卡（单列一行一张）：名字、说明、图标数字的紧凑奖励并成一行，下面进度槽 + 定宽计数，
    // 计数和右侧动作列都定宽，整列进度槽的起止点对齐
    return (
      <li className={variantClass} data-quest-id={quest.id}>
        <span className="quest-card__seat" aria-hidden>
          <GiTrophyCup />
        </span>
        <div className="quest-card__body">
          <div className="quest-card__line">
            <b className="quest-card__name">{name}</b>
            <span className="quest-card__desc" title={desc}>
              {desc}
            </span>
            <span className="quest-card__loot" title={rewards}>
              <LootReadout lines={quest.rewards} max={3} />
              <span className="arc-sr-only">{rewards}</span>
            </span>
          </div>
          <div className="quest-card__progress">
            {meter}
            <span className="quest-card__count arc-num">
              {count}
            </span>
          </div>
        </div>
        {/* 没有动作也占住定宽列，进度槽才和有「前往」的卡一样长 */}
        <div className="quest-card__act">{action}</div>
      </li>
    )
  }

  return (
    <li
      className={className}
      data-quest-id={quest.id}
      data-stamped={stamping ? "" : undefined}
      style={cardStyle}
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
          {meter}
          <span className="quest-card__count arc-num">
            {count}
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
