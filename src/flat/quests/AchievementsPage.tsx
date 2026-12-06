import { Fragment, useEffect, useMemo, useState } from "react"

import { useFlat } from "@/flat/context"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questGroup } from "@/i18n/quests"
import { featureLockHint } from "@/tutorial/unlocks"
import type { QuestsOverview, QuestView } from "@choke/shared/quests"

import { useQuestActions } from "./actions"
import { QuestRow, compareQuests, useSlotJump } from "./QuestRow"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "./store"

import "./quests.css"

const num = (value: number) => value.toLocaleString("en-US")

const ALL_GROUP = "__all__"

interface QuestGroup {
  title: string
  quests: QuestView[]
  claimable: number
  claimed: number
}

/** 成就按 group 分栏，栏的先后照服务端给的出现顺序 */
function groupQuests(quests: readonly QuestView[]): QuestGroup[] {
  if (quests.length === 0) return []
  const groups = new Map<string, QuestView[]>()
  for (const quest of quests) {
    const title = quest.group ?? "其他"
    const list = groups.get(title)
    if (list) list.push(quest)
    else groups.set(title, [quest])
  }
  return [...groups].map(([title, list]) => {
    const sorted = [...list].sort(compareQuests)
    let claimable = 0
    let claimed = 0
    for (const q of sorted) {
      if (q.claimable) claimable += 1
      if (q.claimed) claimed += 1
    }
    return { title, quests: sorted, claimable, claimed }
  })
}

/** 成就页：按分类页签切换的一次性成就列表与一键领取 */
export function AchievementsPage() {
  const { progress } = useFlat()
  const t = useT()
  const { data, error } = useQuests()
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
      {lock === null && data !== null ? (
        <AchievementsBoard data={data} />
      ) : (
        <>
          <div className="fl-page__head">
            <h1 className="fl-page__title">{t("achievements.title")}</h1>
          </div>
          {lock !== null ? (
            <div className="fl-lock">{lock}</div>
          ) : error !== null ? (
            <div className="bk-empty" role="alert">
              <span className="bk-error">{error}</span>
              <button type="button" className="bk-btn" disabled={retrying} onClick={retry}>
                {retrying ? t("common.retrying") : t("common.retry")}
              </button>
            </div>
          ) : (
            <div className="bk-empty" role="status" aria-live="polite">
              {t("achievements.loading")}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function AchievementsBoard({ data }: { data: QuestsOverview }) {
  const actions = useQuestActions()
  const jump = useSlotJump()
  const t = useT()
  const locale = useLocale()
  const groups = useMemo(() => groupQuests(data.quests), [data.quests])
  const [activeGroup, setActiveGroup] = useState<string>(ALL_GROUP)

  const totalClaimed = useMemo(
    () => data.quests.reduce((sum, q) => sum + (q.claimed ? 1 : 0), 0),
    [data.quests],
  )

  const resolvedGroup =
    activeGroup === ALL_GROUP || groups.some((g) => g.title === activeGroup)
      ? activeGroup
      : ALL_GROUP
  const visibleGroups =
    resolvedGroup === ALL_GROUP ? groups : groups.filter((g) => g.title === resolvedGroup)

  const signedToday = data.signIn.signedToday

  return (
    <>
      <div className="fl-page__head">
        <h1 className="fl-page__title">{t("achievements.title")}</h1>
        <span className="quests-page__summary bk-num">
          {t("achievements.progress", { done: num(totalClaimed), total: num(data.quests.length) })}
        </span>
        <span className="fl-page__spacer" />
        <button
          type="button"
          className="bk-btn fl-claim quests-page__claim-all"
          disabled={data.claimable === 0 || actions.busy !== null}
          onClick={() => void actions.claimAll()}
        >
          {actions.busy === "claim-all" ? (
            t("common.claiming")
          ) : data.claimable > 0 ? (
            t("achievements.claimCount", { n: num(data.claimable) })
          ) : (
            t("achievements.nothingToClaim")
          )}
        </button>
      </div>
      {groups.length > 1 && (
        <div className="bk-chips quests-page__tabs" role="tablist" aria-label={t("achievements.tabsAria")}>
          <button
            type="button"
            role="tab"
            className="bk-chip"
            aria-selected={resolvedGroup === ALL_GROUP}
            data-sfx="toggle"
            onClick={() => setActiveGroup(ALL_GROUP)}
          >
            {t("achievements.all")}
            <em className="bk-num">
              {totalClaimed}/{data.quests.length}
            </em>
            {data.claimable > 0 && <small className="bk-num">+{data.claimable}</small>}
          </button>
          {groups.map((group) => (
            <button
              key={group.title}
              type="button"
              role="tab"
              className="bk-chip"
              aria-selected={resolvedGroup === group.title}
              data-sfx="toggle"
              onClick={() => setActiveGroup(group.title)}
            >
              {questGroup(group.title, locale)}
              <em className="bk-num">
                {group.claimed}/{group.quests.length}
              </em>
              {group.claimable > 0 && <small className="bk-num">+{group.claimable}</small>}
            </button>
          ))}
        </div>
      )}
      <div className="quests-page__main">
        {visibleGroups.length > 0 ? (
          <section className="fl-card quests-list" aria-label={t("achievements.listAria")}>
            {visibleGroups.map((group) => (
              <Fragment key={group.title}>
                {resolvedGroup === ALL_GROUP && (
                  <h2 className="quests-list__group">
                    {questGroup(group.title, locale)}
                    <span className="bk-num">
                      {group.claimed}/{group.quests.length}
                    </span>
                  </h2>
                )}
                <ul className="quests-list__rows">
                  {group.quests.map((quest) => (
                    <QuestRow
                      key={quest.id}
                      quest={quest}
                      actions={actions}
                      onJump={jump}
                      signedToday={signedToday}
                    />
                  ))}
                </ul>
              </Fragment>
            ))}
          </section>
        ) : (
          <div className="bk-empty">{t("achievements.empty")}</div>
        )}
        <p className="bk-note">{t("achievements.note")}</p>
      </div>
    </>
  )
}
