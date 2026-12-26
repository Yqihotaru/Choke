import { chatCardDrag } from "@/flat/chat/card-link"
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react"

import { playReveal, playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES } from "@/card/types"
import { useLocale, getLocale } from "@/i18n/locale"
import { translate, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { useModal } from "@/ui/useModal"

import { cardFromDesk } from "@/desk/lib/cardFace"
import { CARD_POINTER_DROP_EVENT, startCardPointerDrag, type CardPointerDrop } from "@/desk/lib/drag"
import { CardDragLayer } from "@/desk/shell/DragGhost"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { CardData, PackPool, Rarity } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import { PulledCardInspectModal } from "@/flat/packs/PulledCardInspectModal"
import "@/desk/hud/hud.css"
import "@/desk/opening/opener.css"
import "@/desk/opening/opener-fx.css"
import "@/flat/packs/opener-mobile.css"

export interface OriginRect {
  left: number
  top: number
  width: number
  height: number
}

interface CommonProps {
  /** null = 还没请求服务端：撕开时才发出，这段时间卡背绕着卡包转 */
  cards: CardData[] | null
  pool: PackPool
  /** 桌上那个卡包的视口矩形，大包从这里放大出来 */
  origin?: OriginRect
  /** 背包里同等级卡包还剩几个 */
  remaining?: number
  /** 继续开下一个同等级卡包 */
  onOpenNext?: () => void
  /** 等待时绕着转的卡背数量，一般等于一包的张数 */
  slots?: number
}

type Props = CommonProps & ({
  mode?: "desk"
  onDone: () => void
  onQuick: () => void
  onDropCard: (card: CardData) => void
  /** 教程期间隐藏"全部放到桌面"，只留"存入卡册" */
  hideToDesk?: boolean
  /** 撕开后才调用：由调用方发起服务端请求，结果回来前 cards 为 null，卡背绕着卡包转 */
  onTear?: () => void
  /** 撕开前关掉：卡包原样留在桌面，不算开过 */
  onCancel?: () => void
} | {
  mode: "flat"
  skip?: boolean
  busy?: boolean
  error?: string | null
  /** 不算出错的进展（核对中、已开出）；有 error 时不显示 */
  info?: string | null
  /** 上一次开包还没核对清楚时给：显示「重新核对」 */
  onRecheck?: () => void
  onClose: () => void
})

const RARITY_ORDER = RARITIES
/** 未翻开就关掉时需要二次确认的最低档位 */
const CONFIRM_FROM = RARITY_ORDER.indexOf("E")
/** 结算时最高档达到它就换更隆重的音效 */
const FINALE_FROM = RARITY_ORDER.indexOf("L")
/** 翻开时桌面暗下来、扫一道光的档位 */
const BIG: Record<Rarity, boolean> = { C: false, UC: false, R: false, E: false, L: true, Mythic: true, Prismatic: true }
/** 翻牌前卡背边缘透出的光，越稀有越亮 */
const GLOW: Record<Rarity, number> = { C: 0, UC: 0.22, R: 0.38, E: 0.55, L: 0.75, Mythic: 0.9, Prismatic: 1 }
/** 史诗及以上翻开前的蓄力时长（ms）；这些卡亮相后等玩家确认。 */
const CHARGE_MS: Partial<Record<Rarity, number>> = { E: 240, L: 550, Mythic: 600, Prismatic: 650 }
/** 与 opener.css 的 .op-card__flip 翻牌时长一致 */
const FLIP_MS = 550
/** 让翻转和放大先走完，防止连点直接收走手动亮相的卡。 */
const MANUAL_FLIP_MS = 600
/** 大包在开包层里的最大宽度（px），和 opener.css 的 .op__pack 一致 */
const PACK_W = 264
/** 撕开动画总长，和 opener.css 的 op-strip-off / op-pack-drop 对齐 */
const TEAR_MS = 1000
/** 撕过 12% 即破封：立刻向服务端发开包请求并锁定，不能再取消退包 */
const TEAR_COMMIT_P = 0.12
/** 破封后若中途松手，撕条停在已破口位置，不能魔术复原 */
const TEAR_CRACKED_P = 0.14
/** 撕过 24% 时点亮史诗及以上撕口稀有度光效，营造「扯开一线、光芒透出」的层次 */
const TEAR_PEEK_P = 0.24
/** 点击或按空格一键撕开时的自动拉撕时长（ms），让不慢拖也能看清稀有度光缝 */
const AUTO_ZIP_MS = 340
/** 撕开前捏着卡包的微倾上限（deg） */
const PACK_TILT = 6
/** 从撕口抽出时的扇形散开：每张相对中间那张的水平偏移（px）和倾角（deg） */
const FAN_X = 4
const FAN_R = 1.4
const NO_CARDS: CardData[] = []
/** 扁平手机端结果排每行最多几张（5 张排 3+2，6 张排 3+3）；桌面不读这几个变量 */
const SLOT_COLS = 3
/** 只有这些键算键盘焦点导航，才会去掉 data-pointer 让焦点环重新出现 */
const FOCUS_NAV_KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"])
/** 神话 / 棱彩撕口里往上飘的微光：水平位置（%，相对已撕开段）、直径、漂移、时长、延迟 */
const PEEK_MOTES = [
  { x: 14, s: 2, dx: -5, dur: 2.3, delay: 0 },
  { x: 32, s: 3, dx: 4, dur: 2.8, delay: 0.55 },
  { x: 49, s: 2, dx: -3, dur: 2.1, delay: 1.1 },
  { x: 63, s: 2.5, dx: 6, dur: 2.6, delay: 0.3 },
  { x: 78, s: 2, dx: -4, dur: 2.4, delay: 1.45 },
  { x: 90, s: 3, dx: 3, dur: 2.9, delay: 0.85 },
] as const

type Stage = "seal" | "torn" | "wait" | "stack"
type CardPhase = "stack" | "charge" | "show" | "hold" | "slot"

const keyOf = (card: CardData) =>
  `${card.isBonus ? "bonus:" : ""}${card.userCardId ?? `${card.cardId}:${card.name}`}`
const OpenerFace = memo(function OpenerFace({ card }: { card: CardData }) {
  return <GameCardFace card={cardFromDesk(card)} eager />
})

/**
 * 开包：拖住撕条往左撕开（点一下也行）→ 5 张卡背朝上滑出叠成一摞 → 点最上面那张翻开（或全部翻开）。
 * 从低到高翻，最好的一张留到最后；E 以上翻开前先抬起蓄光，L 以上桌面还会暗下来、翻开时扫一道光。
 * 全部翻开遇到史诗及以上也会停在卡面，确认后继续自动翻。
 */
export function PackOpener(props: Props) {
  const { pool, origin, remaining = 0, onOpenNext, slots = 5 } = props
  const cards = props.cards ?? NO_CARDS
  const pending = props.cards === null
  const isFlat = props.mode === "flat"
  const locale = useLocale()
  const t = (key: MessageKey, vars?: Record<string, string | number>) =>
    translate(isFlat ? locale : "zh", key, vars)
  const labelRarity = (rarity: CardData["rarity"]) =>
    rarityName(rarity, locale)
  const flat = isFlat ? props : null
  const onDropCard = isFlat ? undefined : props.onDropCard
  const [skipToResult, setSkipToResult] = useState(!!flat?.skip)
  const [tearing, setTearing] = useState(false)
  const [tearDone, setTearDone] = useState(false)
  // 撕开后才请求的开包层：占位卡一直保留到撕开动画走完，真卡再接上，抽出动画才不会被中途打断
  const [deferred] = useState(() => props.cards === null)
  const holding = deferred && (pending || !tearDone)
  // 真卡先挂在撕口位置、再落到叠放位置，才有"落下"的过渡
  const [landed, setLanded] = useState(!deferred)
  // 撕开动画走完后：卡已到就摆到一摞，还没到就停在等待（卡背停在撕口外，提示开启中）
  const stage: Stage = !tearing ? "seal" : !tearDone ? "torn" : pending ? "wait" : "stack"
  useEffect(() => {
    if (stage !== "stack" || landed) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setLanded(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [stage, landed])
  const [snapping, setSnapping] = useState(false)
  const [peekActive, setPeekActive] = useState(false)
  const [entered, setEntered] = useState(!origin)
  const [phases, setPhases] = useState<Record<string, CardPhase>>({})
  const [auto, setAuto] = useState(false)
  const [draggingCard, setDraggingCard] = useState(false)
  const [inspected, setInspected] = useState<CardData | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [said, setSaid] = useState("")
  const [reduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  /** L 以上翻开那一下的全屏演出；id 每次加一，连着两张大卡时各播各的 */
  const [burst, setBurst] = useState<{ id: number; rarity: Rarity } | null>(null)
  const [shattering, setShattering] = useState(false)
  const burstId = useRef(0)
  const tear = useRef<{
    x: number
    width: number
    moved: boolean
    tick: number
    startP: number
    p: number
  } | null>(null)
  const tearP = useRef(0)
  const committed = useRef(false)
  const peekShown = useRef(false)
  const peekCuePlayed = useRef(false)
  const zipFrame = useRef(0)
  const packRef = useRef<HTMLDivElement>(null)
  const torn = useRef(false)
  const timers = useRef<number[]>([])
  const revealTimers = useRef<number[]>([])
  const rootRef = useRef<HTMLDivElement>(null)
  /** 全局 Space / Enter：每次渲染换成当前这一步该做的事，返回 true 表示已处理 */
  const onKeyRef = useRef<(key: string) => boolean>(() => false)
  const dropRef = useRef(onDropCard)
  const doneRef = useRef<HTMLButtonElement>(null)
  const finale = useRef(RARITY_ORDER.length - 1)

  useEffect(() => {
    dropRef.current = onDropCard
  })

  useEffect(() => {
    const root = rootRef.current
    if (!root || isFlat) return
    const onDrop = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-card-drop]")) return
      const { payload } = (event as CustomEvent<CardPointerDrop>).detail
      if (!payload.card) return
      event.preventDefault()
      dropRef.current?.(payload.card)
    }
    root.addEventListener(CARD_POINTER_DROP_EVENT, onDrop)
    return () => root.removeEventListener(CARD_POINTER_DROP_EVENT, onDrop)
  }, [isFlat])

  const later = (ms: number, fn: () => void) => {
    const id = window.setTimeout(fn, ms)
    timers.current.push(id)
    return id
  }

  useEffect(() => {
    // 大包从桌上飞到面前
    if (!flat?.skip) playSfx("whoosh")
    const pending = timers.current
    return () => {
      pending.forEach((id) => window.clearTimeout(id))
      if (zipFrame.current) {
        cancelAnimationFrame(zipFrame.current)
        zipFrame.current = 0
      }
    }
  }, [flat?.skip])

  // 从桌上的小包原位放大
  useLayoutEffect(() => {
    if (entered) return
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setEntered(true)))
    return () => cancelAnimationFrame(frame)
  }, [entered])

  const sorted = useMemo(
    () =>
      cards
        .map((card, index) => ({ card, index }))
        .sort(
          (a, b) =>
            (a.card.isBonus ? 1 : 0) - (b.card.isBonus ? 1 : 0) ||
            RARITY_ORDER.indexOf(a.card.rarity) - RARITY_ORDER.indexOf(b.card.rarity) ||
            a.index - b.index,
        )
        .map(({ card }) => card),
    [cards],
  )

  // 扁平跳过动画（一开始就跳过或中途跳过）：所有卡直接排进结果排
  const phaseOf = (card: CardData): CardPhase => (skipToResult ? "slot" : phases[keyOf(card)] ?? "stack")
  const unrevealed = sorted.filter((card) => phaseOf(card) === "stack")
  const next = stage === "stack" ? unrevealed[0] : undefined
  const spotlight = sorted.find((card) => {
    const phase = phaseOf(card)
    return phase === "charge" || phase === "show" || phase === "hold"
  })
  const spotlightPhase = spotlight && phaseOf(spotlight)
  const needsHold = (card: CardData) => !auto || CHARGE_MS[card.rarity] !== undefined
  const waitingForFlip = spotlightPhase === "show" && !!spotlight && needsHold(spotlight)
  const allOpen = skipToResult || (stage === "stack" && unrevealed.length === 0 && !spotlight)
  /** 扁平版翻完后不再换界面：翻好的这一排就是结算，下面接提示和按钮 */
  const flatSettled = isFlat && allOpen
  const canOpenNext = remaining > 0 && onOpenNext !== undefined
  const pendingHigh = sorted.filter((card) => {
    const phase = phaseOf(card)
    return (phase === "stack" || phase === "charge") && RARITY_ORDER.indexOf(card.rarity) >= CONFIRM_FROM
  }).length
  const asking = confirming && pendingHigh > 0 && !allOpen
  const tally = useMemo(
    () =>
      [...RARITY_ORDER]
        .reverse()
        .map((rarity) => ({ rarity, count: sorted.filter((card) => card.rarity === rarity).length }))
        .filter((entry) => entry.count > 0),
    [sorted],
  )
  /** 主卡最高稀有度（不含第 6 张额外镜像卡，保留碎镜彩蛋惊喜）；史诗及以上才在撕口亮起专属光效 */
  const peekTier = useMemo<Rarity | undefined>(() => {
    let best = -1
    for (const card of cards) {
      if (card.isBonus) continue
      const rank = RARITY_ORDER.indexOf(card.rarity)
      if (rank > best) best = rank
    }
    return best >= CONFIRM_FROM ? RARITY_ORDER[best] : undefined
  }, [cards])
  /** 撕过预览线才亮出的档位；没亮之前 DOM 里不留任何稀有度痕迹 */
  const peek = peekActive ? peekTier : undefined

  // 拉过撕口预览线且本包有史诗及以上时，给一次克制的微光/共鸣提示音
  useEffect(() => {
    if (!peekActive || !peekTier || stage !== "seal" || peekCuePlayed.current) return
    peekCuePlayed.current = true
    if (peekTier === "E") playSfx("shine", { rate: 0.92, volume: 0.55 })
    else if (peekTier === "L") playSfx("shine", { rate: 1.05, volume: 0.78 })
    else if (peekTier === "Mythic") {
      playSfx("charge", { rate: 1.15, volume: 0.42 })
      playSfx("shine", { rate: 1.12, volume: 0.8 })
    } else if (peekTier === "Prismatic") {
      playSfx("shine", { rate: 1.2, volume: 0.88 })
      playSfx("shine", { rate: 1.38, volume: 0.7, delay: 0.09 })
    }
  }, [peekActive, peekTier, stage])

  const setPhase = (card: CardData, phase: CardPhase) =>
    setPhases((prev) => ({ ...prev, [keyOf(card)]: phase }))

  const chargeMs = (rarity: Rarity) => CHARGE_MS[rarity] === undefined ? undefined : reduced ? 80 : CHARGE_MS[rarity]

  const clearReveal = () => {
    revealTimers.current.forEach((id) => window.clearTimeout(id))
    revealTimers.current = []
  }

  const settle = (card: CardData) => {
    clearReveal()
    playSfx("drop")
    setPhase(card, "slot")
  }

  /** 闪卡翻开后补一串亮音，和翻牌声错开一点 */
  const sparkle = (card: CardData) => {
    if (card.foil) later(140, () => playSfx("shine"))
  }

  const show = (card: CardData) => {
    clearReveal()
    playReveal(card.rarity)
    sparkle(card)
    setPhase(card, "show")
    if (BIG[card.rarity] && !reduced) {
      const id = ++burstId.current
      setBurst({ id, rarity: card.rarity })
      later(1100, () => setBurst((cur) => (cur?.id === id ? null : cur)))
    }
    if (needsHold(card)) {
      revealTimers.current.push(later(reduced ? 10 : MANUAL_FLIP_MS, () => setPhase(card, "hold")))
    } else {
      revealTimers.current.push(later(0, () => settle(card)))
    }
  }

  const reveal = (card: CardData) => {
    if (phaseOf(card) !== "stack" || spotlight) return
    if (card.isBonus) {
      setSaid(t("opening.bonusSay", { name: card.name, rarity: labelRarity(card.rarity) }))
      playSfx("shatter")
      if (!reduced) {
        setShattering(true)
        later(550, () => setShattering(false))
      }
      setPhase(card, "charge")
      const waitMs = reduced ? 40 : (chargeMs(card.rarity) ?? 260)
      revealTimers.current.push(later(waitMs, () => show(card)))
      return
    }
    setSaid(t("opening.saySimple", { name: card.name, rarity: labelRarity(card.rarity), n: unrevealed.length - 1 }))
    const charge = chargeMs(card.rarity)
    if (charge === undefined) {
      // 连着翻的普通卡一张比一张高一点，听得出「在往上走」
      playReveal(card.rarity, 1 + (sorted.length - unrevealed.length) * 0.05)
      sparkle(card)
      setPhase(card, "slot")
      return
    }
    playSfx("charge")
    setPhase(card, "charge")
    revealTimers.current.push(later(charge, () => show(card)))
  }

  /** 蓄力可跳过；手动翻牌要等卡面翻正才可归位。 */
  const skipReveal = () => {
    if (!spotlight || waitingForFlip) return
    if (spotlightPhase === "charge") show(spotlight)
    else settle(spotlight)
  }

  // 全部翻开：低档等上一张翻完（翻牌时长 FLIP_MS），高档等上一张落定再翻
  useEffect(() => {
    if (!auto || !next || spotlight) return
    const id = window.setTimeout(() => reveal(next), CHARGE_MS[next.rarity] !== undefined ? 160 : reduced ? 70 : FLIP_MS)
    return () => window.clearTimeout(id)
  })

  useEffect(() => {
    onKeyRef.current = (key) => {
      // 检视窗、关窗确认、扁平端请求中：快捷键全部让路
      if (inspected || asking || flat?.busy) return false
      // 扁平端勾了跳过动画时 stage 仍是 seal，但卡包根本没挂出来
      if (stage === "seal" && !skipToResult) {
        startAutoZip()
        return true
      }
      if (spotlight) {
        // 防误跳：手动亮相的卡要等翻正
        if (waitingForFlip) return false
        skipReveal()
        return true
      }
      if (stage === "stack" && next && !auto) {
        reveal(next)
        return true
      }
      // 桌面结算：回车走主行动（继续开包，最后一包则存入卡册）
      if (key === "Enter" && allOpen && props.mode !== "flat" && !draggingCard) {
        if (canOpenNext) {
          playSfx("open")
          onOpenNext()
        } else {
          playSfx("slide")
          props.onQuick()
        }
        return true
      }
      return false
    }
    finale.current = Math.max(...sorted.map((card) => RARITY_ORDER.indexOf(card.rarity)))
  })

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || (event.key !== " " && event.key !== "Enter")) return
      if (event.target instanceof Element && event.target.closest("button, [role=button]")) return
      if (onKeyRef.current(event.key)) event.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    if (allOpen) playSfx(finale.current >= FINALE_FROM ? "levelup" : "success")
  }, [allOpen])

  // 翻完把焦点交给主按钮，回车就能继续开包或关闭
  useEffect(() => {
    if (flatSettled) doneRef.current?.focus({ preventScroll: true })
  }, [flatSettled])

  const applyTearP = (p: number) => {
    tearP.current = p
    const revealed = p >= TEAR_PEEK_P
    if (revealed !== peekShown.current) {
      peekShown.current = revealed
      setPeekActive(revealed)
    }
    packRef.current?.style.setProperty("--tear-p", String(p))
  }

  /** 破封即核销：只触发一次服务端请求，之后不允许再退回未拆卡包 */
  const commitTear = () => {
    if (committed.current) return
    committed.current = true
    if (props.mode !== "flat") props.onTear?.()
  }

  // 撕开动画走完后：卡已到就摆到一摞，还没到就停在等待（卡背转圈）；卡到了自动接上
  const tearOpen = () => {
    if (torn.current) return
    torn.current = true
    tear.current = null
    if (zipFrame.current) {
      cancelAnimationFrame(zipFrame.current)
      zipFrame.current = 0
    }
    commitTear()
    playSfx("tear")
    resetTilt()
    applyTearP(1)
    setTearing(true)
    if (reduced) {
      later(80, () => setTearDone(true))
      return
    }
    // 卡一张张从撕口抽出来（和 cardStyle 里每张 70ms 的错开对上），最后落成一摞。
    // 桌面撕开才请求时 sorted 还是空的，按占位卡背的张数排
    const dealCount = Math.max(sorted.length, slots)
    for (let order = 0; order < dealCount; order++) {
      later(180 + order * 70, () => playSfx("deal", { rate: 0.92 + order * 0.05, volume: 0.7 }))
    }
    later(TEAR_MS, () => {
      playSfx("thud", { volume: 0.6 })
      setTearDone(true)
    })
  }

  /** 点击或按空格一键撕开：先核销并走一段顺滑自动拉撕，让撕口稀有度光效清晰划过 */
  const startAutoZip = () => {
    if (torn.current || zipFrame.current) return
    commitTear()
    if (reduced) {
      tearOpen()
      return
    }
    resetTilt()
    setSnapping(false)
    const from = tearP.current
    const dur = Math.max(120, Math.round(AUTO_ZIP_MS * (1 - from)))
    const started = performance.now()
    let lastTick = Math.floor(from / 0.14)
    const step = (now: number) => {
      const k = Math.min((now - started) / dur, 1)
      const ease = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      const p = from + (1 - from) * ease
      applyTearP(p)
      const tick = Math.floor(p / 0.14)
      if (tick !== lastTick && p < 1) {
        lastTick = tick
        playSfx("tick", { rate: 0.96 + p * 0.25, volume: 0.75 })
      }
      if (k < 1) {
        zipFrame.current = requestAnimationFrame(step)
      } else {
        zipFrame.current = 0
        tearOpen()
      }
    }
    zipFrame.current = requestAnimationFrame(step)
  }

  /** 撕开前捏着卡包：跟着指针微微倾斜，移开回正 */
  const onPackTilt = (event: PointerEvent<HTMLDivElement>) => {
    const pack = packRef.current
    if (!pack || stage !== "seal" || tear.current || zipFrame.current || reduced) return
    const rect = pack.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const nx = Math.max(-0.5, Math.min(0.5, (event.clientX - rect.left) / rect.width - 0.5))
    const ny = Math.max(-0.5, Math.min(0.5, (event.clientY - rect.top) / rect.height - 0.5))
    pack.style.setProperty("--pk-rx", `${(-ny * 2 * PACK_TILT).toFixed(2)}deg`)
    pack.style.setProperty("--pk-ry", `${(nx * 2 * PACK_TILT).toFixed(2)}deg`)
  }

  function resetTilt() {
    packRef.current?.style.removeProperty("--pk-rx")
    packRef.current?.style.removeProperty("--pk-ry")
  }

  const onTearDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (stage !== "seal" || zipFrame.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pack = event.currentTarget.closest(".op__pack")
    const startP = tearP.current
    tear.current = {
      x: event.clientX,
      width: (pack?.getBoundingClientRect().width ?? PACK_W) * 0.75,
      moved: false,
      tick: Math.floor(startP / 0.08),
      startP,
      p: startP,
    }
    setSnapping(false)
  }

  const onTearMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = tear.current
    if (!drag) return
    const minP = committed.current ? TEAR_CRACKED_P : 0
    const p = Math.min(Math.max(drag.startP + (drag.x - event.clientX) / drag.width, minP), 1)
    if (Math.abs(p - drag.startP) > 0.03) drag.moved = true
    drag.p = p
    if (p >= TEAR_COMMIT_P) commitTear()
    // 每拖过约 8% 的进度响一下
    const tick = Math.floor(p / 0.08)
    if (tick !== drag.tick) {
      drag.tick = tick
      if (tick > 0 && p < 1) playSfx("tick")
    }
    applyTearP(p)
    if (p >= 1) tearOpen()
  }

  const onTearUp = (cancelled: boolean) => {
    const drag = tear.current
    if (!drag) return
    tear.current = null
    // 只是点了一下：走自动拉撕看光效；已经拖过大半：直接干脆撕断
    if (!cancelled && !drag.moved) {
      startAutoZip()
      return
    }
    if (!cancelled && drag.p >= 0.85) {
      tearOpen()
      return
    }
    setSnapping(true)
    applyTearP(committed.current ? TEAR_CRACKED_P : 0)
    if (drag.moved) playSfx("lift")
  }

  const onTearKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      startAutoZip()
    }
  }

  const quickClose = () => {
    if (zipFrame.current) {
      cancelAnimationFrame(zipFrame.current)
      zipFrame.current = 0
    }
    if (props.mode !== "flat") {
      // 未破封才退回桌面/库存；一旦破封，卡包已核销，直接把已出卡牌收进卡册
      if (pending && !committed.current) props.onCancel?.()
      else props.onQuick()
    }
    else if (flatSettled) props.onClose()
    else {
      timers.current.forEach((id) => window.clearTimeout(id))
      setAuto(false)
      setConfirming(false)
      setSkipToResult(true)
    }
  }

  /** Esc 和 × 共用：还有 E 以上的卡没翻开时先问一句 */
  const requestClose = () => {
    if (flat?.busy) return
    // 已经破封或撕开、结果还没回来：请求已经发出，不能再关
    if (pending && (stage !== "seal" || committed.current)) return
    if (asking) {
      setConfirming(false)
      return
    }
    playSfx("close")
    if (!allOpen && pendingHigh > 0) setConfirming(true)
    else quickClose()
  }

  // 单卡检视窗打开时让出 Esc 和焦点，免得一下关掉整个开包层
  useModal(rootRef, { active: !inspected, onClose: requestClose })

  const enterStyle =
    !entered && origin
      ? {
          transform: `translate(${origin.left + origin.width / 2 - window.innerWidth / 2}px, ${
            origin.top + origin.height / 2 - window.innerHeight / 2
          }px) scale(${origin.width / PACK_W})`,
          transition: "none",
        }
      : undefined

  const cardStyle = (card: CardData, order: number): CSSProperties => {
    const phase = phaseOf(card)
    const depth = unrevealed.indexOf(card)
    let x = "0px"
    let y = "0px"
    let scale: number | string = 1
    let rotate = 0
    let z = 10
    let delay = "0ms"
    let arc: CSSProperties | undefined
    const mid = (sorted.length - 1) / 2
    if (stage === "seal" && !skipToResult) {
      y = "16px"
      scale = 0.92
    } else if ((stage === "torn" || !landed) && !skipToResult) {
      // 从撕口里抽出来，前面还挡着包身；抽出时微微散成扇形。
      // --pull-y / --pull-s 的回退值是桌面原值；扁平手机竖屏在 opener-mobile.css 里放大并上移，免得小卡整张藏在包身后面
      x = `${(order - mid) * FAN_X}px`
      y = "var(--pull-y, calc(var(--ch) * -0.46))"
      rotate = (order - mid) * FAN_R
      scale = "var(--pull-s, 1)"
      delay = `${order * 70}ms`
      z = 10 + order
    } else if (phase === "stack") {
      // 保持抽出时的扇形角度与水平错位直接下移落定，避免落位瞬间角度突然收窄造成卡顿
      x = `${(order - mid) * FAN_X}px`
      y = `calc(var(--stack-y) - ${depth * 3.5}px)`
      rotate = (order - mid) * FAN_R
      scale = `calc(var(--pull-s, 1) * ${1 - depth * 0.012})`
      z = 100 - depth
    } else if (phase === "charge") {
      // 倍数走变量、回退值就是原来的字面量：扁平手机端在 opener-mobile.css 里放大，桌面和拟物桌面取回退值
      scale = "var(--charge-s, 1.12)"
      z = 300
    } else if (phase === "show" || phase === "hold") {
      scale = "var(--spot-s, 1.24)"
      z = 300
    } else {
      // 结果排：回退值是桌面的一整排；扁平手机端在 opener-mobile.css 里定义 --slot-x / --slot-y 改成多排
      x = `var(--slot-x, calc(${order - mid} * var(--pitch)))`
      y = "var(--slot-y, var(--row-y))"
      z = 20 + order
      // 结算时排成一道很浅的手牌弧：最外侧 ±1.8deg、往下 8px；拖卡时摆平
      if (allOpen && !draggingCard && mid > 0) {
        const k = (order - mid) / mid
        arc = { "--arc-r": `${(k * 1.8).toFixed(2)}deg`, "--arc-y": `${(k * k * 8).toFixed(1)}px` } as CSSProperties
      }
    }
    // 手机多排的格子坐标（只给扁平端）：每行最多 3 张，--gx 是本行内相对行中心的列偏移，--gy 是第几行，--grows 是总行数
    let grid: CSSProperties | undefined
    if (isFlat) {
      const row = Math.floor(order / SLOT_COLS)
      const inRow = Math.min(SLOT_COLS, sorted.length - row * SLOT_COLS)
      grid = {
        "--gx": (order % SLOT_COLS) - (inRow - 1) / 2,
        "--gy": row,
        "--grows": Math.ceil(sorted.length / SLOT_COLS),
      } as CSSProperties
    }
    return {
      transform: `translate(${x}, ${y}) rotate(${rotate}deg) scale(${scale})`,
      transitionDelay: delay,
      "--i": order,
      zIndex: z,
      "--glow": card.rarity === "Prismatic" ? "#ffffff" : RARITY_COLOR[card.rarity],
      "--glow-k": GLOW[card.rarity],
      ...arc,
      ...grid,
    } as CSSProperties
  }

  /** 等服务端结果时的卡背占位：从卡包里的起始位置挂载，撕开时过渡到撕口外；结果回来后换成真卡 */
  const placeholderStyle = (i: number): CSSProperties => {
    if (stage === "seal") return { transform: "translate(0px, 16px) scale(0.92)", zIndex: 10 + i }
    const offset = i - (slots - 1) / 2
    return {
      transform: `translate(${offset * FAN_X}px, var(--pull-y, calc(var(--ch) * -0.46))) rotate(${offset * FAN_R}deg) scale(var(--pull-s, 1))`,
      transitionDelay: `${i * 70}ms`,
      zIndex: 10 + i,
      "--i": i,
    } as CSSProperties
  }

  const hint =
    stage === "seal"
      ? t("opening.tearHint")
      : stage === "torn"
        ? ""
        : stage === "wait"
          ? t("opening.busy")
          : spotlightPhase === "hold"
          ? t("opening.tapHold")
          : spotlight
            ? waitingForFlip ? "" : t("opening.tapSkip")
            : next
              ? t("opening.flipTop", { n: unrevealed.length })
              : allOpen
                ? isFlat
                  ? `${t("opening.inAlbum")} · ${t("opening.gotCards", { n: cards.length })}`
                  : t("opening.dragHint")
                : ""
  const announce = stage === "stack" && !allOpen && said ? said : hint
  const dim = !!spotlight && BIG[spotlight.rarity]

  return (
    <div
      ref={rootRef}
      className={`op${isFlat ? " op--flat" : " hud"}${allOpen ? " is-done" : ""}`}
      data-stage={stage}
      data-dim={dim ? "" : undefined}
      data-instant={flat?.skip ? "" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={t(flatSettled ? "opening.settleAria" : "opening.aria")}
      // 鼠标点过之后不留焦点环（.op[data-pointer]）；只有真正的键盘焦点导航才恢复，
      // 修饰键、截图快捷键、Esc 等不会把焦点环闪出来
      onPointerDownCapture={(event) => {
        event.currentTarget.dataset.pointer = ""
      }}
      onKeyDownCapture={(event) => {
        if (FOCUS_NAV_KEYS.has(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
          delete event.currentTarget.dataset.pointer
        }
      }}
      style={
        {
          "--gaps": Math.max(1, sorted.length - 1),
          ...(dim && spotlight ? { "--burst": RARITY_COLOR[spotlight.rarity] } : {}),
        } as CSSProperties
      }
    >
      <div className="op__backdrop" onClick={flatSettled ? undefined : skipReveal} />
      <i className="op__burst" data-rarity={dim ? spotlight?.rarity : undefined} aria-hidden />
      {burst && (
        <div
          key={burst.id}
          className="op__boom"
          data-rarity={burst.rarity}
          style={{ "--c": burst.rarity === "Prismatic" ? "#ffffff" : RARITY_COLOR[burst.rarity] } as CSSProperties}
          aria-hidden
        >
          <i className="op__boom-flash" />
          <i className="op__boom-ring" />
          {Array.from({ length: 14 }, (_, i) => (
            <i
              key={i}
              className="op__boom-spark"
              style={{ "--a": `${i * (360 / 14)}deg`, "--i": i, "--far": `${-30 - (i % 2) * 14}vmin` } as CSSProperties}
            />
          ))}
        </div>
      )}
      {shattering && <div className="op__shatter" aria-hidden />}
      {/* E 以上亮相时在卡下方报出稀有度；额外镜像卡标出「额外获得」 */}
      {spotlight && (spotlightPhase === "show" || spotlightPhase === "hold") && (
        <div
          key={keyOf(spotlight)}
          className="op__title"
          data-rarity={spotlight.rarity}
          data-bonus={spotlight.isBonus ? "" : undefined}
          style={{ "--c": RARITY_COLOR[spotlight.rarity] } as CSSProperties}
          aria-hidden
        >
          {spotlight.isBonus
            ? t("opening.bonusTitle", { name: spotlight.name, rarity: labelRarity(spotlight.rarity) })
            : labelRarity(spotlight.rarity)}
        </div>
      )}

      <div className="op__table">
        {!holding && sorted.map((card, order) => {
          const phase = phaseOf(card)
          const flipped = phase === "show" || phase === "hold" || phase === "slot"
          const isTop = card === next && !spotlight
          return (
            <div
              key={keyOf(card)}
              {...chatCardDrag(isFlat && flipped && (skipToResult || phase === "slot") ? card.uuid : undefined)}
              className={`op-card ${isTop ? "is-top" : ""}`}
              data-phase={skipToResult ? "slot" : stage === "stack" ? (phase === "hold" ? "show" : phase) : stage}
              data-rarity={card.rarity}
              data-bonus={card.isBonus ? "" : undefined}
              data-foil={card.foil ? "" : undefined}
              style={cardStyle(card, order)}
              onPointerDown={(event) => {
                if (!isFlat && phase === "slot") startCardPointerDrag(event, { card }, {
                  onStart: () => setDraggingCard(true),
                  onFinish: () => setDraggingCard(false),
                })
              }}
              onPointerMove={(event) => {
                if (!flipped) return
                const rect = event.currentTarget.getBoundingClientRect()
                if (!rect.width || !rect.height) return
                const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
                const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
                event.currentTarget.style.setProperty("--mx", `${(nx * 100).toFixed(1)}%`)
                event.currentTarget.style.setProperty("--my", `${(ny * 100).toFixed(1)}%`)
                event.currentTarget.style.setProperty("--rx", `${((0.5 - ny) * 14).toFixed(2)}deg`)
                event.currentTarget.style.setProperty("--ry", `${((nx - 0.5) * 14).toFixed(2)}deg`)
              }}
              onPointerLeave={(event) => {
                event.currentTarget.style.removeProperty("--rx")
                event.currentTarget.style.removeProperty("--ry")
              }}
              onClick={() => {
                if (isTop) reveal(card)
                else if (card === spotlight) skipReveal()
                else if (flipped && phase === "slot") setInspected(card)
              }}
              role={isTop ? "button" : flipped ? "group" : undefined}
              tabIndex={isTop ? 0 : undefined}
              aria-label={isTop ? t("opening.flipAria") : flipped ? t("opening.cardAria", { name: card.name, rarity: labelRarity(card.rarity) }) : undefined}
              onKeyDown={(event) => {
                if (isTop && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault()
                  reveal(card)
                }
              }}
            >
              <i className="op-card__glow" aria-hidden />
              <div className={`op-card__flip ${flipped ? "is-flipped" : ""}`}>
                <div className="op-card__back" aria-hidden>
                  <div className="cb">
                    <i className="cb__frame" />
                    <img className="cb__mark" src="/brand/choke-icon.svg" alt="" draggable={false} />
                    <span className="cb__word">CHOKE!</span>
                  </div>
                </div>
                <div className="op-card__front">
                  <OpenerFace card={card} />
                  {flipped && card.isBonus && (
                    <span className="op-card__bonus-tag">{t("opening.bonusTag")}</span>
                  )}
                  <i className="op-card__sweep" aria-hidden />
                  <i className="op-card__sheen" aria-hidden />
                </div>
              </div>
            </div>
          )
        })}

        {holding && Array.from({ length: slots }, (_, i) => (
          <div key={`ph${i}`} className="op-card" data-phase={stage} style={placeholderStyle(i)} aria-hidden>
            <div className="op-card__flip">
              <div className="op-card__back">
                <div className="cb">
                  <i className="cb__frame" />
                  <img className="cb__mark" src="/brand/choke-icon.svg" alt="" draggable={false} />
                  <span className="cb__word">CHOKE!</span>
                </div>
              </div>
            </div>
          </div>
        ))}
        {/* 只在封着和撕开那一下挂卡包：进入等待时它早已飞走 / 掉出，不能再闪回来挡住卡 */}
        {(stage === "seal" || stage === "torn") && !skipToResult && (
          <div
            ref={packRef}
            className="op__pack"
            data-snapping={snapping ? "" : undefined}
            data-peek={peek}
            style={enterStyle}
            onPointerMove={onPackTilt}
            onPointerLeave={resetTilt}
          >
            {/* 倾斜只作用在这一层，不碰入场时写在 .op__pack 上的 transform */}
            <div className="op__pack-tilt">
              {/* 下半包：拉扯偏转、微颤、掉落都挂在这一层，光束 / 光缝和包身同一坐标系，不会悬空错位。
                  前后顺序：袋口溢光 → 微尘 → 包身（挡住下半截光，光只从开口往上漏）→ 顶沿光缝 */}
              <div className="op__pack-lower">
                <i className="op__pack-spill" aria-hidden />
                {(peek === "Mythic" || peek === "Prismatic") && (
                  <span className="op__pack-motes" aria-hidden>
                    {PEEK_MOTES.slice(0, peek === "Mythic" ? 5 : 6).map((mote, i) => (
                      <i
                        key={i}
                        style={
                          {
                            "--x": `${mote.x}%`,
                            "--s": `${mote.s}px`,
                            "--dx": `${mote.dx}px`,
                            "--dur": `${mote.dur}s`,
                            "--delay": `${mote.delay}s`,
                          } as CSSProperties
                        }
                      />
                    ))}
                  </span>
                )}
                <div className="op__pack-body" onClick={stage === "seal" ? startAutoZip : undefined}>
                  <PackArt pool={pool} />
                </div>
                <i className="op__pack-seam" aria-hidden />
              </div>
              <div className={`op__pack-strip ${snapping ? "is-snapping" : ""}`}>
                <PackArt pool={pool} />
              </div>
              {stage === "seal" && (
                <button
                  type="button"
                  className="op__pack-tab"
                  aria-label={t("opening.tearAria")}
                  onPointerDown={onTearDown}
                  onPointerMove={onTearMove}
                  onPointerUp={() => onTearUp(false)}
                  onPointerCancel={() => onTearUp(true)}
                  onClick={(event) => { if (isFlat && event.detail === 0) startAutoZip() }}
                  onKeyDown={onTearKey}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {allOpen && (
        <ul className="op__tally" aria-label={t("opening.tallyAria")}>
          {tally.map(({ rarity, count }) => (
            <li key={rarity} style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
              <i aria-hidden />
              {labelRarity(rarity)}
              <b>×{count}</b>
            </li>
          ))}
        </ul>
      )}

      {allOpen && !isFlat && (
        <div
          className={`op__drop ${draggingCard ? "is-active" : ""}`}
          data-card-drop
        >
          <b>{translate(getLocale(), "desk.opening.dropHere")}</b>
          <span>{translate(getLocale(), "desk.opening.singleToDesk")}</span>
        </div>
      )}

      <div className="op__foot">
        {hint && (
          // key 用提示本身：换了一句就重新淡入
          <p className="op__hint" key={hint} aria-hidden>
            {hint}
          </p>
        )}
        {stage === "stack" && !allOpen && (spotlight ? null : (
          <button
            type="button"
            className="op__btn op__btn--main"
            onClick={() => {
              playSfx("deal")
              setAuto(true)
            }}
            disabled={auto}
          >
            {t("opening.flipAll")}
          </button>
        ))}
        {allOpen && props.mode !== "flat" && (() => {
          // 最后一包：存入卡册成主按钮并移到右边，放到桌面变暗移到左边，再开一包置灰保留
          const lastPack = remaining <= 0 || !onOpenNext
          const store = (
            <button
              type="button"
              className="op__btn op__btn--main"
              onClick={() => {
                playSfx("slide")
                props.onQuick()
              }}
            >
              {translate(getLocale(), "desk.opening.saveToAlbum")}
            </button>
          )
          const toDesk = (
            <button
              type="button"
              className="op__btn"
              onClick={() => {
                playSfx("whoosh")
                props.onDone()
              }}
            >
              {translate(getLocale(), "desk.opening.allToDesk")}
            </button>
          )
          const next = lastPack ? (
            <button type="button" className="op__btn" disabled>
              {translate(getLocale(), "desk.opening.openAnother")}
            </button>
          ) : (
            <button
              type="button"
              className="op__btn op__btn--main"
              onClick={() => {
                playSfx("open")
                onOpenNext()
              }}
            >
              {translate(getLocale(), "desk.opening.keepOpening", { remaining })}
            </button>
          )
          return (
            <div className="op__actions">
              {lastPack ? (
                <>
                  {!props.hideToDesk && toDesk}
                  {next}
                  {store}
                </>
              ) : (
                <>
                  {store}
                  {!props.hideToDesk && toDesk}
                  {next}
                </>
              )}
            </div>
          )
        })()}
        {flatSettled && flat && (
          <>
            {flat.error && <p role="alert" className="op__error">{flat.error}</p>}
            {!flat.error && flat.info && <p role="status" className="op__error is-info">{flat.info}</p>}
            <div className="op__actions">
              <button
                type="button"
                ref={canOpenNext ? undefined : doneRef}
                className={`op__btn${canOpenNext ? "" : " op__btn--main"}`}
                disabled={flat.busy}
                onClick={requestClose}
              >
                {t("opening.close")}
              </button>
              {flat.onRecheck && (
                <button type="button" className="op__btn" disabled={flat.busy} onClick={flat.onRecheck}>
                  {t("packs.verify.recheck")}
                </button>
              )}
              {canOpenNext && (
                <button
                  type="button"
                  ref={doneRef}
                  className="op__btn op__btn--main"
                  disabled={flat.busy}
                  onClick={() => {
                    playSfx("open")
                    onOpenNext()
                  }}
                >
                  {flat.busy ? t("opening.busy") : t("opening.nextPack", { n: remaining })}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <p className="op__sr" role="status" aria-live="polite">
        {announce}
      </p>

      {asking && (
        <div className="op__confirm" role="alert">
          <span>{t("opening.skipConfirm", { n: pendingHigh })}</span>
          <button type="button" className="op__btn" onClick={() => setConfirming(false)}>
            {t("opening.keepFlipping")}
          </button>
          <button
            type="button"
            className="op__btn op__btn--main"
            onClick={() => {
              playSfx("close")
              quickClose()
            }}
          >
            {t("opening.skipAnyway")}
          </button>
        </div>
      )}

      <button type="button" className="op__close" onClick={requestClose} aria-label={t(flat ? "opening.closeAria" : "opening.closeKeepAria")}>
        ×
      </button>
      {!isFlat && <CardDragLayer root={rootRef} />}
      {inspected && (
        <PulledCardInspectModal card={inspected} tone={isFlat ? "flat" : "desk"} onClose={() => setInspected(null)} />
      )}
    </div>
  )
}
