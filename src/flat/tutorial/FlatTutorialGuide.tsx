import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { LuCheck, LuChevronDown, LuChevronUp } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { useTheme } from "@/components/theme-provider"
import { claimTutorialPack } from "@/desk/session/api"
import { TUTORIAL_EVENT, type TutorialEventDetail } from "@/tutorial/events"
import { TUTORIAL_CHARACTER } from "@/tutorial/scripts"
import {
  advanceTutorial,
  readPackGate,
  skipTutorial,
  startTutorial,
  writePackGate,
} from "@/tutorial/store"
import type { PlayerProgress, TutorialStep } from "@/tutorial/types"

import { useFlat } from "../context"
import {
  type FlatRouteId,
  matchFlatRoute,
  navigate,
  useRoute,
} from "../router"
import {
  FLAT_STAGE_TOTAL,
  flatScriptOf,
  flatStageOf,
  isForwardStep,
  linesFor,
  withRunning,
  type FlatLine,
  type FlatStepScript,
} from "./flat-script"
import { GraduationSummary } from "./GraduationSummary"
import { useExpeditionScreen, usePacksDealing, useRunningMap } from "./page-signals"
import {
  NARROW_QUERY,
  useDrawerInset,
  useGuidePlacement,
  type GuideManual,
} from "./useGuidePlacement"
import { useSpotlight, type Spotlight } from "./useSpotlight"
// 断点同为 899px：手机上导航是固定底栏，台词换成手机版
import { useNarrowPrep as useNarrow } from "../expedition/PrepareMobile"
import "./flat-tutorial-guide.css"

/**
 * 可用于教程的卡包：新手 / 游客礼包发的是新手包（content/packs.json 的 starterGrant），
 * 回归玩家由 /auth/tutorial-pack 补发的是普通包。两者都没有了才需要补发。
 */
const TUTORIAL_POOLS = ["starter", "normal"] as const

function tutorialStock(packs: Record<string, number>): number {
  return TUTORIAL_POOLS.reduce((sum, pool) => sum + (packs[pool] ?? 0), 0)
}

/** 这几步要开包：库存见底时向服务端申请一次性补发 */
const NEEDS_PACKS: readonly TutorialStep[] = [
  "welcome",
  "gacha-entry",
  "gacha-open",
]

/** 聚光描边比目标外扩多少（和 CSS 的描边粗细无关，是描边内沿到目标的距离） */
const RING_PAD = 6


/** 一段做完后，打勾的引导卡停留多久再换下一段 */
const DONE_MS = 600

/** 引导要玩家动手的几页：引导卡在这些页上要让开页面控件（见 useGuidePlacement） */
const AVOID_ROUTES: ReadonlySet<FlatRouteId> = new Set([
  "packs",
  "album",
  "expedition",
])

/**
 * 扁平界面的精简新手引导：不挡操作的引导卡（宽屏右下角、窄屏底部抽屉），
 * 阿圈说当前这一步的扁平台词。要换页的步骤不给直达按钮：台词教玩家点底部的 Choke! 导航球自己找入口，
 * 导航球和要去的那一项亮描边（Nav.tsx 的 data-flat-tutorial）。
 * 后端的 9 步合成玩家看到的 4 段（开包 / 看卡 / 出征 / 毕业，见 flat-script.ts 的 FLAT_STAGES）：
 * 纯找入口、纯对话的步骤进到那页就算做完（doneOnRoute）；只在换段时打勾。
 * 这一步台本写了 target 时，在页面里找到那个控件，外面画一圈圆角描边加柔光（不变暗、不拦点击），
 * 引导卡停到不压住它的地方；找不到就不画，引导卡照常显示。
 * 每做完一段，引导卡先打勾、进度条推进、播 success 音效，停 0.6 秒再换下一段。
 * 毕业那一步换成总结卡（GraduationSummary）：电脑居中、手机贴底，列新解锁的入口，点了同样先打勾再走。
 * 推进沿用教程 store：进页面 / 开包 / 打开卡牌详情这些动作由这里判断，序章由服务端判断。
 * 只在已领新手礼包、引导还没走完时由 FlatShell 挂上。
 * renderedRoute 是主区里真正显示着的页面：换页时地址先变、旧页面还要播完退场动画，
 * 停靠位要按眼前这一页的按钮来挑，退场期间（routePhase 为 exiting）先不挑。
 */
export function FlatTutorialGuide({
  renderedRoute,
}: {
  renderedRoute: FlatRouteId
}) {
  const { user, progress, packs, setPacks, refreshUser, notify, routePhase } =
    useFlat()
  const route = useRoute()
  const step = progress.tutorialStep
  // 刚做完一段：先在引导卡上打勾停一会儿，再换成下一段（推进在 store 里是乐观的，step 已经往前走了）。
  // 同一段里往前走（进到那页时连推的几步）不打勾，正在打的勾也不打断；往回走（推进失败回滚）就撤掉
  const [seenStep, setSeenStep] = useState(step)
  const [doneStep, setDoneStep] = useState<TutorialStep | null>(null)
  if (seenStep !== step) {
    setSeenStep(step)
    if (!isForwardStep(seenStep, step)) setDoneStep(null)
    else if ((flatStageOf(step)?.no ?? 0) > (flatStageOf(seenStep)?.no ?? 0))
      setDoneStep(seenStep)
  }
  useEffect(() => {
    if (doneStep === null) return
    playSfx("success")
    const timer = window.setTimeout(() => setDoneStep(null), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [doneStep])
  /** 引导卡上显示的步骤：打勾期间是刚做完的那一步 */
  const shownStep = doneStep ?? step
  /** 当前这一步的台本（推进判断、点亮目标用）；script 是引导卡上显示的那份 */
  const runningMap = useRunningMap()
  const live = withRunning(flatScriptOf(step), runningMap)
  const script = doneStep === null ? live : flatScriptOf(doneStep)
  // 序章正在打或者刚结算：引导卡先藏起来，不挡地图和结算（地图、战斗里有自己的提示）。
  // 序章刚通关时毕业总结卡也先不弹，等玩家看完结算、回到远征大厅（或者去了别的页）再弹
  const xp = useExpeditionScreen()
  const quiet =
    renderedRoute === "expedition" &&
    (xp?.name === "run" || xp?.name === "settled") &&
    (step === "prologue" || step === "graduation")
  /** 玩家手动收起 / 展开只管当前这一步；换到下一步回到自动，免得错过新指示 */
  const [manualOf, setManualOf] = useState<{
    step: TutorialStep
    mode: Exclude<GuideManual, null>
  } | null>(null)
  const manual: GuideManual = manualOf?.step === step ? manualOf.mode : null
  /**
   * 台词讲到第几句、是不是正在确认跳过：放在这里而不是卡片里，收成胶囊再展开（卡片会卸下重挂）时不丢。
   * 只管引导卡上显示的那一步，换步骤从第一句开始
   */
  const narrow = useNarrow()
  const [talkOf, setTalkOf] = useState<{
    step: TutorialStep
    line: number
    confirmSkip: boolean
  }>({ step: shownStep, line: 0, confirmSkip: false })
  const talk =
    talkOf.step === shownStep
      ? talkOf
      : { step: shownStep, line: 0, confirmSkip: false }
  const asideRef = useRef<HTMLElement>(null)
  const probeRef = useRef<HTMLElement>(null)
  const targetRef = useRef<HTMLElement | null>(null)
  /** 页面内分段讲解（序章这步的出征准备页）讲到第几处；只管当前这一步 */
  const [spotOf, setSpotOf] = useState<{ step: TutorialStep; i: number }>({
    step,
    i: 0,
  })
  const spots = live?.spots ?? []
  const spotIndex =
    spotOf.step === step ? Math.max(0, Math.min(spotOf.i, spots.length - 1)) : 0
  const pageSpot = spots[spotIndex] ?? null
  const spot = useSpotlight({
    // 先找这一处的目标；找不到（还没进出征准备页）再找这一步本来的目标。打勾期间不点亮
    ids:
      doneStep !== null || quiet
        ? []
        : [...(pageSpot?.targets ?? []), ...(live?.targets ?? [])],
    stepKey: step,
    targetRef,
    // 窄屏可视区：顶栏下沿到引导抽屉上沿
    visibleBand: () => {
      if (!window.matchMedia(NARROW_QUERY).matches) return null
      const topbar = document.querySelector(".arc-top")?.getBoundingClientRect()
      const dockSafe = probeRef.current?.offsetHeight ?? 92
      const card = asideRef.current?.offsetHeight ?? 200
      return {
        top: (topbar?.bottom ?? 74) + 12,
        bottom: window.innerHeight - dockSafe - card - 12,
      }
    },
  })
  // 只要找到的是任意一处讲解的目标，就算还在出征准备页。
  // 不能只比当前这一处：点「下一句」后的那次渲染里 spot 还是上一处（布局阶段才重新量），只比当前处会被误判成离开、退回第一处
  const onSpot =
    pageSpot !== null &&
    spot !== null &&
    spots.some((s) => s.targets.includes(spot.id))
  // 离开出征准备页（找到的变成大厅里的目标）再回来时，从第一处重新讲
  if (spotIndex > 0 && spot !== null && !onSpot) setSpotOf({ step, i: 0 })
  const hasNextSpot = onSpot && spotIndex < spots.length - 1
  const nextSpot = useCallback(
    () => setSpotOf({ step, i: spotIndex + 1 }),
    [step, spotIndex]
  )

  // 点了正被点亮的那一处（标了 click 的，例如「一键配队」），就讲下一处；
  // 点数区不靠点击推进（点一下就改掉了推荐点数），只给「下一句」；最后一处「开始出征」点了直接进地图
  const clickToNext = hasNextSpot && pageSpot?.click === true
  useEffect(() => {
    if (!clickToNext) return
    const onClick = (event: MouseEvent) => {
      const el = targetRef.current
      if (el && event.target instanceof Node && el.contains(event.target))
        nextSpot()
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [clickToNext, nextSpot])

  /** 毕业总结卡：位置由样式定（电脑居中、手机贴底），不参与避让 */
  const summary = shownStep === "graduation"
  const placement = useGuidePlacement({
    active:
      !summary && !quiet && (AVOID_ROUTES.has(renderedRoute) || spot !== null),
    manual,
    keepOpen: live?.advanceOn === "continue",
    frozen: routePhase === "exiting",
    signature: `${step}|${renderedRoute}|${spot?.id ?? ""}`,
    asideRef,
    targetRef,
    targetRect: spot?.rect ?? null,
  })
  const collapsed = manual === "closed" || placement.autoCollapsed
  // 窄屏贴底抽屉展开时，主区底部留出抽屉的高度
  // 收成胶囊也照样留白：胶囊贴在底栏上方，不留的话页面最后一排会被它压住
  useDrawerInset(asideRef, script !== null && !quiet)
  const [gateCount, setGateCount] = useState(() => readPackGate(user.id))
  const claimStarted = useRef(false)
  const [packClaimDone, setPackClaimDone] = useState(false)
  /** 自动推进落库失败的那一步：不原地自动重发，在引导卡上给「重试」 */
  const [failedStep, setFailedStep] = useState<TutorialStep | null>(null)
  const gate = step === "gacha-open" ? (live?.gate ?? null) : null
  const packGateMet = gate !== null && gateCount >= gate
  const stock = packs === null ? null : tutorialStock(packs)
  /** 开包页正在开包、或者翻牌结算层还开着：开够了也先不推进，等玩家看完关掉 */
  const dealing = usePacksDealing()

  /** 推进一步（自动推进和「继续」都走这里）；落库失败记下来等玩家点重试，开包门槛在落库成功后才清 */
  const tryAdvance = useCallback(
    (from: TutorialStep) => {
      const result = advanceTutorial(from)
      if (!result) return
      void result.then((ok) => {
        if (!ok) {
          setFailedStep(from)
          return
        }
        if (from === "gacha-open") {
          writePackGate(user.id, null)
          setGateCount(0)
        }
      })
    },
    // setState 本身稳定，写进来只为让 React Compiler 推断的依赖和这里对上
    [user.id, setFailedStep, setGateCount]
  )

  // 领过礼包但还没开场（旧账号）：稍等页面进场再开始
  useEffect(() => {
    if (step !== "idle") return
    const timer = window.setTimeout(() => startTutorial(), 400)
    return () => window.clearTimeout(timer)
  }, [step])

  // 教程库存见底时申请一次补发，等翻牌结算关掉后再判断库存。
  useEffect(() => {
    if (
      !NEEDS_PACKS.includes(step) ||
      stock !== 0 ||
      dealing ||
      packGateMet ||
      claimStarted.current
    )
      return
    claimStarted.current = true
    claimTutorialPack()
      .then((payload) => {
        setPacks(payload.packs)
        setPackClaimDone(true)
        if (payload.granted) {
          notify("已补发 1 个新手卡包", "success")
          refreshUser()
        }
      })
      .catch(() => {
        claimStarted.current = false
        notify("新手卡包领取失败，请刷新后重试", "error")
      })
  }, [step, stock, dealing, packGateMet, setPacks, refreshUser, notify])

  // 纯找入口的步骤到达目标页就完成。开包等结算层关掉，开够包或补包机会用完且库存为空时推进。
  // 同一步失败过就不自动重发，等玩家点「重试」
  const doneOnRoute =
    live !== null &&
    live.doneOnRoute &&
    live.route !== null &&
    route === matchFlatRoute(live.route)
  useEffect(() => {
    if (failedStep === step) return
    if (doneOnRoute) tryAdvance(step)
    else if (
      step === "gacha-open" &&
      !dealing &&
      (packGateMet || (packClaimDone && stock === 0))
    )
      tryAdvance(step)
  }, [
    step,
    doneOnRoute,
    failedStep,
    packGateMet,
    packClaimDone,
    stock,
    dealing,
    tryAdvance,
  ])

  // 业务事件：开包成功累计包数；当前账号的卡牌详情成功显示（检视抽屉或完整详情页）
  useEffect(() => {
    if (step !== "gacha-open" && step !== "album-detail") return
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<TutorialEventDetail>).detail
      if (step === "album-detail") {
        if (detail?.type === "card-detail-opened") tryAdvance(step)
        return
      }
      if (detail?.type !== "pack-opened") return
      // 只累计，不在这里清：推进落库成功后才清（见 tryAdvance），失败回滚时已开的包数不丢
      const count =
        readPackGate(user.id) +
        (typeof detail.count === "number" ? detail.count : 1)
      writePackGate(user.id, count)
      setGateCount(count)
    }
    window.addEventListener(TUTORIAL_EVENT, onEvent)
    return () => window.removeEventListener(TUTORIAL_EVENT, onEvent)
  }, [step, user.id, tryAdvance])

  if (!script) return null
  const stage = flatStageOf(shownStep) ?? { no: 1, name: "" }
  const done = doneStep !== null
  const failed = failedStep === step
  const inSpot = onSpot && pageSpot !== null
  const lines = linesFor(script.lines, narrow)
  const lineIndex = Math.min(talk.line, lines.length - 1)
  const line = inSpot ? pageSpot.line : lines[lineIndex]!
  const lastLine = inSpot ? !hasNextSpot : lineIndex >= lines.length - 1
  const onNextLine = lastLine
    ? null
    : inSpot
      ? nextSpot
      : () => setTalkOf({ ...talk, line: lineIndex + 1 })
  // 纯找入口的步骤不用点「继续」：玩家自己从导航进到那页就算做完
  const isContinue = script.advanceOn === "continue" && !script.doneOnRoute
  // 卡片和胶囊共用的主操作：重试 > 继续。要换页的步骤不给直达按钮，靠导航描边和台词让玩家自己点
  const primary: GuideAction | null = done
    ? null
    : failed
      ? {
          label: "重试",
          onClick: () => {
            setFailedStep(null)
            tryAdvance(step)
          },
        }
      : lastLine && isContinue && step !== "graduation"
        ? { label: "继续", onClick: () => tryAdvance(step) }
        : null
  const asideProps = {
    ref: asideRef,
    "aria-label": "新手引导",
    "data-pos": placement.pos,
    style: {
      "--ftg-top": `${placement.top}px`,
      "--ftg-x": `${placement.x}px`,
      "--ftg-y": `${placement.y}px`,
    } as CSSProperties,
  }
  // 窄屏底部安全带高度探针：聚光目标要滚到抽屉上方，得知道抽屉离底多远；聚光描边跟着它一起挂
  const probe = (
    <>
      <i className="ftg-probe" ref={probeRef} aria-hidden />
      {spot && <SpotRing spot={spot} />}
    </>
  )

  if (quiet) return null

  if (collapsed) {
    return (
      <aside className="ftg is-collapsed" {...asideProps}>
        {probe}
        <div className="ftg-pill">
          <button
            type="button"
            className="ftg-pill__open"
            aria-expanded={false}
            aria-label="展开新手引导"
            title={
              placement.autoCollapsed
                ? "引导卡已收起，免得挡住要点的地方"
                : undefined
            }
            data-sfx="tab"
            onClick={() => setManualOf({ step, mode: "open" })}
          >
            {done ? (
              <LuCheck className="ftg-pill__check" aria-label="这一段完成" />
            ) : (
              <Seal small />
            )}
            <span className="ftg-pill__stage">
              第
              <span className="ftg-num">
                {stage.no} / {FLAT_STAGE_TOTAL}
              </span>
              段 · {stage.name}
            </span>
            {gate !== null && !done && (
              <span className="ftg-pill__meta">
                已开
                <span className="ftg-num">
                  {Math.min(gateCount, gate)} / {gate}
                </span>
                包
              </span>
            )}
            <LuChevronUp aria-hidden />
          </button>
          {primary && <ActionButton action={primary} small />}
        </div>
      </aside>
    )
  }

  return (
    <aside className={summary ? "ftg ftg--summary" : "ftg"} {...asideProps}>
      {probe}
      <GuideCard
        // 换步骤时重放进场动画
        key={shownStep}
        step={shownStep}
        script={script}
        stage={stage}
        done={done}
        progress={progress}
        line={line}
        lineKey={inSpot ? `spot:${line.text}` : String(lineIndex)}
        gateCount={step === "gacha-open" ? gateCount : null}
        failed={failed}
        lastLine={lastLine}
        primary={primary}
        onNextLine={onNextLine}
        confirmSkip={talk.confirmSkip}
        onConfirmSkip={(confirmSkip) => setTalkOf({ ...talk, confirmSkip })}
        onCollapse={() => setManualOf({ step, mode: "closed" })}
      />
    </aside>
  )
}

/** 阿圈的标记：Choke! 小圆章（卡片头上一枚，收起的胶囊上一枚小的） */
function Seal({ small = false }: { small?: boolean }) {
  const { resolvedTheme } = useTheme()
  return (
    <span className={small ? "ftg-seal ftg-seal--sm" : "ftg-seal"} aria-hidden>
      <img
        src={
          resolvedTheme === "light"
            ? "/brand/choke-icon-dark.svg"
            : "/brand/choke-icon.svg"
        }
        alt=""
        draggable={false}
      />
    </span>
  )
}

/** 引导卡上的主操作按钮（卡片和胶囊共用） */
interface GuideAction {
  label: string
  onClick: () => void
}

function ActionButton({
  action,
  small = false,
}: {
  action: GuideAction
  small?: boolean
}) {
  return (
    <button
      type="button"
      className={`arc-btn arc-btn--sm arc-btn--primary${small ? " ftg-pill__go" : ""}`}
      data-sfx="tab"
      onClick={action.onClick}
    >
      {action.label}
    </button>
  )
}

/** 聚光描边：盖在目标外面的一圈圆角描边加柔光，不拦点击 */
function SpotRing({ spot }: { spot: Spotlight }) {
  const { rect, radius } = spot
  return (
    <i
      className="ftg-ring"
      aria-hidden
      style={{
        left: rect.x - RING_PAD,
        top: rect.y - RING_PAD,
        width: rect.w + RING_PAD * 2,
        height: rect.h + RING_PAD * 2,
        borderRadius: Math.max(radius, 8) + RING_PAD,
      }}
    />
  )
}

function GuideCard({
  step,
  script,
  stage,
  done,
  progress,
  line,
  lineKey,
  gateCount,
  failed,
  lastLine,
  primary,
  onNextLine,
  confirmSkip,
  onConfirmSkip,
  onCollapse,
}: {
  step: TutorialStep
  script: FlatStepScript
  /** 第几段（从 1 数）、段名 */
  stage: { no: number; name: string }
  /** 这一步刚做完：打勾、进度条推进，不给操作按钮 */
  done: boolean
  /** 毕业总结卡要按它算新解锁了哪些入口 */
  progress: PlayerProgress
  /** 现在说的这一句（分段讲解时是这一处的台词） */
  line: FlatLine
  /** 换句时重放台词动画用 */
  lineKey: string
  gateCount: number | null
  /** 这一步的推进没能落库，等玩家重试 */
  failed: boolean
  lastLine: boolean
  primary: GuideAction | null
  /** 下一句；已经是最后一句时是 null */
  onNextLine: (() => void) | null
  confirmSkip: boolean
  onConfirmSkip: (confirm: boolean) => void
  onCollapse: () => void
}) {
  /** 毕业总结卡上点了去哪：先打勾、播音效停 0.6 秒，再完成引导并跳过去 */
  const [leaveTo, setLeaveTo] = useState<string | null>(null)
  const checked = done || leaveTo !== null
  useEffect(() => {
    if (leaveTo === null) return
    playSfx("success")
    const timer = window.setTimeout(() => {
      const result = advanceTutorial("graduation")
      navigate(leaveTo)
      // 没落库就回到可点的状态（成功时引导卡已经卸下，不会走到这里）
      void result?.then((ok) => {
        if (!ok) setLeaveTo(null)
      })
    }, DONE_MS)
    return () => window.clearTimeout(timer)
  }, [leaveTo])
  const finalStep = step === "graduation"

  return (
    <section className="ftg-card" data-done={checked || undefined}>
      <header className="ftg-head">
        {/* 阿圈不画头像，用一枚 Choke! 小圆章（和导航球同一个样子），名字写在旁边 */}
        <Seal />
        <div className="ftg-who">
          <b>{TUTORIAL_CHARACTER.name}</b>
          <span>
            <i className="ftg-slash" aria-hidden>
              /
            </i>
            第
            <span className="ftg-num">
              {stage.no} / {FLAT_STAGE_TOTAL}
            </span>
            段 · {stage.name}
          </span>
        </div>
        {checked ? (
          <span className="ftg-check" role="img" aria-label="这一段完成">
            <LuCheck aria-hidden />
          </span>
        ) : (
          <button
            type="button"
            className="ftg-icon"
            aria-label="收起新手引导"
            title="收起"
            data-sfx="tab"
            onClick={onCollapse}
          >
            <LuChevronDown aria-hidden />
          </button>
        )}
      </header>
      <div
        className="ftg-meter"
        role="progressbar"
        aria-label="引导进度"
        aria-valuemin={0}
        aria-valuemax={FLAT_STAGE_TOTAL}
        aria-valuenow={checked ? stage.no : stage.no - 1}
      >
        {/* 4 段一段一格：做完的亮粉，正在做的那段亮一半 */}
        {Array.from({ length: FLAT_STAGE_TOTAL }, (_, i) => (
          <i
            key={i}
            data-on={
              i < (checked ? stage.no : stage.no - 1)
                ? "done"
                : i === stage.no - 1
                  ? "now"
                  : undefined
            }
          />
        ))}
      </div>

      {finalStep ? (
        <GraduationSummary
          lines={script.lines}
          progress={progress}
          leaving={leaveTo !== null}
          onLeave={setLeaveTo}
        />
      ) : (
        <>
          <p className="ftg-line" key={lineKey} aria-live="polite">
            {line.text}
          </p>
          {gateCount !== null && script.gate !== null && (
            <p className="ftg-meta">
              已开
              <span className="ftg-num">
                {Math.min(gateCount, script.gate)} / {script.gate}
              </span>
              包
            </p>
          )}

          {failed && !done && (
            <p className="ftg-meta" role="alert">
              这一步没能记下来，可能是网络不稳。点「重试」再提交一次。
            </p>
          )}

          {confirmSkip ? (
            <div className="ftg-confirm" role="group" aria-label="确认跳过新手引导">
              <p>
                跳过后直接完成引导，等级补到 Lv.3。序章不会自动开始，神秘卡包要序章通关才能开。
              </p>
              <div className="ftg-actions">
                <button
                  type="button"
                  className="arc-btn arc-btn--sm arc-btn--ghost"
                  data-sfx="tab"
                  onClick={() => onConfirmSkip(false)}
                >
                  继续引导
                </button>
                <button
                  type="button"
                  className="arc-btn arc-btn--sm arc-btn--danger"
                  onClick={() => skipTutorial()}
                >
                  确定跳过
                </button>
              </div>
            </div>
          ) : (
            <footer className="ftg-actions">
              <button
                type="button"
                className="arc-btn arc-btn--sm arc-btn--ghost ftg-skip"
                data-sfx="tab"
                onClick={() => onConfirmSkip(true)}
              >
                跳过引导
              </button>
              {onNextLine && (
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  data-sfx="tab"
                  onClick={onNextLine}
                >
                  下一句
                </button>
              )}
              {primary && <ActionButton action={primary} />}
              {lastLine && !primary && (
                <span className="ftg-hint">
                  {script.advanceOn === "external"
                    ? "打完自动继续"
                    : "做完自动继续"}
                </span>
              )}
            </footer>
          )}
        </>
      )}
    </section>
  )
}
