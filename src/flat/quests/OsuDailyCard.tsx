import { useEffect, useId, useState } from "react"
import { GiCompactDisc, GiPlayButton } from "react-icons/gi"
import {
  LuCheck,
  LuChevronRight,
  LuExternalLink,
  LuLink,
  LuTarget,
} from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { usePhaseSwitch } from "@/flat/ui/motion"
import { WbHead, WbWatermark } from "@/flat/ui/Workbench"
import { WB_THEMES } from "@/flat/ui/workbenchThemes"
import { useT } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"

import { rankText } from "./osuFormat"
import { OsuCheckButton, OsuClaimButton, OsuMiles } from "./osuParts"
import { useOsuDaily, useOsuMilestones } from "./useOsuDaily"

import "./osu-daily-card.css"

/**
 * 动作区的四种状态：可领（有里程碑达成没领）/ 已通过 / 绑定 / 可检查（冷却写在按钮上）。
 * 换状态时旧的先退 140ms，新的再浮上来
 */
type DailyState = "claim" | "done" | "bind" | "check"
const PHASE_EXIT_MS = 140

/** 这张卡此刻画什么：取数中（画骨架）/ 有谱面 / 不出现（没解锁、取不到或今天没有谱面） */
export type OsuDailyStatus = "loading" | "ready" | "empty"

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
 * 取数、检查、领奖都在 useOsuDaily 里；点封面或「查看详情」去推歌页。
 * 首次请求在路上时画骨架；没解锁、取不到、今天没有谱面时什么都不画，
 * 并通过 onStatus 告诉页面（任务页据此收起这一栏，或者等它画出来再滚过去）。
 */
export function OsuDailyCard({
  onStatus,
}: {
  onStatus?: (status: OsuDailyStatus) => void
}) {
  const { progress } = useFlat()
  const t = useT()
  const headId = useId()
  const osu = useOsuDaily()
  const { miles, passes, next } = useOsuMilestones()
  const { view } = osu
  /** 封面加载失败的那张地址：换成音盘渐变兜底 */
  const [brokenCover, setBrokenCover] = useState<string | null>(null)

  const beatmap = view?.beatmap
  const status: OsuDailyStatus = beatmap
    ? "ready"
    : view || osu.failed || featureLockHint("quests", progress) !== null
      ? "empty"
      : "loading"
  useEffect(() => {
    onStatus?.(status)
  }, [onStatus, status])

  const passed = view?.passed ?? false

  // 「没通过 → 通过」这一下给封面上的通过章补一次落印；进来就已通过的不演
  const [seenPassed, setSeenPassed] = useState<boolean | null>(null)
  const [passStamp, setPassStamp] = useState(0)
  if (view && passed !== seenPassed) {
    setSeenPassed(passed)
    if (seenPassed === false && passed) setPassStamp((n) => n + 1)
  }

  const state: DailyState = next?.claimable
    ? "claim"
    : passed
      ? "done"
      : progress.linkedAccount
        ? "check"
        : "bind"
  const { shown, phase } = usePhaseSwitch(state, PHASE_EXIT_MS)

  if (status === "loading") return <OsuDailySkeleton />
  if (!view || !beatmap) return null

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
  const { bestAccuracy, bestRank } = view

  /** 按「正在显示」的状态画动作区（退场那 140ms 里还是旧状态的样子），数值都取当前的 */
  const renderActions = (key: DailyState) => {
    switch (key) {
      case "claim":
        return next?.claimable ? (
          <div className="osu-daily__actions" aria-live="polite">
            <OsuClaimButton osu={osu} quest={next} />
          </div>
        ) : null
      case "done":
        return (
          <div className="osu-daily__actions">
            <a
              className="arc-btn"
              href={beatmap.url}
              target="_blank"
              rel="noreferrer"
            >
              <LuExternalLink aria-hidden />
              {t("osu.viewOnOsu")}
            </a>
            {progress.linkedAccount && (
              <OsuCheckButton osu={osu} onCheck={() => void osu.check()} />
            )}
          </div>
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
            <OsuCheckButton osu={osu} onCheck={() => void osu.check()} />
          </div>
        )
    }
  }

  return (
    <section className="wb-zone osu-daily" aria-labelledby={headId}>
      {/* 巨幅水印压在动作区上方的空带里（right 16 / bottom 72），不和按钮重叠 */}
      <WbWatermark text={WB_THEMES.quests.watermark} />
      <WbHead id={headId} title={t("home.bounty.tag")}>
        <Link className="arc-btn arc-btn--sm" to={FLAT_ROUTES.daily}>
          {t("daily.viewDetail")}
          <LuChevronRight aria-hidden />
        </Link>
      </WbHead>
      {/* 整块封面连曲名都能点进推歌页。查分在途时封面上扫过一道扫描光；悬停时黑胶上叠一层锥形高光 */}
      <Link
        className="osu-daily__cover"
        to={FLAT_ROUTES.daily}
        data-scanning={osu.busy === "check" ? "" : undefined}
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
      </Link>

      <div className="osu-daily__body">
        {/* 没通过写条件，通过了写成绩；旧的通过记录没有成绩，整行不出现 */}
        {!passed ? (
          <div className="osu-daily__pills">
            {(rules.length > 0 ? rules : [t("osu.subDefault")]).map((rule) => (
              <span key={rule} className="arc-pill arc-pill--cyan">
                <LuTarget aria-hidden />
                {rule}
              </span>
            ))}
          </div>
        ) : bestRank || bestAccuracy !== undefined ? (
          <div className="osu-daily__pills">
            <span className="arc-pill arc-pill--good">
              <LuCheck aria-hidden />
              {bestRank && <b>{rankText(bestRank)}</b>}
              {bestAccuracy !== undefined && (
                <b className="arc-num">{bestAccuracy.toFixed(2)}%</b>
              )}
            </span>
          </div>
        ) : null}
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
