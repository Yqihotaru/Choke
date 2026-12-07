import type { TutorialEventType } from "./types"

/** 业务组件 → 教程状态机的单向通道 */
export const TUTORIAL_EVENT = "choke:tutorial-event"

/** 桌面拖动和轻点共用指针事件；只在实际激活物件后通知教程。 */
export const TUTORIAL_ACTIVATE_TARGET_EVENT = "choke:tutorial-activate-target"

export function activateTutorialTarget(id: string) {
  window.dispatchEvent(new CustomEvent(TUTORIAL_ACTIVATE_TARGET_EVENT, { detail: id }))
}

/** 教程要求关掉打开的面板（毕业 / 跳过 / 找不到目标时） */
export const TUTORIAL_CLOSE_PANEL_EVENT = "choke:tutorial-close-panel"

/** 抽卡面板库存为空时，请求桌面重新确认 / 补发新手卡包 */
export const TUTORIAL_ENSURE_STARTER_EVENT = "choke:tutorial-ensure-starter"

export interface TutorialEventDetail {
  type: TutorialEventType
  [key: string]: unknown
}

export function emitTutorialEvent(
  type: TutorialEventType,
  detail: Record<string, unknown> = {}
) {
  if (typeof window === "undefined") return
  window.dispatchEvent(
    new CustomEvent<TutorialEventDetail>(TUTORIAL_EVENT, {
      detail: { type, ...detail },
    })
  )
}

export function requestTutorialClosePanel() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(TUTORIAL_CLOSE_PANEL_EVENT))
}

export function requestTutorialStarter() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(TUTORIAL_ENSURE_STARTER_EVENT))
}
