import type { PackPool } from "@/desk/lib/types"

/** 扁平开包台主题氛围光晕 */
export function PacksBackdrop({ pool }: { pool: PackPool }) {
  return <div className="fl-gacha__ambient" data-pool={pool} aria-hidden="true" />
}
