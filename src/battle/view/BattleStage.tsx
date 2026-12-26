import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import gsap from "gsap"
import { DECK_SIZE } from "@choke/shared/config"
import { FiRefreshCw, FiRepeat } from "react-icons/fi"
import {
  GiCycle,
  GiHourglass,
  GiShield,
  GiSkullCrossedBones,
  GiSleepy,
  GiStunGrenade,
  GiTargetLaser,
} from "react-icons/gi"

import { ElementGlyph } from "@/card/CardFace"
import { GameCardFace } from "@/card/GameCardFace"
import { BattleLog, LethalRiskBadge, SkillHint, StatusPill, SupportReadout, TriggerReadout } from "../BattleReadouts"
import { estimateEnemyThreat } from "../forecast"
import { Tip } from "../BattleTip"
import { battlePower } from "@/card/data"
import { pointerCommand, useSkillRows } from "../useSkillRows"
import { usePlaybackSpeed } from "../usePlaybackSpeed"
import { useAutoEndTurn } from "../useAutoEndTurn"
import { useCardSkillView } from "../useCardSkillView"
import { BattleCardSkills, triggerLabel } from "../BattleCardSkills"
import { DESK_BATTLE_EXIT, tutorialBattleHint, withSkillGlow, type BattleExit, type BattleHostHooks, type BattleOutcome, type TutorialFocus } from "../host"
import { BattleResult } from "../result/BattleResult"
import { useStageCovered } from "../result/useStageCovered"
import { impact, reducedImpactMotion, sustainHurtTint } from "../impact"
import type { CardFaceData, Element } from "@/card/types"

import {
  comboMultiplier,
  enemyDamageTier,
  hasTankAlive,
  teamHpOf,
  healEfficiency,
} from "@choke/shared/battle/engine"
import { WEAKNESS_BONUS } from "@choke/shared/battle/config"
import type { EncounterSpec, EncounterSummary } from "@choke/shared/battle/content"
import { describeStar } from "@choke/shared/battle/stars"
import { BentGauge } from "./BentGauge"
import { playHit, playLose, playPlayerHurt, playSfx, playTurn, playWin } from "../sfx"
import { TestEnemyPicker } from "./TestEnemyPicker"
import { IntentIcon, SupportKindIcon, TutorialTip, elementColor, elementLabel, updateDisplayedHp } from "../stageShared"
import { BattleSwapDrawer, type SwapBenchSlot } from "../BattleSwapDrawer"
import { BattleBackdrop } from "../BattleBackdrop"
import { BattleVfxLayer, type VfxHandle } from "../BattleVfxLayer"
import { BattleHitVfx, resolveHitKind, type BattleHitVfxHandle, type HitKind } from "./BattleHitVfx"
import { HpDrainPillar, type HpDrainPillarHandle } from "./HpDrainPillar"
import type { BattleState, EnemyIntent } from "@choke/shared/battle/types"
import stageCss from "./choke-battle.css?inline"
import fxCss from "../battle-fx.css?inline"

const AP_SLOTS = 10

interface Props {
  battle: BattleState | null
  playerName: string
  deck: CardFaceData[]
  /** 战前准备阶段可选替补列表（传入则准备阶段「更换人员」常亮可用） */
  bench?: readonly SwapBenchSlot[]
  /** 当前选中的遭遇（战前画面展示用） */
  encounter: EncounterSpec
  /** 可选的讨伐目标 */
  encounters: EncounterSummary[]
  tutorial: boolean
  /** 战斗测试：可选所有敌人，不发奖励、不记发现；只在开发模式传入 onToggleTest */
  testMode?: boolean
  onToggleTest?: () => void
  actionError: string | null
  onSelectStage: (stageId: string) => void
  onStart: () => void
  onPlay: (cardIndex: number, skillId: string) => void
  onDefend: (tier?: number) => void
  onSwap: (activeSlotIndex: number, benchUid: number) => void
  onEndTurn: () => void
  onRestart: () => void
  onSwitchUi?: () => void
  /** 战前准备界面展示的当前队伍血量（远征带入，不传则按满血 100% 显示） */
  partyHp?: { current: number; max: number }
  /** 战前准备界面展示的 AP 上限（7 或 10，缺省 7） */
  apMax?: number
  /** 进入战斗时自动播一次开战鼓点与「战斗开始」横扫（不经准备页） */
  autoIntro?: boolean
  /** 嵌在别的流程里时由宿主接管退出按钮；不传是独立战斗页 */
  host?: BattleHostHooks
  /** 分出胜负后才传 */
  outcome?: BattleOutcome
  exit?: BattleExit
}

/**
 * 弱点条。公开弱点一直显示；隐藏弱点没打中过只显示「？」，打中后显示属性；
 * 窗口弱点（破绽）只在对应回合显示。界面只显示这三类里该显示的，数据本身在接口里都查得到。
 */
function WeaknessRibbon({
  open,
  found,
  exposed,
  unknown,
}: {
  open: readonly Element[]
  found: readonly Element[]
  exposed: readonly Element[]
  unknown: number
}) {
  const chip = (el: Element, title: string, variant?: "found" | "window") => (
    <Tip key={`${variant ?? "open"}-${el}`} text={title}>
      <span
        className="choke-weak-orb"
        data-variant={variant}
        tabIndex={0}
        aria-label={title}
        style={{ "--el": elementColor(el) } as CSSProperties}
      >
        <ElementGlyph element={el} />
      </span>
    </Tip>
  )
  return (
    <div className="choke-weakness-ribbon" data-tutorial-id="battle-weakness">
      <span>弱点属性 ▶▶</span>
      <div className="choke-weakness-icons">
        {open.map((el) => chip(el, `弱点：${elementLabel(el)} (+${Math.round(WEAKNESS_BONUS * 100)}% 伤害)`))}
        {found.map((el) => chip(el, `已发现的隐藏弱点：${elementLabel(el)}`, "found"))}
        {exposed.map((el) => chip(el, `本回合露出破绽：${elementLabel(el)}（只在这一回合有效）`, "window"))}
        {Array.from({ length: unknown }, (_, i) => (
          <Tip key={`unknown-${i}`} text="还有一个隐藏弱点：用对应属性打中一次就能揭开">
            <span className="choke-weak-orb choke-weak-orb--unknown" tabIndex={0} aria-label="未知隐藏弱点">
              <em>？</em>
            </span>
          </Tip>
        ))}
      </div>
    </div>
  )
}

/** 退出按钮：独立战斗页是回桌面的链接；被宿主嵌入时换成宿主给的文字和动作 */
function ExitLink({
  host,
  exit,
  className,
  sfx,
  children,
}: {
  host?: BattleHostHooks
  exit: BattleExit
  className: string
  sfx?: string
  children: ReactNode
}) {
  if (host) {
    return (
      <button type="button" className={className} onClick={host.onExit} data-sfx={sfx}>
        {host.exitLabel}
      </button>
    )
  }
  return (
    <a className={className} href={exit.href} data-sfx={sfx}>
      {children}
    </a>
  )
}

export function BattleStage({
  battle,
  playerName,
  deck,
  bench: propBench = [],
  encounter,
  encounters,
  tutorial,
  testMode = false,
  onToggleTest,
  actionError,
  onSelectStage,
  onStart,
  onPlay,
  onDefend,
  onSwap,
  onEndTurn,
  onRestart,
  onSwitchUi,
  partyHp,
  apMax: propApMax,
  autoIntro = false,
  host,
  outcome,
  exit = DESK_BATTLE_EXIT,
}: Props) {
  const [hoveredIntent, setHoveredIntent] = useState<EnemyIntent | null>(null)
  const [previewAp, setPreviewAp] = useState(0)
  const [logOpen, setLogOpen] = useState(false)
  useEffect(() => {
    if (!logOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      setLogOpen(false)
    }
    const onDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest(".choke-log-drawer, .choke-ticker-bar")) return
      setLogOpen(false)
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", onDown, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", onDown, true)
    }
  }, [logOpen])
  const [swapOpen, setSwapOpen] = useState(false)
  const [swapOutIdx, setSwapOutIdx] = useState(0)
  const { label, hint, cycle, stepGap } = usePlaybackSpeed()
  const [turnAnimating, setTurnAnimating] = useState(false)
  const autoEnd = useAutoEndTurn({ battle, allowed: !tutorial && !turnAnimating, onEndTurn })
  const skillView = useCardSkillView(battle, swapOpen)
  /** 胜负已定后，等最后一击演完才亮结算层 */
  const [resultShown, setResultShown] = useState<"restored" | "played" | null>(
    () => battle?.phase === "won" || battle?.phase === "lost" ? "restored" : null,
  )
  const settled = resultShown !== null && !!outcome && (battle?.phase === "won" || battle?.phase === "lost")
  const { stageCovered, onCovered } = useStageCovered(settled)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const startTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (startTimerRef.current !== null) {
        window.clearTimeout(startTimerRef.current)
        startTimerRef.current = null
      }
    }
  }, [])

  // 实时打击与扣血演出状态
  const [slashKey, setSlashKey] = useState(0)
  const [laserTargets, setLaserTargets] = useState<number[]>([])
  const [guardChipSlot, setGuardChipSlot] = useState<number | null>(null)
  // 血条演出投影：由事件逐段推进；为空时回落到引擎的真实值
  const [hpView, setHpView] = useState<{ party?: number; enemy?: number }>({})
  // 引擎真实血量。事件播完后落到这里，而不是清空：清空会让下一轮一开始就先显示最终值，再被首个事件拉高
  const hpTruth = useRef<{ party?: number; enemy?: number }>({})
  const liveHp = useRef<{ party: number; enemy: number }>({ party: 0, enemy: 0 })

  const stageRef = useRef<HTMLDivElement | null>(null)
  const hurtTintRef = useRef<HTMLDivElement | null>(null)
  const bossRef = useRef<HTMLElement | null>(null)
  const comboRef = useRef<HTMLDivElement | null>(null)
  const vfxRef = useRef<VfxHandle | null>(null)
  const hitVfxRef = useRef<BattleHitVfxHandle | null>(null)
  const partyHitVfxRef = useRef<BattleHitVfxHandle | null>(null)
  const drainPillarRef = useRef<HpDrainPillarHandle | null>(null)
  const testHitIdxRef = useRef(0)
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const battleIdentity = useRef("")
  const lastSeq = useRef(battle?.actionSeq ?? 0)
  const fxTimers = useRef(new Set<number>())
  const playbackTimers = useRef(new Set<number>())
  /** 同时飘着几个伤害数字：新数字按这个数错开位置，连击时不会叠成一团 */
  const popupLive = useRef(0)

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      fxTimers.current.delete(id)
      fn()
    }, ms)
    fxTimers.current.add(id)
    return id
  }, [])

  const clearPlayback = useCallback(() => {
    playbackTimers.current.forEach((id) => window.clearTimeout(id))
    playbackTimers.current.clear()
  }, [])

  const laterPlayback = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      playbackTimers.current.delete(id)
      fn()
    }, ms)
    playbackTimers.current.add(id)
    return id
  }, [])

  useEffect(() => {
    const timers = fxTimers.current
    const playTimers = playbackTimers.current
    return () => {
      timers.forEach((id) => window.clearTimeout(id))
      timers.clear()
      playTimers.forEach((id) => window.clearTimeout(id))
      playTimers.clear()
    }
  }, [])

  const popup = useCallback(
    (
      parent: HTMLElement | null,
      text: string,
      variant: "enemy" | "card",
      subLabel?: string,
      kind?: "heal" | "miss" | "wake" | "interrupt",
      crit?: boolean,
      isWeak?: boolean,
    ) => {
      if (!parent) return
      const node = document.createElement("div")
      node.className = `choke-popup choke-popup--${variant}`
      node.textContent = text
      if (kind) node.dataset.kind = kind
      if (crit) node.dataset.crit = "true"
      if (isWeak) node.dataset.weak = "true"
      if (subLabel) {
        const em = document.createElement("em")
        em.textContent = subLabel
        node.appendChild(em)
      }
      // 打在敌人身上的数字：第 n 个还没消失的数字往旁边、往上错开，连击时每一段都看得清
      if (variant === "enemy") {
        const n = popupLive.current
        const side = n % 2 === 0 ? 1 : -1
        node.style.setProperty("--px", `${side * Math.ceil(n / 2) * 6.5}cqw`)
        node.style.setProperty("--py", `${-(n % 3) * 2.2}cqw`)
        popupLive.current = n + 1
      }
      const life = 820
      node.style.animationDuration = `${life}ms`
      parent.appendChild(node)
      later(() => {
        node.remove()
        if (variant === "enemy") popupLive.current = Math.max(0, popupLive.current - 1)
      }, life)
    },
    [later],
  )

  // 受击演出（缩圈 / 冲击环 / 光斩 / 跳字 / 顿帧震屏）整套交给 BattleVfxLayer，这里只管事件分发

  // 多段受击只保留一层底边红晕，不叠亮；卡牌仍逐段回弹。
  const hurt = useCallback(
    (target: HTMLElement | undefined, ratio: number) => {
      if (ratio <= 0) return
      const parent = stageRef.current
      sustainHurtTint(hurtTintRef.current)
      impact(target, ratio, "card")
      impact(parent?.querySelector(".choke-party-grid"), ratio, "row")
    },
    [],
  )

  /** 横扫屏幕的大字：回合切换、开战 */
  const sweepBanner = useCallback(
    (text: string, tone: "player" | "enemy" | "start") => {
      if (tone === "start" && reducedImpactMotion()) return
      const parent = stageRef.current
      if (!parent) return
      const life = tone === "start" ? 900 : 780
      const node = document.createElement("div")
      node.className = "choke-turn-banner"
      node.dataset.owner = tone
      node.style.animationDuration = `${life}ms`
      const label = document.createElement("span")
      label.textContent = text
      node.appendChild(label)
      parent.appendChild(node)
      later(() => node.remove(), life)
    },
    [later],
  )

  useEffect(() => {
    if (!battle) {
      clearPlayback()
      vfxRef.current?.clear()
      hitVfxRef.current?.clear()
      partyHitVfxRef.current?.clear()
      drainPillarRef.current?.clear()
      battleIdentity.current = ""
      lastSeq.current = 0
      hpTruth.current = {}
      laterPlayback(() => {
        setHpView({})
        setTurnAnimating(false)
      }, 0)
      return
    }
    const truth = { enemy: battle.enemy.hp, party: teamHpOf(battle).hp }
    const nextIdentity = `${battle.enemy.id}:${battle.enemy.hpMax}`
    const resetBattle =
      battleIdentity.current !== nextIdentity ||
      battle.actionSeq < lastSeq.current ||
      hpTruth.current.enemy === undefined
    if (resetBattle) {
      clearPlayback()
      battleIdentity.current = nextIdentity
      lastSeq.current = battle.actionSeq
      hpTruth.current = truth
      liveHp.current = { ...truth }
      setHpView(truth)
      setTurnAnimating(false)
      return
    }
    if (battle.actionSeq === lastSeq.current) {
      if (truth.enemy !== hpTruth.current.enemy || truth.party !== hpTruth.current.party) {
        hpTruth.current = truth
        liveHp.current = { ...truth }
        setHpView(truth)
      }
      return
    }
    clearPlayback()
    lastSeq.current = battle.actionSeq
    liveHp.current = {
      enemy: hpTruth.current.enemy ?? truth.enemy,
      party: hpTruth.current.party ?? truth.party,
    }
    hpTruth.current = truth
    const syncedBefore = { ...liveHp.current }
    const hasTurnChange = battle.events.some((event) => event.type === "turn")
    laterPlayback(() => {
      setHpView((previous) => updateDisplayedHp(previous, syncedBefore))
      setLaserTargets((previous) => previous.length === 0 ? previous : [])
      setGuardChipSlot(null)
      if (hasTurnChange) setTurnAnimating(true)
    }, 0)
    const partyMax = Math.max(1, teamHpOf(battle).max)
    const enemyMax = Math.max(1, battle.enemy.hpMax)

    battle.events.forEach((event, idx) => {
      const delay = idx * stepGap
      laterPlayback(() => {
        if (event.type === "cutin") {
          // 敌人出招是预警的低音，我方出招是一道风声
          playSfx(event.actor === "enemy" ? "warn" : "cutin")
          if (event.actor !== "enemy") vfxRef.current?.anticipate(event.element)
          if (event.cardIndex != null) {
            const node = cardRefs.current[event.cardIndex]
            if (node && !reducedImpactMotion()) {
              gsap.fromTo(
                node,
                { y: 0, scale: 1 },
                {
                  y: -16,
                  scale: 1.05,
                  duration: 0.14,
                  yoyo: true,
                  repeat: 1,
                  ease: "power2.out",
                  onComplete: () => gsap.set(node, { clearProps: "transform" }),
                },
              )
            }
          }
          return
        }

        if (event.type === "laser") {
          playSfx("laser")
          setLaserTargets(event.targetSlots)
          if (event.guardedSlot != null) {
            setGuardChipSlot(event.guardedSlot)
          }
          laterPlayback(() => {
            setLaserTargets([])
            setGuardChipSlot(null)
          }, 650)
          return
        }

        if (event.type === "damage") {
          if (event.target === "enemy") {
            if (event.enemyHpAfter != null) {
              const before = liveHp.current.enemy
              impact(stageRef.current?.querySelector(".choke-bent-svg--boss"), (before - event.enemyHpAfter) / enemyMax, "gauge")
              drainPillarRef.current?.spawn({
                side: "boss",
                pctBefore: (before / enemyMax) * 100,
                pctAfter: (event.enemyHpAfter / enemyMax) * 100,
                gaugeEl: stageRef.current?.querySelector(".choke-bent-svg--boss"),
              })
              liveHp.current.enemy = event.enemyHpAfter
              setHpView((prev) => ({ ...prev, enemy: event.enemyHpAfter }))
            }
            setSlashKey((k) => k + 1)
            const attackerCard = event.cardIndex != null ? battle.cards[event.cardIndex] : undefined
            hitVfxRef.current?.trigger({
              damage: event.amount,
              kind: resolveHitKind(attackerCard?.job, event.element),
              element: event.element,
              isWeak: Boolean(event.isWeak),
              isCrit: Boolean(event.crit),
              combo: event.combo ?? battle.combo,
            })
            const attacker = cardRefs.current[event.cardIndex ?? -1]
            if (attacker && !reducedImpactMotion()) {
              gsap.fromTo(
                attacker,
                { y: 0 },
                {
                  y: -18,
                  duration: 0.07,
                  yoyo: true,
                  repeat: 1,
                  ease: "power2.out",
                  onComplete: () => gsap.set(attacker, { clearProps: "transform" }),
                },
              )
            }
            if (comboRef.current && !reducedImpactMotion()) {
              gsap.fromTo(
                comboRef.current,
                { scale: 1.38 },
                { scale: 1, duration: 0.2, ease: "back.out(2)" },
              )
            }
            playHit(event.combo ?? battle.combo, Boolean(event.crit), event.element, Boolean(event.isWeak))
          } else {
            const ratio = event.hpAfter == null ? 0 : (liveHp.current.party - event.hpAfter) / partyMax
            if (event.hpAfter != null) {
              const before = liveHp.current.party
              liveHp.current.party = event.hpAfter
              impact(stageRef.current?.querySelector(".choke-bent-svg--party"), ratio, "gauge")
              drainPillarRef.current?.spawn({
                side: "party",
                pctBefore: (before / partyMax) * 100,
                pctAfter: (event.hpAfter / partyMax) * 100,
                gaugeEl: stageRef.current?.querySelector(".choke-bent-svg--party"),
              })
              setHpView((prev) => ({ ...prev, party: event.hpAfter }))
            }
            const targetNode = cardRefs.current[event.cardIndex ?? -1] ?? stageRef.current
            if (event.blocked) {
              popup(targetNode, "格挡", "card", event.source)
            } else if (event.amount > 0) {
              const cardCount = Math.max(1, battle.cards.length)
              const xPct = event.cardIndex != null ? ((event.cardIndex + 0.5) / cardCount) * 62 + 19 : 50
              partyHitVfxRef.current?.trigger({
                damage: event.amount,
                kind: resolveHitKind(undefined, event.element),
                element: event.element,
                isWeak: false,
                isCrit: false,
                combo: 0,
                xPct,
                yPct: 48,
              })
            }
            const heavy = ratio >= 0.1
            if (event.cardIndex != null) {
              hurt(cardRefs.current[event.cardIndex] ?? undefined, ratio)
            } else {
              cardRefs.current.forEach((node) => {
                if (node) hurt(node, ratio)
              })
            }
            // 挨打和打人不是一个声音：被挡下是柔亮护盾音，吃满是闷实低沉的压迫鼓击
            if (event.blocked) playSfx("guard", { rate: 1.15 })
            else playPlayerHurt(heavy)
          }
          return
        }

        if (event.type === "heal") {
          if (event.hpAfter != null) {
            liveHp.current.party = event.hpAfter
            setHpView((prev) => ({ ...prev, party: event.hpAfter }))
          }
          vfxRef.current?.heal(event.amount)
          playSfx("heal")
          return
        }

        if (event.type === "miss") {
          popup(
            cardRefs.current[event.cardIndex ?? -1] ?? stageRef.current,
            "未命中",
            "card",
            "Combo -50%",
            "miss",
          )
          playSfx("miss")
          return
        }

        if (event.type === "interrupt_roll") {
          popup(
            bossRef.current,
            event.success ? "打断！" : "抵抗",
            "enemy",
            `${event.intentLabel}${event.reason ? ` (${event.reason})` : ""}`,
            "interrupt",
            event.success,
          )
          playSfx(event.success ? "break" : "miss")
          return
        }

        if (event.type === "control_roll") {
          popup(
            bossRef.current,
            event.success ? (event.controlType === "sleep" ? "眠咒！" : "击晕！") : "抵抗",
            "enemy",
            event.success ? "本回合行动封印 · 受击即醒" : (event.reason ?? "未命中"),
            "interrupt",
            event.success,
          )
          playSfx(event.success ? "break" : "miss")
          return
        }

        if (event.type === "wake_up") {
          popup(bossRef.current, "打醒！", "enemy", "受击解除硬控", "wake")
          playSfx("guard")
          return
        }

        if (event.type === "weakness_found") {
          popup(bossRef.current, "发现弱点！", "enemy", `${elementLabel(event.element)}属性`, "interrupt", true)
          playSfx("break")
          return
        }

        if (event.type === "down") {
          popup(cardRefs.current[event.cardIndex] ?? stageRef.current, "DOWN!", "card", event.cardName, "miss")
          playSfx("down")
          return
        }

        if (event.type === "revive") {
          popup(cardRefs.current[event.cardIndex] ?? stageRef.current, "救醒！", "card", event.cardName, "heal")
          playSfx("heal")
          return
        }

        if (event.type === "guard") {
          vfxRef.current?.guard(`防御 -${event.reductionPct}%`)
          playSfx("guard")
          return
        }

        if (event.type === "ap") {
          playSfx("ap")
          return
        }

        if (event.type === "turn") {
          sweepBanner(event.owner === "player" ? `第 ${event.round} 回合 · 我方行动` : "敌方行动", event.owner)
          playTurn()
          return
        }

        if (event.type === "shield_break") {
          vfxRef.current?.breakShield()
          return
        }

        // 胜负：等最后一击的演出收完再亮结算；三星一颗一颗盖上去
        if (event.type === "won" || event.type === "lost") {
          const won = event.type === "won"
          laterPlayback(() => {
            if (won) playWin()
            else playLose()
            setResultShown("played")
          }, 480)
        }
      }, delay)
    })

    // 事件全部播完后回落到引擎真实值，保证长时间挂机也不会和状态脱节
    laterPlayback(() => {
      liveHp.current = { ...truth }
      hpTruth.current = truth
      setHpView((previous) => updateDisplayedHp(previous, truth))
      setTurnAnimating(false)
    }, battle.events.length * stepGap + 520)
  }, [battle, clearPlayback, hurt, laterPlayback, popup, stepGap, sweepBanner])

  // 操作被拒（AP 不够、已经行动过……）：底栏会出提示，这里补一声
  useEffect(() => {
    if (actionError) playSfx("deny")
  }, [actionError])

  const skillRows = useSkillRows(battle, onPlay)

  const introPlayedRef = useRef(false)
  useEffect(() => {
    if (!autoIntro || !battle || introPlayedRef.current) return
    const timer = window.setTimeout(() => {
      introPlayedRef.current = true
      playSfx("start")
      sweepBanner("战斗开始", "start")
    }, 30)
    return () => window.clearTimeout(timer)
  }, [autoIntro, battle, sweepBanner])

  /** 开战 / 重开：鼓点 + 横扫的 BATTLE START；run 是页面给的 onStart 或 onRestart */
  const begin = (run: () => void, quiet?: boolean) => {
    clearPlayback()
    if (!quiet) playSfx("start")
    setStarting(false)
    setTurnAnimating(false)
    setResultShown(null)
    setSwapOpen(false)
    run()
    // 等战斗画面挂上去再扫字
    if (!reducedImpactMotion()) laterPlayback(() => sweepBanner("战斗开始", "start"), 30)
  }
  const startBattle = () => {
    if (starting || startTimerRef.current !== null) return
    if (reducedImpactMotion()) {
      begin(onStart)
      return
    }
    setStarting(true)
    setPickerOpen(false)
    setSwapOpen(false)
    playSfx("start")
    startTimerRef.current = window.setTimeout(() => {
      startTimerRef.current = null
      begin(onStart, true)
    }, 580)
  }

  // ==================== 统一舞台树（prepare -> starting -> battle 共享外框与底图，切阶段不重载照片） ====================
  const foe = encounter.enemy
  const enemyName = foe.name
  const enemyHp = foe.stats.hp
  const weaknesses = foe.weaknesses
  const totalBp = deck.reduce((sum, card) => sum + battlePower(card), 0)
  const prepPartyPct =
    partyHp && partyHp.max > 0 ? Math.max(0, Math.min(100, (partyHp.current / partyHp.max) * 100)) : 100
  const prepApMax = propApMax ?? 7

  const team = battle ? teamHpOf(battle) : null
  const healEff = battle ? healEfficiency(battle) : 1
  // 演出投影：血条与数字跟随「已播放到的事件」推进，而不是直接读引擎的终值
  const shownEnemyHp = battle ? (hpView.enemy ?? battle.enemy.hp) : enemyHp
  const shownPartyHp = battle ? (hpView.party ?? team!.hp) : (partyHp ? partyHp.current : totalBp)
  const hasMarathon = battle ? battle.cards.some((c) => !c.down && c.trait === "marathon_runner") : false
  const enemyThreat = battle ? estimateEnemyThreat(battle, shownPartyHp) : null
  const bossPct = battle
    ? Math.max(0, Math.min(100, (shownEnemyHp / Math.max(1, battle.enemy.hpMax)) * 100))
    : 100
  const partyPct = battle
    ? Math.max(0, Math.min(100, (shownPartyHp / Math.max(1, team!.max)) * 100))
    : prepPartyPct
  const tankPresent = battle ? hasTankAlive(battle.cards) : false
  const maxDefenseTier = tankPresent ? 4 : 2
  const canRaiseDefense =
    Boolean(battle) &&
    battle!.phase === "player" &&
    battle!.defenseTier < maxDefenseTier &&
    battle!.ap >= 1
  const playerTurn = battle?.phase === "player"
  const apMax = battle ? battle.apMax : prepApMax
  const comboPct = battle ? Math.round((comboMultiplier(battle.combo) - 1) * 100) : 0
  // 教学短句和战况播报分开：短句单独一条，战斗日志照常显示；演出播放中不提示、不描边
  const tutorialHint = battle && tutorial && !turnAnimating ? tutorialBattleHint(battle) : null
  const glow = (focus: TutorialFocus) => (tutorialHint?.focus.includes(focus) ? "true" : undefined)
  const ticker = !battle
    ? tutorial
      ? "教学战：熟悉连击 Combo、AP 继承与右侧【防御】侧面支援；弱点条上的“？”是隐藏弱点。"
      : testMode
        ? "战斗测试：不发奖励、不记弱点发现。"
        : "确认讨伐目标与编队后，点击中央【战斗开始】。"
    : actionError
      ? `⚠️ ${actionError}`
      : (battle.log[0] ?? "战斗开始")

  const skillHint = !battle || swapOpen || (skillRows.hint?.inline && skillView.openUid === null) ? null : skillRows.hint
  const shownApCost = battle ? (skillHint?.ap ?? previewAp) : 0
  const bossFillWidth = (444 * bossPct) / 100
  const partyFillWidth = (444 * partyPct) / 100
  const partyFillX = 4 + (444 - partyFillWidth)
  const stagePhase = !battle
    ? starting
      ? "starting"
      : "prepare"
    : battle.phase === "player"
      ? "battle"
      : battle.phase

  return (
    <div className="choke-viewport">
      <style>{stageCss}</style>
      <style>{fxCss}</style>
      <div
        className="choke-stage"
        data-phase={stagePhase}
        data-danger={battle && partyPct > 0 && partyPct <= 25 ? "true" : undefined}
        data-production="true"
        inert={settled}
        style={stageCovered ? { display: "none" } : undefined}
        ref={stageRef}
      >
        <div className="choke-hurt-vignette" ref={hurtTintRef} aria-hidden />
        {battle && host?.syncNote && (
          <div className="choke-sync-note" role="alert">
            {host.syncNote}
          </div>
        )}
        {/* ================= 1. 上半区：BOSS 舞台（共享底图，prepare -> starting -> battle 无缝过渡） ================= */}
        <section className="choke-boss-zone" ref={bossRef}>
          <BattleBackdrop
            background={encounter.background}
            tier={encounter.enemy.tier}
            ambush={battle ? encounter.ambush?.label : undefined}
            fleeTurns={battle && battle.fleeTriggered && !battle.enemyFled ? (battle.fleeTurnsLeft ?? 0) : null}
            vulnerable={battle ? battle.enemy.statuses.some((s) => s.id === "vulnerable") : false}
            dead={battle ? battle.enemy.hp <= 0 : false}
          />
          <div
            className="choke-boss-backdrop"
            key={slashKey}
            data-slashed={battle && slashKey > 0 ? "true" : undefined}
            data-dead={battle && battle.enemy.hp <= 0 ? "true" : undefined}
            aria-hidden
          />
          {!battle ? (
            <>
            {/* 左侧构图：大号衬线 VS 在后，深红敌名斜带跨过 VS 右下延伸至上沿 */}
            <div className="choke-vs-giant" aria-hidden>
              VS
            </div>
            <div className="choke-prep-ribbon" key={encounter.id}>
              <span className="choke-prep-ribbon__name">{enemyName}</span>
              <small className="choke-prep-ribbon__sub">
                {tutorial ? "教学战" : foe.title}
              </small>
            </div>

            {/* 右侧构图：两条平行斜向 WARNING 警戒带（对向无缝滚动）夹着中空描边「准备战斗」 */}
            <div className="choke-prep-warn" aria-hidden>
              <div className="choke-prep-warn__tape choke-prep-warn__tape--top">
                <div className="choke-prep-warn__track">
                  <span>WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp;</span>
                  <span aria-hidden="true">WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp;</span>
                </div>
              </div>
              <b className="choke-prep-warn__stamp">
                {tutorial ? "教学战斗" : testMode ? "战斗测试" : "准备战斗"}
              </b>
              <div className="choke-prep-warn__tape choke-prep-warn__tape--bot">
                <div className="choke-prep-warn__track">
                  <span>WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp;</span>
                  <span aria-hidden="true">WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp; WARNING &nbsp;</span>
                </div>
              </div>
            </div>

            <div className="choke-top-tools">
              {onSwitchUi && (
                <Tip text="切换到新版五段式战斗界面">
                  <button type="button" className="choke-tool-btn" onClick={onSwitchUi}>
                    <FiRepeat aria-hidden />
                    <span>新版界面</span>
                  </button>
                </Tip>
              )}
            </div>

            {!tutorial && (encounters.length > 1 || Boolean(onToggleTest)) && (
              <div
                className="choke-stage-selector"
                data-open={pickerOpen || testMode ? "true" : undefined}
                data-test={testMode ? "true" : undefined}
              >
                <div className="choke-stage-selector__bar">
                  <button
                    type="button"
                    className="choke-stage-selector__trigger"
                    aria-expanded={pickerOpen || testMode}
                    onClick={() => {
                      playSfx(pickerOpen ? "close" : "open")
                      setPickerOpen((open) => !open)
                    }}
                  >
                    <GiTargetLaser />
                    <span>讨伐目标</span>
                    <b>{enemyName}</b>
                    <small>
                      {foe.tier === "boss" ? "BOSS" : foe.tier === "elite" ? "高T精英" : "常规"} · HP{" "}
                      {enemyHp.toLocaleString("en-US")}
                    </small>
                    <em>{pickerOpen || testMode ? "收起 ▾" : `切换 (${encounters.length}) ▴`}</em>
                  </button>
                  {onToggleTest && (
                    <Tip text="开发模式：可选所有敌人，不发奖励、不记弱点发现">
                      <button
                        type="button"
                        className="choke-test-toggle"
                        data-active={testMode ? "true" : undefined}
                        onClick={() => {
                          playSfx("toggle")
                          if (!testMode) setPickerOpen(true)
                          onToggleTest()
                        }}
                      >
                        战斗测试
                      </button>
                    </Tip>
                  )}
                </div>

                {(pickerOpen || testMode) && (
                  <div className="choke-stage-selector__body">
                    {testMode ? (
                      <TestEnemyPicker
                        encounters={encounters}
                        activeId={encounter.id}
                        onSelect={(id) => {
                          onSelectStage(id)
                        }}
                      />
                    ) : (
                      <div className="choke-stage-selector__btns">
                        {encounters.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            className="choke-stage-pill"
                            data-active={st.id === encounter.id ? "true" : undefined}
                            onClick={() => {
                              playSfx("select")
                              onSelectStage(st.id)
                              setPickerOpen(false)
                            }}
                          >
                            <b>{st.name}</b>
                            <small>
                              {st.tier === "boss" ? "BOSS" : st.tier === "elite" ? "高T精英" : "常规"} · HP{" "}
                              {st.hp.toLocaleString("en-US")}
                            </small>
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="choke-stage-selector__desc" key={encounter.id}>
                      {encounter.summary}
                    </p>
                  </div>
                )}
              </div>
            )}
            <div className="choke-outcome-box">
              <div className="choke-outcome-head">战斗评价与路线条件</div>
              {encounter.stars.map((cond, i) => {
                const { title, target } = describeStar(cond)
                return (
                  <div className="choke-outcome-row" key={cond.type}>
                    <span>
                      ★{i + 1} {title}
                    </span>
                    <b>{target}</b>
                  </div>
                )
              })}
            </div>
            </>
          ) : (
            <>
              <BattleVfxLayer ref={vfxRef} />
              <BattleHitVfx ref={hitVfxRef} shakeTargetRef={stageRef} />
              <HpDrainPillar ref={drainPillarRef} />

              {battle.enemy.hardControl && (
                <div className="choke-boss-cc-banner">
                  {battle.enemy.hardControl === "sleep" ? <GiSleepy /> : <GiStunGrenade />}
                  <div>
                    <b>{battle.enemy.hardControl === "sleep" ? "眠咒催眠中" : "粉碎击晕中"}</b>
                    <small>敌方行动全部作废 · 任何攻击命中将立刻将其【打醒】！</small>
                  </div>
                </div>
              )}

              {/* 右上角快捷工具 */}
              <div className="choke-top-tools">
                {import.meta.env.DEV && (
                  <button
                    type="button"
                    className="choke-tool-btn bhv-test-btn"
                    onClick={() => {
                      const kinds: HitKind[] = ["melee", "ranged", "magic"]
                      const elements = ["物", "火", "冰", "雷", "光", "暗"] as const
                      const idx = testHitIdxRef.current++
                      const kind = kinds[idx % kinds.length]!
                      const el = elements[Math.floor(Math.random() * elements.length)]!
                      const isWeak = idx % 2 === 1
                      const isCrit = idx % 3 === 0
                      const curHp = hpView.enemy ?? battle.enemy.hp
                      const baseHp = curHp <= 0 ? battle.enemy.hpMax : curHp
                      const chunkPct = idx % 2 === 0 ? 0.08 : 0.26
                      const dmg = Math.max(1200, Math.round(battle.enemy.hpMax * chunkPct))
                      const nextHp = Math.max(0, baseHp - dmg)
                      const pctBefore = (baseHp / Math.max(1, battle.enemy.hpMax)) * 100
                      const pctAfter = (nextHp / Math.max(1, battle.enemy.hpMax)) * 100

                      setHpView((prev) => ({ ...prev, enemy: nextHp }))
                      drainPillarRef.current?.spawn({
                        side: "boss",
                        pctBefore,
                        pctAfter,
                        gaugeEl: stageRef.current?.querySelector(".choke-bent-svg--boss"),
                      })
                      hitVfxRef.current?.trigger({
                        damage: Math.round(12000 + Math.random() * 86000),
                        kind,
                        element: el,
                        isWeak,
                        isCrit,
                        combo: (idx % 12) + 1,
                        xPct: 50 + (Math.random() - 0.5) * 10,
                        yPct: 44 + (Math.random() - 0.5) * 8,
                      })
                    }}
                  >
                    测试特效
                  </button>
                )}
                {onSwitchUi && (
                  <Tip text="切换到新版五段式战斗界面">
                    <button type="button" className="choke-tool-btn" onClick={onSwitchUi}>
                      <FiRepeat aria-hidden />
                      <span>新版界面</span>
                    </button>
                  </Tip>
                )}
                {host?.canRestart !== false && (
                  <Tip text="重新开始本场战斗">
                    <button type="button" className="choke-tool-btn" onClick={() => begin(onRestart)}>
                      <FiRefreshCw aria-hidden />
                      <span>重开</span>
                    </button>
                  </Tip>
                )}
              </div>

              <div className="choke-classic-readouts">
                <div className="choke-battle-supports choke-battle-supports--enemy">
                  {battle.enemySupports.map((unit) => (
                    <SupportReadout
                      key={unit.id}
                      side="enemy"
                      unit={unit}
                      description={encounter.supports.find((s) => s.id === unit.id)?.roleText}
                      icon={<SupportKindIcon unit={unit} />}
                    />
                  ))}
                </div>
              </div>
              <div className="choke-battle-supports choke-battle-supports--party">
                {battle.playerSupports.map((unit) => (
                  <SupportReadout key={unit.id} side="party" unit={unit} icon={<SupportKindIcon unit={unit} />} />
                ))}
              </div>
            </>
          )}
        </section>

        {/* ================= 2. 中轴区：阶梯折线双血条 + 弱点/意图台阶 + COMBO 台阶 + 底部内嵌 AP ================= */}
        <section className="choke-hud-band">
          <div className="choke-hud-upper">
            <div className="choke-side-info choke-side-info--boss">
              <div className="choke-side-name">{battle ? battle.enemy.name : enemyName}</div>
              <div className="choke-hp-num">
                <i>Hp</i>
                <b>{shownEnemyHp.toLocaleString("en-US")}</b>
              </div>
            </div>

            <div className="choke-shelf-left">
              {battle && battle.enemy.statuses.length > 0 && (
                <div className="choke-mini-statuses">
                  {battle.enemy.statuses.map((status) => (
                    <StatusPill
                      key={`${status.id}-${status.stacks ?? 1}`}
                      status={status}
                      bad={status.isDebuff !== false}
                      dotTarget={{ hp: shownEnemyHp, hpMax: battle.enemy.hpMax, side: "enemy" }}
                    />
                  ))}
                </div>
              )}
              {battle && (
                <div className="choke-intents" data-tutorial-id="battle-intents">
                  <LethalRiskBadge threat={enemyThreat!} />
                  {battle.enemy.intents.map((intent, idx) => {
                    const tierLabel = enemyDamageTier(intent)
                    const threat = tierLabel === "高" || tierLabel === "特大" ? "high" : tierLabel === "中" ? "mid" : "low"
                    const stacked = intent.hits > 1 || Boolean(intent.isChargedUltimate)
                    const disabledByCC = Boolean(battle.enemy.hardControl)
                    const showBang = threat === "high" || Boolean(intent.hardToInterrupt)
                    return (
                      <div
                        key={intent.id}
                        className="choke-intent-box"
                        data-threat={threat}
                        data-stacked={stacked ? "true" : undefined}
                        data-interrupted={intent.interrupted ? "true" : undefined}
                        data-hard-to-interrupt={intent.hardToInterrupt ? "true" : undefined}
                        data-cc={disabledByCC ? "true" : undefined}
                        data-down={intent.causesDown ? "true" : undefined}
                        style={{ "--el": elementColor(intent.element) } as CSSProperties}
                        onMouseEnter={() => setHoveredIntent(intent)}
                        onMouseLeave={() => setHoveredIntent(null)}
                      >
                        <span className="choke-intent-box__icon">
                          <IntentIcon kind={intent.kind} />
                        </span>
                        <i className="choke-intent-box__order">{idx + 1}</i>
                        {threat === "mid" && <em className="choke-intent-box__tier">{tierLabel}</em>}
                        {showBang && (
                          <span
                            className="choke-intent-box__bang"
                            data-hard={intent.hardToInterrupt ? "true" : undefined}
                            aria-label={intent.hardToInterrupt ? "高危 · 难以打断" : "高威胁攻击"}
                          >
                            <b>!</b>
                          </span>
                        )}
                        {intent.interrupted && <span className="choke-intent-box__break">✕</span>}
                      </div>
                    )
                  })}

                  {hoveredIntent && (
                    <div className="choke-tooltip choke-tooltip--intent">
                      <div className="choke-tooltip-title">
                        {hoveredIntent.label}
                        {hoveredIntent.interrupted && "（已打断取消）"}
                      </div>
                      <div className="choke-tooltip-sub">
                        {elementLabel(hoveredIntent.element)}属性 · 伤害档位：{enemyDamageTier(hoveredIntent)}
                        {hoveredIntent.causesDown ? " · ⚠️ 附带 DOWN" : ""}
                        {hoveredIntent.hardToInterrupt ? " · 🔒 难以打断（打断、硬控成功率 ×0.4）" : " · 可被刺客打断"}
                      </div>
                      <div className="choke-tooltip-desc">{hoveredIntent.desc}</div>
                    </div>
                  )}
                </div>
              )}

              <WeaknessRibbon
                open={battle ? battle.enemy.weaknesses : weaknesses}
                found={battle ? battle.hiddenFound : []}
                exposed={battle ? battle.enemy.exposed : []}
                unknown={
                  battle
                    ? battle.enemy.hiddenWeaknesses.length - battle.hiddenFound.length
                    : foe.hiddenWeaknesses.length
                }
              />
            </div>

            <div className="choke-shelf-right">
              {battle && battle.combo > 0 && (
                <div className="choke-combo-counter" ref={comboRef}>
                  <b>{battle.combo}</b>
                  <div className="choke-combo-meta">
                    <span>COMBO!</span>
                    {comboPct > 0 && <em>+{comboPct}%</em>}
                  </div>
                </div>
              )}
              {battle && battle.teamStatuses.length > 0 && (
                <div className="choke-mini-statuses choke-mini-statuses--party">
                  {battle.teamStatuses.map((status) => (
                    <StatusPill
                      key={`${status.id}-${status.stacks ?? 1}`}
                      status={status}
                      bad={Boolean(status.isDebuff)}
                      dotTarget={{ hp: shownPartyHp, hpMax: team!.max, side: "party", marathon: hasMarathon }}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="choke-side-info choke-side-info--party">
              <div className="choke-side-name">{playerName}</div>
              <div className="choke-hp-num">
                <i>{battle ? "Hp" : partyHp ? "Hp" : "BP"}</i>
                <b>{shownPartyHp.toLocaleString("en-US")}</b>
              </div>
              {battle && (
                <Tip
                  text="本场回血越多，之后每次治疗越弱（回过软上限那么多血时减半）"
                  className="battle-tip--block"
                >
                  <div className="choke-heal-left" data-empty={healEff < 0.5 ? "true" : undefined} tabIndex={0}>
                    <i>治疗效率</i>
                    <b>{battle.healSoftCap === null ? "100%" : `${Math.round(healEff * 100)}%`}</b>
                  </div>
                </Tip>
              )}
            </div>
          </div>

          <div className="choke-bent-gauges">
            <BentGauge side="boss" pct={bossPct} fillX={4} fillWidth={bossFillWidth} />
            {battle && (battle.enemy.shieldMax ?? 0) > 0 && (
              <div
                className="choke-shield-bar--classic"
                role="img"
                aria-label={`弱点护盾 ${battle.enemy.shield ?? 0} / ${battle.enemy.shieldMax}`}
              >
                {Array.from({ length: battle.enemy.shieldMax ?? 0 }, (_, i) => (
                  <span
                    key={i}
                    className="choke-shield-seg"
                    data-active={i < (battle.enemy.shield ?? 0) ? "true" : undefined}
                  />
                ))}
              </div>
            )}

            {!battle ? (
              <button type="button" className="choke-center-orb" onClick={startBattle} disabled={starting}>
                <span className="choke-orb-start">战斗开始</span>
              </button>
            ) : (
              <button type="button" className="choke-center-orb" disabled>
                <i className="choke-orb-round">Round</i>
                <b className="choke-orb-num" key={battle.turn}>
                  {battle.turn}
                </b>
                <span className="choke-orb-vs">VS</span>
              </button>
            )}

            <BentGauge side="party" pct={partyPct} fillX={partyFillX} fillWidth={partyFillWidth} />

            <div className="choke-ap-pocket" data-tutorial-id={battle ? "battle-ap" : undefined}>
              <span className="choke-ap-label">Ap</span>
              <div className="choke-ap-gems">
                {Array.from({ length: AP_SLOTS }, (_, i) => {
                  const n = i + 1
                  const active = battle ? n <= battle.ap : n <= 2
                  const locked = n > apMax
                  const previewConsume = battle ? active && shownApCost > 0 && n > battle.ap - shownApCost : false
                  return (
                    <span
                      key={n}
                      className="choke-ap-gem"
                      data-active={active ? "true" : undefined}
                      data-locked={locked ? "true" : undefined}
                      data-preview={previewConsume ? "true" : undefined}
                    >
                      {n}
                    </span>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        {!battle ? (
          <>

          <section className="choke-deck">
            <aside className="choke-wing choke-wing--left">
              <button
                type="button"
                className="choke-btn-panel"
                disabled={propBench.length === 0}
                onClick={() => {
                  playSfx(swapOpen ? "close" : "open")
                  setSwapOpen((v) => !v)
                }}
              >
                <div className="choke-btn-panel__top">
                  <GiCycle />
                  <span>{swapOpen ? "关闭替补" : "更换人员"}</span>
                </div>
                <div className="choke-btn-panel__pill">
                  {propBench.length > 0 ? `替补 ${propBench.length} 张` : `${deck.length} / ${DECK_SIZE} 张`}
                </div>
              </button>
              <div className="choke-wing-toggles">
                <Tip text={hint} className="battle-tip--grow">
                  <button type="button" className="choke-btn-mini" aria-label={hint} onClick={cycle} data-sfx="toggle">
                    <GiHourglass aria-hidden />
                    <span>{label}</span>
                  </button>
                </Tip>
                <button type="button" className="choke-btn-mini" disabled>
                  <span>{skillView.label}</span>
                </button>
                {autoEnd.allowed && (
                  <button type="button" className="choke-btn-mini" disabled>
                    <span>自动结束</span>
                  </button>
                )}
              </div>
              <ExitLink host={host} exit={exit} className="choke-btn-menu">
                {exit.label}
              </ExitLink>
            </aside>
            <div className="choke-party-grid" data-tutorial-id="battle-party">
              {deck.map((card, slot) => (
                <div className="choke-card-slot" key={`${card.id}:${slot}`} style={{ "--slot": slot } as CSSProperties}>
                  <div className="choke-card-frame">
                    <GameCardFace card={card} eager />
                  </div>
                </div>
              ))}
            </div>
            <aside className="choke-wing choke-wing--right">
              <button type="button" className="choke-btn-defend" disabled>
                <div className="choke-defend-top">
                  <GiShield />
                  <b>防御</b>
                </div>
                <span className="choke-defend-ap">1 AP</span>
              </button>
              <button type="button" className="choke-btn-end" disabled>
                结束回合
              </button>
            </aside>
          </section>

          {swapOpen && propBench.length > 0 && (
            <BattleSwapDrawer
              cards={deck.map((face, i) => ({ uid: i, name: face.name, job: face.job, face }))}
              bench={propBench}
              selectedIdx={swapOutIdx}
              onSelectIdx={setSwapOutIdx}
              onSwap={onSwap}
              onClose={() => setSwapOpen(false)}
            />
          )}

          <footer className="choke-footer">
            <span className="choke-ticker">{ticker}</span>
          </footer>
          </>
        ) : (
          <>

        {/* ================= 3. 下半区：7 卡指令台（左右翼 + 卡面中央 BOOST/行动完毕 + 主动被动同款技能条） ================= */}
        {/* 教学短句：手机竖屏放在手牌上方（电脑上隐藏） */}
        {tutorial && <TutorialTip text={tutorialHint?.text ?? null} place="deck" />}
        <section className="choke-deck">
          <BattleHitVfx ref={partyHitVfxRef} shakeTargetRef={stageRef} />
          <aside className="choke-wing choke-wing--left">
            <Tip text="从替补席更换场上人员" className="battle-tip--grow battle-tip--col">
              <button
                {...pointerCommand}
                type="button"
                className="choke-btn-panel"
                data-tutorial-id="battle-swap"
                data-tutor-glow={swapOpen ? undefined : glow("swap")}
                disabled={!playerTurn || battle.bench.length === 0}
                onClick={() => {
                  playSfx(swapOpen ? "close" : "open")
                  setSwapOpen((v) => !v)
                }}
              >
                <div className="choke-btn-panel__top">
                  <GiCycle />
                  <span>{swapOpen ? "关闭替补" : "更换人员"}</span>
                </div>
                <div className="choke-btn-panel__pill">
                  替补 {battle.bench.filter((b) => !b.down).length} 张
                </div>
              </button>
            </Tip>

            <div className="choke-wing-toggles">
              <Tip text={hint} className="battle-tip--grow">
                <button type="button" className="choke-btn-mini" aria-label={hint} onClick={cycle} data-sfx="toggle">
                  <GiHourglass aria-hidden />
                  <span>{label}</span>
                </button>
              </Tip>
              <button
                type="button"
                className="choke-btn-mini"
                aria-label={skillView.hint}
                onClick={() => { skillRows.clearHint(); skillView.toggle() }}
                data-sfx="toggle"
              >
                <span>{skillView.label}</span>
              </button>
              {autoEnd.allowed && (
                <Tip
                  text="没有能做的操作时，3 秒后自动结束回合；倒计时里点任何地方可取消"
                  className="battle-tip--grow"
                >
                  <button
                    type="button"
                    className="choke-btn-mini"
                    aria-pressed={autoEnd.on}
                    onClick={autoEnd.toggle}
                    data-sfx="toggle"
                  >
                    <span>自动结束</span>
                  </button>
                </Tip>
              )}
            </div>

            <ExitLink host={host} exit={exit} className="choke-btn-menu" sfx="close">
              {exit.label}
            </ExitLink>
          </aside>

          <div className="choke-party-grid" data-tutorial-id="battle-party">
            {battle.cards.map((card, index) => {
              const row = skillRows.cards[index]
              const expanded = skillView.openUid === card.uid
              const pickable = playerTurn && !swapOpen && !card.acted && !card.down
              const showPanel = skillView.view === "panel" && pickable

              return (
                <div
                  className="choke-card-slot"
                  key={card.uid}
                  ref={(node) => {
                    cardRefs.current[index] = node
                  }}
                  data-acted={card.acted ? "true" : undefined}
                  data-down={card.down ? "true" : undefined}
                  data-boost={card.trigger && !card.acted && !card.down ? card.trigger : undefined}
                  data-guarding={guardChipSlot === index ? "true" : undefined}
                  data-bursting={laserTargets.includes(index) ? "true" : undefined}
                  data-swap-target={swapOpen && swapOutIdx === index ? "true" : undefined}
                  data-tutor-glow={card.down ? glow("down-slot") : undefined}
                  data-skill-view={skillView.view}
                  data-bcs-open={expanded ? "true" : undefined}
                  data-bcs-pickable={showPanel && !expanded ? "true" : undefined}
                  onClick={
                    swapOpen
                      ? () => { playSfx("tick"); setSwapOutIdx(index) }
                      : showPanel && !expanded
                        ? () => { playSfx("open"); skillView.open(card.uid) }
                        : undefined
                  }
                >

                  {guardChipSlot === index && <span className="choke-guard-chip">嘲讽援护!</span>}

                  <div className="choke-card-frame">
                    <GameCardFace card={row.face} skillActions={swapOpen ? undefined : withSkillGlow(battle, index, row.faceRows, glow("weak-skill") === "true")} eager />

                    {/* 覆盖在未行动卡片中央的炫光艺术大字 BOOST / 必殺 / 連撃；上下分栏时它画在中部立绘上 */}
                    {skillView.view === "panel" && card.trigger && !card.acted && !card.down && (
                      <TriggerReadout trigger={card.trigger} label={triggerLabel(card.trigger)} />
                    )}

                    {/* 技能层：卡面展开的竖向面板 / 上下分栏；不能操作时只展示，不接收点击 */}
                    <BattleCardSkills
                      card={card}
                      details={row.details}
                      actions={row.actions}
                      panelActions={row.panelActions}
                      view={skillView.view}
                      expanded={expanded}
                      locked={!pickable}
                      onOpen={() => { playSfx("open"); skillView.open(card.uid) }}
                      onClose={skillView.close}
                    />

                    {/* 单卡异常/增益状态角标 */}
                    {!card.down && card.statuses.length > 0 && (
                      <div className="choke-card-statuses">
                        {card.statuses.map((status, idx) => (
                          <StatusPill key={`${status.id}-${idx}`} status={status} bad={status.isDebuff !== false} compact />
                        ))}
                      </div>
                    )}

                    {/* DOWN 遮罩 */}
                    {card.down && (
                      <div className="choke-acted-stamp" data-down="true">
                        <div className="choke-acted-circle">
                          <GiSkullCrossedBones />
                        </div>
                        <div className="choke-stamp-text">
                          <b>DOWN</b>
                          <small>{card.downTurns} 回合苏醒</small>
                        </div>
                      </div>
                    )}

                    {/* 已行动：卡面压暗 + 斜向半透明「已行动」印章 */}
                    {!card.down && card.acted && (
                      <div className="choke-acted-stamp">
                        <div className="choke-acted-circle" />
                        <div className="choke-stamp-text">
                          <b>已行动</b>
                        </div>
                      </div>
                    )}

                  </div>
                </div>
              )
            })}
          </div>

          {/* 右翼：单个蓝色【防御 / 1 Ap】大按键 + 底部红色【结束该轮】按键 */}
          <aside className="choke-wing choke-wing--right">
            <Tip
              className="battle-tip--grow battle-tip--col"
              text={
                battle.defenseTier >= maxDefenseTier
                  ? tankPresent
                    ? "防御支援已达最高 Lv4（−90%）"
                    : "无坦克在场最高只能升至 Lv2（−40%）"
                  : `点击追加/升级右侧侧面支援【防御 Lv${battle.defenseTier + 1}】（消耗 1 AP）`
              }
            >
              <button
                {...pointerCommand}
                type="button"
                className="choke-btn-defend"
                data-tutorial-id="battle-defend"
                data-tutor-glow={canRaiseDefense ? glow("defend") : undefined}
                disabled={!canRaiseDefense}
                onMouseEnter={() => canRaiseDefense && setPreviewAp(1)}
                onMouseLeave={() => setPreviewAp(0)}
                onClick={() => {
                  setPreviewAp(0)
                  onDefend()
                }}
                // 架盾的金属声由 guard 事件出，这里不叠默认按键音
                data-sfx="none"
              >
                <div className="choke-defend-top">
                  <GiShield />
                  <b>{battle.defenseTier > 0 ? `防御 Lv${battle.defenseTier}` : "防御"}</b>
                </div>
                <span className="choke-defend-ap">
                  {battle.defenseTier >= maxDefenseTier ? "最高" : "1 AP"}
                </span>
              </button>
            </Tip>

            <button
              {...pointerCommand}
              type="button"
              className="choke-btn-end"
              data-tutorial-id="battle-end-turn"
              data-tutor-glow={glow("end-turn")}
              data-auto-end={autoEnd.pending ? "true" : undefined}
              onClick={() => {
                if (turnAnimating) return
                playSfx("whoosh")
                onEndTurn()
              }}
              disabled={!playerTurn || turnAnimating}
            >
              结束回合
            </button>
          </aside>
        </section>

        {/* ================= 4. 战中替补席换人抽屉 ================= */}
        {swapOpen && playerTurn && (
          <BattleSwapDrawer
            cards={battle.cards}
            bench={battle.bench}
            selectedIdx={swapOutIdx}
            onSelectIdx={setSwapOutIdx}
            onSwap={onSwap}
            onClose={() => setSwapOpen(false)}
            pointerCommand={pointerCommand}
          />
        )}

        {/* 贴底向上展开的战报抽屉（彻底移除左上角旧浮窗） */}
        <div
          className="choke-log-drawer"
          data-open={logOpen ? "true" : "false"}
          inert={!logOpen}
          aria-hidden={!logOpen}
        >
          <BattleLog lines={battle.log} />
        </div>

        {/* 最底栏：单行实时战报，点击展开战报抽屉；操作教学收进右侧 ? */}
        <footer className="choke-footer">
          <button
            type="button"
            className="choke-ticker-bar"
            aria-expanded={logOpen}
            onClick={() => setLogOpen((open) => !open)}
            data-sfx="paper"
          >
            {/* key 用文字本身：战况换了一句，就重新顶上来一次 */}
            <span className="choke-ticker" key={ticker} data-error={actionError ? "true" : undefined}>
              {ticker}
            </span>
            <i className="choke-ticker-more" aria-hidden>{logOpen ? "收起 ▾" : "战报 ▴"}</i>
          </button>
        </footer>

        <SkillHint hint={skillHint} />
          </>
        )}
      </div>
      {battle && settled && outcome && (
        <BattleResult
          {...outcome}
          battle={battle}
          background={encounter.background}
          playStars={resultShown === "played"}
          onCovered={onCovered}
          actions={outcome.actions ?? { kind: "practice", onAgain: () => begin(onRestart), back: exit }}
        />
      )}
    </div>
  )
}
