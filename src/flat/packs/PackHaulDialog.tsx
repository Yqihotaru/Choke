import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"

import { playReveal, playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES } from "@/card/types"
import { cardFromDesk } from "@/desk/lib/cardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { CardData, PackPool, Rarity } from "@/desk/lib/types"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { useModal } from "@/ui/useModal"
import { PulledCardInspectModal } from "./PulledCardInspectModal"

import "@/desk/opening/opener.css"
import "./packs.css"

export interface PackHaul {
  cards: CardData[]
  bonusCount: number
  packs: number
  pool: PackPool
  skip: boolean
}

/** 高光只放 E 及以上,最多 6 张;一张都没有时放最好的 3 张 */
const HIGHLIGHT_FROM = RARITIES.indexOf("E")
const HIGHLIGHT_MAX = 6
const HIGHLIGHT_FALLBACK = 3
/** 结尾换隆重音效的档位 */
const FINALE_FROM = RARITIES.indexOf("L")
/** 出场节奏（ms），和 packs.css 里 .op--haul[data-intro] 的动画对齐 */
const DEAL_START = 280
const DEAL_STEP = 110
const DEAL_MS = 420
const FADE_MS = 300
const COUNT_MS = 700

const rank = (rarity: Rarity) => RARITIES.indexOf(rarity)
const keyOf = (card: CardData, index: number) => card.userCardId ?? `${card.cardId ?? card.name}-${index}`

/**
 * 连开后的整批结算：和单包同一层暗色开包层。
 * 顶部总账 → 本次高光（大卡面依次发出，最好的一张最后）→ 其余卡按稀有度分组，低档默认收起。
 * 出场时点一下或按空格直接到最终画面；只有卡区滚动。
 */
export function PackHaulDialog({
  haul,
  remaining,
  onClose,
  onAgain,
}: {
  haul: PackHaul
  remaining: number
  onClose: () => void
  onAgain: () => void
}) {
  const { cards, packs, bonusCount } = haul
  const t = useT()
  const locale = useLocale()
  const rootRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const [intro, setIntro] = useState(
    () => !haul.skip && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  )
  const [progress, setProgress] = useState(0)
  const [inspected, setInspected] = useState<CardData | null>(null)

  const { highlights, groups, tally } = useMemo(() => {
    const sorted = cards
      .map((card, index) => ({ card, index }))
      .sort((a, b) => rank(b.card.rarity) - rank(a.card.rarity) || a.index - b.index)
    const top = sorted.filter(({ card }) => rank(card.rarity) >= HIGHLIGHT_FROM).slice(0, HIGHLIGHT_MAX)
    const highlights = top.length > 0 ? top : sorted.slice(0, HIGHLIGHT_FALLBACK)
    const picked = new Set(highlights)
    const byRarity = new Map<Rarity, typeof sorted>()
    for (const entry of sorted) {
      if (picked.has(entry)) continue
      const list = byRarity.get(entry.card.rarity) ?? []
      list.push(entry)
      byRarity.set(entry.card.rarity, list)
    }
    const groups = [...byRarity].map(([rarity, list]) => ({ rarity, list }))
    const counts = new Map<Rarity, number>()
    for (const card of cards) counts.set(card.rarity, (counts.get(card.rarity) ?? 0) + 1)
    const tally = [...RARITIES].reverse().flatMap((rarity) => {
      const count = counts.get(rarity) ?? 0
      return count > 0 ? [{ rarity, count }] : []
    })
    return { highlights, groups, tally }
  }, [cards])

  const [open, setOpen] = useState(
    () => new Set(groups.filter(({ rarity }) => rank(rarity) >= HIGHLIGHT_FROM).map(({ rarity }) => rarity)),
  )
  const foilCount = cards.filter((card) => card.foil).length
  const canAgain = remaining >= packs
  const dealEnd = DEAL_START + highlights.length * DEAL_STEP
  const best = highlights[0]?.card

  // 出场：发高光卡的声音跟着动画走；跳过时一起取消
  useEffect(() => {
    if (!intro) return
    playSfx("whoosh")
    const timers = highlights.map((_, index) =>
      window.setTimeout(
        () => playSfx("deal", { rate: 0.92 + index * 0.04, volume: 0.7 }),
        DEAL_START + (highlights.length - 1 - index) * DEAL_STEP,
      ),
    )
    timers.push(window.setTimeout(() => setIntro(false), Math.max(dealEnd + DEAL_MS, dealEnd + FADE_MS, COUNT_MS)))
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [intro, highlights, dealEnd])

  // 总账数字从 0 跳到最终数量
  useEffect(() => {
    if (!intro) return
    let frame = 0
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / COUNT_MS)
      setProgress(p)
      if (p < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [intro])

  useModal(rootRef, { onClose })

  // 出场时空格只用来跳过，结算后把焦点交给「完成」。
  useEffect(() => {
    if (intro) {
      rootRef.current?.focus({ preventScroll: true })
      return
    }
    if (best) playReveal(best.rarity)
    if (best && rank(best.rarity) >= FINALE_FROM) playSfx("levelup")
    doneRef.current?.focus({ preventScroll: true })
  }, [intro, best])

  useEffect(() => {
    if (!intro) return
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || (event.key !== " " && event.key !== "Enter")) return
      if (event.target instanceof Element && event.target.closest("button, summary")) return
      event.preventDefault()
      setIntro(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [intro])

  const shown = (count: number) => (intro ? Math.round(count * progress) : count)
  const tags = (card: CardData) => (
    <>
      {card.isBonus && <span className="op-haul__tag">{t("packs.haul.mirror")}</span>}
      {card.foil && <span className="op-haul__tag op-haul__tag--foil">{t("packs.haul.foilTag")}</span>}
    </>
  )
  const title = t("packs.haul.title", { n: packs, m: cards.length })

  return createPortal(
    <div
      ref={rootRef}
      className="op op--flat op--haul"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      data-intro={intro ? "" : undefined}
      style={{ "--deal-end": `${dealEnd}ms` } as CSSProperties}
      onClick={intro ? () => setIntro(false) : undefined}
    >
      <div className="op__backdrop" />
      <div className="op-haul">
        <header className="op-haul__head">
          <h2>{title}</h2>
          <ul className="op__tally" aria-label={t("opening.tallyAria")}>
            {tally.map(({ rarity, count }) => (
              <li key={rarity} style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
                <i aria-hidden />
                {rarityName(rarity, locale)}
                <b className="bk-num">×{shown(count)}</b>
              </li>
            ))}
          </ul>
          {(foilCount > 0 || bonusCount > 0) && (
            <p className="op-haul__meta">
              {foilCount > 0 && <>{t("packs.foil")} <span className="bk-num">{foilCount}</span> {t("packs.haul.unit")}</>}
              {foilCount > 0 && bonusCount > 0 && " · "}
              {bonusCount > 0 && <>{t("packs.haul.mirror")} <span className="bk-num">{bonusCount}</span> {t("packs.haul.unit")}</>}
            </p>
          )}
        </header>

        <div className="op-haul__body">
          <section aria-label={t("packs.haul.best")}>
            <h3 className="op-haul__label">{t("packs.haul.best")}</h3>
            <ul className="op-haul__best">
              {highlights.map(({ card, index }, order) => (
                <li
                  key={keyOf(card, index)}
                  className={order === 0 ? "is-best" : undefined}
                  style={{ "--c": RARITY_COLOR[card.rarity], "--d": highlights.length - 1 - order } as CSSProperties}
                >
                  <button
                    type="button"
                    className="op-haul__card-btn"
                    aria-label={card.name}
                    onClick={() => setInspected(card)}
                  >
                    <GameCardFace card={cardFromDesk(card)} eager />
                  </button>
                  {tags(card)}
                </li>
              ))}
            </ul>
          </section>

          {groups.length > 0 && (
            <section className="op-haul__rest" aria-label={t("packs.haul.rest")}>
              {groups.map(({ rarity, list }) => (
                <details
                  key={rarity}
                  open={open.has(rarity)}
                  onToggle={(event) => {
                    const isOpen = event.currentTarget.open
                    setOpen((prev) => {
                      if (prev.has(rarity) === isOpen) return prev
                      const next = new Set(prev)
                      if (isOpen) next.add(rarity)
                      else next.delete(rarity)
                      return next
                    })
                  }}
                >
                  <summary style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
                    <i aria-hidden />
                    {rarityName(rarity, locale)}
                    <b className="bk-num">×{list.length}</b>
                  </summary>
                  {/* 收起的组不挂卡面：上百张缩略图只在展开时才画 */}
                  {open.has(rarity) && (
                    <ul className="op-haul__grid" aria-label={t("packs.haul.aria")}>
                      {list.map(({ card, index }) => (
                        <li key={keyOf(card, index)} style={{ "--c": RARITY_COLOR[card.rarity] } as CSSProperties}>
                          <button
                            type="button"
                            className="op-haul__card-btn"
                            aria-label={card.name}
                            onClick={() => setInspected(card)}
                          >
                            <GameCardFace card={cardFromDesk(card)} thumbnail />
                          </button>
                          {tags(card)}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              ))}
            </section>
          )}
        </div>

        <footer className="op-haul__foot">
          {intro && <p className="op__hint" aria-hidden>{t("opening.tapSkip")}</p>}
          <div className="op__actions">
            {canAgain && (
              <button type="button" className="op__btn" onClick={onAgain}>
                {t("packs.haul.again", { n: packs })}
              </button>
            )}
            <button type="button" ref={doneRef} className="op__btn op__btn--main" onClick={onClose}>
              {t("packs.haul.close")}
            </button>
          </div>
        </footer>
      </div>
      <button type="button" className="op__close" onClick={onClose} aria-label={t("opening.closeAria")}>
        ×
      </button>
      {inspected && <PulledCardInspectModal card={inspected} onClose={() => setInspected(null)} />}
    </div>,
    document.body,
  )
}
