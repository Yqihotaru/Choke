import { chatCardDrag } from "@/flat/chat/card-link"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react"
import { createPortal } from "react-dom"

import { playReveal, playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES } from "@/card/types"
import { cardFromDesk } from "@/desk/lib/cardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { CardData, PackPool, Rarity } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { useModal } from "@/ui/useModal"

import { PulledCardInspectModal } from "./PulledCardInspectModal"
import "@/desk/opening/opener.css"
import "./packs.css"
import "./multi-opener.css"
import "./opener-mobile.css"
import "./multi-opener-mobile.css"

type Phase = "ready" | "slashing" | "reveal"
type View = "pack" | "rarity"
type Tier = "low" | "r" | "e" | "l" | "mythic" | "prism"
type Entry = { card: CardData; pack: number; index: number; key: string }

/** 封口微光的档位：C/UC 极淡，R 蓝，E 紫，L 金，Mythic 绯红脉冲，Prismatic 棱彩流光 */
const TIER: Record<Rarity, Tier> = {
  C: "low",
  UC: "low",
  R: "r",
  E: "e",
  L: "l",
  Mythic: "mythic",
  Prismatic: "prism",
}
/** 暗幕上的发光色：比卡框线条色更亮一档，压在深色包身上才看得出来 */
const GLOW: Record<Rarity, string> = {
  C: "#d4d7de",
  UC: "#86e3ad",
  R: "#5aa8ff",
  E: "#b689ff",
  L: "#ffd45a",
  Mythic: "#ff3f6c",
  Prismatic: "#f1e6ff",
}

const rank = (rarity: Rarity) => RARITIES.indexOf(rarity)
/** E 起王牌带边框流光，L 起破封有竖向柔光、亮相走专属音效 */
const FLOW_FROM = rank("E")
const HIGH_FROM = rank("L")

/** 节奏（ms），和 multi-opener.css 里的动画对齐 */
const ENTER_START = 60
const ENTER_STEP = 80
const ENTER_MS = 620
/** 自动横斩：刀光走完整条（含两端各 6% 的余量）用时；匀速，逐包破封间隔约 90ms */
const BLADE_MS = 520
const BLADE_LEAD = 0.06
/** 全部破封后停一下再翻王牌 */
const SETTLE_PAUSE = 380
const ACE_START = 220
const ACE_STEP = 160
const ACE_MS = 540
const TAP_SLOP = 10
const TRAIL_MAX = 18

/** 每包最好的一张：稀有度高者优先，同档闪卡优先，再同档取靠前的 */
function pickAce(entries: Entry[]): Entry | undefined {
  let best: Entry | undefined = entries[0]
  for (const entry of entries) {
    if (!best) break
    const diff = rank(entry.card.rarity) - rank(best.card.rarity)
    if (diff > 0 || (diff === 0 && entry.card.foil && !best.card.foil)) best = entry
  }
  return best
}

/**
 * 连开 5 包的专属开包层，三幕：
 * 1. 五包扇阵飞入，封口透出各包最高稀有度的微光；
 * 2. 一刀横斩：按住从左往右划过包顶逐包破封（过半松手自动补完），或点一下 / 空格自动横扫；
 * 3. 每包的封面王牌依次翻开，下面是按卡包 / 按稀有度切换的 25 张全景总览。
 * 勾了「跳过动画」或系统减少动态时直接落到第 3 幕的最终画面。
 */
export function MultiPackOpener({
  packs,
  pool,
  bonusCount,
  skip,
  remaining,
  busy,
  checking = false,
  error,
  info,
  onRecheck,
  onAgain,
  onClose,
}: {
  packs: CardData[][]
  pool: PackPool
  bonusCount: number
  skip: boolean
  remaining: number
  busy: boolean
  checking?: boolean
  error: string | null
  /** 不算出错的进展（核对中、已开出）；有 error 时不显示 */
  info?: string | null
  /** 上一次开包还没核对清楚时给：代替「再来 N 包」 */
  onRecheck?: () => void
  onAgain: () => void
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  // 复用每个卡包上下半部相同的包装图。
  const packArt = useMemo(() => <PackArt key={locale} pool={pool} />, [locale, pool])
  const count = packs.length
  const rootRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const [still] = useState(
    () => skip || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  )
  const [phase, setPhase] = useState<Phase>(still ? "reveal" : "ready")
  const [dealing, setDealing] = useState(false)
  const [lootCardsReady, setLootCardsReady] = useState(false)
  const [cut, setCut] = useState<boolean[]>(() => packs.map(() => false))
  const [auto, setAuto] = useState(false)
  const trail = useRef<SVGSVGElement>(null)
  const [flash, setFlash] = useState<{ id: number; color: string } | null>(null)
  const [view, setView] = useState<View>("pack")
  const [inspected, setInspected] = useState<CardData | null>(null)

  const cutRef = useRef(cut)
  const autoRef = useRef(false)
  const finishing = useRef(false)
  const sounded = useRef(false)
  const flashId = useRef(0)
  const timers = useRef<number[]>([])
  const gesture = useRef<{
    id: number
    x0: number
    y0: number
    min: number
    max: number
    centers: number[]
    points: string[]
    moved: boolean
  } | null>(null)

  const { packAces, aces, byPack, groups, tally, total, foilCount } = useMemo(() => {
    const byPack: Entry[][] = packs.map((cards, pack) =>
      cards.map((card, index) => ({ card, pack, index, key: String(card.userCardId ?? `${pack}-${index}`) })),
    )
    // packAces 和卡包一一对齐（扇阵、破封用），aces 去掉空包（结算用）
    const packAces = byPack.map(pickAce)
    const aces = packAces.filter((ace): ace is Entry => ace !== undefined)
    const all = byPack.flat()
    const sorted = [...all].sort(
      (a, b) => rank(b.card.rarity) - rank(a.card.rarity) || a.pack - b.pack || a.index - b.index,
    )
    const map = new Map<Rarity, Entry[]>()
    for (const entry of sorted) {
      const list = map.get(entry.card.rarity) ?? []
      list.push(entry)
      map.set(entry.card.rarity, list)
    }
    const groups = [...map].map(([rarity, list]) => ({ rarity, list }))
    return {
      packAces,
      aces,
      byPack,
      groups,
      tally: groups.map(({ rarity, list }) => ({ rarity, count: list.length })),
      total: all.length,
      foilCount: all.filter(({ card }) => card.foil).length,
    }
  }, [packs])

  const aceKeys = useMemo(() => new Set(aces.map(({ key }) => key)), [aces])
  const hasHigh = aces.some(({ card }) => rank(card.rarity) >= HIGH_FROM)
  const best = aces.reduce<Entry | undefined>(
    (top, entry) => (!top || rank(entry.card.rarity) > rank(top.card.rarity) ? entry : top),
    undefined,
  )
  const armAt = ENTER_START + (count - 1) * ENTER_STEP + ENTER_MS
  const dealEnd = ACE_START + (aces.length - 1) * ACE_STEP + ACE_MS * 0.5
  const settled = phase === "reveal" && !dealing
  const allCut = cut.every(Boolean)
  const canAgain = remaining >= count && !busy

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  function reveal(animated: boolean) {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current.length = 0
    autoRef.current = false
    finishing.current = true
    gesture.current = null
    setAuto(false)
    setPhase("reveal")
    setDealing(animated)
  }

  function tear(index: number) {
    if (cutRef.current[index]) return
    const next = [...cutRef.current]
    next[index] = true
    cutRef.current = next
    setCut(next)
    // 一包比一包高的撕裂声：横斩的速度感靠这串升调
    playSfx("tear", { rate: 0.9 + index * 0.07, volume: 0.85 })
    const ace = packAces[index]
    if (ace && rank(ace.card.rarity) >= HIGH_FROM) {
      playSfx("shine", { rate: 0.96 + index * 0.03 })
      flashId.current += 1
      setFlash({ id: flashId.current, color: GLOW[ace.card.rarity] })
    }
    if (cutRef.current.every(Boolean) && !finishing.current) {
      finishing.current = true
      later(() => reveal(true), SETTLE_PAUSE)
    }
  }

  function startAuto() {
    if (autoRef.current || finishing.current) return
    autoRef.current = true
    setPhase("slashing")
    setAuto(true)
    playSfx("whoosh", { rate: 1.15 })
    // 刀光匀速走过整排：在它经过每包中线的那一刻破封
    packs.forEach((_, index) => {
      if (cutRef.current[index]) return
      const at = ((index + 0.5) / count + BLADE_LEAD) / (1 + BLADE_LEAD * 2)
      later(() => tear(index), at * BLADE_MS)
    })
  }

  /** 点一下 / 空格：没开斩就自动横斩，斩到一半就快进到结算，结算出场中就直接到最终画面 */
  function advance() {
    if (phase === "reveal") {
      if (dealing) setDealing(false)
      return
    }
    if (autoRef.current || finishing.current) reveal(false)
    else startAuto()
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    if (autoRef.current || finishing.current) {
      reveal(false)
      return
    }
    const centers = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".mo-pack")).map((el) => {
      const rect = el.getBoundingClientRect()
      return rect.left + rect.width / 2
    })
    gesture.current = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      min: event.clientX,
      max: event.clientX,
      centers,
      points: [`${event.clientX},${event.clientY}`],
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setPhase("slashing")
    if (trail.current) trail.current.style.display = "none"
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    const { clientX: x, clientY: y } = event
    if (!g.moved && Math.hypot(x - g.x0, y - g.y0) > TAP_SLOP) g.moved = true
    if (!g.moved) return
    g.min = Math.min(g.min, x)
    g.max = Math.max(g.max, x)
    // 轨迹只影响两条折线，破封仍逐点判定，不为每个采样重渲染整排包装。
    g.points.push(`${x},${y}`)
    if (g.points.length > TRAIL_MAX) g.points.shift()
    const svg = trail.current
    if (svg) {
      const points = g.points.join(" ")
      for (const line of svg.children) line.setAttribute("points", points)
      if (svg.style.display) {
        svg.setAttribute("data-live", "")
        svg.style.display = ""
      }
    }
    g.centers.forEach((center, index) => {
      if (center >= g.min && center <= g.max) tear(index)
    })
  }

  function endGesture(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    gesture.current = null
    trail.current?.removeAttribute("data-live")
    if (cancelled || finishing.current) return
    if (!g.moved) {
      startAuto()
      return
    }
    // 划过半数就松手：剩下的由刀光补完
    const done = cutRef.current.filter(Boolean).length
    if (done * 2 > count) startAuto()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (settled || inspected || event.repeat || (event.key !== " " && event.key !== "Enter")) return
    if (event.target instanceof Element && event.target.closest("button")) return
    event.preventDefault()
    advance()
  }

  useModal(rootRef, { active: !inspected, onClose })

  // 第 1 幕：五包错峰飞入，飞完亮出横斩引导轨
  useEffect(() => {
    if (still) return
    playSfx("whoosh")
    packs.forEach((_, index) =>
      playSfx("deal", {
        delay: (ENTER_START + index * ENTER_STEP) / 1000,
        rate: 0.9 + index * 0.05,
        volume: 0.7,
      }),
    )
    const id = window.setTimeout(() => setPhase((p) => (p === "ready" ? "slashing" : p)), armAt)
    return () => window.clearTimeout(id)
  }, [still, packs, armAt])

  useEffect(() => {
    const list = timers.current
    return () => {
      for (const id of list) window.clearTimeout(id)
    }
  }, [])

  // 战利品区本来就在王牌之后才淡入。先保留卡位，给王牌一帧单独提交。
  useEffect(() => {
    if (!dealing || lootCardsReady) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setLootCardsReady(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [dealing, lootCardsReady])

  // 第 3 幕出场：王牌依次翻开，L 以上走专属揭晓音，含 L 以上时最后压轴升级音
  useEffect(() => {
    if (phase !== "reveal" || !dealing) return
    const ids = aces.map(({ card }, index) =>
      window.setTimeout(
        () => {
          if (rank(card.rarity) >= HIGH_FROM) playReveal(card.rarity)
          else playSfx("flip", { rate: 0.94 + index * 0.04, volume: 0.75 })
        },
        ACE_START + index * ACE_STEP + ACE_MS * 0.4,
      ),
    )
    if (hasHigh) ids.push(window.setTimeout(() => playSfx("levelup"), dealEnd + 80))
    ids.push(
      window.setTimeout(() => {
        sounded.current = true
        setDealing(false)
      }, dealEnd + ACE_MS * 0.5),
    )
    return () => ids.forEach((id) => window.clearTimeout(id))
  }, [phase, dealing, aces, hasHigh, dealEnd])

  // 跳过出场（或直接落到结算）时补一声最好那张的揭晓音
  useEffect(() => {
    if (!settled || sounded.current) return
    sounded.current = true
    if (best) playReveal(best.card.rarity)
    if (hasHigh) playSfx("levelup")
  }, [settled, best, hasHigh])

  // 演出时焦点在层本身（空格 / 回车用来推进），结算后交给「收下完成」
  useEffect(() => {
    if (settled) doneRef.current?.focus({ preventScroll: true })
    else rootRef.current?.focus({ preventScroll: true })
  }, [settled])

  const title = t("packs.multi.title", { n: count, m: total })
  const tags = (card: CardData) => (
    <>
      {card.isBonus && <span className="op-haul__tag">{t("packs.haul.mirror")}</span>}
      {card.foil && <span className="op-haul__tag op-haul__tag--foil">{t("packs.haul.foilTag")}</span>}
    </>
  )
  const thumb = ({ card, key }: Entry) => (
    <li
      key={key}
      className="mo-thumb"
      data-ace={aceKeys.has(key) ? "" : undefined}
      style={{ "--c": RARITY_COLOR[card.rarity] } as CSSProperties}
    >
      <button type="button" className="op-haul__card-btn" {...chatCardDrag(card.uuid)} aria-label={card.name} onClick={() => setInspected(card)}>
        <GameCardFace card={cardFromDesk(card)} />
      </button>
      {tags(card)}
    </li>
  )
  const lootThumb = (entry: Entry) =>
    !dealing || lootCardsReady
      ? thumb(entry)
      : <li key={entry.key} className="mo-thumb" data-placeholder aria-hidden />

  return createPortal(
    <div
      ref={rootRef}
      className="op op--flat op--multi"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="op__backdrop" />
      {flash && (
        <i
          key={flash.id}
          className="mo-flash"
          style={{ "--glow": flash.color } as CSSProperties}
          aria-hidden
        />
      )}

      {phase !== "reveal" && (
        <div
          className="mo-stage"
          data-phase={phase}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => endGesture(event, false)}
          onPointerCancel={(event) => endGesture(event, true)}
        >
          <div className="mo-fan">
            {packAces.map((ace, index) => {
              const k = index - (count - 1) / 2
              const rarity = ace?.card.rarity ?? "C"
              return (
                <div
                  key={index}
                  className="mo-pack"
                  role="img"
                  aria-label={t("packs.multi.packNo", { n: index + 1 })}
                  data-tier={TIER[rarity]}
                  data-cut={cut[index] ? "" : undefined}
                  style={{ "--i": index, "--k": k, "--k2": k * k, "--glow": GLOW[rarity] } as CSSProperties}
                >
                  <div className="mo-pack__fly">
                    <i className="mo-pack__bloom" aria-hidden />
                    <div className="mo-pack__body">
                      <div className="mo-pack__lower">{packArt}</div>
                      <div className="mo-pack__top">{packArt}</div>
                      <i className="mo-pack__glow" aria-hidden />
                      <i className="mo-pack__slit" aria-hidden />
                    </div>
                  </div>
                </div>
              )
            })}
            {auto && (
              <div className="mo-blade" aria-hidden>
                <i className="mo-blade__trail" />
                <span className="mo-blade__head"><i /></span>
              </div>
            )}
          </div>
          <p className="mo-stage__hint">{t("packs.multi.slashHint", { n: count })}</p>
          <button
            type="button"
            className="op__btn op__btn--main"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={advance}
          >
            {auto || allCut ? t("packs.multi.skip") : t("packs.multi.slash", { n: count })}
          </button>
        </div>
      )}

      {phase !== "reveal" && (
        <svg ref={trail} className="mo-trail" aria-hidden>
          <polyline className="mo-trail__glow" />
          <polyline className="mo-trail__core" />
        </svg>
      )}

      {phase === "reveal" && (
        <div
          className="mo-reveal"
          data-dealing={dealing ? "" : undefined}
          style={{ "--deal-end": `${dealEnd}ms` } as CSSProperties}
          onClick={dealing ? () => setDealing(false) : undefined}
        >
          <header className="mo-reveal__head">
            <h2>{title}</h2>
            <ul className="op__tally" aria-label={t("opening.tallyAria")}>
              {tally.map(({ rarity, count: n }) => (
                <li key={rarity} style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
                  <i aria-hidden />
                  {rarityName(rarity, locale)}
                  <b className="bk-num">×{n}</b>
                </li>
              ))}
            </ul>
            {(foilCount > 0 || bonusCount > 0) && (
              <p className="mo-reveal__meta">
                {foilCount > 0 && <>{t("packs.foil")} <span className="bk-num">{foilCount}</span> {t("packs.haul.unit")}</>}
                {foilCount > 0 && bonusCount > 0 && " · "}
                {bonusCount > 0 && <>{t("packs.haul.mirror")} <span className="bk-num">{bonusCount}</span> {t("packs.haul.unit")}</>}
              </p>
            )}
          </header>

          <div className="mo-reveal__body">
            <section aria-label={t("packs.multi.aces")}>
              <ol className="mo-aces">
                {aces.map(({ card, key, pack }, order) => {
                  const r = rank(card.rarity)
                  return (
                    <li
                      key={key}
                      className="mo-ace"
                      data-tier={TIER[card.rarity]}
                      data-flow={r >= FLOW_FROM ? "" : undefined}
                      style={{ "--i": order, "--c": RARITY_COLOR[card.rarity], "--glow": GLOW[card.rarity] } as CSSProperties}
                    >
                      <span className="mo-ace__no">{t("packs.multi.packNo", { n: pack + 1 })}</span>
                      <div className="mo-ace__frame">
                        <button
                          type="button"
                          className="op-haul__card-btn" {...chatCardDrag(card.uuid)}
                          aria-label={`${t("packs.multi.packNo", { n: pack + 1 })} · ${card.name}`}
                          onClick={() => setInspected(card)}
                        >
                          <GameCardFace card={cardFromDesk(card)} eager />
                        </button>
                        {tags(card)}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>

            <section className="mo-loot" aria-label={t("packs.multi.loot")}>
              <div className="mo-loot__bar">
                <h3>{t("packs.multi.loot")}</h3>
                <div className="mo-seg" role="group" aria-label={t("packs.multi.viewAria")}>
                  <button type="button" aria-pressed={view === "pack"} onClick={() => setView("pack")}>
                    {t("packs.multi.byPack")}
                  </button>
                  <button type="button" aria-pressed={view === "rarity"} onClick={() => setView("rarity")}>
                    {t("packs.multi.byRarity")}
                  </button>
                </div>
              </div>
              {view === "pack"
                ? byPack.map((entries, pack) => (
                    <div key={pack} className="mo-group">
                      <span className="mo-group__label">{t("packs.multi.packNo", { n: pack + 1 })}</span>
                      <ul className="mo-grid mo-grid--pack" aria-label={t("packs.multi.packNo", { n: pack + 1 })}>
                        {entries.map(lootThumb)}
                      </ul>
                    </div>
                  ))
                : groups.map(({ rarity, list }) => (
                    <div key={rarity} className="mo-group" style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
                      <span className="mo-group__label">
                        <i aria-hidden />
                        {rarityName(rarity, locale)}
                        <b className="bk-num">×{list.length}</b>
                      </span>
                      <ul className="mo-grid" aria-label={rarityName(rarity, locale)}>
                        {list.map(lootThumb)}
                      </ul>
                    </div>
                  ))}
            </section>
          </div>

          <footer className="mo-reveal__foot">
            {dealing && <p className="op__hint" aria-hidden>{t("opening.tapSkip")}</p>}
            {error && <p className="mo-reveal__error" role="alert">{error}</p>}
            {!error && info && <p className="mo-reveal__error is-info" role="status">{info}</p>}
            <div className="op__actions">
              {onRecheck ? (
                <button type="button" className="op__btn" disabled={busy} onClick={onRecheck}>
                  {t("packs.verify.recheck")}
                </button>
              ) : (
                <button type="button" className="op__btn" disabled={!canAgain} onClick={onAgain}>
                  {checking ? t("packs.verify.button") : busy ? t("packs.batching") : t("packs.multi.again", { n: count })}
                </button>
              )}
              <button type="button" ref={doneRef} className="op__btn op__btn--main" onClick={onClose}>
                {t("packs.multi.done")}
              </button>
            </div>
            {!busy && !onRecheck && remaining < count && (
              <p className="mo-reveal__reason">{t("packs.multi.againShort", { n: count, m: remaining })}</p>
            )}
          </footer>
        </div>
      )}

      <button type="button" className="op__close" onClick={onClose} aria-label={t("opening.closeAria")}>
        ×
      </button>
      {inspected && <PulledCardInspectModal card={inspected} onClose={() => setInspected(null)} />}
    </div>,
    document.body,
  )
}
