import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { GiCompactDisc, GiPlayButton } from "react-icons/gi"
import {
  LuCheck,
  LuExternalLink,
  LuLink,
  LuRefreshCw,
  LuTarget,
} from "react-icons/lu"

import {
  ApiError,
  checkOsuDaily,
  claimQuest,
  fetchOsuDaily,
} from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { restartAttr, usePhaseSwitch } from "@/flat/ui/motion"
import { rewardText } from "@/flat/ui/Rewards"
import { useNow } from "@/flat/ui/time"
import { WbCount, WbHead, WbWatermark } from "@/flat/ui/Workbench"
import { WB_THEMES } from "@/flat/ui/workbenchThemes"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questName } from "@/i18n/quests"
import { refreshProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"
import type { OsuDailyView } from "@choke/shared/osu-daily"
import type { QuestEvent, QuestView } from "@choke/shared/quests"

import { LootReadout } from "./loot"
import { refreshQuests, useQuests } from "./store"

import "./osu-daily-card.css"

/**
 * 通过今天的推荐谱面记的是这个任务事件：服务端每通过一次就累加一次，
 * 奖励在带这个事件的那几条累计里程碑成就上（1 / 7 / 30 次），不是「今天这张谱」本身
 */
const PASS_EVENT: QuestEvent = "osu-daily-pass"

/**
 * 动作区的五种状态：可领（有里程碑达成没领）/ 已通过 / 绑定 / 可检查 / 冷却。
 * 换状态时旧的先退 140ms，新的再浮上来
 */
type DailyState = "claim" | "done" | "bind" | "check" | "cooldown"
const PHASE_EXIT_MS = 140

/** 这张卡此刻画什么：取数中（画骨架）/ 有谱面 / 不出现（没解锁、取不到或今天没有谱面） */
export type OsuDailyStatus = "loading" | "ready" | "empty"

interface Loaded {
  /** 这份数据是谁的：换了账号，旧的不能接着显示 */
  userId: string
  view: OsuDailyView
  /** 冷却结束的本机时间；没在冷却是 0 */
  cooldownUntil: number
}

/** 打歌里程碑刻度：每档一个节点，节点之间的槽按累计通过次数注满；节点里写这档要几次 */
function OsuMiles({
  miles,
  passes,
  next,
}: {
  miles: readonly QuestView[]
  passes: number
  /** 第一条可领、没有就第一条没领的；全领完是 undefined */
  next: QuestView | undefined
}) {
  const t = useT()
  const locale = useLocale()
  return (
    <div className="osu-miles">
      <div className="osu-miles__head">
        <span className="osu-miles__title">{t("osu.milesTitle")}</span>
        <span className="osu-miles__count">
          <WbCount
            text={t("osu.milesCount", { n: "{n}" })}
            n={
              <span className="arc-num">{passes.toLocaleString("en-US")}</span>
            }
          />
        </span>
      </div>
      <ol className="osu-miles__track" aria-label={t("osu.milesTitle")}>
        {miles.map((quest, index) => {
          const from = index > 0 ? miles[index - 1]!.target : 0
          const fill = Math.min(
            1,
            Math.max(0, (passes - from) / Math.max(1, quest.target - from))
          )
          const name = questName(quest.id, quest.name, locale)
          const state = quest.claimed
            ? "claimed"
            : quest.claimable
              ? "ready"
              : quest.id === next?.id
                ? "next"
                : "todo"
          return (
            <li
              key={quest.id}
              className="osu-miles__step"
              data-state={state}
              style={{ "--fill": fill } as CSSProperties}
            >
              <span className="osu-miles__bar" aria-hidden />
              <span className="osu-miles__node arc-num" aria-hidden>
                {quest.claimed ? <LuCheck /> : quest.target}
              </span>
              <span className="osu-miles__label" aria-hidden>
                {name}
              </span>
              <span className="arc-sr-only">
                {t("osu.mileAria", {
                  name,
                  progress: Math.min(quest.progress, quest.target),
                  target: quest.target,
                  state: t(
                    quest.claimed
                      ? "quests.claimed"
                      : quest.claimable
                        ? "osu.milesReady"
                        : "osu.milesTodo"
                  ),
                })}
              </span>
            </li>
          )
        })}
      </ol>
      {next ? (
        <div
          className="osu-miles__next"
          data-ready={next.claimable ? "" : undefined}
        >
          <span className="osu-miles__next-label">
            {next.claimable ? t("osu.milesReady") : t("osu.milesNext")}
          </span>
          {/* 紧凑读数：图标 + 数字；完整清单在悬停提示和读屏文字里 */}
          <span className="osu-miles__loot" title={rewardText(next.rewards)}>
            <LootReadout lines={next.rewards} max={4} />
            <span className="arc-sr-only">{rewardText(next.rewards)}</span>
          </span>
        </div>
      ) : (
        <p className="osu-miles__all">
          <LuCheck aria-hidden />
          {t("osu.milesAll")}
        </p>
      )}
    </div>
  )
}

/** 首次请求返回前占住窄栏的骨架：和成品同一副骨架（区头、封面、两行正文、底部按钮位），回来时不跳 */
function OsuDailySkeleton() {
  const t = useT()
  const headId = useId()
  return (
    <section
      className="wb-zone osu-daily osu-daily--skeleton"
      aria-labelledby={headId}
      aria-busy="true"
    >
      <WbHead id={headId} title={t("home.bounty.tag")} />
      <div className="osu-daily__cover" aria-hidden />
      <div className="osu-daily__body" aria-hidden>
        <span className="osu-daily__ghost" />
        <span className="osu-daily__ghost osu-daily__ghost--short" />
        <span className="osu-daily__ghost osu-daily__ghost--btn" />
      </div>
    </section>
  )
}

/**
 * 今日推荐谱面：去 osu! 打完，回来点「检查」，通过后累计里程碑往前走一格，达成的那档可以领。
 * 自己取数据、自己管冷却。首次请求在路上时画骨架；没解锁、取不到、今天没有谱面时什么都不画，
 * 并通过 onStatus 告诉页面（任务页据此收起这一栏，或者等它画出来再滚过去）。
 */
export function OsuDailyCard({
  onStatus,
}: {
  onStatus?: (status: OsuDailyStatus) => void
}) {
  const { user, progress, notify, refreshUser, refreshPacks } = useFlat()
  const t = useT()
  const locale = useLocale()
  const headId = useId()
  const { data } = useQuests()
  const userId = user.id
  const locked = featureLockHint("quests", progress) !== null
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  /** 第一次就没取回来：这张卡不出现 */
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<"check" | "claim" | null>(null)
  /** 封面加载失败的那张地址：换成音盘渐变兜底 */
  const [brokenCover, setBrokenCover] = useState<string | null>(null)
  const now = useNow(1000)
  /** 卸载之后才回来的响应，不再动这张卡的状态 */
  const mounted = useRef(false)
  /** 只认最后发出的那次读取：更早发出的带回来的是旧数据 */
  const loadSeq = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  /** 取今天的谱面、通过没有、还要冷却多久 */
  const load = useCallback(() => {
    loadSeq.current += 1
    const id = loadSeq.current
    return fetchOsuDaily(userId).then(
      (view) => {
        if (!mounted.current || id !== loadSeq.current) return
        setLoaded({
          userId,
          view,
          cooldownUntil:
            view.cooldownSeconds > 0
              ? Date.now() + view.cooldownSeconds * 1000
              : 0,
        })
      },
      () => {
        // 取不到就保持原样：第一次取不到，这张卡就不出现；之后取不到，接着显示上一次的
        if (mounted.current && id === loadSeq.current) setFailed(true)
      }
    )
  }, [userId])

  useEffect(() => {
    // 任务功能没解锁时这张卡不出现，请求也不用发
    if (!locked) void load()
  }, [locked, load])

  const check = async () => {
    if (busy !== null) return
    setBusy("check")
    try {
      const result = await checkOsuDaily(userId)
      if (result.passed) {
        notify(t("osu.passedToast"), "success")
        await refreshQuests()
      } else if (result.reason === "no-score") {
        notify(t("osu.noScore"))
      } else {
        notify(t("osu.notMet"))
      }
      // 通过了要换成「已通过」，没通过要拿新的冷却。等它回来再松开按钮，免得旧状态下又被点一次
      if (mounted.current) await load()
    } catch (error) {
      notify(
        error instanceof Error ? error.message : t("common.somethingWrong"),
        "error"
      )
      if (
        mounted.current &&
        error instanceof ApiError &&
        (error.code === "cooldown" || error.code === "osu_busy")
      ) {
        const seconds = error.extra.cooldownSeconds
        if (typeof seconds === "number") {
          const until = Date.now() + seconds * 1000
          setLoaded((last) => last && { ...last, cooldownUntil: until })
        }
      }
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const claim = async (questId: string) => {
    if (busy !== null) return
    setBusy("claim")
    try {
      const { rewards } = await claimQuest(userId, questId)
      notify(
        rewards.length > 0
          ? t("osu.gotReward", { rewards: rewardText(rewards) })
          : t("osu.claimedToast"),
        "success"
      )
      refreshUser()
      refreshPacks()
      void refreshProgress()
      await refreshQuests()
    } catch (error) {
      notify(
        error instanceof Error ? error.message : t("common.somethingWrong"),
        "error"
      )
      // 多半是在别处已经领过了：对一次表，这里才会换成已领
      await refreshQuests()
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const current = !locked && loaded?.userId === userId ? loaded : null
  const beatmap = current?.view.beatmap
  const status: OsuDailyStatus = locked
    ? "empty"
    : current
      ? beatmap
        ? "ready"
        : "empty"
      : failed
        ? "empty"
        : "loading"
  useEffect(() => {
    onStatus?.(status)
  }, [onStatus, status])

  // 累计里程碑（F6：如实展示真实的 1 / 7 / 30 三档，而不是硬取第一条一次性成就）
  const miles = (data?.quests ?? [])
    .filter((entry) => entry.event === PASS_EVENT)
    .sort((a, b) => a.target - b.target)
  const next = miles.find((q) => q.claimable) ?? miles.find((q) => !q.claimed)
  const passes = miles.reduce((max, q) => Math.max(max, q.progress), 0)
  const passed = current?.view.passed ?? false

  // 「没通过 → 通过」这一下给封面上的通过章补一次落印；进来就已通过的不演
  const [seenPassed, setSeenPassed] = useState<boolean | null>(null)
  const [passStamp, setPassStamp] = useState(0)
  if (current && passed !== seenPassed) {
    setSeenPassed(passed)
    if (seenPassed === false && passed) setPassStamp((n) => n + 1)
  }

  // useNow 一秒才走一格，只会比收到响应的时刻早：向上取整的话 60 秒的冷却会先闪一下 61。
  // 所以向下取整，最后不满一秒的那一小段按 1 显示——按钮不能提前亮，服务端会拒绝
  const cooldownLeft = (current?.cooldownUntil ?? 0) - now
  const cooldown =
    cooldownLeft > 0 ? Math.max(1, Math.floor(cooldownLeft / 1000)) : 0
  const state: DailyState = next?.claimable
    ? "claim"
    : passed
      ? "done"
      : !progress.linkedAccount
        ? "bind"
        : cooldown > 0
          ? "cooldown"
          : "check"
  const { shown, phase } = usePhaseSwitch(state, PHASE_EXIT_MS)

  if (status === "loading") return <OsuDailySkeleton />
  if (!current || !beatmap) return null

  const rules: string[] = []
  if (beatmap.minAccuracy !== undefined)
    rules.push(t("osu.ruleAcc", { n: beatmap.minAccuracy }))
  if (beatmap.minRank !== undefined)
    rules.push(t("osu.ruleRank", { rank: beatmap.minRank }))

  // 内容里的名字写成「曲名 [难度名]」：拆开分别排，拆不开就整串当曲名
  const titleMatch = /^(.*\S)\s*\[([^\]]+)\]\s*$/.exec(beatmap.title)
  const song = titleMatch ? titleMatch[1] : beatmap.title
  const diff = titleMatch?.[2]
  const cover =
    beatmap.coverUrl && brokenCover !== beatmap.coverUrl
      ? beatmap.coverUrl
      : null
  const { bestAccuracy, bestRank, resetsAt } = current.view
  const resetAt = new Date(resetsAt)
  const resetTime = Number.isNaN(resetAt.getTime())
    ? "04:00"
    : resetAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      })
  const checking = busy === "check"
  const claiming = busy === "claim"
  const nextName = next ? questName(next.id, next.name, locale) : ""

  /** 按「正在显示」的状态画动作区（退场那 140ms 里还是旧状态的样子），数值都取当前的 */
  const renderActions = (key: DailyState) => {
    switch (key) {
      case "claim":
        return next?.claimable ? (
          <div className="osu-daily__actions" aria-live="polite">
            {/* 在途时不用 disabled（会压到半透明），改成 aria-busy + aria-disabled */}
            <button
              type="button"
              className="arc-btn arc-btn--claim arc-btn--lg"
              disabled={busy !== null && !claiming}
              aria-busy={claiming || undefined}
              aria-disabled={claiming || undefined}
              aria-label={t("quests.claimAria", { name: nextName })}
              onClick={(event) => {
                if (busy !== null) return
                restartAttr(event.currentTarget, "data-flash")
                void claim(next.id)
              }}
            >
              {claiming ? t("common.claiming") : t("osu.claimReward")}
            </button>
          </div>
        ) : null
      case "done":
        return (
          <>
            <p className="osu-daily__note">
              {t("osu.doneNote", { time: resetTime })}
            </p>
            <div className="osu-daily__actions" aria-live="polite">
              <a
                className="arc-btn"
                href={beatmap.url}
                target="_blank"
                rel="noreferrer"
              >
                <LuExternalLink aria-hidden />
                {t("osu.viewOnOsu")}
              </a>
            </div>
          </>
        )
      case "bind":
        return (
          <>
            <p className="osu-daily__note">{t("osu.bindNote")}</p>
            <div className="osu-daily__actions">
              <Link
                className="arc-btn arc-btn--primary"
                to={FLAT_ROUTES.account}
              >
                <LuLink aria-hidden />
                {t("osu.bind")}
              </Link>
              <a
                className="arc-btn"
                href={beatmap.url}
                target="_blank"
                rel="noreferrer"
              >
                <LuExternalLink aria-hidden />
                {t("osu.viewOnOsu")}
              </a>
            </div>
          </>
        )
      default:
        return (
          <>
            <p className="osu-daily__note">{t("osu.checkNote")}</p>
            <div className="osu-daily__actions">
              <a
                className="arc-btn arc-btn--primary"
                href={beatmap.url}
                target="_blank"
                rel="noreferrer"
              >
                <GiPlayButton aria-hidden />
                {t("osu.play")}
              </a>
              <button
                type="button"
                className="arc-btn"
                disabled={(busy !== null && !checking) || cooldown > 0}
                aria-busy={checking || undefined}
                aria-disabled={checking || undefined}
                onClick={() => void check()}
              >
                <LuRefreshCw aria-hidden />
                {checking ? (
                  t("osu.checking")
                ) : cooldown > 0 ? (
                  <span className="arc-num">
                    {t("osu.cooldown", { s: cooldown })}
                  </span>
                ) : (
                  t("osu.checkScore")
                )}
              </button>
            </div>
          </>
        )
    }
  }

  return (
    <section className="wb-zone osu-daily" aria-labelledby={headId}>
      {/* 巨幅水印压在动作区上方的空带里（right 16 / bottom 72），不和按钮重叠 */}
      <WbWatermark text={WB_THEMES.quests.watermark} />
      <WbHead id={headId} title={t("home.bounty.tag")} />
      {/* 查分在途时封面上扫过一道扫描光；悬停时黑胶上叠一层锥形高光 */}
      <div
        className="osu-daily__cover"
        data-scanning={checking ? "" : undefined}
      >
        {cover ? (
          <img
            className="osu-daily__img"
            src={cover}
            alt=""
            onError={() => setBrokenCover(cover)}
          />
        ) : (
          <span className="osu-daily__disc" aria-hidden>
            <GiCompactDisc />
          </span>
        )}
        <span className="osu-daily__scrim" aria-hidden />
        {passed && (
          <span
            key={passStamp}
            className="osu-daily__stamp"
            data-stamp={passStamp > 0 ? "" : undefined}
          >
            <LuCheck aria-hidden />
            {t("osu.passedToday")}
          </span>
        )}
        <div className="osu-daily__caption">
          <h3 className="osu-daily__song" title={beatmap.title}>
            {song}
          </h3>
          {diff && <span className="osu-daily__diff">{diff}</span>}
        </div>
      </div>

      <div className="osu-daily__body">
        <div className="osu-daily__pills">
          {rules.length > 0 ? (
            rules.map((rule) => (
              <span key={rule} className="arc-pill arc-pill--cyan">
                <LuTarget aria-hidden />
                {rule}
              </span>
            ))
          ) : (
            <span className="arc-pill arc-pill--cyan">
              <LuTarget aria-hidden />
              {t("osu.subDefault")}
            </span>
          )}
          {passed && (bestRank || bestAccuracy !== undefined) && (
            <span className="arc-pill arc-pill--good">
              <LuCheck aria-hidden />
              {bestRank && <b>{bestRank}</b>}
              {bestAccuracy !== undefined && (
                <b className="arc-num">{bestAccuracy.toFixed(2)}%</b>
              )}
            </span>
          )}
        </div>
        {miles.length > 0 && (
          <OsuMiles miles={miles} passes={passes} next={next} />
        )}

        <div key={shown} className="osu-daily__phase" data-phase={phase}>
          {renderActions(shown)}
        </div>
      </div>
    </section>
  )
}
