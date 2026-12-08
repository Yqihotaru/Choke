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
import { useLocale } from "@/i18n/locale"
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
import "@/desk/opening/opener.css"
import "@/desk/opening/opener-fx.css"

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
/** 大包在开包层里的宽度（px），和 opener.css 的 .op__pack 一致 */
const PACK_W = 240
/** 撕开动画总长，和 opener.css 的 op-strip-off / op-pack-drop 对齐 */
const TEAR_MS = 1000
const NO_CARDS: CardData[] = []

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
  const [progress, setProgress] = useState(0)
  const [snapping, setSnapping] = useState(false)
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
  const tear = useRef<{ x: number; width: number; moved: boolean; tick: number; p: number } | null>(null)
  const packRef = useRef<HTMLDivElement>(null)
  const torn = useRef(false)
  const timers = useRef<number[]>([])
  const revealTimers = useRef<number[]>([])
  const rootRef = useRef<HTMLDivElement>(null)
  const live = useRef({ skip: () => {}, canSkip: false })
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
    return () => pending.forEach((id) => window.clearTimeout(id))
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
    live.current = { skip: skipReveal, canSkip: !!spotlight && !waitingForFlip }
    finale.current = Math.max(...sorted.map((card) => RARITY_ORDER.indexOf(card.rarity)))
  })

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || (event.key !== " " && event.key !== "Enter")) return
      if (event.target instanceof Element && event.target.closest("button, [role=button]")) return
      if (!live.current.canSkip) return
      event.preventDefault()
      live.current.skip()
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

  // 撕开动画走完后：卡已到就摆到一摞，还没到就停在等待（卡背转圈）；卡到了自动接上
  const tearOpen = () => {
    if (torn.current) return
    torn.current = true
    tear.current = null
    playSfx("tear")
    if (!isFlat) packRef.current?.style.setProperty("--tear-p", "1")
    else setProgress(1)
    setTearing(true)
    if (props.mode !== "flat") props.onTear?.()
    if (reduced) {
      later(80, () => setTearDone(true))
      return
    }
    // 卡一张张从撕口抽出来（和 cardStyle 里每张 70ms 的错开对上），最后落成一摞
    sorted.forEach((_, order) =>
      later(180 + order * 70, () => playSfx("deal", { rate: 0.92 + order * 0.05, volume: 0.7 })),
    )
    later(TEAR_MS, () => {
      playSfx("thud", { volume: 0.6 })
      setTearDone(true)
    })
  }

  const onTearDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (stage !== "seal") return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pack = event.currentTarget.closest(".op__pack")
    tear.current = {
      x: event.clientX,
      width: (pack?.getBoundingClientRect().width ?? PACK_W) * 0.75,
      moved: false,
      tick: 0,
      p: 0,
    }
    setSnapping(false)
  }

  const onTearMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = tear.current
    if (!drag) return
    const p = Math.min(Math.max((drag.x - event.clientX) / drag.width, 0), 1)
    if (p > 0.03) drag.moved = true
    drag.p = p
    // 每拖过约 8% 的进度响一下
    const tick = Math.floor(p / 0.08)
    if (tick !== drag.tick) {
      drag.tick = tick
      if (tick > 0 && p < 1) playSfx("tick")
    }
    if (isFlat) setProgress(p)
    else packRef.current?.style.setProperty("--tear-p", String(p))
    if (p >= 1) tearOpen()
  }

  const onTearUp = (cancelled: boolean) => {
    const drag = tear.current
    if (!drag) return
    tear.current = null
    // 只是点了一下，或者已经拖过大半：直接撕开
    if (!cancelled && (!drag.moved || drag.p >= 0.85)) {
      tearOpen()
      return
    }
    setSnapping(true)
    if (!isFlat) packRef.current?.style.setProperty("--tear-p", "0")
    else setProgress(0)
    if (drag.moved) playSfx("lift")
  }

  const onTearKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      tearOpen()
    }
  }

  const quickClose = () => {
    if (props.mode !== "flat") {
      // 还没撕开：卡包原样留在桌面，不算开过
      if (pending) props.onCancel?.()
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
    // 已经撕开、结果还没回来：请求已经发出，不能再关
    if (pending && stage !== "seal") return
    if (asking) {
      setConfirming(false)
      return
    }
    playSfx("close")
    if (!allOpen && pendingHigh > 0) setConfirming(true)
    else quickClose()
  }

  useModal(rootRef, { onClose: requestClose })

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
    const jitter = ((order * 37) % 7) - 3
    let x = "0px"
    let y = "0px"
    let scale = 1
    let rotate = 0
    let z = 10
    let delay = "0ms"
    if (stage === "seal" && !skipToResult) {
      y = "30px"
      scale = 0.92
    } else if ((stage === "torn" || !landed) && !skipToResult) {
      // 从撕口里抽出来，前面还挡着包身
      y = "calc(var(--ch) * -0.46)"
      delay = `${order * 70}ms`
      z = 10 + order
    } else if (phase === "stack") {
      x = `${depth * 1.5}px`
      y = `calc(var(--stack-y) - ${depth * 2}px)`
      rotate = jitter * 0.6
      z = 100 - depth
    } else if (phase === "charge") {
      scale = 1.12
      z = 300
    } else if (phase === "show" || phase === "hold") {
      scale = 1.32
      z = 300
    } else {
      x = `calc(${order - (sorted.length - 1) / 2} * var(--pitch))`
      y = "var(--row-y)"
      z = 20 + order
    }
    return {
      transform: `translate(${x}, ${y}) rotate(${rotate}deg) scale(${scale})`,
      transitionDelay: delay,
      "--i": order,
      zIndex: z,
      "--glow": card.rarity === "Prismatic" ? "#ffffff" : RARITY_COLOR[card.rarity],
      "--glow-k": GLOW[card.rarity],
    } as CSSProperties
  }

  /** 等服务端结果时的卡背占位：从卡包里的起始位置挂载，撕开时过渡到撕口外；结果回来后换成真卡 */
  const placeholderStyle = (i: number): CSSProperties =>
    stage === "seal"
      ? { transform: "translate(0px, 30px) scale(0.92)", zIndex: 10 + i }
      : { transform: "translate(0px, calc(var(--ch) * -0.46))", transitionDelay: `${i * 70}ms`, zIndex: 10 + i }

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
      className={`op ${allOpen ? "is-done" : ""}${flat ? " op--flat" : ""}`}
      data-stage={stage}
      data-dim={dim ? "" : undefined}
      data-instant={flat?.skip ? "" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={t(flatSettled ? "opening.settleAria" : "opening.aria")}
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
              className={`op-card ${isTop ? "is-top" : ""}`}
              data-phase={skipToResult ? "slot" : stage === "stack" ? (phase === "hold" ? "show" : phase) : stage}
              data-rarity={card.rarity}
              data-bonus={card.isBonus ? "" : undefined}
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
        {stage !== "stack" && !skipToResult && (
          <div ref={packRef} className="op__pack" style={{ ...enterStyle, "--tear-p": progress } as CSSProperties}>
            <div className="op__pack-body">
              <PackArt pool={pool} />
            </div>
            <div className={`op__pack-strip ${snapping ? "is-snapping" : ""}`}>
              <PackArt pool={pool} />
            </div>
            <i className="op__pack-gash" aria-hidden />
            {stage === "seal" && (
              <button
                type="button"
                className="op__pack-tab"
                aria-label={t("opening.tearAria")}
                onPointerDown={onTearDown}
                onPointerMove={onTearMove}
                onPointerUp={() => onTearUp(false)}
                onPointerCancel={() => onTearUp(true)}
                onClick={(event) => { if (isFlat && event.detail === 0) tearOpen() }}
                onKeyDown={onTearKey}
              />
            )}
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
          <b>拖到这里</b>
          <span>单张放到桌面</span>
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
              存入卡册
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
              全部放到桌面
            </button>
          )
          const next = lastPack ? (
            <button type="button" className="op__btn" disabled>
              再开一包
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
              继续开包（剩余 {remaining} 包）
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
      {inspected && <PulledCardInspectModal card={inspected} onClose={() => setInspected(null)} />}
    </div>
  )
}
