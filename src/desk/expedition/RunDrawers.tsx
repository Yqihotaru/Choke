import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { GameCardFace } from "@/card/GameCardFace"
import { RewardChips } from "@/desk/ui/Rewards"
import { JOB_COLOR, JOB_LABEL } from "@/flat/expedition/metrics"
import type { MailAttachmentLine } from "@choke/shared/mail"
import type { CardFaceData } from "@choke/shared/types"

export type DrawerId = "squad" | "loot" | "objectives"

/** 底部升起（队伍）或右侧滑出（战利品 / 目标）的抽屉；Esc、点遮罩关闭 */
export function Drawer({
  side,
  title,
  meta,
  onClose,
  children,
}: {
  side: "bottom" | "right"
  title: string
  meta?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])
  return (
    <div className="xp-drawer" data-side={side}>
      <div className="xp-drawer__scrim" onClick={onClose} aria-hidden />
      <div className="xp-drawer__panel" role="dialog" aria-label={title} tabIndex={-1} ref={panelRef}>
        <header className="xp-drawer__head">
          <h2>{title}</h2>
          {meta && <div className="xp-drawer__meta">{meta}</div>}
          <button type="button" className="xp-drawer__close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="xp-drawer__body">{children}</div>
      </div>
    </div>
  )
}

export interface SquadCard {
  userCardId: number
  face: CardFaceData
  hp: number
  bp: number
  isMain: boolean
}

/** 出征卡池：只读。上场阵容在每场战斗前的选阵里定 */
export function SquadGrid({ cards }: { cards: SquadCard[] }) {
  return (
    <div className="xp-squad-grid" data-no-light>
      {cards.map(({ userCardId, face, hp, bp, isMain }, index) => (
        <article
          className="xp-squad-card"
          key={userCardId}
          data-main={isMain || undefined}
          style={{ animationDelay: `${index * 45}ms` }}
        >
          <div className="xp-squad-card__art">
            <GameCardFace card={face} thumbnail />
          </div>
          <div className="xp-squad-card__info">
            <div className="xp-squad-card__name">
              <b title={face.name}>{face.name}</b>
              <span className="xp-squad-card__role" data-main={isMain || undefined}>
                {isMain ? "主力" : "备选"}
              </span>
            </div>
            <span className="xp-squad-card__sub">
              <i style={{ "--c": JOB_COLOR[face.job] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
              {JOB_LABEL[face.job] ?? face.job} · Lv.{face.level}
            </span>
            <div className="xp-squad-card__nums bk-num">
              <span className="xp-squad-card__hp">HP +{hp.toLocaleString("en-US")}</span>
              <span>BP {bp.toLocaleString("en-US")}</span>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

export function LootList({ lines }: { lines: MailAttachmentLine[] }) {
  return (
    <>
      <p className="bk-note">途中累计的战利品在结算时统一发放；放弃远征不会获得。</p>
      {lines.length > 0 ? (
        <RewardChips lines={lines} className="xp-run__reward-chips" />
      ) : (
        <p className="xp-drawer__empty">还没有收获，继续探索吧。</p>
      )}
    </>
  )
}

export function ObjectiveList({ items }: { items: { text: string; met: boolean }[] }) {
  if (items.length === 0) return <p className="xp-drawer__empty">本图以战斗总星数评星，无需额外达成目标。</p>
  return (
    <ul className="xp-obj-list">
      {items.map((item, index) => (
        <li key={index} data-met={item.met}>
          <span className="xp-obj-list__badge">{item.met ? "已达成 ✓" : "进行中"}</span>
          <p>{item.text}</p>
        </li>
      ))}
    </ul>
  )
}
