import { useMemo } from "react"
import { LuExternalLink } from "react-icons/lu"

import { toFace, type PublicCardDetail } from "@/desk/session/api"
import {
  CardDetailTool,
  CardDetailView,
  cardArchiveRows,
} from "@/flat/cards/CardDetailView"
import { CardFullPageLink } from "@/flat/cards/CardFullPageLink"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import {
  constellationCap,
  isHeroCardId,
  levelCap,
} from "@choke/shared/progression"

/**
 * 聊天里分享的卡读到当前详情后的内容：统一的只读详情，用接口返回的卡直接 toFace。
 * 单独一个文件、由 SharedCardDialog 懒加载，聊天首包不带详情组件。
 * 外壳是 SharedCardDialog 的 FlatDialog（类名 cdv-dialog，给定高度和容器）。
 */
export function SharedCardView({
  detail,
  onLeave,
}: {
  detail: PublicCardDetail
  /** 点了「完整详情」、马上要离开当前页 */
  onLeave: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const { card } = detail
  const face = useMemo(() => toFace(card), [card])
  const hero = isHeroCardId(card.id)
  return (
    <CardDetailView
      fit
      face={face}
      stageKey={card.userCardId}
      levelCap={levelCap(hero)}
      constellationCap={constellationCap(hero)}
      tags={<span className="cdv-tag">当前状态</span>}
      archive={cardArchiveRows(face, {
        t,
        locale,
        obtainedAt: card.obtainedAt ?? null,
        activeTotal: detail.circulation.activeTotal,
      })}
      tools={
        card.profileUrl ? (
          <CardDetailTool
            icon={<LuExternalLink aria-hidden />}
            label={t("cardDetail.tool.osu")}
            text="osu!"
            href={card.profileUrl}
          />
        ) : undefined
      }
      actions={
        card.uuid ? (
          <div className="cdv-actions">
            <div className="cdv-actions__main">
              <CardFullPageLink
                className="arc-btn"
                uuid={card.uuid}
                onLeave={onLeave}
              >
                {t("cardDetail.fullPage")}
              </CardFullPageLink>
            </div>
          </div>
        ) : undefined
      }
    />
  )
}
