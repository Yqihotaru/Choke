import { useCallback, useEffect, useRef, useState } from "react"

import {
  ApiError,
  checkOsuDaily,
  claimQuest,
  fetchOsuDaily,
} from "@/desk/session/api"
import type { Notify } from "@/flat/context"
import { rewardText } from "@/desk/ui/Rewards"
import { useNow } from "@/flat/ui/time"
import { refreshProgress } from "@/tutorial/store"
import type { OsuDailyView } from "@choke/shared/osu-daily"
import type { QuestEvent } from "@choke/shared/quests"

import type { QuestResult } from "./actions"
import { refreshQuests } from "./store"

const UNKNOWN_ERROR = "出了点问题，请稍后再试"

/** 推荐谱面的奖励挂在这个事件的任务上 */
export const PASS_EVENT: QuestEvent = "osu-daily-pass"

interface Loaded {
  /** 这份数据是谁的：换了账号，旧的不能接着显示 */
  userId: string
  view: OsuDailyView
  /** 冷却结束的本机时间；没在冷却是 0 */
  cooldownUntil: number
}

export interface OsuDailyEnv {
  userId: string
  /** 任务功能没解锁：不请求，view 一直是 null */
  locked: boolean
  notify: Notify
  /** 领到奖励之后：顶栏的金币、卡包数量跟着刷新 */
  onGranted: () => void
}

export interface OsuDaily {
  /** 今天的谱面、通过没有；还没取回来、取不到时是 null */
  view: OsuDailyView | null
  /** 取不回来（网络、服务端出错）：和「今天就是没有推荐谱面」分开说 */
  failed: boolean
  /** 取不回来时再取一次 */
  reload: () => void
  /** 检查成绩还要等几秒；0 = 可以检查 */
  cooldown: number
  busy: "check" | "claim" | null
  check: () => Promise<void>
  claim: (questId: string) => Promise<QuestResult>
}

/**
 * 任务公告板的今日推荐谱面：取数据、检查成绩、冷却、领奖。
 * 去 osu! 打完，回来检查，通过后领奖（奖励挂在 event = osu-daily-pass 的那条任务上）。
 */
export function useOsuDaily({
  userId,
  locked,
  notify,
  onGranted,
}: OsuDailyEnv): OsuDaily {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [busy, setBusy] = useState<"check" | "claim" | null>(null)
  /** 最近一次读取失败的是谁的数据；读成功就清掉 */
  const [failedFor, setFailedFor] = useState<string | null>(null)
  const now = useNow(1000)
  /** 卸载之后才回来的响应，不再动状态 */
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
        setFailedFor(null)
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
        // 取不到就保持原样：之后取不到，接着显示上一次的；第一次就取不到才算 failed
        if (!mounted.current || id !== loadSeq.current) return
        setFailedFor(userId)
      }
    )
  }, [userId])

  useEffect(() => {
    // 任务功能没解锁时不用发请求
    if (!locked) void load()
  }, [locked, load])

  const check = async () => {
    if (busy !== null) return
    setBusy("check")
    try {
      const result = await checkOsuDaily(userId)
      if (result.passed) {
        notify("通过了！奖励可以领了", "success")
        await refreshQuests()
      } else if (result.reason === "no-score") {
        notify("还没找到你今天在这张谱面上的成绩，打完后稍等一会儿再检查")
      } else {
        notify("找到了成绩，但没达到条件")
      }
      // 通过了要换成「已通过」，没通过要拿新的冷却。等它回来再松开按钮，免得旧状态下又被点一次
      if (mounted.current) await load()
    } catch (error) {
      notify(error instanceof Error ? error.message : UNKNOWN_ERROR, "error")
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

  const claim = async (questId: string): Promise<QuestResult> => {
    if (busy !== null) return null
    setBusy("claim")
    try {
      const { rewards } = await claimQuest(userId, questId)
      notify(
        rewards.length > 0 ? `获得：${rewardText(rewards)}` : "已领取",
        "success"
      )
      onGranted()
      void refreshProgress()
      await refreshQuests()
      return rewards
    } catch (error) {
      notify(error instanceof Error ? error.message : UNKNOWN_ERROR, "error")
      // 多半是在别处已经领过了：对一次表，这里才会换成「奖励已领」
      await refreshQuests()
      return null
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const current = !locked && loaded?.userId === userId ? loaded : null
  // useNow 一秒才走一格，只会比收到响应的时刻早：向上取整的话 60 秒的冷却会先闪一下 61。
  // 所以向下取整，最后不满一秒的那一小段按 1 显示——按钮不能提前亮，服务端会拒绝
  const cooldownLeft = current ? current.cooldownUntil - now : 0
  const cooldown =
    cooldownLeft > 0 ? Math.max(1, Math.floor(cooldownLeft / 1000)) : 0

  const failed = !locked && !current && failedFor === userId
  const reload = () => void load()

  return {
    view: current?.view ?? null,
    failed,
    reload,
    cooldown,
    busy,
    check,
    claim,
  }
}
