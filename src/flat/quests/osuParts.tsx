import type { CSSProperties } from "react"
import { LuCheck, LuRefreshCw } from "react-icons/lu"

import { restartAttr } from "@/flat/ui/motion"
import { rewardText } from "@/flat/ui/Rewards"
import { useNow } from "@/flat/ui/time"
import { WbCount } from "@/flat/ui/Workbench"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questName } from "@/i18n/quests"
import type { QuestView } from "@choke/shared/quests"

import { LootReadout } from "./loot"
import type { OsuDaily, OsuMilestones } from "./useOsuDaily"

import "./osu-daily-card.css"

/**
 * 「检查成绩」：通过以后改叫「刷新成绩」，照样能点。冷却的秒数写在按钮上。
 * 秒表只在这个按钮里走，放它的页面不用每秒重画
 */
export function OsuCheckButton({
  osu,
  onCheck,
  className = "arc-btn",
}: {
  osu: OsuDaily
  onCheck: () => void
  className?: string
}) {
  const t = useT()
  const now = useNow(1000)
  // useNow 一秒才走一格，只会比收到响应的时刻早：向上取整的话 60 秒的冷却会先闪一下 61。
  // 所以向下取整，最后不满一秒的那一小段按 1 显示——按钮不能提前亮，服务端会拒绝
  const left = osu.cooldownUntil - now
  const cooldown = left > 0 ? Math.max(1, Math.floor(left / 1000)) : 0
  const checking = osu.busy === "check"
  const passed = osu.view?.passed ?? false
  return (
    <button
      type="button"
      className={className}
      disabled={(osu.busy !== null && !checking) || cooldown > 0}
      // 在途时不用 disabled（会压到半透明），改成 aria-busy + aria-disabled
      aria-busy={checking || undefined}
      aria-disabled={checking || undefined}
      onClick={onCheck}
    >
      <LuRefreshCw aria-hidden />
      {checking ? (
        t("osu.checking")
      ) : cooldown > 0 ? (
        <span className="arc-num">
          {t(passed ? "osu.refreshCooldown" : "osu.cooldown", { s: cooldown })}
        </span>
      ) : (
        t(passed ? "osu.refreshScore" : "osu.checkScore")
      )}
    </button>
  )
}

/** 领取打歌里程碑奖励 */
export function OsuClaimButton({
  osu,
  quest,
}: {
  osu: OsuDaily
  quest: QuestView
}) {
  const t = useT()
  const locale = useLocale()
  const claiming = osu.busy === "claim"
  return (
    <button
      type="button"
      className="arc-btn arc-btn--claim arc-btn--lg"
      disabled={osu.busy !== null && !claiming}
      aria-busy={claiming || undefined}
      aria-disabled={claiming || undefined}
      aria-label={t("quests.claimAria", {
        name: questName(quest.id, quest.name, locale),
      })}
      onClick={(event) => {
        if (osu.busy !== null) return
        restartAttr(event.currentTarget, "data-flash")
        void osu.claim(quest.id)
      }}
    >
      {claiming ? t("common.claiming") : t("osu.claimReward")}
    </button>
  )
}

/**
 * 打歌里程碑刻度：每档一个节点，节点之间的槽按累计通过次数注满；节点里写这档要几次。
 * detailed（推歌页）：每档下面直接写奖励，标题和次数由外面的区头写
 */
export function OsuMiles({
  miles,
  passes,
  next,
  detailed = false,
}: OsuMilestones & { detailed?: boolean }) {
  const t = useT()
  const locale = useLocale()
  return (
    <div className="osu-miles" data-detailed={detailed ? "" : undefined}>
      {!detailed && (
        <div className="osu-miles__head">
          <span className="osu-miles__title">{t("osu.milesTitle")}</span>
          <span className="osu-miles__count">
            <OsuMilesCount passes={passes} miles={miles} />
          </span>
        </div>
      )}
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
              {detailed && (
                <span
                  className="osu-miles__gain"
                  title={rewardText(quest.rewards)}
                >
                  <LootReadout lines={quest.rewards} max={4} />
                  <span className="arc-sr-only">
                    {rewardText(quest.rewards)}
                  </span>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {detailed ? null : next ? (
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

/** 「已通过 N 次」 */
export function OsuMilesCount({ passes, miles }: Pick<OsuMilestones, "passes" | "miles">) {
  const t = useT()
  const target = miles.at(-1)?.target
  const capped = target !== undefined && passes >= target
  return (
    <WbCount
      text={t("osu.milesCount", { n: "{n}" })}
      n={<span className="arc-num">{capped ? `${target.toLocaleString("en-US")}+` : passes.toLocaleString("en-US")}</span>}
    />
  )
}
