import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { FiMusic } from "react-icons/fi"

import { fetchMe } from "@/desk/session/api"
import { playSfx } from "@/audio/sfx"
import { useT } from "@/i18n/messages"
import { useModal } from "@/ui/useModal"
import { nextTutorialStep } from "@choke/shared/player"

import {
  requestTutorialClosePanel,
  TUTORIAL_ACTIVATE_TARGET_EVENT,
  TUTORIAL_EVENT,
  type TutorialEventDetail,
} from "./events"
import {
  localizeScript,
  TUTORIAL_CHARACTER,
  TUTORIAL_SCRIPTS,
  type TutorialScriptRaw,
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
  TutorialScript,
  TutorialStep,
} from "./types"
import {
  RichText,
  RichTypedText,
  type TypedTextHandle,
} from "./RichText"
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
  /** 玩家是否已领取过新手礼包（onboarded） */
  onboarded?: boolean
  /** 开包动画等全屏流程期间先收起引导层 */
  suspended?: boolean
  /** 进入欢迎步骤时确认新手礼包 / 卡包库存 */
  onEnsureStarter?: () => void | Promise<void>
  onFinish?: (reason: "complete" | "skip", committed?: Promise<boolean>) => void
}

function scriptOf(step: TutorialStep): TutorialScriptRaw | null {
  if (step === "idle" || step === "done") return null
  return TUTORIAL_SCRIPTS[step]
}

const PREP_GUIDE_RAW: TutorialScriptRaw = {
  advanceOn: "continue",
  noShade: true,
  target: {
    flat: [
      "prep-facts",
      "prep-points",
      "prep-stats",
      "prep-lineup",
      "prep-pool",
      "prep-auto",
      "prep-start",
    ],
  },
  lines: [
    { mood: "happy", textKey: "tutorial.prep.1" },
    { mood: "idle", target: "prep-facts", textKey: "tutorial.prep.2" },
    { mood: "idle", target: "prep-points", textKey: "tutorial.prep.3" },
    { mood: "idle", target: "prep-points", textKey: "tutorial.prep.4" },
    { mood: "smug", target: "prep-points", textKey: "tutorial.prep.5" },
    { mood: "idle", target: "prep-points", textKey: "tutorial.prep.6" },
    { mood: "serious", target: "prep-points", textKey: "tutorial.prep.7" },
    { mood: "idle", target: "prep-stats", textKey: "tutorial.prep.8" },
    { mood: "idle", target: "prep-lineup", textKey: "tutorial.prep.9" },
    { mood: "smug", target: "prep-lineup", textKey: "tutorial.prep.10" },
    { mood: "serious", target: "prep-lineup", textKey: "tutorial.prep.11" },
    { mood: "idle", target: "prep-pool", textKey: "tutorial.prep.12" },
    { mood: "happy", target: "prep-auto", textKey: "tutorial.prep.13" },
    { mood: "idle", target: "prep-stats", textKey: "tutorial.prep.14" },
    { mood: "happy", target: "prep-start", textKey: "tutorial.prep.15" },
  ],
}

const PREP_DONE_RAW: TutorialScriptRaw = {
  advanceOn: "external",
  noShade: true,
  target: { flat: ["prep-start"] },
  lines: [{ mood: "happy", textKey: "tutorial.prep.done" }],
}

const RESUME_WAIT_RAW: TutorialScriptRaw = {
  advanceOn: "external",
  noShade: true,
  target: { flat: ["expedition-resume"] },
  lines: [{ mood: "happy", textKey: "tutorial.prologue.resume" }],
}

const RUN_GUIDE_RAW: TutorialScriptRaw = {
  advanceOn: "continue",
  noShade: true,
  target: {
    flat: [
      "run-map",
      "run-threat",
      "run-hp",
      "run-squad",
      "run-chat",
      "run-loot",
      "run-goals",
      "run-menu",
    ],
  },
  lines: [
    { mood: "happy", target: "run-map", textKey: "tutorial.run.1" },
    { mood: "idle", target: "run-threat", textKey: "tutorial.run.2" },
    { mood: "idle", target: "run-map", textKey: "tutorial.run.3" },
    { mood: "idle", target: "run-squad", textKey: "tutorial.run.4" },
    { mood: "smug", target: "run-squad", textKey: "tutorial.run.5" },
    { mood: "idle", target: ["run-loot", "run-goals", "run-chat"], textKey: "tutorial.run.6" },
    { mood: "serious", target: "run-menu", textKey: "tutorial.run.7" },
    { mood: "happy", target: "run-map", textKey: "tutorial.run.8" },
  ],
}

const FIGHT_GUIDE_RAW: TutorialScriptRaw = {
  advanceOn: "continue",
  noShade: true,
  target: {
    flat: [
      "battle-ap",
      "battle-party",
      "battle-weakness",
      "battle-intents",
      "battle-defend",
      "battle-swap",
      "battle-end-turn",
    ],
  },
  lines: [
    { mood: "happy", target: "battle-ap", textKey: "tutorial.fight.1" },
    { mood: "idle", target: "battle-party", textKey: "tutorial.fight.2" },
    { mood: "idle", target: "battle-weakness", textKey: "tutorial.fight.3" },
    { mood: "serious", target: "battle-intents", textKey: "tutorial.fight.4" },
    { mood: "idle", target: "battle-defend", textKey: "tutorial.fight.5" },
    { mood: "smug", target: "battle-swap", textKey: "tutorial.fight.6" },
    { mood: "idle", target: "battle-end-turn", textKey: "tutorial.fight.7" },
    { mood: "happy", target: "battle-end-turn", textKey: "tutorial.fight.8" },
  ],
}

const SETTLE_GUIDE_RAW: TutorialScriptRaw = {
  advanceOn: "continue",
  noShade: true,
  target: {
    flat: ["settle-score", "settle-rewards", "settle-done"],
  },
  lines: [
    { mood: "happy", target: "settle-score", textKey: "tutorial.settle.1" },
    { mood: "idle", target: "settle-rewards", textKey: "tutorial.settle.2" },
    { mood: "happy", target: "settle-done", textKey: "tutorial.settle.3" },
  ],
}

const SETTLE_DONE_RAW: TutorialScriptRaw = {
  advanceOn: "external",
  noShade: true,
  target: { flat: ["settle-done"] },
  lines: [{ mood: "happy", textKey: "tutorial.settle.done" }],
}

type SubGuideKey = "prep" | "run" | "fight" | "settle"

function readSubGuideDone(key: SubGuideKey, userId: string): boolean {
  try {
    return window.localStorage.getItem(`choke:tut:${key}:${userId}`) === "1"
  } catch {
    return false
  }
}

function writeSubGuideDone(key: SubGuideKey, userId: string) {
  try {
    window.localStorage.setItem(`choke:tut:${key}:${userId}`, "1")
  } catch {
    /* ignore */
  }
}

/** 面板的关闭按钮：目标在别的面板 / 桌面上时先指它，点了只关面板、不推进步骤 */
const CLOSE_TARGET = "hud-close"

/** 入口/导航类目标：即使当前步骤是 continue 展示型，也绝不能用 tut-hole-block 挡住点击 */
const ENTRY_TARGETS = new Set([
  "invite-letter",
  "album-entry",
  "album-first-card",
  "hud-close",
  "battle-entry",
  "expedition-entry",
  "desk-pack",
  "button-entry",
  "desk-flat-entry",
  "flat-expedition-entry",
  "flat-to-desk",
])

/* ------------------------------------------------------------------
   对话框：以教程步骤为 key 挂载，切换步骤时行号 / 跳过确认自动重置。
   ------------------------------------------------------------------ */
interface DialogueProps {
  script: TutorialScript
  finalStep: boolean
  levelFlash: number | null
  targetMissing: boolean
  /** 现在指着面板的关闭按钮：提示先关面板 */
  closeFirst: boolean
  /** 现在指着扁平顶栏的拟物桌面按钮：提示切回拟物桌面继续 */
  toDeskFirst: boolean
  /** 有高亮目标 */
  hasTarget: boolean
  /** 等外部流程（序章）：顶部一条小玻璃条，可以收成胶囊 */
  compact: boolean
  /** 有面板或卡牌详情开着：玻璃条默认收成胶囊，不压面板内容 */
  busy: boolean
  /** 详情页展开时允许玩家手动收起底部教程条，避免遮挡操作 */
  collapsible?: boolean
  /** 恢复到之前未看完的行号（例如暂时关闭详情又点回来时） */
  initialLineIndex?: number
  onLineChange?: (index: number) => void
  onRepeat?: () => void
  onComplete: () => void
  onSkip: () => void
}

function TutorialDialogue({
  script,
  finalStep,
  levelFlash,
  targetMissing,
  closeFirst,
  toDeskFirst,
  hasTarget,
  compact,
  busy,
  collapsible = false,
  initialLineIndex = 0,
  onLineChange,
  onRepeat,
  onComplete,
  onSkip,
}: DialogueProps) {
  const t = useT()
  const speaker = t(TUTORIAL_CHARACTER.nameKey)
  const [lineIndex, setLineIndex] = useState(() =>
    Math.min(initialLineIndex, Math.max(0, script.lines.length - 1))
  )
  useEffect(() => {
    onLineChange?.(lineIndex)
  }, [lineIndex, onLineChange])
  const [confirmingSkip, setConfirmingSkip] = useState(false)
  /** null = 没手动收放过，跟着 busy 走 */
  const [collapsed, setCollapsed] = useState<boolean | null>(null)
  const typedRef = useRef<TypedTextHandle>(null)
  const currentLine = script.lines[Math.min(lineIndex, Math.max(0, script.lines.length - 1))]
  const lineText = toDeskFirst
    ? t("tutorial.ui.goToDeskBody")
    : currentLine.text
  const isRepeatPrompt = !toDeskFirst && Boolean(currentLine.repeatPrompt)
  const waitingForTarget = script.advanceOn !== "continue" && targetMissing
  const lastLine = lineIndex >= script.lines.length - 1

  const advanceLine = useCallback(() => {
    if (toDeskFirst) return
    if (typedRef.current?.isTyping()) {
      typedRef.current.reveal()
      return
    }
    if (isRepeatPrompt) return
    if (lineIndex < script.lines.length - 1) {
      playSfx("tab")
      setLineIndex((index) => index + 1)
      return
    }
    if (script.advanceOn === "continue") {
      playSfx("tab")
      onComplete()
    }
  }, [script, lineIndex, isRepeatPrompt, onComplete, toDeskFirst])

  const confirmSkip = () => {
    playSfx("close")
    setConfirmingSkip(false)
    onSkip()
  }

  if ((compact && (collapsed ?? busy)) || (!compact && collapsible && collapsed)) {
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
        {speaker} · {compact ? t("tutorial.ui.pillWaiting") : t("tutorial.ui.pillExpand")}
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
      aria-label={t("tutorial.ui.dialogLabel")}
    >
      <header className="tut-dialog__head">
        <span className="tut-dialog__speaker">
          <FiMusic className="tut-speaker-badge" aria-hidden />
          {speaker}
        </span>
        {(compact || collapsible) && (
          <button
            type="button"
            className="tut-dialog__ghost"
            onClick={(event) => {
              event.stopPropagation()
              playSfx("tab")
              setCollapsed(true)
            }}
          >
            {t("tutorial.ui.collapse")}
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
          {t("tutorial.ui.skip")}
        </button>
      </header>

      <RichTypedText
        key={`${lineIndex}:${lineText}`}
        ref={typedRef}
        text={lineText}
      />

      <footer className="tut-dialog__foot">
        {levelFlash && (
          <span className="tut-levelup">LEVEL UP · Lv.{levelFlash}</span>
        )}
        {toDeskFirst ? (
          <span className="tut-dialog__hint">{t("tutorial.ui.goToDeskFirst")}</span>
        ) : isRepeatPrompt ? (
          <>
            <button
              type="button"
              className="tut-dialog__ghost"
              onClick={(event) => {
                event.stopPropagation()
                playSfx("tab")
                setLineIndex(0)
                onRepeat?.()
              }}
            >
              {t("tutorial.ui.yes")}
            </button>
            <button
              type="button"
              className="tut-dialog__next"
              onClick={(event) => {
                event.stopPropagation()
                playSfx("tab")
                onComplete()
              }}
            >
              {t("tutorial.ui.no")}
            </button>
          </>
        ) : script.advanceOn === "continue" ? (
          <button
            type="button"
            className="tut-dialog__next"
            onClick={(event) => {
              event.stopPropagation()
              advanceLine()
            }}
          >
            {lastLine && finalStep ? t("tutorial.ui.finish") : t("tutorial.ui.next")}
          </button>
        ) : !lastLine ? (
          <>
            <span className="tut-dialog__hint">{t("tutorial.ui.pressNext")}</span>
            <button
              type="button"
              className="tut-dialog__next"
              onClick={(event) => {
                event.stopPropagation()
                advanceLine()
              }}
            >
              {t("tutorial.ui.next")}
            </button>
          </>
        ) : waitingForTarget ? (
          <>
            <span className="tut-dialog__hint is-warn">{t("tutorial.ui.targetMissing")}</span>
            <button
              type="button"
              className="tut-dialog__next"
              onClick={(event) => {
                event.stopPropagation()
                playSfx("tab")
                requestTutorialClosePanel()
              }}
            >
              {t("tutorial.ui.backToStep")}
            </button>
          </>
        ) : (
          <span className="tut-dialog__hint">
            {closeFirst
              ? t("tutorial.ui.closePanelFirst")
              : script.advanceOn === "click" || hasTarget
                ? t("tutorial.ui.clickGlow")
                : t("tutorial.ui.followHint")}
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
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  useModal(ref, { onClose: onCancel })
  return (
    <div
      ref={ref}
      className="tut-skip"
      role="alertdialog"
      aria-label={t("tutorial.skip.label")}
      onClick={(event) => event.stopPropagation()}
    >
      <b>{t("tutorial.skip.title")}</b>
      <p>{t("tutorial.skip.body")}</p>
      <div className="tut-skip__actions">
        <button type="button" className="tut-skip__yes" onClick={onConfirm}>
          {t("tutorial.skip.yes")}
        </button>
        <button type="button" className="tut-skip__no" onClick={onCancel}>
          {t("tutorial.skip.no")}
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
  const t = useT()
  const [index, setIndex] = useState(0)
  const text = lines[Math.min(index, lines.length - 1)].text

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (index < lines.length - 1) setIndex((value) => value + 1)
      else onDone()
    }, ASIDE_LINE_MS)
    return () => window.clearTimeout(timer)
  }, [index, lines.length, onDone])

  return (
    <div className="tut-aside hud hud-glass" role="status" aria-live="polite">
      <div className="tut-aside__portrait">
        <TutorialPortrait />
      </div>
      <div className="tut-aside__body">
        <span className="tut-dialog__speaker">
          <FiMusic className="tut-speaker-badge" aria-hidden />
          {t(TUTORIAL_CHARACTER.nameKey)}
        </span>
        <p className="tut-aside__text" key={text}>
          <RichText text={text} />
        </p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------
   引导层：定位目标、压暗桌面、画粉色光圈、挂对话框。
   ------------------------------------------------------------------ */
export function TutorialOverlay({
  userId,
  onboarded = false,
  suspended = false,
  onEnsureStarter,
  onFinish,
}: Props) {
  const t = useT()
  const progress = useTutorialProgress(userId)
  const synced = useProgressSynced(userId)
  const activeStep = progress.tutorialStep
  const next = nextTutorialStep(activeStep)
  const rawScript = scriptOf(activeStep)
  const [cardDetailOpen, setCardDetailOpen] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".card-detail:not(.is-closing)")
  )
  const [prepMounted, setPrepMounted] = useState(
    () => typeof document !== "undefined" && !!document.querySelector('[data-tutorial-id="prep-lineup"]')
  )
  const [runMounted, setRunMounted] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".xp-run")
  )
  const [chatModalOpen, setChatModalOpen] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".xp-chat-modal, .xp-lineup-dialog")
  )
  const [fightMounted, setFightMounted] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".xp-fight-screen .choke-stage")
  )
  const [settleMounted, setSettleMounted] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".xp-settlement")
  )
  const [resumeMounted, setResumeMounted] = useState(
    () => typeof document !== "undefined" && !!document.querySelector('[data-tutorial-id="expedition-resume"]')
  )
  const [doneForUser, setDoneForUser] = useState<Partial<Record<SubGuideKey, string>>>({})
  const isSubDone = (key: SubGuideKey) =>
    Boolean(userId) && (doneForUser[key] === userId || readSubGuideDone(key, userId!))
  const prepGuideDone = isSubDone("prep")
  const runGuideDone = isSubDone("run")
  const fightGuideDone = isSubDone("fight")
  const settleGuideDone = isSubDone("settle")
  const [inviteOpen, setInviteOpen] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".invite-modal")
  )
  const [battleResultOpen, setBattleResultOpen] = useState(
    () => typeof document !== "undefined" && !!document.querySelector(".st-in.br")
  )
  const [suspendedSkipOpen, setSuspendedSkipOpen] = useState(false)
  const [rawUsername, setRawUsername] = useState<string | null>(null)
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetchMe()
      .then((me) => {
        if (!cancelled) setRawUsername(me.username)
      })
      .catch(() => { })
    return () => {
      cancelled = true
    }
  }, [userId])
  const displayUsername =
    !rawUsername || /^游客(\s|$)/.test(rawUsername) ? t("tutorial.ui.you") : rawUsername
  const isFlatNow = typeof document !== "undefined" && document.documentElement.classList.contains("flat-ui")
  const inSettleSubGuide =
    (activeStep === "prologue" || activeStep === "graduation") && isFlatNow && settleMounted && !settleGuideDone
  const inSettleWait =
    (activeStep === "prologue" || activeStep === "graduation") && isFlatNow && settleMounted && settleGuideDone
  const inFightSubGuide = activeStep === "prologue" && isFlatNow && fightMounted && !fightGuideDone
  const inRunSubGuide =
    activeStep === "prologue" &&
    isFlatNow &&
    runMounted &&
    !fightMounted &&
    !chatModalOpen &&
    !runGuideDone
  const inPrepSubGuide = activeStep === "prologue" && isFlatNow && prepMounted && !prepGuideDone
  const inPrepWait = activeStep === "prologue" && isFlatNow && prepMounted && prepGuideDone
  const inResumeWait =
    activeStep === "prologue" &&
    isFlatNow &&
    !prepMounted &&
    !runMounted &&
    !fightMounted &&
    !settleMounted &&
    resumeMounted
  const inPrologueFlatSub =
    inSettleSubGuide ||
    inSettleWait ||
    inFightSubGuide ||
    inRunSubGuide ||
    inPrepSubGuide ||
    inPrepWait ||
    inResumeWait
  const activeRawScript = inSettleSubGuide
    ? SETTLE_GUIDE_RAW
    : inSettleWait
      ? SETTLE_DONE_RAW
      : inFightSubGuide
        ? FIGHT_GUIDE_RAW
        : inRunSubGuide
          ? RUN_GUIDE_RAW
          : inPrepSubGuide
            ? PREP_GUIDE_RAW
            : inPrepWait
              ? PREP_DONE_RAW
              : inResumeWait
                ? RESUME_WAIT_RAW
                : rawScript
  // 刷新到养成步骤时，详情默认没开，也要提示玩家先回到卡册。
  const detailOpen = !activeRawScript?.detail || cardDetailOpen
  const script = useMemo(() => {
    if (!activeRawScript) return null
    const shown =
      activeRawScript.detail && !detailOpen
        ? {
          ...activeRawScript,
          target: activeRawScript.detail.closedTarget,
          lines: activeRawScript.detail.closedLines,
        }
        : activeRawScript
    return localizeScript(shown, t, { username: displayUsername })
  }, [activeRawScript, detailOpen, t, displayUsername])
  // 开包动画 / 拆邀请函弹窗 / 战斗结算 / 远征局内已看完引导期间先收起引导层
  const layerHidden =
    suspended ||
    inviteOpen ||
    battleResultOpen ||
    (activeStep === "prologue" && (runMounted || fightMounted) && !inPrologueFlatSub)
  const visible = !!userId && !!script
  const waitingExternal = visible && !layerHidden && script.advanceOn === "external"

  const [hole, setHole] = useState<HoleRect | null>(null)
  const [holeId, setHoleId] = useState<string | null>(null)
  const [lineIndex, setLineIndex] = useState(0)
  const [savedTrainLine, setSavedTrainLine] = useState<{ step: TutorialStep; line: number }>({
    step: "idle",
    line: 0,
  })
  // 战斗结算会卸载对话框，记下战斗讲解的行号，重打时接着讲
  const [savedFightLine, setSavedFightLine] = useState(0)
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

  const handleLineChange = useCallback(
    (index: number) => {
      setLineIndex(index)
      if (inFightSubGuide) setSavedFightLine(index)
      if (activeStep === "card-train" && detailOpen) {
        setSavedTrainLine({ step: activeStep, line: index })
      }
    },
    [activeStep, detailOpen, inFightSubGuide]
  )

  const activeLine = script?.lines[Math.min(lineIndex, Math.max(0, (script?.lines.length ?? 1) - 1))]
  useEffect(() => {
    const tab = activeLine?.detailTab
    if (!tab || !cardDetailOpen) return
    window.dispatchEvent(new CustomEvent("tutorial:detail-tab", { detail: { tab } }))
  }, [activeLine?.detailTab, cardDetailOpen])

  // 等序章时看桌上有没有开着的面板 / 抽卡开包 / 卡牌详情 / 弹窗，有就把顶部胶囊退居下层并隐藏
  useEffect(() => {
    if (!waitingExternal) return
    const check = () =>
      setBusy(
        !!document.querySelector(
          ".hud-panel:not(.is-leaving), .card-detail:not(.is-closing), .op, .op-inspect-backdrop, .fl-dialog-backdrop"
        )
      )
    const first = window.setTimeout(check, 0)
    const timer = window.setInterval(check, 300)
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
    if (!script || !next) return
    advancing.current = true
    const committed = advanceTutorial(activeStep)
    if (script.closePanelOnExit || next === "done") requestTutorialClosePanel()
    if (next === "done") onFinish?.("complete", committed ?? undefined)
  }, [script, activeStep, next, onFinish])

  const handleDialogueComplete = useCallback(() => {
    const activeSub: SubGuideKey | null = inSettleSubGuide
      ? "settle"
      : inFightSubGuide
        ? "fight"
        : inRunSubGuide
          ? "run"
          : inPrepSubGuide
            ? "prep"
            : null
    if (activeSub) {
      if (userId) {
        writeSubGuideDone(activeSub, userId)
        setDoneForUser((prev) => ({ ...prev, [activeSub]: userId }))
      }
      return
    }
    completeStep()
  }, [inSettleSubGuide, inFightSubGuide, inRunSubGuide, inPrepSubGuide, userId, completeStep])

  // 如果玩家在 welcome 步时已经领过新手礼包（onboarded）且没有正在看邀请函，直接推进到发牌步骤
  useEffect(() => {
    if (activeStep !== "welcome" || !onboarded || inviteOpen || !synced) return
    completeStep()
  }, [activeStep, onboarded, inviteOpen, synced, completeStep])

  // 业务事件推进：invite-claimed / pack-dealt / pack-opened / card-detail-opened / card-upgraded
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
    const syncDetailDom = () => {
      setCardDetailOpen(!!document.querySelector(".card-detail:not(.is-closing)"))
      setInviteOpen(!!document.querySelector(".invite-modal"))
      setBattleResultOpen(!!document.querySelector(".st-in.br"))
      setPrepMounted(!!document.querySelector('[data-tutorial-id="prep-lineup"]'))
      setRunMounted(!!document.querySelector(".xp-run"))
      setChatModalOpen(!!document.querySelector(".xp-chat-modal, .xp-lineup-dialog"))
      setFightMounted(!!document.querySelector(".xp-fight-screen .choke-stage"))
      setSettleMounted(!!document.querySelector(".xp-settlement"))
      setResumeMounted(!!document.querySelector('[data-tutorial-id="expedition-resume"]'))
    }
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<TutorialEventDetail>).detail
      if (detail?.type === "card-detail-opened") setCardDetailOpen(true)
      if (detail?.type === "card-detail-closed") setCardDetailOpen(false)
      if (detail?.type === "invite-opened") setInviteOpen(true)
      if (detail?.type === "invite-closed") setInviteOpen(false)
    }
    syncDetailDom()
    const timer = window.setInterval(syncDetailDom, 350)
    window.addEventListener(TUTORIAL_EVENT, onEvent)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(TUTORIAL_EVENT, onEvent)
    }
  }, [])

  /** 支持函数 / 数组目标；跳过 disabled / 零尺寸元素 */
  const resolveTargetId = useCallback((): string | null => {
    if (!script?.target) return null
    const context: TutorialContext = {
      panelOpen: !!document.querySelector(".hud-panel"),
      level: progress.level,
      tutorialDone: progress.tutorialDone,
    }
    const isFlat = document.documentElement.classList.contains("flat-ui")
    const value =
      typeof script.target === "function"
        ? script.target(context)
        : Array.isArray(script.target) || typeof script.target === "string"
          ? script.target
          : isFlat
            ? (script.target?.flat ?? script.target?.panel ?? script.target?.desktop)
            : context.panelOpen
              ? script.target?.panel
              : script.target?.desktop
    const stepCandidates = Array.isArray(value) ? value : value ? [value] : []
    const lineValue = isFlat || context.panelOpen || document.querySelector(".card-detail") ? activeLine?.target : undefined
    const lineCandidates = Array.isArray(lineValue) ? lineValue : lineValue ? [lineValue] : []
    const candidates = [...lineCandidates, ...stepCandidates]
    // 卡牌详情这类全屏浮层盖在面板上时，只认浮层里面的目标
    const overlay = document.querySelector(".card-detail")
    for (const id of candidates) {
      if (
        id === "desk-pack" &&
        document.querySelector('[data-tutorial-id="desk-pack"].is-lifted')
      ) {
        // 正在拖拽桌上的卡包时，保持聚焦等待落位，不回跳到发牌按钮
        return null
      }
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
    if (isFlat && activeStep !== "prologue" && !inPrologueFlatSub) {
      const toDesk = document.querySelector<HTMLElement>('[data-tutorial-id="flat-to-desk"]')
      if (toDesk) return "flat-to-desk"
    }
    return null
  }, [script, activeStep, inPrologueFlatSub, activeLine?.target, progress.level, progress.tutorialDone])

  // 真正激活后才推进，避免拖动发牌机或卡册时误推进。
  useEffect(() => {
    if (!script || script.advanceOn !== "click" || layerHidden) return
    const onActivate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      if (id !== CLOSE_TARGET && id === resolveTargetId()) completeStep()
    }
    window.addEventListener(TUTORIAL_ACTIVATE_TARGET_EVENT, onActivate)
    return () => window.removeEventListener(TUTORIAL_ACTIVATE_TARGET_EVENT, onActivate)
  }, [script, layerHidden, resolveTargetId, completeStep])

  useEffect(() => {
    if (!holeId) return
    const element = document.querySelector<HTMLElement>(`[data-tutorial-id="${CSS.escape(holeId)}"]`)
    if (element?.closest(".card-detail__scroll, .xp-prep__brief")) {
      element.scrollIntoView({ block: "nearest", behavior: "smooth" })
    }
  }, [holeId])

  // 持续量目标位置：适配窗口缩放、面板展开、翻页、开包动画后的重新挂载
  useLayoutEffect(() => {
    if (!script?.target || layerHidden) {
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
    const measure = (now: number) => {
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
    const update = (now: number) => {
      frame = window.requestAnimationFrame(update)
      measure(now)
    }
    frame = window.requestAnimationFrame(update)
    // 结算切换讲解目标时先量一次，标签页暂停出帧也能拿到新目标。
    const firstMeasure = inSettleSubGuide || inSettleWait
      ? window.setTimeout(() => measure(performance.now()), 0)
      : null
    return () => {
      window.cancelAnimationFrame(frame)
      if (firstMeasure !== null) window.clearTimeout(firstMeasure)
    }
  }, [script, layerHidden, resolveTargetId, inSettleSubGuide, inSettleWait])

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

  const onSkip = () => {
    setSuspendedSkipOpen(false)
    const committed = skipTutorial()
    requestTutorialClosePanel()
    onFinish?.("skip", committed)
  }

  if (!visible || !script || layerHidden) {
    if (layerHidden && !battleResultOpen && userId && rawScript) {
      return (
        <>
          {asideNode}
          {createPortal(
            <div className="tut-layer tut-layer--suspended hud">
              <button
                type="button"
                className="tut-dialog__ghost tut-skip-float hud-glass"
                onClick={() => {
                  playSfx("open")
                  setSuspendedSkipOpen(true)
                }}
              >
                {t("tutorial.ui.skip")}
              </button>
              {suspendedSkipOpen && (
                <div className="tut-skip-float-modal">
                  <SkipConfirm
                    onConfirm={onSkip}
                    onCancel={() => setSuspendedSkipOpen(false)}
                  />
                </div>
              )}
            </div>,
            document.body
          )}
        </>
      )
    }
    return asideNode
  }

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
  // 按高亮主体位置自动决定对话框放顶部还是底部，避免遮住正在讲解的区域
  const overlap = (a1: number, a2: number, b1: number, b2: number) =>
    Math.max(0, Math.min(a2, b2) - Math.max(a1, b1))
  const topOverlap = spotlight
    ? overlap(spotlight.y, spotlight.y + spotlight.h, 64, Math.min(vh * 0.45, 290))
    : 0
  const bottomOverlap = spotlight
    ? overlap(spotlight.y, spotlight.y + spotlight.h, Math.max(vh * 0.55, vh - 260), vh - 12)
    : 0
  const dialogTop = compact || (!!spotlight && bottomOverlap > topOverlap)

  const subGuideKey = inSettleSubGuide
    ? "settle"
    : inSettleWait
      ? "settle-wait"
      : inFightSubGuide
        ? "fight"
        : inRunSubGuide
          ? "run"
          : inPrepSubGuide
            ? "prep"
            : inPrepWait
              ? "prep-wait"
              : inResumeWait
                ? "resume-wait"
                : "main"

  return (
    <>
      {createPortal(
        <div
          className={`tut-layer hud ${cardDetailOpen ? "tut-layer--over-detail" : ""} ${fightMounted ? "tut-layer--over-fight" : ""} ${compact ? "tut-layer--compact" : ""} ${compact && busy ? "is-under-overlay" : ""}`}
        >
          {!compact && !script.noShade && spotlight ? (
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
              {/* 纯展示步骤仅在非入口且非详情回退时拦截洞内点击，避免锁死桌面入口或卡片 */}
              {script.advanceOn === "continue" &&
                detailOpen &&
                (!holeId || !ENTRY_TARGETS.has(holeId)) && (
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
          ) : !compact && !script.noShade && !cardDetailOpen ? (
            <div
              className={`tut-shade tut-shade--full ${script.target ? "tut-shade--pass" : ""
                }`}
            />
          ) : null}
          {spotlight && (() => {
            const arrowCfg = activeLine?.arrow ?? script.arrow
            const arrowSide =
              arrowCfg?.side ??
              (spotlight.y >= 64
                ? "top"
                : spotlight.y + spotlight.h <= vh - 64
                  ? "bottom"
                  : spotlight.x >= 64
                    ? "left"
                    : "right")
            const arrowLen = Math.max(24, arrowCfg?.length ?? 44)
            const arrowThick = Math.max(4, arrowCfg?.thickness ?? 8)
            const headW = Math.max(22, Math.round(arrowThick * 3.1))
            const headH = Math.max(14, Math.round(arrowThick * 1.9))
            const shaftBottom = Math.max(headH + 4, arrowLen - Math.round(headH * 0.45))
            const cx = headW / 2
            return (
              <div
                className="tut-ring"
                style={{
                  left: spotlight.x,
                  top: spotlight.y,
                  width: spotlight.w,
                  height: spotlight.h,
                }}
              >
                <span
                  className="tut-ring__arrow"
                  data-side={arrowSide}
                  aria-hidden="true"
                >
                  <svg
                    viewBox={`0 0 ${headW} ${arrowLen}`}
                    width={headW}
                    height={arrowLen}
                  >
                    <line
                      x1={cx}
                      y1={arrowThick / 2 + 1}
                      x2={cx}
                      y2={shaftBottom}
                      strokeWidth={arrowThick}
                    />
                    <path
                      d={`M${cx - headW * 0.36} ${arrowLen - headH} L${cx} ${arrowLen - arrowThick * 0.45} L${cx + headW * 0.36} ${arrowLen - headH}`}
                      strokeWidth={Math.max(4, Math.round(arrowThick * 0.78))}
                    />
                  </svg>
                </span>
              </div>
            )
          })()}

          <div
            className={`tut-dialog ${dialogTop ? "tut-dialog--top" : ""} ${compact ? "tut-dialog--compact" : ""}`}
            role="dialog"
            aria-modal={compact ? undefined : true}
            aria-label={t("tutorial.ui.dialogName")}
          >
            {!compact && (
              <div className="tut-dialog__portrait">
                <TutorialPortrait />
              </div>
            )}
            <TutorialDialogue
              key={`${activeStep}:${subGuideKey}:${detailOpen ? "open" : "closed"}`}
              script={script}
              finalStep={next === "done"}
              levelFlash={levelFlash}
              targetMissing={targetMissing}
              closeFirst={holeId === CLOSE_TARGET}
              toDeskFirst={holeId === "flat-to-desk"}
              hasTarget={holeId !== null}
              compact={compact}
              busy={busy}
              collapsible={cardDetailOpen || Boolean(script.noShade)}
              initialLineIndex={
                activeStep === "card-train" && detailOpen && savedTrainLine.step === "card-train"
                  ? savedTrainLine.line
                  : inFightSubGuide
                    ? savedFightLine
                    : 0
              }
              onLineChange={handleLineChange}
              onRepeat={
                activeStep === "card-train"
                  ? () => setSavedTrainLine({ step: "card-train", line: 0 })
                  : undefined
              }
              onComplete={handleDialogueComplete}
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
