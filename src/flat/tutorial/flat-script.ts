import raw from "@/tutorial/script.json"
import type { FeatureId } from "@choke/shared/unlocks"
import { TUTORIAL_STEP_ORDER } from "@/tutorial/scripts"
import type {
  PlayerProgress,
  TutorialAdvance,
  TutorialMood,
  TutorialPlayableStep,
  TutorialStep,
} from "@/tutorial/types"

import { matchFlatRoute, type FlatRouteId } from "../router"

/**
 * 扁平界面的精简引导台本：script.json 每一步的 flat 段（桌面台词不动）。
 * route 是这一步要去的扁平页面；null 表示在哪页都行（纯对话步骤）。不给直达按钮：玩家不在那页时，
 * 导航里那一项亮描边（Nav.tsx 的 data-flat-tutorial；电脑上导航球也亮），台词教玩家自己点开：
 * 电脑上是导航球，手机上是固定底栏，台词各说各的（FlatLine.narrow）。
 * doneOnRoute：进到 route 那页这一步就算做完（纯找入口的步骤，后端照样按步发经验）。
 * targets 是这一步在页面里要点亮的控件（页面上的 data-tutorial-id），按顺序取第一个找得到的。
 * 每句台词带阿圈的表情（mood），引导卡头像跟着换。
 * spots 是页面内的分段讲解（序章这步的出征准备页）：找得到第一处时改讲这几句，一处一句依次点亮。
 * 一处默认点「下一句」讲下一处；标了 click 的，玩家点了被点亮的控件也讲下一处（「一键配队」）。
 * running 是这一步的远征已经开打、还没打完时改讲的那段（序章打到一半切出去，回来讲「继续远征」）。
 * 推进方式沿用桌面那份：continue 点「继续」、event 等业务事件、external 等服务端（序章）。
 */
/** 一句台词：说什么、用什么表情 */
export interface FlatLine {
  mood: TutorialMood
  text: string
  /**
   * 手机（≤899px，导航是固定底栏不是导航球）上换成这句；null 表示手机上不说这句。
   * 不写就两边一样
   */
  narrow?: string | null
}

export interface FlatStepScript {
  route: string | null
  /** 进到 route 那页就算做完 */
  doneOnRoute: boolean
  lines: FlatLine[]
  targets: string[]
  spots: FlatSpot[]
  running: FlatRunning | null
  advanceOn: TutorialAdvance
  /** 开包步骤要攒够的包数 */
  gate: number | null
}

/** 页面内的一处讲解：点亮 targets（取第一个找得到的），说一句 line */
export interface FlatSpot {
  targets: string[]
  line: FlatLine
  /** 点了被点亮的控件就讲下一处；不标的只靠「下一句」（例如点数区，乱点会改掉推荐点数） */
  click: boolean
}

/** 这一步的远征（map）已经开打、还没打完时：改讲 lines，点亮 targets */
export interface FlatRunning {
  map: string
  targets: string[]
  lines: FlatLine[]
}

/** 按屏幕宽窄取台词：手机上换成 narrow 那句，标了 null 的不说 */
export function linesFor(lines: readonly FlatLine[], narrow: boolean): FlatLine[] {
  if (!narrow) return [...lines]
  return lines
    .filter((line) => line.narrow !== null)
    .map((line) => (line.narrow ? { ...line, text: line.narrow } : line))
}

/** 台本里的 target 可以写一个，也可以写一串备选 */
type RawTarget = string | string[]

interface RawStep {
  advanceOn: TutorialAdvance
  gate?: { count: number }
  flat?: {
    route: string | null
    doneOnRoute?: boolean
    lines: FlatLine[]
    target?: RawTarget
    spots?: {
      target: RawTarget
      mood: TutorialMood
      line: string
      click?: boolean
    }[]
    running?: { map: string; target?: RawTarget; lines: FlatLine[] }
  }
}

function targetList(target: RawTarget | undefined): string[] {
  if (!target) return []
  return typeof target === "string" ? [target] : target
}

const RAW = raw.scripts as unknown as Record<TutorialPlayableStep, RawStep>

export function flatScriptOf(step: TutorialStep): FlatStepScript | null {
  if (step === "idle" || step === "done") return null
  const entry = RAW[step]
  if (!entry?.flat) return null
  return {
    route: entry.flat.route,
    doneOnRoute: entry.flat.doneOnRoute === true,
    lines: entry.flat.lines,
    targets: targetList(entry.flat.target),
    spots: (entry.flat.spots ?? []).map((spot) => ({
      targets: targetList(spot.target),
      line: { mood: spot.mood, text: spot.line },
      click: spot.click === true,
    })),
    running: entry.flat.running
      ? {
          map: entry.flat.running.map,
          targets: targetList(entry.flat.running.target),
          lines: entry.flat.running.lines,
        }
      : null,
    advanceOn: entry.advanceOn,
    gate: entry.gate?.count ?? null,
  }
}

/** 这一步的远征已经开打、还没打完（runningMap 是没打完的那张图）：换成 running 那段的台词和目标，不讲出征准备页的分段 */
export function withRunning(
  script: FlatStepScript | null,
  runningMap: string | null
): FlatStepScript | null {
  const running = script?.running
  if (!script || !running || running.map !== runningMap) return script
  return { ...script, lines: running.lines, targets: running.targets, spots: [] }
}

/**
 * 玩家看到的 4 段。后端的 9 步原样保留（每步照发经验），扁平界面把它们合成 4 段：
 * 段里纯找入口、纯对话的步骤在玩家自己进到那页时一口气推过去，只在换段时打勾。
 */
export const FLAT_STAGES: readonly {
  name: string
  steps: readonly TutorialPlayableStep[]
}[] = [
  { name: "开包", steps: ["welcome", "gacha-entry", "gacha-open"] },
  { name: "看卡", steps: ["album", "album-detail", "card-train"] },
  { name: "出征", steps: ["expedition-entry", "prologue"] },
  { name: "毕业", steps: ["graduation"] },
]
export const FLAT_STAGE_TOTAL = FLAT_STAGES.length

/** 这一步在第几段（从 1 数）、段名；idle / done 不在任何一段，返回 null */
export function flatStageOf(
  step: TutorialStep
): { no: number; name: string } | null {
  const index = FLAT_STAGES.findIndex((stage) =>
    stage.steps.includes(step as TutorialPlayableStep)
  )
  return index < 0 ? null : { no: index + 1, name: FLAT_STAGES[index]!.name }
}

/** to 在 from 后面（教程往前走了一步或几步）；回滚、换账号不算 */
export function isForwardStep(from: TutorialStep, to: TutorialStep): boolean {
  const a = TUTORIAL_STEP_ORDER.indexOf(from as TutorialPlayableStep)
  const b = TUTORIAL_STEP_ORDER.indexOf(to as TutorialPlayableStep)
  return a >= 0 && b > a
}

/** 导航上该闪一闪的入口：引导没走完、这一步指定了页面时给出页面 id */
export function flatTutorialRoute(
  progress: Pick<PlayerProgress, "tutorialDone" | "tutorialStep">
): FlatRouteId | null {
  if (progress.tutorialDone) return null
  const route = flatScriptOf(progress.tutorialStep)?.route
  return route ? matchFlatRoute(route) : null
}

/** 解锁通知点过去去哪一页：卡牌养成类的功能都在卡册里，远征档位在远征页 */
export const FEATURE_ROUTE: Partial<Record<FeatureId, FlatRouteId>> = {
  backpack: "backpack",
  codex: "codex",
  quests: "quests",
  dismantle: "album",
  fuse: "album",
  foil: "album",
  "npc-recycle": "album",
  difficulty: "expedition",
  season: "expedition",
  mainline: "expedition",
  market: "market",
  chat: "chat",
}
