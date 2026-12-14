import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { GameCardFace } from "@/card/GameCardFace"
import { RewardChips } from "@/flat/ui/Rewards"
import { useT } from "@/i18n/messages"
import { jobName } from "@/i18n/labels"
import type { MailAttachmentLine } from "@choke/shared/mail"
import type { CardFaceData } from "@choke/shared/types"

import { JOB_COLOR } from "@/expedition/metrics"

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
  const t = useT()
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
          <button type="button" className="xp-drawer__close" aria-label={t("common.close")} onClick={onClose}>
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
  const t = useT()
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
            <GameCardFace card={face} />
          </div>
          <div className="xp-squad-card__info">
            <div className="xp-squad-card__name">
              <b title={face.name}>{face.name}</b>
              <span className="xp-squad-card__role" data-main={isMain || undefined}>
                {isMain ? t("drawer.main") : t("drawer.bench")}
              </span>
            </div>
            <span className="xp-squad-card__sub">
              <i style={{ "--c": JOB_COLOR[face.job] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
              {jobName(face.job, t)} · Lv.{face.level}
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
  const t = useT()
  return (
    <>
      <p className="bk-note">{t("drawer.lootNote")}</p>
      {lines.length > 0 ? (
        <RewardChips lines={lines} className="xp-run__reward-chips" />
      ) : (
        <p className="xp-drawer__empty">{t("drawer.lootEmpty")}</p>
      )}
    </>
  )
}

export function ObjectiveList({ items }: { items: { text: string; met: boolean }[] }) {
  const t = useT()
  if (items.length === 0) return <p className="xp-drawer__empty">{t("drawer.objNone")}</p>
  return (
    <ul className="xp-obj-list">
      {items.map((item, index) => (
        <li key={index} data-met={item.met}>
          <span className="xp-obj-list__badge">{item.met ? t("drawer.objMet") : t("drawer.objPending")}</span>
          <p>{item.text}</p>
        </li>
      ))}
    </ul>
  )
}
