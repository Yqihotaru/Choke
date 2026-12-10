import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { HudIcon } from "./HudIcon"
import { usePanel } from "./HudPanel"
import "./hud.css"
import "./desk-stage.css"

/** 鼠标点过之后不留焦点环（.ds[data-pointer]） */
const markPointer = (event: ReactPointerEvent<HTMLElement>) => {
  event.currentTarget.dataset.pointer = ""
}

/**
 * 一按键盘就恢复焦点环。听 document 的捕获阶段：
 * 点过板子后焦点常落在外层 .hud-window 或桌面上，按键事件根本不经过 .ds
 */
function usePointerFocus() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const clear = () => {
      const el = ref.current
      if (el) delete el.dataset.pointer
    }
    document.addEventListener("keydown", clear, true)
    return () => document.removeEventListener("keydown", clear, true)
  }, [])
  return ref
}

/**
 * 浮在桌面上的实体板：托盘边框 + 顶栏胶囊 + 圆叉；桌面不压暗、照常能用；按边框或顶栏空白处拖动。
 * 左上一枚面板徽标胶囊，中间 / 右边放钱包、页签之类的胶囊，最右一枚圆形关闭键。
 * 主体放在 children 里；面板自己网格里的空隙要能拖板子，就给那一层加 data-window-grip。
 * 板子尺寸集中在 desk-stage.css 的尺寸表里（按 :has(.ds) 生效），DeskPanels 里给 frame="bare" 即可。
 */
export function DeskStage({
  tag,
  en,
  title,
  subtitle,
  extra,
  center,
  actions,
  className,
  children,
}: {
  /** 徽标里的中文短名：「商店」 */
  tag: string
  /** 徽标里的英文小字：「SHOP」 */
  en: string
  /** 徽标后面的大字（可选） */
  title?: ReactNode
  /** 一句说明，窄了先收起来 */
  subtitle?: ReactNode
  /** 徽标胶囊尾巴上的附加信息（库存、计数……） */
  extra?: ReactNode
  /** 顶栏正中的悬浮胶囊（页签、筛选） */
  center?: ReactNode
  /** 关闭键左边的悬浮胶囊（钱包、工具） */
  actions?: ReactNode
  className?: string
  children: ReactNode
}) {
  const panel = usePanel()
  const rootRef = usePointerFocus()
  const rootClass = className ? `ds ${className}` : "ds"
  return (
    // section + aria-label：板内的 <header> 只属于这块板，不会被读成整页的 banner
    <section
      ref={rootRef}
      className={rootClass}
      aria-label={tag}
      data-window-grip
      onPointerDownCapture={markPointer}
    >
      <header className="ds-top" data-window-grip="deep">
        <div className="ds-badge">
          <span className="ds-badge__tag">
            <b>{tag}</b>
            <em>{en}</em>
          </span>
          {title != null && <b className="ds-badge__name">{title}</b>}
          {subtitle != null && (
            <span className="ds-badge__note">{subtitle}</span>
          )}
          {extra != null && <span className="ds-badge__extra">{extra}</span>}
        </div>
        <div className="ds-center">{center}</div>
        <div className="ds-tools">
          {actions}
          <button
            type="button"
            className="ds-close"
            aria-label={`关闭${tag}`}
            title="关闭（Esc）"
            data-sfx="none"
            data-tutorial-id="hud-close"
            onClick={panel.close}
          >
            <HudIcon name="close" />
          </button>
        </div>
      </header>
      <div className="ds-main" data-window-grip>
        {children}
      </div>
    </section>
  )
}
