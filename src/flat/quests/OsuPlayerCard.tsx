import { useState } from "react"

import { blockPlayer, unblockPlayer, type ReportTarget } from "@/flat/chat/api"
import { errText, ReportDialog, type ChatCtx } from "@/flat/chat/parts"
import { PlayerProfile } from "@/flat/chat/PlayerProfile"
import { useFlat } from "@/flat/context"
import { FLAT_ROUTES, navigate } from "@/flat/router"
import { featureLockHint } from "@/tutorial/unlocks"
import type { ChatUserBrief } from "@choke/shared/chat"

import "@/flat/chat/chat.css"

const noop = () => undefined

/** 排行榜上点玩家弹出的名片：直接用聊天里的那张，关注、私聊、举报、拉黑都能用 */
export function OsuPlayerCard({
  player,
  onClose,
}: {
  player: ChatUserBrief
  onClose: () => void
}) {
  const { user, progress, notify, chatMemory } = useFlat()
  /** 现在为什么不能发私聊（多半是没绑定 osu!）；能发是 null */
  const chatLock = featureLockHint("chat", progress)
  const [report, setReport] = useState<{
    target: ReportTarget
    title: string
  } | null>(null)

  const ctx: ChatCtx = {
    meId: user.publicId,
    meName: user.username,
    notify,
    report: (target, title) => setReport({ target, title }),
    openDm: (publicId) => {
      // 去了聊天页也发不出去：留在推歌页说明原因。名片是盖在最上层的弹窗，先关掉才看得到提示
      if (chatLock !== null) {
        onClose()
        notify(chatLock, "error")
        return
      }
      // 聊天页按这里记下的会话打开；手机上还要带会话标记，否则先停在会话列表
      chatMemory.remember({ tab: "messages", room: publicId, thread: true })
      onClose()
      navigate(FLAT_ROUTES.chat)
      window.history.replaceState({ chatThread: true }, "")
    },
    block: async (target, blocked = false) => {
      if (
        !blocked &&
        !window.confirm(
          `拉黑 ${target.username}？\n将隐藏对方的频道消息，双方取消关注，无法互发私聊。已有私聊保留，解除拉黑不会恢复关注。`
        )
      )
        return
      try {
        await (blocked ? unblockPlayer : blockPlayer)(target.publicId)
        notify(
          `已${blocked ? "取消拉黑" : "拉黑"} ${target.username}`,
          "success"
        )
        onClose()
      } catch (error) {
        notify(errText(error), "error")
      }
    },
    // 下面几样只有聊天会话里才用得到
    pick: noop,
    inspect: noop,
    player: noop,
    emit: noop,
    sendLock: chatLock,
    bus: { subscribe: () => noop },
  }

  return report ? (
    <ReportDialog {...report} notify={notify} onClose={onClose} />
  ) : (
    <PlayerProfile player={player} ctx={ctx} onClose={onClose} />
  )
}
