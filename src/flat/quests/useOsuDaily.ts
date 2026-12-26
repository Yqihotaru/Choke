import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"

import { ApiError, checkOsuDaily, claimQuest } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { rewardText } from "@/flat/ui/Rewards"
import { useT } from "@/i18n/messages"
import { refreshProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"
import type { OsuDailyView } from "@choke/shared/osu-daily"
import type { QuestEvent, QuestView } from "@choke/shared/quests"

import {
  getOsuDaily,
  loadOsuDaily,
  patchOsuDaily,
  subscribeOsuDaily,
  watchOsuDaily,
} from "./osuDailyStore"
import { refreshQuests, useQuests } from "./store"

/**
 * 通过今天的推荐谱面记的是这个任务事件：服务端每通过一次就累加一次，
 * 奖励在带这个事件的那几条累计里程碑成就上（1 / 7 / 30 次），不是「今天这张谱」本身
 */
const PASS_EVENT: QuestEvent = "osu-daily-pass"

/**
 * 没拿到歌曲详情时，隔多久各补取一次（毫秒）；补完这两次就停。
 * 第一次应对服务端只是慢了一点；第二次应对真的失败过：服务端失败后 30 秒内不会再查 osu!，要等过了这段再取
 */
const DETAIL_RETRY_MS = [4000, 35_000]

export interface OsuDaily {
  /** 今天的推歌和自己的成绩；没解锁、还没取到、取不到时是 null */
  view: OsuDailyView | null
  /** 手上没有今天的歌，而且最近一次没取回来 */
  failed: boolean
  /** 冷却结束的本机时间；没在冷却是 0 */
  cooldownUntil: number
  /** 正在检查或领奖；在别的页面点的也算 */
  busy: "check" | "claim" | null
  /** 今天的成绩每变一次加 1，排行榜据此重新取 */
  scoreRev: number
  /** 过点后撤下的那一天：view 是 null 时用来认出昨天的榜 */
  expiredDay: string | null
  /** 重新取一次（引用稳定） */
  reload: () => Promise<void>
  /** 检查 / 刷新成绩 */
  check: () => Promise<void>
  /** 领一档打歌里程碑 */
  claim: (questId: string) => Promise<void>
}

/** 页面与大厅背景共用同一份今日谱面，到点一起撤下。 */
export function useOsuDailyState(owner: string | null) {
  const state = useSyncExternalStore(subscribeOsuDaily, () => getOsuDaily(owner))
  useEffect(() => {
    if (owner === null) return
    const stop = watchOsuDaily(owner)
    void loadOsuDaily(owner)
    return stop
  }, [owner])
  return state
}

/**
 * 今日推歌的取数、检查成绩、冷却和领奖，首页小条、任务页推歌卡和推歌页共用同一份状态（osuDailyStore.ts）。
 * 过了换歌时间会自动换成新的，页面不用自己盯。
 * 这里不走秒表：倒计时放在用到它的小组件里，页面不用每秒重画。
 * fillDetails：歌曲详情（难度、时长等）第一次没赶上时，隔几秒自动补取，最多两次。
 */
export function useOsuDaily({
  fillDetails = false,
}: { fillDetails?: boolean } = {}): OsuDaily {
  const { user, progress, notify, refreshUser, refreshPacks, isActive } =
    useFlat()
  const t = useT()
  const userId = user.id
  const owner = featureLockHint("quests", progress) === null ? userId : null
  const state = useOsuDailyState(owner)
  const { view } = state

  // 任务功能没解锁时服务端会拒绝，请求不用发
  const reload = useCallback(
    () => (owner === null ? Promise.resolve() : loadOsuDaily(owner)),
    [owner]
  )

  const beatmap = view?.beatmap

  // 补到了 missing 就变 false，剩下的定时器跟着清掉；一直补不到，两次之后也停。
  // 两个定时器一起定好：第一次补取没拿全、玩家点了检查，missing 都还是 true，不会重新计时。
  // retried 记着这一天已经补过几次：missing 变回 true 时接着数，不从头再来两次
  const missing =
    fillDetails &&
    !!beatmap &&
    (beatmap.version === undefined || beatmap.difficulties === undefined)
  const day = view?.day
  const retried = useRef<{ day?: string; count: number }>({ count: 0 })
  useEffect(() => {
    if (!missing) return
    if (retried.current.day !== day) retried.current = { day, count: 0 }
    const timers = DETAIL_RETRY_MS.slice(retried.current.count).map((ms) =>
      window.setTimeout(() => {
        retried.current.count += 1
        void reload()
      }, ms)
    )
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [missing, day, reload])

  const check = async () => {
    const current = getOsuDaily(userId)
    if (current.busy !== null || current.cooldownUntil > Date.now() ||
      !current.view?.beatmap || Date.parse(current.view.resetsAt) <= Date.now()) return
    patchOsuDaily(userId, { busy: "check" })
    try {
      const result = await checkOsuDaily(userId)
      // 等结果的时候换了账号：别把上一个人的结果报给现在这个人
      if (!isActive()) return
      if (!result.passed) {
        notify(t(result.reason === "no-score" ? "osu.noScore" : "osu.notMet"))
      } else if (!result.alreadyPassed) {
        notify(t("osu.passedToast"), "success")
      } else if (result.accuracy !== undefined) {
        // 已经通过的，只有换成了更好的成绩才会带回准度
        notify(t("osu.improvedToast"), "success")
      } else {
        notify(t("osu.noBetter"))
      }
      // 没有更好的成绩时，服务端也可能给原来那条补齐了判定数和全连：通过了就让排行榜重取
      if (result.passed)
        patchOsuDaily(userId, { scoreRev: getOsuDaily(userId).scoreRev + 1 })
      // 等新状态和新冷却回来再松开按钮，免得旧状态下又被点一次
      await Promise.all([
        loadOsuDaily(userId),
        result.passed && !result.alreadyPassed ? refreshQuests() : undefined,
      ])
    } catch (error) {
      if (!isActive()) return
      notify(
        error instanceof Error ? error.message : t("common.somethingWrong"),
        "error"
      )
      if (
        error instanceof ApiError &&
        (error.code === "cooldown" || error.code === "osu_busy")
      ) {
        const seconds = error.extra.cooldownSeconds
        if (typeof seconds === "number")
          patchOsuDaily(userId, { cooldownUntil: Date.now() + seconds * 1000 })
      } else {
        // osu! 连不上时服务端会撤销冷却，超时的那次也可能其实查成了：以服务端为准对一次表
        patchOsuDaily(userId, { scoreRev: getOsuDaily(userId).scoreRev + 1 })
        await Promise.all([loadOsuDaily(userId), refreshQuests()])
      }
    } finally {
      patchOsuDaily(userId, { busy: null })
    }
  }

  const claim = async (questId: string) => {
    if (getOsuDaily(userId).busy !== null) return
    patchOsuDaily(userId, { busy: "claim" })
    try {
      const { rewards } = await claimQuest(userId, questId)
      if (!isActive()) return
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
      if (!isActive()) return
      notify(
        error instanceof Error ? error.message : t("common.somethingWrong"),
        "error"
      )
      // 多半是在别处已经领过了：对一次表，这里才会换成已领
      await refreshQuests()
    } finally {
      patchOsuDaily(userId, { busy: null })
    }
  }

  return {
    view,
    failed: state.failed && view === null,
    cooldownUntil: state.cooldownUntil,
    busy: state.busy,
    scoreRev: state.scoreRev,
    expiredDay: state.expiredDay,
    reload,
    check,
    claim,
  }
}

export interface OsuMilestones {
  /** 累计打歌里程碑（1 / 7 / 30 次），按次数从小到大 */
  miles: QuestView[]
  /** 第一条可领，没有就第一条没领的；全领完是 undefined */
  next: QuestView | undefined
  /** 累计通过次数 */
  passes: number
}

export function useOsuMilestones(): OsuMilestones {
  const { data } = useQuests()
  const miles = (data?.quests ?? [])
    .filter((entry) => entry.event === PASS_EVENT)
    .sort((a, b) => a.target - b.target)
  return {
    miles,
    next: miles.find((q) => q.claimable) ?? miles.find((q) => !q.claimed),
    passes: miles.reduce((max, q) => Math.max(max, q.progress), 0),
  }
}
