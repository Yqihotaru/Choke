import { LuChevronRight } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { NavEntry, useBadges } from "@/flat/Nav"
import { NAV_ICONS } from "@/flat/nav-icons"
import { MORE_ITEMS } from "@/flat/nav-items"
import { useT } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"

import "./more.css"

/** 「更多」：窄屏底部标签放不下的入口都在这里；宽屏从地址也能进来 */
export function MorePage() {
  const { progress } = useFlat()
  const badges = useBadges()
  const t = useT()
  return (
    <div className="fl-page more-page">
      <div className="fl-page__head">
        <h1 className="fl-page__title">{t("nav.more")}</h1>
      </div>
      <div className="more-grid ui-stagger">
        {MORE_ITEMS.map((item) => {
          const badge = badges[item.id]
          const lock = item.feature ? featureLockHint(item.feature, progress) : null
          const Icon = NAV_ICONS[item.id]
          return (
            <NavEntry key={item.id} item={item} className="fl-card more-entry">
              {Icon && (
                <span className="more-entry__icon" aria-hidden>
                  <Icon />
                </span>
              )}
              <span className="more-entry__text">
                <span className="more-entry__head">
                  <b>{t(item.labelKey)}</b>
                  {badge && (
                    <span className={`fl-nav__badge ${badge.good ? "fl-nav__badge--good" : ""}`}>
                      {badge.text}
                    </span>
                  )}
                </span>
                <span className="bk-note">{lock ?? t(item.hintKey)}</span>
              </span>
              <LuChevronRight className="more-entry__go" aria-hidden />
            </NavEntry>
          )
        })}
      </div>
    </div>
  )
}
