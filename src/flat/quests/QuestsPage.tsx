import { useEffect, useState } from "react"
import { GiTrophyCup } from "react-icons/gi"
import {
  LuCalendarDays,
  LuCheck,
  LuLock,
  LuTriangleAlert,
} from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { useT } from "@/i18n/messages"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import { useQuestActions } from "./actions"
import { OsuDailyCard } from "./OsuDailyCard"
import { OSU_DAILY_SLOT, QuestsNav, SIGN_IN_SLOT } from "./QuestRow"
import { SignInCard } from "./SignInCard"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "./store"

import "./quests.css"

const num = (value: number) => value.toLocaleString("en-US")

/** 任务页：顶栏「任务 ⇄ 成就」分段 + 今日状态，下面是签到打卡轨和今日打歌悬赏两张主卡 */
export function QuestsPage() {
  const { progress } = useFlat()
  const t = useT()
  const { data, error } = useQuests()
  const actions = useQuestActions()
  const [retrying, setRetrying] = useState(false)
  const lock = featureLockHint("quests", progress)
  const lockTag = lock !== null ? featureLockTag("quests", progress) : null

  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  const retry = () => {
    setRetrying(true)
    void refreshQuests().then(() => setRetrying(false))
  }

  return (
    <section className="arc-page quests-page" aria-label={t("quests.title")}>
      <div className="arc-toolbar">
        <QuestsNav current="quests" claimable={data?.claimable ?? 0} />
        <span className="arc-toolbar__spacer" />
        {data && (
          <div className="arc-toolbar__group">
            {data.signIn.signedToday ? (
              <span className="arc-pill arc-pill--good arc-pill--lg">
                <LuCheck aria-hidden />
                {t("signin.signedToday")}
              </span>
            ) : (
              <span className="arc-pill arc-pill--purple arc-pill--lg">
                <LuCalendarDays aria-hidden />
                {t("home.today.notSigned")}
              </span>
            )}
            {data.claimable > 0 && (
              <span className="arc-pill arc-pill--good arc-pill--lg">
                <GiTrophyCup aria-hidden />
                <b className="arc-num">{num(data.claimable)}</b>
                {t("home.today.claimable")}
              </span>
            )}
          </div>
        )}
      </div>

      {lock !== null ? (
        <div className="arc-lock" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <LuLock />
          </span>
          {lockTag && (
            <span className="arc-pill arc-pill--purple">
              <LuLock aria-hidden />
              {lockTag}
            </span>
          )}
          <p className="arc-empty__title">{lock}</p>
        </div>
      ) : data === null && error !== null ? (
        <div className="arc-empty" role="alert">
          <span className="arc-empty__icon" aria-hidden>
            <LuTriangleAlert />
          </span>
          <p className="arc-empty__title">{error}</p>
          <div className="arc-empty__actions">
            <button
              type="button"
              className="arc-btn"
              disabled={retrying}
              onClick={retry}
            >
              {retrying ? t("common.retrying") : t("common.retry")}
            </button>
          </div>
        </div>
      ) : data === null ? (
        <div className="arc-empty" role="status" aria-live="polite">
          <span className="arc-empty__icon" aria-hidden>
            <GiTrophyCup />
          </span>
          <p className="arc-empty__title">{t("quests.loading")}</p>
        </div>
      ) : (
        <div className="quests-page__body arc-stagger">
          <div className="quests-page__slot" id={SIGN_IN_SLOT}>
            <SignInCard actions={actions} />
          </div>
          <div className="quests-page__slot" id={OSU_DAILY_SLOT}>
            <OsuDailyCard key={data.signIn.today} />
          </div>
        </div>
      )}
    </section>
  )
}
