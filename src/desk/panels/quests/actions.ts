import { useRef, useState } from "react"

import {
  ApiError,
  claimAllQuests,
  claimQuest as apiClaimQuest,
  signIn as apiSignIn,
} from "@/desk/session/api"
import type { Notify } from "@/flat/context"
import { rewardText } from "@/desk/ui/Rewards"
import { refreshProgress } from "@/tutorial/store"
import type { MailAttachmentLine } from "@choke/shared/mail"

import { refreshQuests } from "./store"

export type QuestBusy = "sign-in" | "claim-all" | `quest:${string}` | null

/** 领到的东西；没成功是 null（原因已经用提示条说过了） */
export type QuestResult = MailAttachmentLine[] | null

export interface QuestActions {
  /** 正在进行的动作；有值时所有领取 / 签到按钮都禁用 */
  busy: QuestBusy
  signIn: () => Promise<QuestResult>
  claimAll: () => Promise<QuestResult>
  claimQuest: (questId: string) => Promise<QuestResult>
}

/** 动作要用到的外部环境：扁平界面和桌面各给各的 */
export interface QuestEnv {
  userId: string
  notify: Notify
  /** 领到东西之后：顶栏的金币、卡包数量这类跟着刷新 */
  onGranted: () => void
}

/** 服务端这样拒绝，说明界面上的状态已经过时了：多开了页面，或者页面开着跨过了重置点 */
const STALE_CODES: Record<string, true> = {
  already_claimed: true,
  not_done: true,
  already_signed: true,
  not_found: true,
}

/** 四个接口回来的东西里，这里用得到的部分 */
interface Granted {
  rewards: MailAttachmentLine[]
  /** 一键领取时一样都没领到：不是错误，只是没有可领的 */
  nothing?: boolean
}

/** 完成签到或领奖后刷新任务总览和背包。 */
export function useQuestActionsFor({ userId, notify, onGranted }: QuestEnv): QuestActions {
  const [busy, setBusy] = useState<QuestBusy>(null)
  // busy 要到下一次渲染才看得到新值；拦连点得用当场生效的 ref
  const running = useRef(false)

  const run = async (key: NonNullable<QuestBusy>, call: () => Promise<Granted>): Promise<QuestResult> => {
    if (running.current) return null
    running.current = true
    setBusy(key)
    try {
      const { rewards, nothing } = await call()
      if (nothing) notify("现在没有可以领的", "info")
      else notify(rewards.length > 0 ? `获得：${rewardText(rewards)}` : "已领取", "success")
      // 顶栏的数字不用排在任务总览后面等，一起发出去
      onGranted()
      void refreshProgress()
      // 等总览回来再松开按钮：不然旧的「领取」还亮着，能再点一次
      await refreshQuests()
      return rewards
    } catch (error) {
      notify(error instanceof Error ? error.message : "出了点问题，请稍后再试", "error")
      // hasOwn：错误码是服务端给的字符串，直接下标取会把 constructor 这类原型上的名字也当成命中
      if (error instanceof ApiError && error.code && Object.hasOwn(STALE_CODES, error.code)) await refreshQuests()
      return null
    } finally {
      running.current = false
      setBusy(null)
    }
  }

  return {
    busy,
    signIn: () => run("sign-in", () => apiSignIn(userId)),
    claimAll: () =>
      run("claim-all", async () => {
        const { claimed, rewards } = await claimAllQuests(userId)
        return { rewards, nothing: claimed.length === 0 }
      }),
    claimQuest: (questId) => run(`quest:${questId}`, () => apiClaimQuest(userId, questId)),
  }
}
