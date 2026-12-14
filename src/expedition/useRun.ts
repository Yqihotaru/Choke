import { useMemo, useRef, useState } from "react"

import { battlePower } from "@/card/data"
import { ApiError } from "@/desk/session/api"
import type { Notify } from "@/flat/context"
import { fetchCurrentExpedition } from "@/expedition/api"
import { computeFogWindow, layoutMap, stepCountOf } from "@/expedition/layout"
import { baselineLineupOf, cardBattleStats, computeRunHp, hpTone } from "@/expedition/metrics"
import type { Translate } from "@/i18n/labels"
import { objectiveMet, objectiveText } from "@choke/shared/expedition/difficulty"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { loadChat, saveChat, type ChatItem, type ChatSegment } from "./chat"

/** 地图和浮窗读取同一份可见范围，选中远端未揭开的格子时不泄露预览。 */
export function useRunMap(view: ExpeditionView, selected: string | null) {
  const layout = useMemo(() => layoutMap(view.map), [view.map])
  const fog = useMemo(
    () => computeFogWindow(layout, view.position, view.flags),
    [layout, view.flags, view.position],
  )

  const choices = useMemo(
    () => (view.nodeDone ? view.availableNext.filter((id) => Boolean(layout.nodes[id])) : []),
    [layout, view.availableNext, view.nodeDone],
  )

  const safeSelected =
    selected !== null && fog.byId[selected] && fog.byId[selected]!.visibility !== "horizon" ? selected : null
  const selectedVisibility = safeSelected !== null ? (fog.byId[safeSelected]?.visibility ?? "current") : null

  const step = stepCountOf(layout, view.position)
  const diff = view.difficulty
  const runHp = useMemo(() => computeRunHp(view), [view])
  const tone = hpTone(runHp.pct)
  const objectives = useMemo(() => {
    const list = view.map.objectives ?? []
    return list.map((objective) => ({
      text: objectiveText(objective),
      met: objectiveMet(objective, { tier: diff.tier, flags: view.flags }),
    }))
  }, [diff.tier, view.flags, view.map.objectives])
  const metObjectives = objectives.filter((item) => item.met).length

  const squadCards = useMemo(() => {
    const mainIds = new Set(baselineLineupOf(view).map((entry) => entry.userCardId))
    return view.pool.map((entry) => ({
      userCardId: entry.userCardId,
      face: entry.face,
      hp: cardBattleStats(entry.face, entry.userCardId).hpContribution,
      bp: battlePower(entry.face),
      isMain: mainIds.has(entry.userCardId),
    }))
  }, [view])
  const totalPower = useMemo(() => squadCards.reduce((sum, item) => sum + item.bp, 0), [squadCards])

  return {
    layout, fog, choices, safeSelected, selectedVisibility,
    step, diff, runHp, tone, objectives, metObjectives, squadCards, totalPower,
  }
}

/** 移动和聊天共用同一把操作锁。提交丢失响应时，只在服务端确认节点完成后补记消息。 */
export function useRunActions(
  userId: string,
  view: ExpeditionView,
  onView: (next: ExpeditionView) => void,
  notify: Notify,
  t: Translate,
) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // ---- 群聊：整局一个群，历史存在浏览器本地 ----
  const [chatLog, setChatLog] = useState<ChatSegment[]>(() => loadChat(userId, view.id))
  const history = useMemo(() => chatLog.flatMap((segment) => segment.items), [chatLog])
  const archive = (nodeId: string, items: ChatItem[]) => {
    setChatLog((current) => {
      const next = [...current.filter((segment) => segment.nodeId !== nodeId), { nodeId, items }]
      saveChat(userId, view.id, next)
      return next
    })
  }
  const members = useMemo(() => {
    const names = new Set<string>()
    for (const item of history) if (item.kind === "msg") names.add(item.speaker)
    for (const line of view.story?.lines ?? []) if ("text" in line && line.speaker) names.add(line.speaker)
    return names.size + 1
  }, [history, view.story])
  const chatActive = !view.nodeDone && Boolean(view.story ?? view.event)

  // ---- 剧情 / 事件提交：失败提示显示在手机里；响应丢了（服务端其实已经收下）时靠重新同步补档 ----
  /** 提交失败、还没确认服务端有没有收下的那段群聊记录 */
  const unsynced = useRef<ChatSegment | null>(null)
  const syncing = useRef(false)
  const pullLatest = async () => {
    const next = await fetchCurrentExpedition(userId)
    if (!next) throw new Error(t("chat.runEnded"))
    const lost = unsynced.current
    unsynced.current = null
    // 那一格已经处理完：说明上次提交其实成功了，把当时的记录补进历史
    if (lost && next.id === view.id) {
      const stillOpen =
        !next.nodeDone && next.position === lost.nodeId && (next.story ?? next.event)?.nodeId === lost.nodeId
      if (!stillOpen) archive(lost.nodeId, lost.items)
    }
    onView(next)
  }

  async function run(job: () => Promise<void>) {
    if (syncing.current) return
    syncing.current = true
    setBusy(true)
    setError(null)
    try {
      await job()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("util.error"))
    } finally {
      syncing.current = false
      setBusy(false)
    }
  }

  const act = (job: () => Promise<ExpeditionView>, after: (next: ExpeditionView, previousTier: number) => void) =>
    run(async () => {
      const next = await job()
      onView(next)
      after(next, view.difficulty.tier)
    })

  const submitChat = (nodeId: string, transcript: ChatItem[], job: () => Promise<ExpeditionView>) =>
    run(async () => {
      try {
        const next = await job()
        unsynced.current = null
        onView(next)
        archive(nodeId, transcript)
        if (next.difficulty.tier > view.difficulty.tier) notify(t("run.threatUp", { tier: next.difficulty.tier }), "info")
      } catch (reason) {
        unsynced.current = { nodeId, items: transcript }
        // 服务端说这格已经没有要处理的了：多半是上次提交成功但响应丢了，直接拉最新状态
        if (reason instanceof ApiError && (reason.code === "no_story" || reason.code === "no_event")) await pullLatest()
        else throw reason
      }
    })

  return {
    busy, error, setError, act, history, members, chatActive, submitChat,
    resync: () => run(pullLatest),
  }
}
