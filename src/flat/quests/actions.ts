import { useQuestActionsFor } from "@/desk/panels/quests/actions"
import { useFlat } from "@/flat/context"
import { rewardText } from "@/flat/ui/Rewards"

/** 桌面直接展示奖励弹窗。扁平界面只需要等刷新结束，成功音可交给页面编排。 */
export function useQuestActions({ quiet = false } = {}) {
  const { user, notify, refreshUser, refreshPacks } = useFlat()
  const actions = useQuestActionsFor({
    userId: user.id,
    notify,
    onGranted() {
      refreshUser()
      refreshPacks()
    },
    onRewards(rewards) {
      notify(rewards.length > 0 ? `获得：${rewardText(rewards)}` : "已领取", quiet ? undefined : "success")
    },
  })
  return {
    busy: actions.busy,
    signIn: async () => { await actions.signIn() },
    claimAll: async () => { await actions.claimAll() },
    claimQuest: async (id: string) => { await actions.claimQuest(id) },
  }
}

export type QuestActions = ReturnType<typeof useQuestActions>
