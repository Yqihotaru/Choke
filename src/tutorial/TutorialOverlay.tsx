import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

import { playSfx } from "@/audio/sfx"
import { useGameConfig } from "@/desk/session/useGameConfig"
import { useModal } from "@/ui/useModal"
import { BASE_SLOTS } from "@choke/shared/expedition-points"

import { MARKET_UNLOCK_LEVEL } from "./constants"

import {
  requestTutorialClosePanel,
  TUTORIAL_ACTIVATE_TARGET_EVENT,
  TUTORIAL_EVENT,
  type TutorialEventDetail,
} from "./events"
import {
  formatScriptText,
  TUTORIAL_CHARACTER,
  TUTORIAL_SCRIPTS,
  TUTORIAL_STEP_ORDER,
} from "./scripts"
import {
  advanceTutorial,
  readPackGate,
  skipTutorial,
  startTutorial,
  useProgressSynced,
  useTutorialProgress,
  writePackGate,
} from "./store"
import type {
  TutorialContext,
  TutorialLine,
  TutorialPlayableStep,
  TutorialScript,
  TutorialStep,
} from "./types"
import { TutorialPortrait } from "./TutorialPortrait"
import "@/desk/hud/hud.css"
import "@/desk/hud/hud-compat.css"
import "./tutorial.css"

interface HoleRect {
  x: number
  y: number
  w: number
  h: number
}

interface Props {
  userId: string | null
  /** 开包动画等全屏流程期间先收起引导层 */
  suspended?: boolean
  /** 进入欢迎步骤时确认新手礼包 / 卡包库存 */
  onEnsureStarter?: () => void | Promise<void>
  onFinish?: (reason: "complete" | "skip") => void
}

function scriptOf(step: TutorialStep): TutorialScript | null {
  if (step === "idle" || step === "done") return null
  return TUTORIAL_SCRIPTS[step]
}

/** 面板的关闭按钮：目标在别的面板 / 桌面上时先指它，点了只关面板、不推进步骤 */
const CLOSE_TARGET = "hud-close"

/* ------------------------------------------------------------------
   打字机文本：自身只负责逐字显示，点击时由 ref 暴露 reveal()。
   以行号为 key 挂载，换行时状态自然重置，不需要在 effect 里 setState。
   ------------------------------------------------------------------ */
interface TypedTextHandle {
  reveal: () => void
  isTyping: () => boolean
}

const TypedText = forwardRef<TypedTextHandle, { text: string }>(
  function TypedText({ text }, ref) {
    const [reduced] = useState(
      () =>
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
    const [count, setCount] = useState(() => (reduced ? text.length : 0))
    const timer = useRef<number | null>(null)

    useEffect(() => {
      if (reduced || !text) return
      let index = 0
      timer.current = window.setInterval(() => {
        index += 1
        setCount(index)
        if (index % 3 === 0) playSfx("tick")
        if (index >= text.length) {
          if (timer.current) window.clearInterval(timer.current)
          timer.current = null
        }
      }, 24)
      return () => {
        if (timer.current) window.clearInterval(timer.current)
        timer.current = null
      }
    }, [text, reduced])

    const reveal = useCallback(() => {
      if (timer.current) {
        window.clearInterval(timer.current)
        timer.current = null
      }
      setCount(text.length)
    }, [text.length])

    useImperativeHandle(
      ref,
      () => ({
        reveal,
        isTyping: () => count < text.length,
      }),
      [reveal, count, text.length]
    )

    return (
      <p className="tut-dialog__text" key={text}>
        {text.slice(0, count)}
        {count < text.length && <span className="tut-dialog__caret" />}
      </p>
    )
  }
)

/* ------------------------------------------------------------------
   对话框：以教程步骤为 key 挂载，切换步骤时行号 / 跳过确认自动重置。
   ------------------------------------------------------------------ */
interface DialogueProps {
  script: TutorialScript
  /** 头部右侧的进度文字，如 "3 / 9" */
  stepLabel: string
  levelFlash: number | null
  targetMissing: boolean
  /** 现在指着面板的关闭按钮：提示先关面板 */
  closeFirst: boolean
  /** 有高亮目标 */
  hasTarget: boolean
  /** 等外部流程（序章）：顶部一条小玻璃条，可以收成胶囊 */
  compact: boolean
  /** 有面板或卡牌详情开着：玻璃条默认收成胶囊，不压面板内容 */
  busy: boolean
  onComplete: () => void
  onSkip: () => void
}

function TutorialDialogue({
  script,
  stepLabel,
  levelFlash,
  targetMissing,
  closeFirst,
  hasTarget,
  compact,
  busy,
  onComplete,
  onSkip,
}: DialogueProps) {
  const [lineIndex, setLineIndex] = useState(0)
  const [confirmingSkip, setConfirmingSkip] = useState(false)
  /** null = 没手动收放过，跟着 busy 走 */
  const [collapsed, setCollapsed] = useState<boolean | null>(null)
  const typedRef = useRef<TypedTextHandle>(null)
  const config = useGameConfig()
  const line = script.lines[Math.min(lineIndex, script.lines.length - 1)]
  const lineText = formatScriptText(line.text, {
    packSize: config?.packSize ?? 5,
    deckSize: config?.deckSize ?? 7,
    lineupSize: BASE_SLOTS,
    marketUnlockLevel: MARKET_UNLOCK_LEVEL,
  })
  const waitingForTarget = script.advanceOn !== "continue" && targetMissing
  const lastLine = lineIndex >= script.lines.length - 1

  const advanceLine = useCallback(() => {
    if (typedRef.current?.isTyping()) {
      typedRef.current.reveal()
      return
    }
    if (lineIndex < script.lines.length - 1) {
      playSfx("tab")
      setLineIndex((index) => index + 1)
      return
    }
    if (script.advanceOn === "continue") {
      playSfx("tab")
      onComplete()
    }
  }, [script, lineIndex, onComplete])

  const confirmSkip = () => {
    playSfx("close")
    setConfirmingSkip(false)
    onSkip()
  }

  if (compact && (collapsed ?? busy)) {
    return (
      <button
        type="button"
        className="tut-pill hud-glass"
        onClick={() => {
          playSfx("tab")
          setCollapsed(false)
        }}
      >
        <span className="tut-pill__dot" aria-hidden />
        {TUTORIAL_CHARACTER.name} · 等你打完序章
      </button>
    )
  }

  return (
    <div
      className="tut-dialog__box hud-glass"
      onClick={advanceLine}
      onKeyDown={(event) => {
        // 确认框打开时 Esc 由 useModal 接管；这里只负责打开它
        if (event.key === "Escape" && !confirmingSkip) {
          event.stopPropagation()
          setConfirmingSkip(true)
          return
        }
        if (event.key !== "Enter" && event.key !== " ") return
        if (
          event.target instanceof Element &&
          event.target.closest("button, a, input, textarea, select")
        ) {
          return
        }
        event.preventDefault()
        advanceLine()
      }}
      role="document"
      tabIndex={0}
      aria-label="教程对话，按回车或空格继续"
    >
      <header className="tut-dialog__head">
        <span className="tut-dialog__speaker">{TUTORIAL_CHARACTER.name}</span>
        <span className="tut-dialog__step hud-num">{stepLabel}</span>
        {compact && (
          <button
            type="button"
            className="tut-dialog__ghost"
            onClick={(event) => {
              event.stopPropagation()
              playSfx("tab")
              setCollapsed(true)
            }}
          >
            收起
          </button>
        )}
        <button
          type="button"
          className="tut-dialog__ghost"
          onClick={(event) => {
            event.stopPropagation()
            playSfx("open")
            setConfirmingSkip(true)
          }}
        >
          跳过教程
        </button>
      </header>

      <TypedText
        key={`${lineIndex}:${lineText}`}
        ref={typedRef}
        text={lineText}
      />

      <footer className="tut-dialog__foot">
        {levelFlash && (
          <span className="tut-levelup">LEVEL UP · Lv.{levelFlash}</span>
        )}
        {script.advanceOn === "continue" ? (
          <button
            type="button"
            className="tut-dialog__next"
            onClick={(event) => {
              event.stopPropagation()
              advanceLine()
            }}
          >
            {!lastLine ? "继续" : script.next === "done" ? "完成教程" : "继续"}
          </button>
        ) : waitingForTarget ? (
          <>
            <span className="tut-dialog__hint is-warn">没找到目标</span>
            <button
              type="button"
              className="tut-dialog__next"
              onClick={(event) => {
                event.stopPropagation()
                playSfx("tab")
                requestTutorialClosePanel()
              }}
            >
              回到当前步骤
            </button>
          </>
        ) : (
          <span className="tut-dialog__hint">
            {!lastLine
              ? "点击文字继续"
              : closeFirst
                ? "先关上这个面板"
                : script.advanceOn === "click" || hasTarget
                  ? "点一下发光的地方"
                  : "按提示操作"}
          </span>
        )}
      </footer>

      {confirmingSkip && (
        <SkipConfirm
          onConfirm={confirmSkip}
          onCancel={() => setConfirmingSkip(false)}
        />
      )}
    </div>
  )
}

/** 跳过确认：Esc 取消，焦点留在确认框里，关掉后回到「跳过教程」按钮 */
function SkipConfirm({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useModal(ref, { onClose: onCancel })
  return (
    <div
      ref={ref}
      className="tut-skip"
      role="alertdialog"
      aria-label="跳过新手教程"
      onClick={(event) => event.stopPropagation()}
    >
      <b>跳过新手教程？</b>
      <p>会直接完成教程、补到 Lv.3，并发放新手奖励。</p>
      <div className="tut-skip__actions">
        <button type="button" className="tut-skip__yes" onClick={onConfirm}>
          确定跳过
        </button>
        <button type="button" className="tut-skip__no" onClick={onCancel}>
          继续教程
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------
   旁白：不挡操作、不需要点击，逐行说完自动收起。
   ------------------------------------------------------------------ */
const ASIDE_LINE_MS = 3600

function TutorialAside({
  lines,
  onDone,
}: {
  lines: TutorialLine[]
  onDone: () => void
}) {
  const [index, setIndex] = useState(0)
  const config = useGameConfig()
  const text = formatScriptText(lines[Math.min(index, lines.length - 1)].text, {
    packSize: config?.packSize ?? 5,
    deckSize: config?.deckSize ?? 7,
    lineupSize: BASE_SLOTS,
    marketUnlockLevel: MARKET_UNLOCK_LEVEL,
  })

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (index < lines.length - 1) setIndex((value) => value + 1)
      else onDone()
    }, ASIDE_LINE_MS)
    return () => window.clearTimeout(timer)
  }, [index, lines.length, onDone])

  return (
    <div className="tut-aside hud" role="status" aria-live="polite">
      <div className="tut-aside__portrait">
        <TutorialPortrait />
      </div>
      <div className="tut-aside__body">
        <span className="tut-aside__speaker">{TUTORIAL_CHARACTER.name}</span>
        <p key={text}>{text}</p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------
   引导层：定位目标、压暗桌面、画粉色光圈、挂对话框。
   ------------------------------------------------------------------ */
export function TutorialOverlay({
  userId,
  suspended = false,
  onEnsureStarter,
  onFinish,
}: Props) {
  const progress = useTutorialProgress(userId)
  const synced = useProgressSynced(userId)
  const activeStep = progress.tutorialStep
  const rawScript = scriptOf(activeStep)
  const [cardDetailOpen, setCardDetailOpen] = useState(false)
  // 刷新到养成步骤时，详情默认没开，也要提示玩家先回到卡册。
  const detailOpen = !rawScript?.detail || cardDetailOpen
  const script = useMemo(
    () =>
      rawScript?.detail && !detailOpen
        ? {
            ...rawScript,
            target: rawScript.detail.closedTarget,
            lines: rawScript.detail.closedLines,
          }
        : rawScript,
    [rawScript, detailOpen]
  )
  const visible = !!userId && !!script && !suspended
  const waitingExternal = visible && script.advanceOn === "external"

  const [hole, setHole] = useState<HoleRect | null>(null)
  const [holeId, setHoleId] = useState<string | null>(null)
  const [targetMissing, setTargetMissing] = useState(false)
  const [levelFlash, setLevelFlash] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [aside, setAside] = useState<{
    id: number
    lines: TutorialLine[]
  } | null>(null)
  const closeAside = useCallback(() => setAside(null), [])

  const advancing = useRef(false)
  const ensured = useRef(false)
  const lastLevel = useRef(progress.level)
  const baselined = useRef(false)
  const stepRef = useRef<string>(progress.tutorialStep)

  useEffect(() => {
    stepRef.current = activeStep
    advancing.current = false
  }, [activeStep])

  // 等序章时看桌上有没有开着的面板 / 卡牌详情，有就把顶部玻璃条收起来
  useEffect(() => {
    if (!waitingExternal) return
    const check = () =>
      setBusy(
        !!document.querySelector(".hud-panel:not(.is-leaving), .card-detail")
      )
    const first = window.setTimeout(check, 0)
    const timer = window.setInterval(check, 400)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [waitingExternal])

  // 登录后如果还没有教程存档，稍等桌面发牌动画结束再开场
  useEffect(() => {
    if (!userId || progress.tutorialStep !== "idle") return
    const timer = window.setTimeout(() => startTutorial(), 650)
    return () => window.clearTimeout(timer)
  }, [userId, progress.tutorialStep])

  useEffect(() => {
    ensured.current = false
  }, [userId])

  // 欢迎步骤先确认新手卡包已经到账，避免玩家点开抽卡面板看到 0 包
  useEffect(() => {
    if (
      progress.tutorialStep !== "welcome" ||
      ensured.current ||
      !onEnsureStarter
    )
      return
    ensured.current = true
    void onEnsureStarter()
  }, [progress.tutorialStep, onEnsureStarter])

  // 等级提升时在对话框里闪一下。进度还没从服务端回来之前的等级变化是"加载"，不是升级，不响
  useEffect(() => {
    if (!synced) {
      baselined.current = false
      lastLevel.current = progress.level
      return
    }
    if (!baselined.current) {
      baselined.current = true
      lastLevel.current = progress.level
      return
    }
    if (progress.level > lastLevel.current) {
      playSfx("levelup")
      setLevelFlash(progress.level)
      lastLevel.current = progress.level
      const timer = window.setTimeout(() => setLevelFlash(null), 2200)
      return () => window.clearTimeout(timer)
    }
    lastLevel.current = progress.level
  }, [progress.level, synced])

  const completeStep = useCallback(() => {
    if (advancing.current) return
    // 延迟触发的点击不能把已经翻过去的步骤再推一次
    if (stepRef.current !== activeStep) return
    if (!script) return
    const next = script.next
    if (!next) return
    advancing.current = true
    advanceTutorial(progress.tutorialStep)
    if (script.closePanelOnExit || next === "done") requestTutorialClosePanel()
    if (next === "done") onFinish?.("complete")
  }, [script, activeStep, progress.tutorialStep, onFinish])

  // 业务事件推进：pack-opened / card-detail-opened / card-upgraded
  // 带 gate 的步骤（开包）要攒够次数；库存见底（left 为 0）也放行。旁白只说话，不挡操作
  useEffect(() => {
    if (!script || script.advanceOn !== "event" || !script.event) return
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<TutorialEventDetail>).detail
      if (detail?.type !== script.event) return
      if (!script.gate) {
        completeStep()
        return
      }
      if (!userId) return
      const count = readPackGate(userId) + (typeof detail.count === "number" ? detail.count : 1)
      const exhausted = detail.left === 0
      if (count >= script.gate.count || exhausted) {
        writePackGate(userId, null)
        completeStep()
        return
      }
      writePackGate(userId, count)
    }
    window.addEventListener(TUTORIAL_EVENT, onEvent)
    return () => window.removeEventListener(TUTORIAL_EVENT, onEvent)
  }, [script, completeStep, userId])

  // 卡牌一到账就算"正在开第 n 包"：旁白在揭晓时出现，不等玩家点"继续开包"
  useEffect(() => {
    if (!script?.asides || !userId) return
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<TutorialEventDetail>).detail
      if (detail?.type !== "pack-revealed") return
      const n = readPackGate(userId) + 1
      const found = script.asides?.find((item) => item.at === n)
      if (found) setAside({ id: n, lines: found.lines })
    }
    window.addEventListener(TUTORIAL_EVENT, onEvent)
    return () => window.removeEventListener(TUTORIAL_EVENT, onEvent)
  }, [script, userId])

  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<TutorialEventDetail>).detail
      if (detail?.type === "card-detail-opened") setCardDetailOpen(true)
      if (detail?.type === "card-detail-closed") setCardDetailOpen(false)
    }
    window.addEventListener(TUTORIAL_EVENT, onEvent)
    return () => window.removeEventListener(TUTORIAL_EVENT, onEvent)
  }, [])

  /** 支持函数 / 数组目标；跳过 disabled / 零尺寸元素 */
  const resolveTargetId = useCallback((): string | null => {
    if (!script?.target) return null
    const context: TutorialContext = {
      panelOpen: !!document.querySelector(".hud-panel"),
      level: progress.level,
      tutorialDone: progress.tutorialDone,
    }
    const value =
      typeof script.target === "function"
        ? script.target(context)
        : Array.isArray(script.target) || typeof script.target === "string"
          ? script.target
          : context.panelOpen
            ? script.target?.panel
            : script.target?.desktop
    const candidates = Array.isArray(value) ? value : value ? [value] : []
    // 卡牌详情这类全屏浮层盖在面板上时，只认浮层里面的目标
    const overlay = document.querySelector(".card-detail")
    for (const id of candidates) {
      const element = document.querySelector<HTMLElement>(
        `[data-tutorial-id="${CSS.escape(id)}"]:not(.is-lifted)`
      )
      if (!element) continue
      if (overlay && !overlay.contains(element)) continue
      if (element.matches(":disabled, [aria-disabled='true']")) continue
      if (
        element.closest(
          "[inert], [data-preload], .is-stowed, [aria-hidden='true'], .is-leaving"
        )
      ) {
        continue
      }
      const style = window.getComputedStyle(element)
      if (style.visibility === "hidden" || style.display === "none") continue
      const rect = element.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) continue
      if (rect.right <= 0 || rect.bottom <= 0 ||
          rect.left >= window.innerWidth || rect.top >= window.innerHeight) continue
      return id
    }
    return null
  }, [script, progress.level, progress.tutorialDone])

  // 真正激活后才推进，避免拖动发牌机或卡册时误推进。
  useEffect(() => {
    if (!script || script.advanceOn !== "click" || suspended) return
    const onActivate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      if (id !== CLOSE_TARGET && id === resolveTargetId()) completeStep()
    }
    window.addEventListener(TUTORIAL_ACTIVATE_TARGET_EVENT, onActivate)
    return () => window.removeEventListener(TUTORIAL_ACTIVATE_TARGET_EVENT, onActivate)
  }, [script, suspended, resolveTargetId, completeStep])

  // 持续量目标位置：适配窗口缩放、面板展开、翻页、开包动画后的重新挂载
  useLayoutEffect(() => {
    if (!script?.target || suspended) {
      const frame = window.requestAnimationFrame(() => {
        setHole(null)
        setHoleId(null)
        setTargetMissing(false)
      })
      return () => window.cancelAnimationFrame(frame)
    }
    let frame = 0
    let last = 0
    let missingSince = 0
    const update = (now: number) => {
      frame = window.requestAnimationFrame(update)
      if (now - last < 120) return
      last = now
      const id = resolveTargetId()
      setHoleId(id)
      if (!id) {
        setHole((previous) => (previous === null ? previous : null))
        if (!missingSince) missingSince = now
        if (now - missingSince > 2400) setTargetMissing(true)
        return
      }
      missingSince = 0
      setTargetMissing(false)
      const element = document.querySelector<HTMLElement>(
        `[data-tutorial-id="${CSS.escape(id)}"]`
      )
      if (!element) return
      const rect = element.getBoundingClientRect()
      const next = { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
      setHole((previous) => {
        if (
          previous &&
          Math.abs(previous.x - next.x) < 0.5 &&
          Math.abs(previous.y - next.y) < 0.5 &&
          Math.abs(previous.w - next.w) < 0.5 &&
          Math.abs(previous.h - next.h) < 0.5
        ) {
          return previous
        }
        return next
      })
    }
    frame = window.requestAnimationFrame(update)
    return () => window.cancelAnimationFrame(frame)
  }, [script, suspended, resolveTargetId])

  const asideNode = aside
    ? createPortal(
        <TutorialAside
          key={aside.id}
          lines={aside.lines}
          onDone={closeAside}
        />,
        document.body
      )
    : null

  if (!visible || !script) return asideNode

  const vw = window.innerWidth
  const vh = window.innerHeight
  const PAD = 8
  const spotlight = hole
    ? {
        x: Math.max(0, hole.x - PAD),
        y: Math.max(0, hole.y - PAD),
        w: Math.min(vw, hole.x + hole.w + PAD) - Math.max(0, hole.x - PAD),
        h: Math.min(vh, hole.y + hole.h + PAD) - Math.max(0, hole.y - PAD),
      }
    : null
  // 等外部流程（序章）时不压暗，只在顶部留一条小对话
  const compact = script.advanceOn === "external"
  // 目标落在屏幕下方、会被底部对话框压住时，对话框改到顶部
  const dialogTop =
    compact ||
    (!!spotlight &&
      spotlight.h < vh * 0.5 &&
      spotlight.y + spotlight.h > vh - 250)
  const stepLabel = `${TUTORIAL_STEP_ORDER.indexOf(activeStep as TutorialPlayableStep) + 1} / ${TUTORIAL_STEP_ORDER.length}`
  const onSkip = () => {
    skipTutorial()
    requestTutorialClosePanel()
    onFinish?.("skip")
  }

  return (
    <>
      {createPortal(
        <div
          className={`tut-layer hud ${cardDetailOpen ? "tut-layer--over-detail" : ""}`}
        >
          {compact ? null : spotlight ? (
            <>
              <div
                className="tut-shade"
                style={{ left: 0, top: 0, width: "100vw", height: spotlight.y }}
              />
              <div
                className="tut-shade"
                style={{
                  left: 0,
                  top: spotlight.y + spotlight.h,
                  width: "100vw",
                  height: Math.max(0, vh - spotlight.y - spotlight.h),
                }}
              />
              <div
                className="tut-shade"
                style={{
                  left: 0,
                  top: spotlight.y,
                  width: spotlight.x,
                  height: spotlight.h,
                }}
              />
              <div
                className="tut-shade"
                style={{
                  left: spotlight.x + spotlight.w,
                  top: spotlight.y,
                  width: Math.max(0, vw - spotlight.x - spotlight.w),
                  height: spotlight.h,
                }}
              />
              <div
                className="tut-ring"
                style={{
                  left: spotlight.x,
                  top: spotlight.y,
                  width: spotlight.w,
                  height: spotlight.h,
                }}
              />
              {/* 纯展示步骤把洞也挡住，避免玩家点进卡牌详情后遮罩层压在弹窗上 */}
              {script.advanceOn === "continue" && (
                <div
                  className="tut-hole-block"
                  style={{
                    left: spotlight.x,
                    top: spotlight.y,
                    width: spotlight.w,
                    height: spotlight.h,
                  }}
                />
              )}
            </>
          ) : !cardDetailOpen ? (
            <div
              className={`tut-shade tut-shade--full ${
                !!script.target && script.advanceOn !== "continue"
                  ? "tut-shade--pass"
                  : ""
              }`}
            />
          ) : null}

          <div
            className={`tut-dialog ${dialogTop ? "tut-dialog--top" : ""} ${compact ? "tut-dialog--compact" : ""}`}
            role="dialog"
            aria-modal={compact ? undefined : true}
            aria-label="新手教程"
          >
            {!compact && (
              <div className="tut-dialog__portrait">
                <TutorialPortrait />
              </div>
            )}
            <TutorialDialogue
              key={`${activeStep}:${detailOpen ? "open" : "closed"}`}
              script={script}
              stepLabel={stepLabel}
              levelFlash={levelFlash}
              targetMissing={targetMissing}
              closeFirst={holeId === CLOSE_TARGET}
              hasTarget={holeId !== null}
              compact={compact}
              busy={busy}
              onComplete={completeStep}
              onSkip={onSkip}
            />
          </div>
        </div>,
        document.body
      )}
      {asideNode}
    </>
  )
}
