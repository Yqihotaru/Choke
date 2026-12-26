import { POOL_META } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import type { GameConfig, PackCatalogEntry } from "@/desk/session/api"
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

export function PackImage({ id, className = "" }: { id: PackChoice; className?: string }) {
  return (
    <span className={`fl-pack-art ${className}`} aria-hidden>
      {id === MYSTERY_PACK_ID ? <i className="backpack-mystery" /> : <PackArt pool={id} />}
    </span>
  )
}

export function PackLoadError({ message, retry, label }: { message: string; retry: () => void; label?: string }) {
  const t = useT()
  return (
    <div className="fl-card fl-pack-error" role="alert">
      <span>{message}</span>
      <button type="button" className="bk-btn bk-btn--sm" onClick={retry}>{label ?? t("common.retry")}</button>
    </div>
  )
}
