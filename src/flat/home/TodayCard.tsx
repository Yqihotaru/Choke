import { useEffect, useState } from "react"

import { useFlat } from "@/flat/context"
import { HomeHead } from "@/flat/home/HomeHead"
import { Link } from "@/flat/Link"
import { useQuestActions } from "@/flat/quests/actions"
import { QuestRow, SIGN_IN_SLOT, compareQuests, useSlotJump } from "@/flat/quests/QuestRow"
import { SignInDay } from "@/flat/quests/SignInCard"
import {
  refreshQuests,
  refreshQuestsUnlessPending,
  useQuests,
} from "@/flat/quests/store"
import { FLAT_ROUTES } from "@/flat/router"
import { useT } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"

/** 签到那一排放几天，今天前面留几天：前四天、今天、后两天。月初月底不够就顺着往另一头挪 */
const STRIP_DAYS = 7
const STRIP_BEFORE = 4
/** 最多列几条成就；全部的在成就页 */
const QUEST_ROWS = 3

/**
 * 首页的「今日」卡：每日签到和最接近完成的几条成就。
 * 读的是成就页那一份总览，领取也是同一套动作；要看全部就去成就页。
 */
export function TodayCard() {
  const { progress } = useFlat()
  const { data, error } = useQuests()
  // 这张卡上的签到、宝箱、任务和一键领取共用一个「正在进行」
  const actions = useQuestActions()
  const jump = useSlotJump()
  const [retrying, setRetrying] = useState(false)
  const lock = featureLockHint("quests", progress)
  const t = useT()

  // 外壳里那份可能是几分钟前取的，进页面先对一次；正好有一次在路上就等它。没解锁时不会发请求
  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  if (lock !== null || data === null) {
    const retry = () => {
      setRetrying(true)
      void refreshQuests().then(() => setRetrying(false))
    }
    return (
      <section className="fl-card home-today">
        <HomeHead title={t("home.today")} />
        {lock !== null ? (
          <p className="bk-note">{lock}</p>
        ) : error !== null ? (
          <div className="bk-empty" role="alert">
            <span className="bk-error">{error}</span>
            <button type="button" className="bk-btn bk-btn--sm" disabled={retrying} onClick={retry}>
              {retrying ? t("common.retrying") : t("common.retry")}
            </button>
          </div>
        ) : (
          <p className="bk-note" role="status">
            {t("home.today.loading")}
          </p>
        )}
      </section>
    )
  }

  const { today, signedToday, days } = data.signIn
  const todayIndex = Math.max(
    0,
    days.findIndex((day) => day.day === today),
  )
  const stripStart = Math.max(0, Math.min(todayIndex - STRIP_BEFORE, days.length - STRIP_DAYS))
  const strip = days.slice(stripStart, stripStart + STRIP_DAYS)

  // 可领的在前，其次是离完成最近的；领过的不占地方
  const rows = data.quests
    .filter((quest) => !quest.claimed && !quest.secret)
    .sort(compareQuests)
    .slice(0, QUEST_ROWS)

  return (
    <section className="fl-card home-today">
      <HomeHead
        eyebrow={t("home.today")}
        tone={data.claimable > 0 ? "good" : undefined}
        title={
          data.claimable > 0 ? (
            <>
              <span className="bk-num">{data.claimable.toLocaleString("en-US")}</span> {t("home.today.claimable")}
            </>
          ) : signedToday ? (
            t("home.today.allDone")
          ) : (
            t("home.today.notSigned")
          )
        }
        aside={
          <>
            <Link className="fl-link" to={FLAT_ROUTES.quests}>
              {t("home.today.allQuests")}
            </Link>
            {data.claimable > 0 && (
              <button
                type="button"
                className="bk-btn bk-btn--sm fl-claim"
                disabled={actions.busy !== null}
                onClick={() => void actions.claimAll()}
              >
                {actions.busy === "claim-all" ? t("common.claiming") : t("common.claimAll")}
              </button>
            )}
          </>
        }
      />
      <div className="home-today__signin" id={SIGN_IN_SLOT}>
        <ol className="quests-signin__cal" aria-label={t("home.today.signinAria")}>
          {strip.map((day) => (
            <SignInDay key={day.day} day={day} today={today} />
          ))}
        </ol>
        <button
          type="button"
          className="bk-btn bk-btn--sm fl-claim"
          disabled={signedToday || actions.busy !== null}
          onClick={() => void actions.signIn()}
        >
          {actions.busy === "sign-in" ? t("common.signingIn") : signedToday ? t("home.today.signedToday") : t("common.signIn")}
        </button>
      </div>
      {rows.length > 0 ? (
        <ul className="quests-list__rows">
          {rows.map((quest) => (
            <QuestRow
              key={quest.id}
              quest={quest}
              actions={actions}
              onJump={jump}
              signedToday={signedToday}
              compact
            />
          ))}
        </ul>
      ) : (
        data.quests.length > 0 && <p className="bk-note">{t("home.today.allClaimed")}</p>
      )}
    </section>
  )
}
