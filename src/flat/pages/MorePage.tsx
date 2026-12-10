import type { CSSProperties } from "react"
import { LuArrowUpRight, LuChevronRight, LuLock } from "react-icons/lu"

import { unlockLevelOf } from "@choke/shared/unlocks"

import { useFlat } from "@/flat/context"
import { NavEntry, useBadges } from "@/flat/Nav"
import { NAV_ICONS } from "@/flat/nav-icons"
import { MORE_ITEMS } from "@/flat/nav-items"
import { useT } from "@/i18n/messages"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"

import "./more.css"

/**
 * 「更多」：窄屏底部标签放不下的入口都在这里；宽屏从地址也能进来。
 * 页名在顶栏的斜杠面包屑里，这里不再放大标题。每格一个模块：主题色图标座、名字、角标、一句话；
 * 锁着的写还差什么（等级锁再给一条等级进度），整页跳走的（种植园、账号、拟物桌面）箭头朝右上
 */
export function MorePage() {
  const { progress } = useFlat()
  const badges = useBadges()
  const t = useT()
  return (
    <section className="arc-page more-page" aria-label={t("nav.more")}>
      <div className="more-grid arc-stagger">
        {MORE_ITEMS.map((item) => {
          const badge = badges[item.id]
          const lock = item.feature
            ? featureLockHint(item.feature, progress)
            : null
          const lockTag =
            lock && item.feature ? featureLockTag(item.feature, progress) : null
          const need = lock && item.feature ? unlockLevelOf(item.feature) : 0
          const levelGap = need > progress.level
          const Icon = NAV_ICONS[item.id]
          const ready = !lock && badge?.good
          // 主题色按模块 id 写在 more.css 里（more-entry--supply 这样），和顶栏面包屑的颜色对得上
          const className = [
            "arc-panel arc-panel--interactive more-entry",
            `more-entry--${item.id}`,
            ready && "arc-panel--accent",
          ]
            .filter(Boolean)
            .join(" ")
          return (
            <NavEntry key={item.id} item={item} className={className}>
              <span className="more-entry__seat" aria-hidden>
                {Icon && <Icon />}
              </span>
              <span className="more-entry__text">
                <span className="more-entry__head">
                  <b>{t(item.labelKey)}</b>
                  {lockTag ? (
                    <span className="arc-pill arc-pill--purple more-entry__tag">
                      <LuLock aria-hidden />
                      {lockTag}
                    </span>
                  ) : (
                    badge && (
                      <span
                        className={
                          badge.good
                            ? "arc-seg__badge arc-seg__badge--good"
                            : "arc-seg__badge"
                        }
                      >
                        {badge.text}
                      </span>
                    )
                  )}
                </span>
                <span className="more-entry__hint">
                  {lock ?? t(item.hintKey)}
                </span>
                {levelGap && (
                  // 只是给眼睛看的等级进度，文字上一行已经写了解锁条件
                  <span
                    className="arc-meter arc-meter--purple more-entry__meter"
                    aria-hidden
                    style={
                      {
                        "--meter": `${(progress.level / need) * 100}%`,
                      } as CSSProperties
                    }
                  >
                    <span className="arc-meter__fill" />
                  </span>
                )}
              </span>
              {item.route ? (
                <LuChevronRight className="more-entry__go" aria-hidden />
              ) : (
                <LuArrowUpRight className="more-entry__go" aria-hidden />
              )}
            </NavEntry>
          )
        })}
      </div>
    </section>
  )
}
