import type { ReactNode } from "react"

import { HudIcon, type HudIconName } from "./HudIcon"
import "./hud-parts.css"

/**
 * 各面板共用的小件，长相和卡牌详情试点一致：
 * 区块小标题、数据条、页签、"为什么按不了"、空状态。
 * 面板只管摆，不各自再画一套。
 */

/** 区块小标题：圆角小图标块 + 标题 + 细线，右边可以放一句补充 */
export function HudSection({
  icon,
  title,
  aside,
}: {
  icon: HudIconName
  title: string
  aside?: ReactNode
}) {
  return (
    <div className="hud-sec">
      <span className="hud-sec__icon" aria-hidden>
        <HudIcon name={icon} />
      </span>
      <h3>{title}</h3>
      {aside != null && <span className="hud-sec__aside">{aside}</span>}
    </div>
  )
}

/** 数据条：一条圆角暗带，几个数字并排，格子之间细线分隔 */
export function HudStats({ children }: { children: ReactNode }) {
  return <dl className="hud-stats">{children}</dl>
}

export function HudStat({
  icon,
  label,
  tone,
  children,
}: {
  icon?: HudIconName
  label: string
  /** 金币用金色、灵魂结晶用粉色 */
  tone?: "gold" | "pink"
  children: ReactNode
}) {
  return (
    <div className="hud-stat" data-tone={tone}>
      <dt>
        {icon && <HudIcon name={icon} />}
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

export interface HudTabItem<T extends string> {
  id: T
  label: string
  icon?: HudIconName
  /** 角标：数量或一个提示点（true） */
  badge?: number | boolean
  /** 读屏念的完整名字（角标、进度这些数字要说清是什么时用） */
  ariaLabel?: string
}

/** 页签：一排圆角键，选中的实心粉带底边 */
export function HudTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
}: {
  tabs: readonly HudTabItem<T>[]
  value: T
  onChange: (id: T) => void
  label: string
  /** 给 aria-controls 用：页签 id = `${idPrefix}-tab-${id}`，内容 id = `${idPrefix}-${id}` */
  idPrefix: string
}) {
  const move = (from: number, step: number) => {
    const next = tabs[(from + step + tabs.length) % tabs.length]
    if (!next) return
    onChange(next.id)
    document.getElementById(`${idPrefix}-tab-${next.id}`)?.focus()
  }
  return (
    <div className="hud-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const selected = tab.id === value
        return (
          <button
            key={tab.id}
            id={`${idPrefix}-tab-${tab.id}`}
            type="button"
            role="tab"
            className="hud-tab"
            aria-selected={selected}
            aria-label={tab.ariaLabel}
            aria-controls={`${idPrefix}-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") move(index, 1)
              else if (event.key === "ArrowLeft") move(index, -1)
              else return
              event.preventDefault()
            }}
          >
            {tab.icon && <HudIcon name={tab.icon} />}
            <span>{tab.label}</span>
            {tab.badge === true && <i className="hud-tab__dot" aria-hidden />}
            {typeof tab.badge === "number" && tab.badge > 0 && (
              <small className="hud-tab__badge">{tab.badge}</small>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** 按不了的原因和下一步，紧贴在按钮旁边 */
export function HudReason({
  children,
  tone = "dim",
}: {
  children: ReactNode
  tone?: "dim" | "bad"
}) {
  return (
    <p className="hud-reason" data-tone={tone}>
      <HudIcon name={tone === "bad" ? "warn" : "lock"} />
      <span>{children}</span>
    </p>
  )
}

/** 空状态：图标 + 一句话 + 下一步该干什么（可选按钮） */
export function HudEmpty({
  icon,
  title,
  children,
}: {
  icon: HudIconName
  title: string
  children?: ReactNode
}) {
  return (
    <div className="hud-empty">
      <span className="hud-empty__icon" aria-hidden>
        <HudIcon name={icon} />
      </span>
      <b>{title}</b>
      {children}
    </div>
  )
}
