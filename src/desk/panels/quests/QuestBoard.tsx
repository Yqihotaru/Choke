import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import { playSfx } from "@/audio/sfx"
import type { PanelId } from "@/desk/lib/panels"
import { emitDeskData } from "@/desk/session/events"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudEmpty, HudTabs } from "@/desk/hud/HudParts"
import { usePanel } from "@/desk/hud/HudPanel"
import type { Notify } from "@/flat/context"
import { compareQuests } from "@/flat/quests/QuestRow"
import { useQuestActionsFor, type QuestActions } from "./actions"
import {
  refreshQuests,
  refreshQuestsUnlessPending,
  useQuestsFor,
} from "./store"
import { PASS_EVENT, useOsuDaily, type OsuDaily } from "./useOsuDaily"
import { MARKET_ENABLED } from "@choke/shared/feature-flags"
import type { MailAttachmentLine } from "@choke/shared/mail"
import type {
  QuestEvent,
  QuestsOverview,
  QuestView,
} from "@choke/shared/quests"

import { REWARD_ICON, RewardDialog } from "./RewardDialog"
import { pullStyle, useTear } from "./useTear"
import "./quest-board.css"
import { useT, translate } from "@/i18n/messages"
import { getLocale } from "@/i18n/locale"
import { questGroup } from "@/i18n/quests"

const num = (value: number) => value.toLocaleString("en-US")

/** 告示上的「前往」：打开对应的桌面物件，或指向板上的签到、推荐谱面 */
type Goal = PanelId | "sign-in" | "osu" | null

/** 每种事件都要写一行：服务端加了新事件而这里漏了，编译就过不去 */
const GOAL: Record<QuestEvent, Goal> = {
  "sign-in": "sign-in",
  "pack-open": "packs",
  fuse: "album",
  dismantle: "album",
  "market-buy": MARKET_ENABLED ? "market" : null,
  "market-sell": MARKET_ENABLED ? "market" : null,
  "expedition-win": "battle",
  "expedition-clear": "battle",
  "expedition-perfect": "battle",
  "expedition-tier": "battle",
  "card-obtain": "packs",
  "card-level": "album",
  constellation: "album",
  "player-level": null,
  "osu-daily-pass": "osu",
  "sub-job-burst": "album",
  "invite-toss": null,
}

/** 钉在墙上的一张告示；同一条阶梯后面还有档位时带上下一档 */
interface Pinned {
  quest: QuestView
  next?: QuestView
}

interface Group {
  title: string
  /** 这一区全部任务（算数量用） */
  quests: QuestView[]
  /** 真正钉在墙上的：阶梯成就只钉当前这一档 */
  pinned: Pinned[]
  /** 撕下来的，收在墙底 */
  torn: QuestView[]
  claimable: number
  claimed: number
}

/**
 * 同一条阶梯：同一区、同一种事件、描述去掉数字和括号注后一样（「累计打赢 50 场」「累计打赢 500 场」）。
 * 服务端没给阶梯编号，宁可认不出也不乱并：描述字面不同的就各算各的。
 */
const ladderKey = (quest: QuestView) =>
  `${quest.group ?? ""}|${quest.event}|${quest.desc
    .replace(/（[^）]*）|\(.*?\)/g, "")
    .replace(/[\d,]+/g, "#")
    .trim()}`

/** 阶梯只钉：能撕的，再加当前正在做的那一档（角上写下一档）；已领的收进墙底的「已撕下」 */
function pinLadders(quests: readonly QuestView[]): Pinned[] {
  const ladders = new Map<string, QuestView[]>()
  for (const quest of quests) {
    const key = ladderKey(quest)
    ladders.set(key, [...(ladders.get(key) ?? []), quest])
  }
  const pinned: Pinned[] = []
  for (const tiers of ladders.values()) {
    const sorted = [...tiers].sort((a, b) => a.target - b.target)
    const open = sorted.filter((quest) => !quest.claimed && !quest.claimable)
    for (const quest of sorted) {
      if (quest.claimable) pinned.push({ quest })
    }
    const [current, next] = open
    if (current) pinned.push({ quest: current, next })
  }
  return pinned.sort((a, b) => compareQuests(a.quest, b.quest))
}

/**
 * 分区的先后：新来的先看新手和日常，长线的成长放最后。
 * 分区名是服务端给的；这里没列到的新分区按出现顺序排在这些后面。
 */
const GROUP_ORDER = ["新手", "日常", "远征", "养成", "收集", "成长"]

const rankOf = (group: Group) => {
  // 新手全撕完了就沉到最后，不再占第一格
  if (group.title === "新手" && group.claimed === group.quests.length)
    return GROUP_ORDER.length + 1
  const index = GROUP_ORDER.indexOf(group.title)
  return index === -1 ? GROUP_ORDER.length : index
}

/** 按服务端给的 group 分区，区按 GROUP_ORDER 排；区里可领的在前、已领的沉底 */
function groupQuests(quests: readonly QuestView[]): Group[] {
  const groups = new Map<string, QuestView[]>()
  for (const quest of quests) {
    // 推荐谱面的任务直接在左栏横幅上领，不再钉一张告示。
    if (quest.event === PASS_EVENT) continue
    // 没发现的隐藏成就不钉告示，拟物桌面上只有发现后才出现
    if (quest.secret) continue
    const title = quest.group ?? translate(getLocale(), "desk.quests.groupOther")
    groups.set(title, [...(groups.get(title) ?? []), quest])
  }
  const list = [...groups].map(([title, list]) => ({
    title,
    quests: list,
    pinned: pinLadders(list),
    torn: list.filter((quest) => quest.claimed),
    claimable: list.filter((quest) => quest.claimable).length,
    claimed: list.filter((quest) => quest.claimed).length,
  }))
  // sort 是稳定的：同一档里保持出现顺序
  return list.sort((a, b) => rankOf(a) - rankOf(b))
}

/** 上次翻到的分区：关掉再打开公告板还在那一页（刷新页面后重新按默认来） */
let lastPicked: string | null = null

/** 每张告示固定歪一点点：按 id 算，刷新也不变 */
function tiltOf(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return ((Math.abs(hash) % 17) - 8) / 8
}

/**
 * 任务公告板：告示按分区钉着，右栏是每日签到，左栏底部是今日推荐谱面。
 * 下拉松手或点按即可揭下完成的告示，到账后在板内显示奖励。
 * 没有一键领取：每张都要自己撕。
 */
export function QuestBoard({
  userId,
  linkedAccount,
  notify,
}: {
  userId: string | null
  linkedAccount: boolean
  notify: Notify
}) {
  const t = useT()
  const panel = usePanel()
  const { data, error } = useQuestsFor(userId)

  // 打开时对一次表：桌面那份可能是几分钟前取的
  useEffect(() => {
    if (userId) void refreshQuestsUnlessPending()
  }, [userId])

  return (
    <div className="qb" data-window-grip>
      <header className="qb-head" data-window-grip>
        <div className="qb-plaque">
          <b>{t("desk.quests.boardTitle")}</b>
          <em>QUESTS</em>
        </div>
        {data && (
          <span className="qb-tally">
            {t("desk.quests.tornOffPrefix")}
            <b>{num(data.quests.filter((quest) => quest.claimed).length)}</b> /{" "}
            {num(data.quests.filter((quest) => !quest.secret).length)} {t("desk.quests.noticesUnit")}
          </span>
        )}
        <button
          type="button"
          className="hud-window__close"
          aria-label={t("desk.quests.closeBoard")}
          data-sfx="none"
          data-tutorial-id="hud-close"
          onClick={panel.close}
        >
          <HudIcon name="close" />
        </button>
      </header>

      {!userId ? (
        <BoardMessage title={t("desk.quests.loginTitle")}>
          {t("desk.quests.loginNote")}
        </BoardMessage>
      ) : data ? (
        <Board
          userId={userId}
          data={data}
          linkedAccount={linkedAccount}
          notify={notify}
        />
      ) : error ? (
        <BoardMessage title={t("desk.quests.errorTitle")}>
          {t("desk.quests.errorNote")}
          <small className="qb-message__detail">{error}</small>
          <button
            type="button"
            className="hud-btn hud-btn--sm"
            onClick={() => void refreshQuests()}
          >
            {t("desk.quests.retry")}
          </button>
        </BoardMessage>
      ) : (
        <BoardMessage title={t("desk.quests.loadingTitle")} />
      )}

      {/* 有能撕的才提醒怎么撕；平时告示上已经写着，不再常驻 */}
      {data?.quests.some((quest) => quest.claimable) && (
        <footer className="qb-foot" data-window-grip>
          {t("desk.quests.tearHint")}
        </footer>
      )}
    </div>
  )
}

function BoardMessage({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className="qb-message">
      <div className="qb-note qb-note--wide" role="status">
        <i className="qb-pin" aria-hidden />
        <h4>{title}</h4>
        {children && <p>{children}</p>}
      </div>
    </div>
  )
}

function Board({
  userId,
  data,
  linkedAccount,
  notify,
}: {
  userId: string
  data: QuestsOverview
  linkedAccount: boolean
  notify: Notify
}) {
  const t = useT()
  const panel = usePanel()
  const boardRef = useRef<HTMLDivElement>(null)
  const onGranted = () => {
    emitDeskData("user")
    emitDeskData("packs")
    emitDeskData("items")
  }
  const [reward, setReward] = useState<readonly MailAttachmentLine[] | null>(null)
  const rewardNotify: Notify = (text, kind) => {
    if (kind === "success" && (text.startsWith(t("desk.quests.received", { rewards: "" })) || text === t("desk.quests.alreadyClaimed"))) return
    notify(text, kind)
  }
  const actions = useQuestActionsFor({
    userId,
    notify,
    onGranted,
  })
  const daily = useOsuDaily({
    userId,
    locked: false,
    notify: rewardNotify,
    onGranted,
  })
  const groups = useMemo(() => groupQuests(data.quests), [data.quests])
  const [picked, setPickedState] = useState<string | null>(lastPicked)
  const setPicked = (title: string) => {
    lastPicked = title
    setPickedState(title)
  }
  const [ping, setPing] = useState<"sign-in" | "osu" | null>(null)
  const pingTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(pingTimer.current), [])

  // 上次翻到的那一区；没有就翻到有能撕的那一区，再没有就是第一个还没撕完的
  const current =
    groups.find((group) => group.title === picked) ??
    groups.find((group) => group.claimable > 0) ??
    groups.find((group) => group.claimed < group.quests.length) ??
    groups[0]

  const tear = async (quest: QuestView) => {
    if (actions.busy !== null) return
    playSfx("tear")
    const rewards = await actions.claimQuest(quest.id)
    if (rewards) {
      playSfx("claim")
      setReward(rewards)
    }
  }

  const go = (goal: Goal) => {
    if (!goal) return
    if (goal === "sign-in" || goal === "osu") {
      playSfx("tick")
      setPing(goal)
      boardRef.current
        ?.querySelector(goal === "sign-in" ? ".qb-signin" : ".qb-osu")
        ?.scrollIntoView({ block: "nearest" })
      window.clearTimeout(pingTimer.current)
      pingTimer.current = window.setTimeout(() => setPing(null), 1200)
      return
    }
    panel.open(goal)
  }

  const passQuest = data.quests.find((quest) => quest.event === PASS_EVENT)

  return (
    <>
      <div className="qb-body" ref={boardRef}>
        <section className="qb-main" aria-label={t("desk.quests.noticesAria")}>
          <HudTabs
            label={t("desk.quests.sectionsAria")}
            idPrefix="qb"
            value={current?.title ?? ""}
            onChange={setPicked}
            tabs={groups.map((group) => ({
              id: group.title,
              label: questGroup(group.title, getLocale()),
              badge: group.claimable,
              ariaLabel: t("desk.quests.groupAria", {
                title: questGroup(group.title, getLocale()),
                claimed: group.claimed,
                total: group.quests.length,
                more: group.claimable > 0 ? t("desk.quests.groupAriaMore", { n: group.claimable }) : "",
              }),
            }))}
          />
          {current && (
            <div className="qb-progress">
              <span>
                {t("desk.quests.sectionTornOff")} <b>{current.claimed}</b> / {current.quests.length}
              </span>
              <div className="hud-meter" aria-hidden>
                <i
                  style={{
                    width: `${(current.claimed / Math.max(1, current.quests.length)) * 100}%`,
                  }}
                />
              </div>
            </div>
          )}
          <div
            className="qb-wall"
            role="tabpanel"
            id={current ? `qb-${current.title}` : undefined}
            aria-labelledby={current ? `qb-tab-${current.title}` : undefined}
          >
            {!current ? (
              <HudEmpty icon="pin" title={t("desk.quests.emptyBoardTitle")}>
                <p>{t("desk.quests.emptyBoardNote")}</p>
              </HudEmpty>
            ) : current.pinned.length === 0 ? (
              <HudEmpty icon="check" title={t("desk.quests.sectionClearTitle")}>
                <p>
                  {t("desk.quests.sectionClearNote", { length: current.torn.length })}
                </p>
              </HudEmpty>
            ) : (
              current.pinned.map(({ quest, next }) => (
                <Notice
                  key={quest.id}
                  quest={quest}
                  next={next}
                  tearing={actions.busy === `quest:${quest.id}`}
                  locked={actions.busy !== null}
                  signedToday={data.signIn.signedToday}
                  onTear={tear}
                  onGo={() => go(GOAL[quest.event])}
                  canGo={GOAL[quest.event] !== null}
                />
              ))
            )}
          </div>
          {current && current.torn.length > 0 && (
            <details className="qb-torn">
              <summary>
                <HudIcon name="chevron-right" />
                {t("desk.quests.sectionTornCount", { length: current.torn.length })}
              </summary>
              <ul>
                {current.torn.map((quest) => (
                  <li key={quest.id}>
                    <HudIcon name="check" />
                    {quest.name}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <OsuBanner
            daily={daily}
            quest={passQuest}
            linkedAccount={linkedAccount}
            ping={ping === "osu"}
            onBind={() => panel.open("account")}
            onRewards={setReward}
          />
        </section>

        <aside className="qb-side" aria-label={t("desk.quests.signAside")}>
          <SignInNotice
            data={data}
            actions={actions}
            ping={ping === "sign-in"}
            onRewards={setReward}
          />
        </aside>
      </div>
      {reward && (
        <RewardDialog onClose={() => setReward(null)}>
          {reward.length ? <Rewards lines={reward} /> : <p>{t("desk.quests.noExtraReward")}</p>}
        </RewardDialog>
      )}
    </>
  )
}

function Rewards({
  lines,
  id,
}: {
  lines: readonly MailAttachmentLine[]
  /** 给可撕告示的 aria-describedby 用：读屏念完名字接着念奖励 */
  id?: string
}) {
  const t = useT()
  if (lines.length === 0) return null
  return (
    <ul className="qb-rewards" aria-label={t("desk.quests.rewardsAria")} id={id}>
      {lines.map((line, index) => (
        <li key={`${line.kind}-${line.label}-${index}`}>
          <HudIcon name={REWARD_ICON[line.kind]} />
          <span>{line.foil ? t("desk.quests.rewardFoil", { label: line.label }) : line.label}</span>
          <b>×{num(line.count)}</b>
        </li>
      ))}
    </ul>
  )
}

/** 一张任务告示：进行中 / 完成；撕掉的收进墙底的「已撕下」。 */
function Notice({
  quest,
  next,
  tearing,
  locked,
  signedToday,
  onTear,
  onGo,
  canGo,
}: {
  quest: QuestView
  /** 同一条阶梯的下一档：不另外钉一张，写在这张角上 */
  next?: QuestView
  tearing: boolean
  /** 别的告示正在撕：先不接新的 */
  locked: boolean
  signedToday: boolean
  onTear: (quest: QuestView) => void
  onGo: () => void
  canGo: boolean
}) {
  const t = useT()
  const claimable = quest.claimable && !tearing
  const { pull, ready, handlers } = useTear(claimable && !locked, () => onTear(quest))
  const style = { "--tilt": `${tiltOf(quest.id)}deg` } as CSSProperties

  const pct = Math.min(100, (quest.progress / quest.target) * 100)
  const waitSignIn = quest.event === "sign-in" && signedToday

  return (
    <article
      className={`qb-note ${quest.claimable ? "is-done" : ""} ${tearing ? "is-tearing" : ""} ${pull > 0 ? "is-pulled" : ""}`}
      style={{ ...style, ...pullStyle(pull) }}
      tabIndex={claimable ? 0 : undefined}
      role={claimable ? "button" : undefined}
      aria-label={claimable ? t("desk.quests.tearClaimAria", { name: quest.name }) : undefined}
      aria-describedby={claimable ? `qb-rw-${quest.id}` : undefined}
      aria-disabled={claimable && locked ? true : undefined}
      aria-busy={tearing || undefined}
      {...(claimable ? handlers : {})}
    >
      <i className="qb-pin" aria-hidden />
      <h4>{quest.name}</h4>
      <p className="qb-note__desc">{quest.desc}</p>
      {quest.claimable ? (
        // 完成了：进度条那块换成一枚章和"往下拽"的提示
        <div className="qb-note__done" aria-hidden>
          <span className="qb-stamp">{t("desk.quests.stampDone")}</span>
          <span className="qb-note__hint">
            <HudIcon name="chevron-down" />
            {tearing ? t("desk.quests.claiming") : ready ? t("desk.quests.releaseTear") : t("desk.quests.tearClaim")}
          </span>
        </div>
      ) : (
        <>
          <div
            className="hud-meter qb-note__bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={quest.target}
            aria-valuenow={Math.min(quest.progress, quest.target)}
            aria-label={t("desk.quests.progressAria")}
          >
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="qb-note__row">
            <span className="qb-note__count">
              {num(Math.min(quest.progress, quest.target))} /{" "}
              {num(quest.target)}
            </span>
            {waitSignIn ? (
              <span className="qb-note__wait">{t("desk.quests.nextSignTomorrow")}</span>
            ) : canGo ? (
              <button type="button" className="qb-note__go" onClick={onGo}>
                {t("desk.quests.go")}
                <HudIcon name="chevron-right" />
              </button>
            ) : null}
          </div>
        </>
      )}
      <Rewards lines={quest.rewards} id={`qb-rw-${quest.id}`} />
      {next && (
        <span className="qb-note__next">
          <HudIcon name="chevron-right" />
          {t("desk.quests.nextTier", { name: next.name, target: num(next.target) })}
        </span>
      )}
    </article>
  )
}

/** 固定告示：本月签到。点"盖章签到"，今天那一格盖上章 */
function SignInNotice({
  data,
  actions,
  ping,
  onRewards,
}: {
  data: QuestsOverview
  actions: QuestActions
  ping: boolean
  onRewards: (lines: readonly MailAttachmentLine[]) => void
}) {
  const t = useT()
  const { monthKey, today, signedToday, signedDays, days } = data.signIn
  const todayView = days.find((day) => day.day === today)
  const nextSpecial = days.find((day) => day.special && day.day > today)

  const sign = async () => {
    if (signedToday || actions.busy !== null) return
    playSfx("stamp")
    const rewards = await actions.signIn()
    if (rewards) onRewards(rewards)
  }

  return (
    <article
      className={`qb-note qb-note--fixed qb-signin ${ping ? "is-ping" : ""}`}
    >
      <i className="qb-pin" aria-hidden />
      <header className="qb-fixed-head">
        <h4>{t("desk.quests.calTitle", { Number: Number(monthKey.slice(-2)) })}</h4>
        <span>
          {t("desk.quests.signedPrefix")} <b>{signedDays}</b> {t("desk.quests.daysUnit")}
        </span>
      </header>
      <ol className="qb-cal" aria-label={t("desk.quests.calAria")}>
        {days.map((day) => (
          <li
            key={day.day}
            className={[
              day.signed ? "is-signed" : "",
              day.day === today ? "is-today" : "",
              day.special ? "is-special" : "",
              day.day < today && !day.signed ? "is-missed" : "",
            ].join(" ")}
            aria-label={t("desk.quests.dayAria", {
              day: day.day,
              state: day.signed
                ? t("desk.quests.daySigned")
                : day.day === today
                  ? t("desk.quests.dayToday")
                  : day.day < today
                    ? t("desk.quests.dayMissed")
                    : "",
              special: day.special ? t("desk.quests.daySpecial") : "",
            })}
          >
            {day.day}
          </li>
        ))}
      </ol>
      {todayView && (
        <div className="qb-fixed-line">
          <span>{t("desk.quests.today")}</span>
          <Rewards lines={todayView.rewards} />
        </div>
      )}
      {nextSpecial && (
        <div className="qb-fixed-line is-dim">
          <span>{t("desk.quests.dayNumber", { day: nextSpecial.day })}</span>
          <Rewards lines={nextSpecial.rewards} />
        </div>
      )}
      <button
        type="button"
        className="hud-btn hud-btn--sm hud-btn--primary qb-stamp-btn"
        disabled={signedToday || actions.busy !== null}
        onClick={() => void sign()}
      >
        <HudIcon name={signedToday ? "check" : "calendar"} />
        {actions.busy === "sign-in"
          ? t("desk.quests.stamping")
          : signedToday
            ? t("desk.quests.signedToday")
            : t("desk.quests.stampSign")}
      </button>
    </article>
  )
}

/** 左栏底部的横幅：今日推荐谱面。深色玻璃，封面在左；通过后右边那块撕下来领奖 */
function OsuBanner({
  daily,
  quest,
  linkedAccount,
  ping,
  onBind,
  onRewards,
}: {
  daily: OsuDaily
  quest: QuestView | undefined
  linkedAccount: boolean
  ping: boolean
  onBind: () => void
  onRewards: (lines: readonly MailAttachmentLine[]) => void
}) {
  const t = useT()
  const [failedCover, setFailedCover] = useState<string | null>(null)
  const tearing = daily.busy === "claim"
  const claimable = !!quest?.claimable && !tearing
  const { pull, ready, handlers } = useTear(
    claimable && daily.busy === null,
    () => {
      if (!quest) return
      playSfx("tear")
      void daily.claim(quest.id).then((rewards) => {
        if (rewards) {
          playSfx("claim")
          onRewards(rewards)
        }
      })
    }
  )
  const beatmap = daily.view?.beatmap
  const cover = beatmap?.coverUrl
  const showCover = !!cover && cover !== failedCover

  const rules: string[] = []
  if (beatmap?.minAccuracy !== undefined)
    rules.push(t("desk.quests.ruleAccuracy", { minAccuracy: beatmap.minAccuracy }))
  if (beatmap?.minRank !== undefined) rules.push(t("desk.quests.ruleRank", { minRank: beatmap.minRank }))

  return (
    <section
      className={`qb-osu ${showCover ? "has-cover" : ""} ${ping ? "is-ping" : ""}`}
      aria-label={t("desk.quests.osuTitle")}
    >
      {showCover && (
        <img
          className="qb-osu__cover"
          src={cover}
          alt=""
          onError={() => setFailedCover(cover)}
        />
      )}
      <div className="qb-osu__info">
        <header className="qb-osu__head">
          <h4>{t("desk.quests.osuTitle")}</h4>
          {daily.view?.passed && (
            <span className="qb-osu__passed">{t("desk.quests.osuPassed")}</span>
          )}
        </header>
        {!beatmap ? (
          daily.failed ? (
            <>
              <p className="qb-osu__note">
                {t("desk.quests.osuFetchFailed")}
              </p>
              <div className="qb-osu__actions">
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={daily.reload}
                >
                  <HudIcon name="refresh" />
                  {t("desk.quests.fetchAgain")}
                </button>
              </div>
            </>
          ) : daily.view ? (
            <p className="qb-osu__note">{t("desk.quests.osuNone")}</p>
          ) : (
            <p className="qb-osu__note">{t("desk.quests.osuLoading")}</p>
          )
        ) : (
          <>
            <b className="qb-osu__title" title={beatmap.title}>
              {beatmap.title}
            </b>
            <span className="qb-osu__rule">
              {rules.length > 0 ? rules.join(" · ") : t("desk.quests.osuPassRule")}
            </span>
            {!daily.view?.passed && (
              <div className="qb-osu__actions">
                <a
                  className="hud-btn hud-btn--sm hud-btn--primary"
                  href={beatmap.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <HudIcon name="external" />
                  {t("desk.quests.goPlay")}
                </a>
                {linkedAccount ? (
                  <button
                    type="button"
                    className="qb-osu__secondary"
                    disabled={daily.busy !== null || daily.cooldown > 0}
                    onClick={() => void daily.check()}
                  >
                    {daily.busy === "check"
                      ? t("desk.quests.checking")
                      : daily.cooldown > 0
                        ? t("desk.quests.checkCooldown", { cooldown: daily.cooldown })
                        : t("desk.quests.checkScore")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="qb-osu__secondary"
                    onClick={onBind}
                  >
                    {t("desk.quests.bindToCheck")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {quest && (
        <div
          className={`qb-osu__claim ${quest.claimable ? "is-done" : ""} ${quest.claimed ? "is-claimed" : ""} ${tearing ? "is-tearing" : ""}`}
          style={pullStyle(pull)}
          tabIndex={claimable ? 0 : undefined}
          role={claimable ? "button" : undefined}
          aria-label={claimable ? t("desk.quests.claimOsuAria") : undefined}
          aria-busy={tearing || undefined}
          {...(claimable ? handlers : {})}
        >
          {quest.claimed ? (
            <span className="qb-osu__claimed">
              <HudIcon name="check" />
              {t("desk.quests.rewardClaimed")}
            </span>
          ) : (
            <>
              <Rewards lines={quest.rewards} />
              {quest.claimable ? (
                <span className="qb-osu__hint">
                  <HudIcon name="chevron-down" />
                  {tearing ? t("desk.quests.claiming") : ready ? t("desk.quests.releaseClaim") : t("desk.quests.tapClaim")}
                </span>
              ) : (
                <span className="qb-osu__hint is-dim">{t("desk.quests.claimAfterPass")}</span>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}
