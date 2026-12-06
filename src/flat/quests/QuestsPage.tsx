import { useEffect, useState } from "react"

import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { useT } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"

import { useQuestActions } from "./actions"
import { OsuDailyCard } from "./OsuDailyCard"
import { OSU_DAILY_SLOT, SIGN_IN_SLOT } from "./QuestRow"
import { SignInCard } from "./SignInCard"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "./store"

import "./quests.css"

/** 任务页：每日签到与今日推荐谱面悬赏 */
export function QuestsPage() {
  const { progress } = useFlat()
  const t = useT()
  const { data, error } = useQuests()
  const actions = useQuestActions()
  const [retrying, setRetrying] = useState(false)
  const lock = featureLockHint("quests", progress)

  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  const retry = () => {
    setRetrying(true)
    void refreshQuests().then(() => setRetrying(false))
  }

  return (
    <div className="fl-page quests-page">
      <div className="fl-page__head">
        <h1 className="fl-page__title">{t("quests.title")}</h1>
        <span className="fl-page__spacer" />
        <Link className="bk-btn" to={FLAT_ROUTES.achievements}>
          {t("quests.viewAchievements")}
        </Link>
      </div>

      {lock !== null ? (
        <div className="fl-lock">{lock}</div>
      ) : data === null && error !== null ? (
        <div className="bk-empty" role="alert">
          <span className="bk-error">{error}</span>
          <button type="button" className="bk-btn" disabled={retrying} onClick={retry}>
            {retrying ? t("common.retrying") : t("common.retry")}
          </button>
        </div>
      ) : data === null ? (
        <div className="bk-empty" role="status" aria-live="polite">
          {t("quests.loading")}
        </div>
      ) : (
        <div className="quests-page__body">
          <div className="quests-page__slot" id={SIGN_IN_SLOT}>
            <SignInCard actions={actions} />
          </div>
          <div className="quests-page__slot" id={OSU_DAILY_SLOT}>
            <OsuDailyCard key={data.signIn.today} />
          </div>
        </div>
      )}
    </div>
  )
}
