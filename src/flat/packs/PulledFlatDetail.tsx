import { useMemo } from "react"

import { cardFromDesk } from "@/desk/lib/cardFace"
import type { CardData } from "@/desk/lib/types"
import { CardDetailDialog, cardArchiveRows } from "@/flat/cards/CardDetailView"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import {
  constellationCap,
  isHeroCardId,
  levelCap,
} from "@choke/shared/progression"

/**
 * 扁平开包的单卡详情：统一的居中详情弹窗，只读。
 * 单独一个文件、由 PulledCardInspectModal 懒加载，拟物桌面开包不会带上扁平详情的代码和样式。
 */
export function PulledFlatDetail({
  card,
  onClose,
}: {
  card: CardData
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const face = useMemo(() => cardFromDesk(card), [card])
  const hero = isHeroCardId(face.id)
  return (
    <CardDetailDialog
      face={face}
      levelCap={levelCap(hero)}
      constellationCap={constellationCap(hero)}
      tags={face.isMirror ? <span className="cdv-tag">MIRROR</span> : undefined}
      archive={cardArchiveRows(face, { t, locale })}
      onClose={onClose}
    />
  )
}
