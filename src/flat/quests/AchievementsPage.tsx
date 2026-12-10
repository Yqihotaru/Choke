import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { GiTrophyCup } from "react-icons/gi"
import { LuLock, LuTriangleAlert } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questGroup } from "@/i18n/quests"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"
import type { QuestsOverview, QuestView } from "@choke/shared/quests"

import { useQuestActions } from "./actions"
import { QuestRow, QuestsNav, compareQuests, useSlotJump } from "./QuestRow"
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

/** 成就页：顶栏「任务 ⇄ 成就」分段 + 总进度 + 一键领取，下面是分类分段和荣誉徽章墙 */
export function AchievementsPage() {
  const { progress } = useFlat()
  const t = useT()
  const { data, error } = useQuests()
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
    <section
      className="arc-page achievements-page"
      aria-label={t("nav.achievements")}
    >
      {lock === null && data !== null ? (
        <AchievementsBoard data={data} />
      ) : (
        <>
          <div className="arc-toolbar">
            <QuestsNav current="achievements" />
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
          ) : error !== null ? (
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
          ) : (
            <div className="arc-empty" role="status" aria-live="polite">
              <span className="arc-empty__icon" aria-hidden>
                <GiTrophyCup />
              </span>
              <p className="arc-empty__title">{t("achievements.loading")}</p>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function AchievementsBoard({ data }: { data: QuestsOverview }) {
  const actions = useQuestActions()
  const jump = useSlotJump()
  const t = useT()
  const locale = useLocale()
  const groups = useMemo(() => groupQuests(data.quests), [data.quests])
  const [activeGroup, setActiveGroup] = useState<string>(ALL_GROUP)

  // 「已完成」按已达成算（已领取 + 待领取），不然会出现「已完成 0/47」旁边却「一键领取 8 项」
  const totalDone = useMemo(
    () =>
      data.quests.reduce(
        (sum, q) => sum + (q.claimed || q.claimable ? 1 : 0),
        0
      ),
    [data.quests]
  )
  const total = data.quests.length
  const donePct = total > 0 ? (totalDone / total) * 100 : 0

  const resolvedGroup =
    activeGroup === ALL_GROUP || groups.some((g) => g.title === activeGroup)
      ? activeGroup
      : ALL_GROUP
  const visibleGroups =
    resolvedGroup === ALL_GROUP
      ? groups
      : groups.filter((g) => g.title === resolvedGroup)

  const signedToday = data.signIn.signedToday
  const progressText = t("achievements.progress", {
    done: num(totalDone),
    total: num(total),
  })

  return (
    <>
      <div className="arc-toolbar">
        <QuestsNav current="achievements" claimable={data.claimable} />
        <span className="arc-toolbar__spacer" />
        <div className="arc-toolbar__group">
          <div className="ach-progress">
            <GiTrophyCup className="ach-progress__icon" aria-hidden />
            <span className="ach-progress__text arc-num">{progressText}</span>
            <div
              className="arc-meter arc-meter--amber ach-progress__meter"
              role="progressbar"
              aria-label={progressText}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={totalDone}
              style={{ "--meter": `${donePct}%` } as CSSProperties}
            >
              <span className="arc-meter__fill" />
            </div>
          </div>
          <button
            type="button"
            className={[
              "arc-btn",
              data.claimable > 0 && "arc-btn--claim is-hero",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={data.claimable === 0 || actions.busy !== null}
            onClick={() => void actions.claimAll()}
          >
            {actions.busy === "claim-all"
              ? t("common.claiming")
              : data.claimable > 0
                ? t("achievements.claimCount", { n: num(data.claimable) })
                : t("achievements.nothingToClaim")}
          </button>
        </div>
      </div>

      {groups.length > 1 && (
        <div
          className="arc-seg ach-tabs"
          role="tablist"
          aria-label={t("achievements.tabsAria")}
        >
          <button
            type="button"
            role="tab"
            className="arc-seg__item"
            aria-selected={resolvedGroup === ALL_GROUP}
            data-sfx="toggle"
            onClick={() => setActiveGroup(ALL_GROUP)}
          >
            {t("achievements.all")}
            <em className="ach-tabs__count arc-num">
              {totalDone}/{total}
            </em>
            {data.claimable > 0 && (
              <span className="arc-seg__badge arc-seg__badge--good">
                +{data.claimable}
              </span>
            )}
          </button>
          {groups.map((group) => (
            <button
              key={group.title}
              type="button"
              role="tab"
              className="arc-seg__item"
              aria-selected={resolvedGroup === group.title}
              data-sfx="toggle"
              onClick={() => setActiveGroup(group.title)}
            >
              {questGroup(group.title, locale)}
              <em className="ach-tabs__count arc-num">
                {group.claimed + group.claimable}/{group.quests.length}
              </em>
              {group.claimable > 0 && (
                <span className="arc-seg__badge arc-seg__badge--good">
                  +{group.claimable}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {visibleGroups.length > 0 ? (
        <div
          className="ach-board arc-stagger"
          aria-label={t("achievements.listAria")}
          role="region"
        >
          {visibleGroups.map((group) => (
            <section key={group.title} className="ach-group">
              {resolvedGroup === ALL_GROUP && (
                <h2 className="ach-group__title">
                  {questGroup(group.title, locale)}
                  <span className="arc-num">
                    {group.claimed + group.claimable}/{group.quests.length}
                  </span>
                </h2>
              )}
              <ul className="ach-grid">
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
            </section>
          ))}
        </div>
      ) : (
        <div className="arc-empty" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <GiTrophyCup />
          </span>
          <p className="arc-empty__title">{t("achievements.empty")}</p>
        </div>
      )}
      <p className="ach-note">{t("achievements.note")}</p>
    </>
  )
}
