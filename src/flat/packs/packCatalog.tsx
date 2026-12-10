import { FiChevronRight } from "react-icons/fi"

import { POOL_META } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import type { GameConfig, PackCatalogEntry } from "@/desk/session/api"
import { packName } from "@/flat/ui/Rewards"
import { useT } from "@/i18n/messages"
import { MYSTERY_PACK_ID } from "@choke/shared/content"

export type PackEntry = PackCatalogEntry & { id: PackPool }
export type PackChoice = PackPool | typeof MYSTERY_PACK_ID

/** 开包页每页最多显示几种卡包，超出用左右翻页 */
export const PACKS_PER_PAGE = 6

/** 库存为 0 的卡包整个隐藏（常驻和活动包都一样）；库存未知时（加载中）先全部显示 */
export function visiblePacks(config: GameConfig | null, counts: Record<string, number> | null) {
  return config?.packs.filter((pack): pack is PackEntry =>
    Object.hasOwn(POOL_META, pack.id) && (counts === null || (counts[pack.id] ?? 0) > 0),
  ) ?? []
}

export function packTotal(counts: Record<string, number> | null) {
  return counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : null
}

export function PackImage({ id, className = "" }: { id: PackChoice; className?: string }) {
  return (
    <span className={`fl-pack-art ${className}`} aria-hidden>
      {id === MYSTERY_PACK_ID ? <i className="backpack-mystery" /> : <PackArt pool={id} />}
    </span>
  )
}

export function PackList({ title, total, choices, selected, onSelect, disabled, inventory }: {
  title: string
  total: number | null
  choices: readonly { id: PackChoice; name?: string; count: number | null; bound?: boolean; claimed?: boolean }[]
  selected: PackChoice | undefined
  onSelect: (id: PackChoice) => void
  disabled?: boolean
  inventory?: boolean
}) {
  const t = useT()
  return (
    <section className={`fl-card fl-pack-list${inventory ? " fl-pack-list--inventory" : ""}`}>
      <header className="fl-card__head">
        <h2 className="fl-card__title">{title}</h2>
        {total !== null && <span className={inventory ? "fl-info" : "fl-card__meta"}>{t(inventory ? "packs.list.total" : "packs.list.stock", { n: total.toLocaleString() })}</span>}
      </header>
      <div className="fl-pack-list__rows" role="group" aria-label={title}>
        {choices.map(({ id, count, bound, claimed }) => (
          <button type="button" className="fl-pack-list__row" key={id} disabled={disabled} aria-pressed={id === selected} onClick={() => onSelect(id)}>
            <PackImage id={id} />
            <b>{packName(id)}</b>
            {bound && <small>{t("packs.list.bound")}</small>}
            {claimed ? <span className="fl-pack-list__count fl-good">{t("packs.heroClaimed")}</span> : (
              <span className="fl-pack-list__count">{count === null ? "—" : `×${count.toLocaleString()}`}</span>
            )}
            {inventory && <FiChevronRight size={14} aria-hidden />}
          </button>
        ))}
      </div>
    </section>
  )
}

export function PackLoadError({ message, retry }: { message: string; retry: () => void }) {
  const t = useT()
  return (
    <div className="fl-card fl-pack-error" role="alert">
      <span>{message}</span>
      <button type="button" className="bk-btn bk-btn--sm" onClick={retry}>{t("common.retry")}</button>
    </div>
  )
}
