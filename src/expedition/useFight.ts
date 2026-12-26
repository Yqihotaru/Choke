import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { expeditionReplayInput, tallyBattle, type BattleTally } from "@/battle/result/tally"
import { ApiError } from "@/desk/session/api"
import { fetchCurrentExpedition, uploadBattleActions } from "@/expedition/api"
import type { Translate } from "@/i18n/labels"
import { MAX_ACTIONS_PER_UPLOAD, replayBattle, withAction, type BattleAction, type ReplayInput } from "@choke/shared/battle/actions"
import type { BattleState } from "@choke/shared/battle/types"
import type { ExpeditionView } from "@choke/shared/expedition/view"

/** 这些错误说明本地操作和服务端已经分叉，直接按服务端进度恢复 */
// 最后一击已被服务端保存但回包丢了时，补传会收到 not_fighting，也按已保存的局面恢复。
const RESYNC_CODES = new Set(["out_of_sync", "invalid_action", "too_many_actions", "no_battle", "pool_mismatch", "not_fighting"])

/** 一场战斗的完整记录：开局输入 + 到目前为止的全部操作 */
interface FightRecord {
  input: ReplayInput
  actions: BattleAction[]
}

/** 按服务端确认的操作重放，恢复刷新或断线前的局面。 */
function restore(view: ExpeditionView, playerName?: string): { record: FightRecord; state: BattleState } {
  const battle = view.battle!
  const input = expeditionReplayInput(battle, view.pool, playerName)
  return { record: { input, actions: [...battle.actions] }, state: replayBattle(input, battle.actions).state }
}

/** 分出胜负后才统计一次；战斗中一直是 null */
const tallyOf = ({ input, actions }: FightRecord, state: BattleState): BattleTally | null =>
  state.phase === "player" ? null : tallyBattle(input, actions)

/** 只有服务器确认的前缀可以出队。切换舞台不重建本地局面。 */
export function useFight(
  userId: string,
  view: ExpeditionView,
  onView: (next: ExpeditionView) => void,
  onExit: () => void,
  t: Translate,
  playerName?: string,
) {
  const battleView = view.battle!
  const [opened] = useState(() => restore(view, playerName))
  const [state, setState] = useState(opened.state)
  const [tally, setTally] = useState(() => tallyOf(opened.record, opened.state))
  const record = useRef(opened.record)
  const stateRef = useRef(state)
  const confirmed = useRef(battleView.actions.length)
  const queue = useRef<BattleAction[]>([])
  const inflight = useRef<Promise<void> | null>(null)
  const onViewRef = useRef(onView)
  const onExitRef = useRef(onExit)
  useEffect(() => {
    onViewRef.current = onView
    onExitRef.current = onExit
  }, [onView, onExit])

  const [pending, setPending] = useState(0)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  /** 重打、换阵的请求没成功：战果已经存好，不算同步失败 */
  const [requestError, setRequestError] = useState<string | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)

  /** 进度冲突时丢弃未确认操作，并恢复服务端权威局面。 */
  const resyncing = useRef(false)
  const resync = useCallback(async () => {
    resyncing.current = true
    try {
      const fresh = await fetchCurrentExpedition(userId)
      if (!fresh?.battle) throw new Error(t("fight.resyncGone"))
      confirmed.current = fresh.battle.actions.length
      queue.current = []
      const next = restore(fresh, playerName)
      record.current = next.record
      stateRef.current = next.state
      setState(next.state)
      setTally(tallyOf(next.record, next.state))
      setPending(0)
      setSyncError(null)
      setActionError(t("fight.resynced"))
      onViewRef.current(fresh)
    } finally {
      resyncing.current = false
    }
  }, [userId, t, playerName])

  const pump = useCallback((): Promise<void> => {
    if (inflight.current) return inflight.current
    const run = async () => {
      while (queue.current.length > 0) {
        const batch = queue.current.slice(0, MAX_ACTIONS_PER_UPLOAD)
        try {
          const next = await uploadBattleActions(userId, { base: confirmed.current, actions: batch })
          confirmed.current += batch.length
          queue.current.splice(0, batch.length)
          setPending(queue.current.length)
          setSyncError(null)
          onViewRef.current(next)
        } catch (reason) {
          const code = reason instanceof ApiError ? reason.code : undefined
          if (code === "battle_missing") {
            // 服务端已经没有这场战斗：丢掉本地队列，别让「重试上传」一直撞同一个错误
            queue.current = []
            setPending(0)
            setSyncError(t("fight.gone"))
            return
          }
          if (code && RESYNC_CODES.has(code)) {
            await resync().catch((again) => setSyncError(again instanceof Error ? again.message : t("util.error")))
          } else {
            setSyncError(reason instanceof Error ? reason.message : t("util.error"))
          }
          return
        }
      }
    }
    const job = run().finally(() => {
      inflight.current = null
    })
    inflight.current = job
    return job
  }, [userId, resync, t])

  const act = useCallback((action: BattleAction) => {
    if (resyncing.current) {
      setActionError(t("fight.syncing"))
      return
    }
    if (syncError) {
      setActionError(t("fight.unsaved"))
      return
    }
    const { state: next, error } = withAction(stateRef.current, action)
    if (!error) {
      stateRef.current = next
      setState(next)
      record.current.actions.push(action)
      setTally(tallyOf(record.current, next))
      queue.current.push(action)
      setPending(queue.current.length)
      void pump()
    }
    setActionError(error)
  }, [pump, syncError, t])
  // 仅更新上传进度时，沿用 useSkillRows 的技能预览和操作。
  const play = useCallback((card: number, skill: string) => act({ type: "skill", card, skill }), [act])
  const leave = useCallback(async () => {
    await pump()
    if (queue.current.length > 0) {
      setConfirmLeave(true)
      return
    }
    onExitRef.current()
  }, [pump])

  const retrying = useRef(false)
  const guard = async (job: () => Promise<void>) => {
    if (retrying.current) return
    retrying.current = true
    setWorking(true)
    setRequestError(null)
    try {
      await job()
    } catch (reason) {
      setRequestError(reason instanceof Error ? reason.message : t("util.error"))
    } finally {
      retrying.current = false
      setWorking(false)
    }
  }

  /** 服务端卡池缺卡时本地复算会少人：停在提示页，避免两边局面静默分叉 */
  const missingPoolCards = useMemo(() => {
    const inPool = new Set(view.pool.map((entry) => entry.userCardId))
    return [...battleView.lineup, ...battleView.bench].filter((uid) => !inPool.has(uid))
  }, [view.pool, battleView.lineup, battleView.bench])

  const serverStatus = battleView.status
  const synced = pending === 0 && !syncError
  return {
    state, tally, serverStatus, synced, missingPoolCards, working, pending,
    actionError, syncError, requestError, confirmLeave, setConfirmLeave, leave, act, play, pump, guard,
  }
}
