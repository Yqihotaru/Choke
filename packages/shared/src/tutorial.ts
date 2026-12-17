/**
 * 新手教程的状态机与持久化数据结构。
 *
 * 步骤是一条单向流水线；每一步只关心：
 * - 高亮哪个 DOM 节点（data-tutorial-id）
 * - 用哪种方式推进（点目标 / 等业务事件 / 点对话框）
 * - 推进时发多少经验、下一步是谁
 *
 * 业务组件不需要知道“现在是第几步”，只需要在关键动作发生时
 * emitTutorialEvent("pack-opened" / "card-detail-opened" / "card-upgraded")。
 */

export const TUTORIAL_STEPS = [
  "idle",
  "welcome",
  "gacha-entry",
  "gacha-open",
  "album",
  "album-detail",
  "card-train",
  "expedition-entry",
  "prologue",
  "graduation",
  "done",
] as const

export type TutorialStep = (typeof TUTORIAL_STEPS)[number]

/** 已经删掉的旧步骤（练习战三步）：还停在这些步骤的存档，按远征入口接着走 */
const RETIRED_TUTORIAL_STEPS: Record<string, TutorialStep> = {
  "battle-tab": "expedition-entry",
  "battle-view": "expedition-entry",
  "battle-result": "expedition-entry",
}

export function normalizeTutorialStep(raw: string): TutorialStep {
  return RETIRED_TUTORIAL_STEPS[raw] ?? (raw as TutorialStep)
}

/** 数据库里可能存着的、能归一化成 step 的全部原始值（写入时的条件要用原始值匹配） */
export function rawTutorialStepsOf(step: TutorialStep): string[] {
  return [step, ...Object.keys(RETIRED_TUTORIAL_STEPS).filter((raw) => RETIRED_TUTORIAL_STEPS[raw] === step)]
}

/** 真正会显示台词 / 遮罩的步骤（idle 和 done 不显示） */
export type TutorialPlayableStep = Exclude<TutorialStep, "idle" | "done">

export type TutorialEventType =
  | "pack-dealt"
  | "pack-revealed"
  | "pack-opened"
  | "card-detail-opened"
  | "card-detail-closed"
  | "card-upgraded"

export type TutorialMood = "idle" | "happy" | "smug" | "serious"

export type TutorialAdvance = "continue" | "click" | "event" | "external"

export interface TutorialLine {
  text: string
  mood?: TutorialMood
}

/** 目标解析上下文：有没有面板打开，决定该指“桌面物件”还是“面板里的元素” */
export interface TutorialContext {
  panelOpen: boolean
  level: number
  tutorialDone: boolean
}

/**
 * 目标按“桌面 / 面板已打开”分别配置；台本 JSON 用这个结构。
 * 面板里找不到目标时可以写 "hud-close"：高亮面板的关闭按钮，点它只关面板、不推进步骤。
 */
export interface TutorialTargetByView {
  desktop?: string | string[]
  panel?: string | string[]
}

export type TutorialTarget =
  | string
  | string[]
  | TutorialTargetByView
  | ((context: TutorialContext) => string | string[] | null)

export interface TutorialScript {
  /** 高亮目标；不传 = 全屏遮罩（纯对话步骤） */
  target?: TutorialTarget
  advanceOn: TutorialAdvance
  /** advanceOn === "event" 时等待的业务事件 */
  event?: TutorialEventType
  lines: TutorialLine[]
  /** 推进时关掉打开的面板（毕业用） */
  closePanelOnExit?: boolean
  /** advanceOn === "event" 时要攒够几次事件才推进；事件带 remaining 为 0 （库存见底）也推进 */
  gate?: { count: number }
  /** 攒到第几次时在旁边说几句，不挡操作 */
  asides?: TutorialAside[]
  /** 卡面详情没开着时的备用高亮和台词（例如详情被关掉后，先引导玩家重新点开） */
  detail?: {
    closedTarget: TutorialTargetByView
    closedLines: TutorialLine[]
  }
}

export interface TutorialAside {
  at: number
  lines: TutorialLine[]
}

export interface PlayerProgress {
  version: 1
  /** 存档按用户隔离；未登录为 null */
  ownerId: string | null
  level: number
  /** 当前等级内经验，升级时扣除 */
  exp: number
  tutorialStep: TutorialStep
  tutorialDone: boolean
  /** 绑定了 osu!（服务端判定）；市场等功能要它，游客和邮箱号是 false */
  linkedAccount: boolean
  /** 服务端最后写入时间；只作参考，新旧以 serverVersion 为准 */
  updatedAt: number
  /** 服务端进度版本号（教程、等级经验、绑定每变一次加 1）；回包、多标签页缓存都只收比手上更大的 */
  serverVersion: number
}
