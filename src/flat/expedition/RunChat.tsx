import type { ReactNode } from "react"
import type { ExpeditionEventView, ExpeditionStoryView } from "@choke/shared/expedition/view"

import { ChatPanel, type ChatItem } from "./GroupChat"
import { useEventSession, useStorySession } from "./Panels"

interface ChatProps {
  title: string
  members: number
  history: ChatItem[]
  /** 无剧情 / 事件时，群聊底部弹出的卡片（选中格详情） */
  sheet?: ReactNode
}

function StoryChat({
  story,
  busy,
  onDone,
  ...chat
}: ChatProps & { story: ExpeditionStoryView; busy: boolean; onDone: (choices: number[], transcript: ChatItem[]) => void }) {
  const session = useStorySession({ story, busy, onDone })
  return <ChatPanel {...chat} live={session.live} typing={session.typing} onAdvance={session.skip} footer={session.footer} />
}

function EventChat({
  event,
  busy,
  teamMaxHp,
  onPick,
  ...chat
}: ChatProps & {
  event: ExpeditionEventView
  busy: boolean
  teamMaxHp: number
  onPick: (choice: number, transcript: ChatItem[]) => void
}) {
  const session = useEventSession({ event, busy, teamMaxHp, onPick })
  return <ChatPanel {...chat} live={session.live} typing={null} onAdvance={session.skip} footer={session.footer} />
}

/** 行动栏：整局一个群；当前格是剧情 / 事件时，这一段消息实时流进来，底部是快捷回复；否则底部弹出选中格详情 */
export function RunChat({
  story,
  event,
  busy,
  teamMaxHp,
  onStory,
  onEvent,
  ...chat
}: ChatProps & {
  story: ExpeditionStoryView | null
  event: ExpeditionEventView | null
  busy: boolean
  teamMaxHp: number
  onStory: (choices: number[], transcript: ChatItem[]) => void
  onEvent: (choice: number, transcript: ChatItem[]) => void
}) {
  if (story) return <StoryChat key={`s:${story.nodeId}`} {...chat} story={story} busy={busy} onDone={onStory} />
  if (event)
    return <EventChat key={`e:${event.nodeId}`} {...chat} event={event} busy={busy} teamMaxHp={teamMaxHp} onPick={onEvent} />
  return <ChatPanel {...chat} live={[]} typing={null} />
}
