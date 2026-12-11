import { useEffect, useRef, useState } from "react"
import { GiTrophyCup } from "react-icons/gi"
import { LuLock, LuTriangleAlert } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { useT } from "@/i18n/messages"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import { useQuestActions } from "./actions"
import { DailyTabs, useDailyHandoff } from "./DailyHead"
import { takeQueuedSlot } from "./jump"
import { OsuDailyCard, type OsuDailyStatus } from "./OsuDailyCard"
import { OSU_DAILY_SLOT, SIGN_IN_SLOT, useSlotJump } from "./QuestRow"
import { SignInCard } from "./SignInCard"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "./store"

import "./quests.css"

/** 从成就页「前往」过来：等两栏的进场（≤520ms）放完再滚过去闪框，免得闪框被进场位移盖住 */
const QUEUED_JUMP_DELAY_MS = 480

/**
 * 任务页：远征工作台的紫色页。顶上是和成就页同位同形的无框大字页签行，
 * 下面一块通高齐平的双栏工作台：左边整月签到舞台（主角），右边今日打歌悬赏窄栏。
 * 两栏顶边、底边对齐，底部给悬浮球留出安全带；窄屏 / 矮屏退回自然流。
 * 签到的落章、光环、音效由页面编排，所以动作 hook 走 quiet（提示条只显示文字）
 */
export function QuestsPage() {
  const { progress } = useFlat()
  const t = useT()
  const { data, error } = useQuests()
  const actions = useQuestActions({ quiet: true })
  const jump = useSlotJump()
  // useSlotJump 每次渲染都给一个新函数：放进 ref，等待跳转的定时器不会被重渲染一再推迟
  const jumpRef = useRef(jump)
  useEffect(() => {
    jumpRef.current = jump
  })
  const hold = useDailyHandoff("quests")
  const [retrying, setRetrying] = useState(false)
  /** 打歌悬赏栏此刻的状态：取数中画骨架；确定没有谱面就把这一栏平滑收起 */
  const [osu, setOsu] = useState<OsuDailyStatus>("loading")
  /** 成就页「前往」带过来的目标板（挂载时取一次） */
  const [queued, setQueued] = useState(takeQueuedSlot)
  const lock = featureLockHint("quests", progress)
  const lockTag = lock !== null ? featureLockTag("quests", progress) : null

  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  // 目标板画出来再跳：签到板等总览回来；推荐谱面板还要等它取完谱面（没有谱面时 jump 会如实提示）
  const ready =
    data !== null && (queued !== OSU_DAILY_SLOT || osu !== "loading")
  useEffect(() => {
    if (!queued || !ready) return
    const timer = window.setTimeout(() => {
      setQueued(null)
      jumpRef.current(queued)
    }, QUEUED_JUMP_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [queued, ready])

  const retry = () => {
    setRetrying(true)
    void refreshQuests().then(() => setRetrying(false))
  }

  return (
    <section
      className="arc-page wb-page quests-page"
      data-wb="quests"
      aria-label={t("quests.title")}
    >
      <h1 className="arc-sr-only">{t("quests.title")}</h1>
      <DailyTabs
        current="quests"
        claimable={data?.claimable ?? 0}
        hold={hold}
      />

      {lock !== null ? (
        <div className="arc-lock" role="status" data-wb-slot="main">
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
        <div className="arc-empty" role="alert" data-wb-slot="main">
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
        <div
          className="arc-empty"
          role="status"
          aria-live="polite"
          data-wb-slot="main"
        >
          <span className="arc-empty__icon" aria-hidden>
            <GiTrophyCup />
          </span>
          <p className="arc-empty__title">{t("quests.loading")}</p>
        </div>
      ) : (
        <div className="daily-board" data-aux={osu}>
          <div
            className="quests-page__slot daily-board__main"
            id={SIGN_IN_SLOT}
            data-wb-slot="main"
          >
            <SignInCard actions={actions} />
          </div>
          <div
            className="quests-page__slot daily-board__side"
            id={OSU_DAILY_SLOT}
            data-wb-slot="aux"
          >
            <OsuDailyCard key={data.signIn.today} onStatus={setOsu} />
          </div>
        </div>
      )}
    </section>
  )
}
