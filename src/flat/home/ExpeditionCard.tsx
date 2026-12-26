import { useCallback, useEffect, useRef, useState } from "react"

import { fetchCurrentExpedition } from "@/expedition/api"
import { refreshProgress } from "@/tutorial/store"
import type { ExpeditionView } from "@choke/shared/expedition/view"

type ExpeditionState =
  | { status: "loading" }
  | { status: "error"; message: string | null }
  /** current 是还没结束的那一次（进行中，或者保存退出了）；没有就是 null */
  | { status: "ready"; current: ExpeditionView | null }

const LOADING: ExpeditionState = { status: "loading" }

/** 大厅根据当前远征决定是否显示继续入口。 */
export function useCurrentExpedition(userId: string) {
  const [state, setState] = useState<ExpeditionState>(LOADING)
  /** 还没回来的那次读取 */
  const inFlight = useRef<AbortController | null>(null)
  /** 上一次读到的时候有没有没结束的远征 */
  const had = useRef(false)

  // state 只在回包里改，所以 effect 里可以直接调
  const reload = useCallback(() => {
    // 上一次还没回来就作废：晚到的旧数据不能盖住新的
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    fetchCurrentExpedition(userId, controller.signal)
      .then((current) => {
        if (controller.signal.aborted) return
        // 上一次还有、这一次没了：到时间被服务端自动结算了。奖励走邮件，玩家经验直接加，等级条对一次
        if (had.current && current === null) {
          void refreshProgress()
        }
        had.current = current !== null
        setState({ status: "ready", current })
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        const message = reason instanceof Error ? reason.message : null
        // 手上已经有结果时（到点重取）取不回来就先留着旧的，不把卡片换成报错
        setState((last) => (last.status === "ready" ? last : { status: "error", message }))
      })
  }, [userId])

  useEffect(() => {
    reload()
    const onVisibility = () => {
      if (document.visibilityState === "visible") reload()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      inFlight.current?.abort()
    }
  }, [reload])

  return state
}
