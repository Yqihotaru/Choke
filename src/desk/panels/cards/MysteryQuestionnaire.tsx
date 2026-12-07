import { useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"

import { playSfx } from "@/audio/sfx"
import { useModal } from "@/ui/useModal"
import { TRAITS } from "@choke/shared/content"
import { TRAIT_IDS, type TraitId } from "@choke/shared/traits"
import { HudIcon } from "@/desk/hud/HudIcon"
import "@/desk/hud/hud.css"
import "./mystery-questionnaire.css"

export interface HeroPrefs {
  job: "tank" | "warrior" | "mage" | "support"
  style: "attack" | "defend" | "support" | "control"
  mode: "active" | "balanced" | "passive"
  /** 第 4 题：认领的特质，会覆写全服所有你的卡牌特质 */
  trait: TraitId
}

interface Option {
  value: string
  label: string
  detail?: string
}

const QUESTIONS: { title: string; options: Option[] }[] = [
  {
    title: "你的本体卡想站在哪个位置？",
    options: [
      { value: "tank", label: "坦克" },
      { value: "warrior", label: "战士" },
      { value: "mage", label: "法师" },
      { value: "support", label: "辅助" },
    ],
  },
  {
    title: "你希望技能主要做什么？",
    options: [
      { value: "attack", label: "输出" },
      { value: "defend", label: "稳守" },
      { value: "support", label: "辅助队友" },
      { value: "control", label: "控场拆支援" },
    ],
  },
  {
    title: "你更想要哪种技能？",
    options: [
      { value: "active", label: "以主动为主" },
      { value: "balanced", label: "主动和被动均衡" },
      { value: "passive", label: "以被动为主" },
    ],
  },
  {
    title: "你最像哪种玩家？（选择后将同步覆写全服所有你的卡牌特质）",
    options: TRAIT_IDS.map((id) => ({
      value: id,
      label: TRAITS[id].name,
      detail: `${TRAITS[id].quip}｜${TRAITS[id].effect}`,
    })),
  },
]

interface Props {
  onSubmit: (prefs: HeroPrefs) => Promise<void>
  onClose: () => void
  onError?: (message: string) => void
  /** 桌面用 HUD 玻璃皮肤；Flat UI 不传 */
  hud?: boolean
}

const FIELDS = ["job", "style", "mode", "trait"] as const

export function MysteryQuestionnaire({ onSubmit, onClose, onError, hud = false }: Props) {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Partial<Record<(typeof FIELDS)[number], string>>>({})
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)
  const mounted = useRef(false)
  const modalRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useModal(modalRef, { onClose: () => { if (!pending.current) onClose() } })

  async function submit() {
    if (pending.current || !answers.job || !answers.style || !answers.mode || !answers.trait) return
    pending.current = true
    setOpening(true)
    setError(null)
    try {
      await onSubmit({ job: answers.job as HeroPrefs["job"], style: answers.style as HeroPrefs["style"], mode: answers.mode as HeroPrefs["mode"], trait: answers.trait as TraitId })
      if (mounted.current) onClose()
    } catch (reason) {
      if (!mounted.current) return
      const message = reason instanceof Error ? reason.message : "开启神秘卡包失败"
      playSfx("error")
      setError(message)
      onError?.(message)
    } finally {
      pending.current = false
      if (mounted.current) setOpening(false)
    }
  }

  const question = QUESTIONS[step]!
  const field = FIELDS[step]!
  const picked = answers[field]
  if (hud) {
    return createPortal(
      <div className="backpack-modal hud is-hud" role="dialog" aria-modal="true" aria-label="神秘卡包问卷" ref={modalRef}>
        <div className="backpack-modal__panel">
          <div className="backpack-modal__head">
            <span className="backpack-modal__step">神秘卡包 · 第 {step + 1} / {QUESTIONS.length} 问</span>
            <button type="button" className="hud-icon-btn hud-icon-btn--sm" onClick={onClose} disabled={opening} aria-label="关闭">
              <HudIcon name="close" />
            </button>
          </div>
          <div className="hud-meter" aria-hidden>
            <i style={{ width: `${((step + 1) / QUESTIONS.length) * 100}%` }} />
          </div>
          <h3>{question.title}</h3>
          <div className="backpack-modal__options">
            {question.options.map((option) => (
              <button
                type="button"
                key={option.value}
                aria-pressed={picked === option.value}
                disabled={opening}
                onClick={() => {
                  playSfx("tick")
                  setAnswers((current) => ({ ...current, [field]: option.value }))
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          {error && <p className="backpack-modal__error" role="alert">{error}</p>}
          <div className="backpack-modal__actions">
            <button type="button" className="hud-btn hud-btn--ghost" onClick={() => setStep(step - 1)} disabled={step === 0 || opening}>上一步</button>
            {step < QUESTIONS.length - 1 ? (
              <button type="button" className="hud-btn hud-btn--primary" onClick={() => setStep(step + 1)} disabled={!picked}>下一步</button>
            ) : (
              <button type="button" className="hud-btn hud-btn--primary" onClick={() => void submit()} disabled={opening || !picked}>
                {opening ? "开启中…" : "开启卡包"}
              </button>
            )}
          </div>
        </div>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div className="backpack-modal" role="dialog" aria-modal="true" aria-label="神秘卡包问卷" ref={modalRef}>
      <div className="backpack-modal__panel">
        <div className="backpack-modal__head">
          <span className="bk-label">神秘卡包 · {step + 1} / {QUESTIONS.length}</span>
          <button type="button" className="bk-btn bk-btn--ghost bk-btn--sm" onClick={onClose} disabled={opening} aria-label="关闭">×</button>
        </div>
        <div className="bk-bar" style={{ "--p": ((step + 1) / QUESTIONS.length) * 100 } as CSSProperties} aria-hidden><i /></div>
        <h3>{question.title}</h3>
        <div className="backpack-modal__options">
          {question.options.map((option) => (
            <button
              type="button"
              key={option.value}
              aria-pressed={picked === option.value}
              disabled={opening}
              onClick={() => {
                playSfx("tick")
                setAnswers((current) => ({ ...current, [field]: option.value }))
              }}
            >
              {option.label}
              {option.detail && <small className="bk-note"> {option.detail}</small>}
            </button>
          ))}
        </div>
        {error && <p className="bk-note bk-error" role="alert">{error}</p>}
        <div className="backpack-modal__actions">
          <button type="button" className="bk-btn bk-btn--ghost" onClick={() => setStep(step - 1)} disabled={step === 0 || opening}>上一步</button>
          {step < QUESTIONS.length - 1 ? (
            <button type="button" className="bk-btn bk-btn--main" onClick={() => setStep(step + 1)} disabled={!picked}>下一步</button>
          ) : (
            <button type="button" className="bk-btn bk-btn--main" onClick={() => void submit()} disabled={opening || !picked}>
              {opening ? "开启中…" : "开启卡包"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
