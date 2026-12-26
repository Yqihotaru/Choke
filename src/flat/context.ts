import { createContext, useContext } from "react"

import type { DeskUser } from "@/desk/lib/desk-page-model"
import type { PlayerProgress } from "@/tutorial/types"

export type Notify = (text: string, kind?: "info" | "success" | "error") => void

/** 外壳给每个页面的东西。能进到页面里说明已经登录、领过新手礼包（新手引导可能还没走完，见 progress） */
export interface FlatContextValue {
  /** 仅在当前登录的壳内保留，离开聊天不保留连接或消息正文。 */
  toggleChat: () => void
  chatMemory: {
    ballX?: number
    rememberBall: (x: number) => void
    expanded: boolean
    setExpanded: (value: boolean) => void
    location: {
      room: "general" | "pulls" | number
      tab: "messages" | "friends" | "players"
      thread: boolean
    }
    remember: (location: FlatContextValue["chatMemory"]["location"]) => void
    settled: EventTarget
    drafts: Map<string, { text: string; dismissed: string | null }>
    recalledDrafts: Map<string, string>
    anchors: Map<string, { id: number; offset: number }>
    sending: Set<string>
  }
  user: DeskUser
  progress: PlayerProgress
  /** 各卡池的卡包库存；还没取回来是 null */
  packs: Record<string, number> | null
  packError: string | null
  /** 页面底部的提示条。kind 决定音效和停留时间；错误停得久一点 */
  notify: Notify
  /** 金币、精华、本体卡变了之后调。返回这次是否成功更新会话数据。 */
  refreshUser: () => Promise<boolean>
  /** 卡包数量变了之后调 */
  refreshPacks: () => void
  /** 用领取或开包回包里的新库存，立即同步所有入口。 */
  setPacks: (counts: Record<string, number>) => void
  /** 登录的还是不是这个账号。慢请求回来时先问一句，免得把结果记到换上来的账号头上 */
  isActive: () => boolean
  /** 当前路由退场/入场阶段，供页面内循环动画在退场前先收回 */
  routePhase: "idle" | "exiting" | "entering"
  logout: () => void
}

export const FlatContext = createContext<FlatContextValue | null>(null)

export function useFlat(): FlatContextValue {
  const value = useContext(FlatContext)
  if (!value) throw new Error("useFlat 只能用在扁平界面的页面里")
  return value
}
