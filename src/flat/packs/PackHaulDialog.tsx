import { useMemo, type CSSProperties } from "react"

import { RARITY_LABEL } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES } from "@/card/types"
import { cardFromDesk } from "@/desk/lib/cardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { CardData, PackPool } from "@/desk/lib/types"
import { FlatDialog } from "@/flat/ui/FlatDialog"

import "./packs.css"

export interface PackHaul {
  cards: CardData[]
  bonusCount: number
  packs: number
  pool: PackPool
}

/**
 * 连开后的整批结算：先给稀有度总账，再按稀有度从高到低铺卡面。
 * 单开仍然走 PackOpener 的逐张演出；这里只负责“开了很多包之后爽一下”。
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
  const sorted = useMemo(
    () => [...cards].sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity)),
    [cards],
  )
  const counts = useMemo(() => {
    const out = new Map<string, number>()
    for (const card of cards) out.set(card.rarity, (out.get(card.rarity) ?? 0) + 1)
    return out
  }, [cards])
  const foilCount = cards.filter((card) => card.foil).length
  const canAgain = remaining >= packs

  return (
    <FlatDialog title={`开包结果 · ${packs} 包`} onClose={onClose} className="fl-haul-dialog">
      <div className="fl-haul__summary">
        <div className="fl-haul__rarities">
          {[...RARITIES].reverse().map((rarity) => {
            const count = counts.get(rarity) ?? 0
            if (count === 0) return null
            return (
              <span
                key={rarity}
                className="fl-haul__rarity"
                style={{ "--rarity-color": RARITY_COLOR[rarity] } as CSSProperties}
              >
                {RARITY_LABEL[rarity]}
                <b className="bk-num">×{count}</b>
              </span>
            )
          })}
        </div>
        <p className="bk-note fl-haul__meta">
          共 <span className="bk-num">{cards.length}</span> 张
          {foilCount > 0 && <> · 闪卡 <span className="bk-num">{foilCount}</span> 张</>}
          {bonusCount > 0 && <> · 镜像 <span className="bk-num">{bonusCount}</span> 张</>}
        </p>
      </div>
      <ul className="fl-haul__grid" aria-label="开出的卡牌">
        {sorted.map((card, index) => (
          <li
            key={card.userCardId ?? `${card.cardId ?? card.name}-${index}`}
            className={`fl-haul__card${index === 0 ? " is-best" : ""}`}
            style={{ "--rarity-color": RARITY_COLOR[card.rarity] } as CSSProperties}
          >
            <GameCardFace card={cardFromDesk(card)} thumbnail eager />
            {card.isBonus && <span className="fl-haul__tag">镜像</span>}
            {card.foil && <span className="fl-haul__tag fl-haul__tag--foil">闪</span>}
          </li>
        ))}
      </ul>
      <div className="fl-haul__actions">
        {canAgain && (
          <button type="button" className="bk-btn" onClick={onAgain}>
            再开 {packs} 包
          </button>
        )}
        <button type="button" className="bk-btn bk-btn--main" onClick={onClose}>
          收下
        </button>
      </div>
    </FlatDialog>
  )
}
