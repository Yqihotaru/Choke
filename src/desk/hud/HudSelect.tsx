import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import { HudIcon } from "./HudIcon"
import "./hud-select.css"

/**
 * 面板里的下拉：替掉原生 <select>（原生弹出的列表没法上样式）。
 * 列表 portal 到 body 并放进顶层（面板窗口可能带 transform / contain，fixed 会错位；
 * <dialog> 弹窗在顶层，普通 portal 会被它盖住；按钮在模态 dialog 里时挂进那个 dialog，外面是 inert 的），
 * 长列表可以打字查找；选项可以带图标（国旗等）和右侧小字（数量等）。
 */

export interface HudOption<T extends string> {
  value: T
  label: string
  /** 左边的小图（国旗、属性图标…） */
  icon?: ReactNode
  /** 右边的灰色小字（数量、补充说明） */
  hint?: string
  /** 分组标题：相邻同组的选项归在一起 */
  group?: string
  /** 查找时额外匹配的词（英文名、代码…） */
  keywords?: string
}

/** 外部点击 / Esc 处理器用它认出「点在下拉列表里」，免得把外层浮层一起关掉 */
export const HUD_SELECT_LIST_ATTR = "data-hud-select-list"

export function isInHudSelectList(target: EventTarget | null) {
  return (
    target instanceof Element && !!target.closest(`[${HUD_SELECT_LIST_ATTR}]`)
  )
}

interface Place {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight: number
}

/**
 * 按钮所在那块底板的底色：往上找第一个有底色的祖先。
 * 列表 portal 到 body 读不到面板里的变量（比如卡册浮层的 --bk-paper），
 * 直接抄过去，列表和它从哪弹出来的那块板同一个颜色。
 */
function surfaceOf(el: HTMLElement | null): Surface | null {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    const image = style.backgroundImage
    const color = style.backgroundColor
    // 半透明的底色（板子上叠的一层淡淡的白）不算底板：照抄会让列表透出后面的卡；继续往上找
    const alpha = /(?:,|\/)\s*([\d.]+)\s*\)$/.exec(color)?.[1]
    const solid =
      color !== "transparent" && (alpha === undefined || Number(alpha) >= 0.9)
    if (solid || (image && image !== "none")) {
      return { backgroundColor: color, backgroundImage: image }
    }
  }
  return null
}

interface Surface {
  backgroundColor: string
  backgroundImage: string
}

const GAP = 6
const MARGIN = 12
const MAX_LIST = 360

interface HudSelectBase<T extends string> {
  options: readonly HudOption<T>[]
  /** 读屏念的名字 */
  label: string
  className?: string
  searchable?: boolean
  searchPlaceholder?: string
  /** 列表最窄多宽（按钮更窄时列表照样展开到这么宽） */
  minWidth?: number
  /** 查找框下面的一排筛选（由调用方管状态，配合 visible 用） */
  toolbar?: ReactNode
  /** 列表里只列哪些选项；按钮上显示的已选项不受影响 */
  visible?: (option: HudOption<T>) => boolean
  /** 按钮跟旁边的输入框一个类：旁边是 bk-input 就用 book（bk-select），是 hud-input 就用 hud */
  look?: "hud" | "book"
}

/** 单选：选一个就收起 */
interface HudSelectSingle<T extends string> extends HudSelectBase<T> {
  multiple?: false
  value: T
  onChange: (value: T) => void
}

/**
 * 多选：点一项勾上 / 去掉，列表不收；值为 "" 的那一项（「全部」）表示清空。
 * 按钮上显示选中的那一个，或「第一个 等 N 个」。
 */
interface HudSelectMultiple<T extends string> extends HudSelectBase<T> {
  multiple: true
  value: readonly T[]
  onChange: (value: T[]) => void
}

export function HudSelect<T extends string>(
  props: HudSelectSingle<T> | HudSelectMultiple<T>
) {
  const {
    options,
    label,
    className,
    searchable = false,
    searchPlaceholder = "输入以查找…",
    minWidth = 200,
    toolbar,
    visible,
    look = "hud",
  } = props
  const values: readonly T[] = props.multiple ? props.value : [props.value]
  const isChecked = (option: HudOption<T>) =>
    props.multiple
      ? option.value === ""
        ? props.value.length === 0
        : props.value.includes(option.value)
      : option.value === props.value
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState<Place | null>(null)
  /** 按钮在书页里：弹层的查找框跟着用书页输入框的形状 */
  const [inBook, setInBook] = useState(false)
  const [surface, setSurface] = useState<Surface | null>(null)
  /** 列表挂在哪：按钮在模态 <dialog> 里就挂进那个 dialog（外面的节点会被设成 inert，点不到） */
  const [host, setHost] = useState<HTMLElement | null>(null)

  const picked = props.multiple
    ? options.filter(
        (option) => option.value !== "" && values.includes(option.value)
      )
    : options.filter((option) => option.value === props.value)
  const selected: HudOption<T> | undefined =
    picked.length === 0
      ? options.find((option) => option.value === "")
      : picked.length === 1
        ? picked[0]
        : { ...picked[0]!, label: `${picked[0]!.label} 等 ${picked.length} 个` }

  const pool = useMemo(
    () => (visible ? options.filter(visible) : options),
    [options, visible]
  )

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return pool
    return pool.filter((option) =>
      `${option.label} ${option.keywords ?? ""} ${option.value}`
        .toLowerCase()
        .includes(q)
    )
  }, [pool, query])
  // 筛选一变列表可能变短，当前项别越界
  const current = Math.min(active, shown.length - 1)

  const close = (refocus = true) => {
    setOpen(false)
    setQuery("")
    if (refocus) triggerRef.current?.focus()
  }

  const openList = () => {
    const index = pool.findIndex((option) => isChecked(option))
    setActive(Math.max(0, index))
    setQuery("")
    setInBook(!!triggerRef.current?.closest(".card-book"))
    setSurface(surfaceOf(triggerRef.current))
    setHost(triggerRef.current?.closest("dialog") ?? null)
    setOpen(true)
  }

  const choose = (option: HudOption<T> | undefined) => {
    if (!option) return
    if (props.multiple) {
      // 多选：勾上 / 去掉，列表留着接着选；「全部」清空
      const current = props.value
      props.onChange(
        option.value === ""
          ? []
          : current.includes(option.value)
            ? current.filter((item) => item !== option.value)
            : [...current, option.value]
      )
      return
    }
    if (option.value !== props.value) props.onChange(option.value)
    close()
  }

  // 按钮在哪就贴在哪：下方放不下且上方更宽敞时往上翻
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const below = window.innerHeight - rect.bottom - GAP - MARGIN
      const above = rect.top - GAP - MARGIN
      const up = below < 220 && above > below
      const width = Math.max(rect.width, minWidth)
      const left = Math.min(
        Math.max(MARGIN, rect.left),
        window.innerWidth - width - MARGIN
      )
      setPlace(
        up
          ? {
              left,
              width,
              bottom: window.innerHeight - rect.top + GAP,
              maxHeight: Math.min(MAX_LIST, above),
            }
          : {
              left,
              width,
              top: rect.bottom + GAP,
              maxHeight: Math.min(MAX_LIST, below),
            }
      )
    }
    measure()
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [open, minWidth])

  // 打开后把焦点交给查找框或列表
  useEffect(() => {
    if (!open || !place) return
    if (searchable) searchRef.current?.focus()
    else listRef.current?.focus()
  }, [open, place, searchable])

  // 点外面收起（不抢焦点，让点到的东西拿到焦点）
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target)) return
      if (listRef.current?.parentElement?.contains(target)) return
      close(false)
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  })

  // 当前项滚进视野
  useEffect(() => {
    if (!open) return
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [open, current])

  const onListKey = (event: KeyboardEvent) => {
    const last = shown.length - 1
    let handled = true
    if (event.key === "ArrowDown") setActive(Math.min(last, current + 1))
    else if (event.key === "ArrowUp") setActive(Math.max(0, current - 1))
    else if (event.key === "Home" && !searchable) setActive(0)
    else if (event.key === "End" && !searchable) setActive(last)
    else if (event.key === "PageDown") setActive(Math.min(last, current + 8))
    else if (event.key === "PageUp") setActive(Math.max(0, current - 8))
    else if (event.key === "Enter") choose(shown[current])
    else if (event.key === "Escape") close()
    else handled = false
    if (handled) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const optionId = (index: number) => `${id}-opt-${index}`

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${look === "book" ? "bk-select" : "hud-select"} hud-dd ${className ?? ""}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        data-open={open || undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          if (open) return
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            openList()
          }
        }}
      >
        {selected?.icon && (
          <span className="hud-dd__icon">{selected.icon}</span>
        )}
        <span className="hud-dd__value">{selected?.label ?? ""}</span>
      </button>

      {open &&
        place &&
        createPortal(
          <div
            className="hud hud-dd-pop"
            // 走顶层（popover）：在 <dialog> 弹窗（扁平的筛选面板）里也盖得住
            popover="manual"
            ref={(el) => {
              if (el && !el.matches(":popover-open")) el.showPopover()
            }}
            data-book={inBook || undefined}
            {...{ [HUD_SELECT_LIST_ATTR]: "" }}
            onMouseDown={(event) => {
              // 点分组标题、选项、空白处时焦点留在查找框 / 列表上，Esc 才能照常只收下拉
              const target = event.target as Element
              if (!target.closest("input, button")) event.preventDefault()
            }}
            onBlur={(event) => {
              // Tab 到列表外面就收起；在查找框和筛选键之间切换不收
              const next = event.relatedTarget as Node | null
              if (!next || event.currentTarget.contains(next)) return
              close(false)
            }}
            style={{
              left: place.left,
              width: place.width,
              top: place.top,
              bottom: place.bottom,
              maxHeight: place.maxHeight,
              ...surface,
            }}
          >
            {searchable && (
              <input
                ref={searchRef}
                className="hud-dd-pop__search"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={`查找${label}`}
                role="combobox"
                aria-expanded
                aria-controls={`${id}-list`}
                aria-activedescendant={
                  shown.length > 0 ? optionId(current) : undefined
                }
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActive(0)
                }}
                onKeyDown={onListKey}
              />
            )}
            {toolbar && <div className="hud-dd-pop__toolbar">{toolbar}</div>}
            <ul
              ref={listRef}
              id={`${id}-list`}
              className="hud-dd-pop__list"
              role="listbox"
              aria-label={label}
              aria-multiselectable={props.multiple || undefined}
              tabIndex={-1}
              aria-activedescendant={
                !searchable && shown.length > 0 ? optionId(current) : undefined
              }
              onKeyDown={searchable ? undefined : onListKey}
            >
              {shown.length === 0 && (
                <li className="hud-dd-pop__empty">没有找到</li>
              )}
              {shown.map((option, index) => {
                const isSelected = isChecked(option)
                const groupStart =
                  option.group &&
                  option.group !== shown[index - 1]?.group &&
                  option.group
                return (
                  <li key={option.value} role="presentation">
                    {groupStart && (
                      <div className="hud-dd-pop__group" aria-hidden>
                        {groupStart}
                      </div>
                    )}
                    <div
                      id={optionId(index)}
                      role="option"
                      aria-selected={isSelected}
                      data-index={index}
                      data-active={index === current || undefined}
                      className="hud-dd-pop__opt"
                      onPointerMove={() => setActive(index)}
                      onClick={() => choose(option)}
                    >
                      <span className="hud-dd-pop__check" aria-hidden>
                        {isSelected && <HudIcon name="check" />}
                      </span>
                      {option.icon && (
                        <span className="hud-dd__icon">{option.icon}</span>
                      )}
                      <span className="hud-dd-pop__label">{option.label}</span>
                      {option.hint && (
                        <small className="hud-dd-pop__hint">
                          {option.hint}
                        </small>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>,
          host ?? document.body
        )}
    </>
  )
}

/** 国旗小图（flagcdn），读屏跳过 */
export function HudFlag({ src }: { src: string }) {
  return (
    <img
      className="hud-flag"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
    />
  )
}
