import type { Translate } from "@/i18n/labels"
import type {
  ExpeditionEventView,
  ExpeditionStoryView,
} from "@choke/shared/expedition/view"

import type { ReactNode } from "react"
import type { Reward } from "@choke/shared/expedition/content"
import type { ChatItem } from "./chat"
import { ChatPanel } from "./GroupChat"
import { useEventSession, useStorySession } from "./Panels"

interface ChatProps {
  t: Translate
  title: string
  members: number
  history: ChatItem[]
  /** 右上角关闭；剧情 / 事件进行中不给（必须回答） */
  onClose?: () => void
  /** 提交失败的提示，显示在手机里 */
  error?: string | null
  /** 重新拉取远征状态（提交可能已被服务端收下） */
  onResync?: () => void
}

function StoryChat({
  runId,
  story,
  busy,
  onDone,
  ...chat
}: ChatProps & {
  runId?: number
  story: ExpeditionStoryView
  busy: boolean
  onDone: (choices: number[], transcript: ChatItem[]) => void
}) {
  const session = useStorySession({ t: chat.t, runId, story, busy, onDone })
  return (
    <ChatPanel
      {...chat}
      live={session.live}
      onAdvance={session.waiting ? session.advance : undefined}
      footer={session.footer}
    />
  )
}

function EventChat({
  event,
  busy,
  teamMaxHp,
  onPick,
  renderReward,
  ...chat
}: ChatProps & {
  event: ExpeditionEventView
  busy: boolean
  teamMaxHp: number
  renderReward: (reward: Reward) => ReactNode
  onPick: (choice: number, transcript: ChatItem[]) => void
}) {
  const session = useEventSession({ t: chat.t, renderReward, event, busy, teamMaxHp, onPick })
  return <ChatPanel {...chat} live={session.live} footer={session.footer} />
}

/** 行动栏：整局一个群；当前格是剧情 / 事件时，这一段消息实时流进来，底部是快捷回复；否则底部弹出选中格详情 */
export function RunChat({
  runId,
  story,
  event,
  busy,
  teamMaxHp,
  onStory,
  onEvent,
  renderReward,
  ...chat
}: ChatProps & {
  /** 远征局 id：剧情已读进度按 runId:nodeId 记在 sessionStorage */
  runId?: number
  story: ExpeditionStoryView | null
  event: ExpeditionEventView | null
  busy: boolean
  teamMaxHp: number
  onStory: (choices: number[], transcript: ChatItem[]) => void
  renderReward: (reward: Reward) => ReactNode
  onEvent: (choice: number, transcript: ChatItem[]) => void
}) {
  if (story)
    return (
      <StoryChat
        key={`s:${story.nodeId}`}
        {...chat}
        runId={runId}
        story={story}
        busy={busy}
        onDone={onStory}
      />
    )
  if (event)
    return (
      <EventChat
        key={`e:${event.nodeId}`}
        {...chat}
        event={event}
        busy={busy}
        teamMaxHp={teamMaxHp}
        onPick={onEvent}
        renderReward={renderReward}
      />
    )
  return <ChatPanel {...chat} live={[]} />
}
