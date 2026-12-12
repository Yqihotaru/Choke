import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { LuCheck, LuChevronDown } from "react-icons/lu"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR } from "@/card/data"
import { ELEMENTS, RARITIES } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  moreCount,
  toggle,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
import { useDismiss } from "@/flat/ui/useDismiss"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { JOB_ORDER } from "@choke/shared/skills"

import { CardFilterMore } from "./CardFilterMenus"

type FacetKey = "rarity" | "job" | "element" | "more"

interface FacetItem<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

/** 下拉面板升到顶层以免被卡格的滚动容器裁掉，按触发按钮定位；放不下时翻到按钮上方 */
function usePlacement(
  open: boolean,
  button: RefObject<HTMLButtonElement | null>,
  panel: RefObject<HTMLDivElement | null>,
  width: number
) {
  useLayoutEffect(() => {
    const menu = panel.current
    const trigger = button.current
    if (!open || !menu || !trigger) return

    const place = () => {
      const anchor = trigger.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      const edge = 8
      const gap = 6
      const menuWidth = Math.min(width, vw - edge * 2)
      const below = vh - anchor.bottom - gap - edge
      const above = anchor.top - gap - edge
      const up = below < 320 && above > below
      Object.assign(menu.style, {
        width: `${menuWidth}px`,
        left: `${Math.max(edge, Math.min(anchor.left, vw - menuWidth - edge))}px`,
        top: up ? "auto" : `${anchor.bottom + gap}px`,
        bottom: up ? `${vh - anchor.top + gap}px` : "auto",
        maxHeight: `${Math.max(160, Math.min(440, up ? above : below))}px`,
      })
    }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return
      place()
    }

    place()
    menu.showPopover()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", onScroll, true)
      if (menu.matches(":popover-open")) menu.hidePopover()
      menu.removeAttribute("style")
    }
  }, [open, button, panel, width])
}

/**
 * 一个筛选下拉：触发按钮收起时就写明选了什么（「品质 稀有 +1」），有选中整颗变粉色淡底；
 * 面板是触发按钮的 DOM 子节点，点面板里不算「点到外面」，所以多选时点一下不会被收掉
 */
function FacetShell({
  label,
  summary,
  extra,
  active,
  open,
  width,
  onOpenChange,
  children,
}: {
  label: string
  summary?: string
  extra?: string
  active: boolean
  open: boolean
  width: number
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const id = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = useCallback(() => onOpenChange(false), [onOpenChange])
  useDismiss(wrap, open, close)
  usePlacement(open, button, panel, width)

  return (
    <div
      className="album-facet"
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open)
          button.current?.focus({ preventScroll: true })
      }}
    >
      <button
        ref={button}
        type="button"
        className="lib-chip album-facet__trigger"
        data-on={active || undefined}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <span className="album-facet__label">{label}</span>
        {summary && <span className="album-facet__value">{summary}</span>}
        {extra && <small>{extra}</small>}
        <LuChevronDown aria-hidden />
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          popover="manual"
          className="lib-menu album-facet__menu"
          role="group"
          aria-label={label}
        >
          {children}
        </div>
      )}
    </div>
  )
}

function Facet<T extends string>({
  label,
  items,
  selected,
  columns = 1,
  width,
  open,
  onOpenChange,
  onToggle,
  onClear,
}: {
  label: string
  items: readonly FacetItem<T>[]
  selected: readonly T[]
  columns?: 1 | 2
  width: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onToggle: (value: T) => void
  onClear: () => void
}) {
  const t = useT()
  const chosen = items.filter((item) => selected.includes(item.value))
  return (
    <FacetShell
      label={label}
      summary={chosen[0]?.label}
      extra={chosen.length > 1 ? `+${chosen.length - 1}` : undefined}
      active={chosen.length > 0}
      open={open}
      width={width}
      onOpenChange={onOpenChange}
    >
      <div className="album-facet__head">
        <span>{t("album.facet.multi")}</span>
        <button
          type="button"
          className="album-facet__clear"
          disabled={selected.length === 0}
          onClick={onClear}
        >
          {t("album.facet.clear")}
        </button>
      </div>
      <div className="album-facet__list" data-cols={columns}>
        {items.map((item) => {
          const on = selected.includes(item.value)
          return (
            <button
              type="button"
              key={item.value}
              className="lib-option album-facet__opt"
              aria-pressed={on}
              onClick={() => onToggle(item.value)}
            >
              {item.icon}
              <span className="lib-option__label">{item.label}</span>
              <span className="lib-option__check" aria-hidden>
                {on && <LuCheck />}
              </span>
            </button>
          )
        })}
      </div>
    </FacetShell>
  )
}

/**
 * 卡册筛选条里的四个下拉：品质、职业、属性（多选列表）和「更多」（分组的其余条件）。
 * moreHead 是页面塞进「更多」面板最上面的内容（排序、显示开关），extraCount 是其中已打开的开关数，计入「更多」的角标
 */
export function AlbumFacetMenus({
  filter,
  onChange,
  moreHead,
  extraCount = 0,
}: {
  filter: CardFilter
  onChange: (next: Partial<CardFilter>) => void
  moreHead?: ReactNode
  extraCount?: number
}) {
  const t = useT()
  const locale = useLocale()
  const [open, setOpen] = useState<FacetKey | null>(null)
  const moreId = useId()
  const state = (key: FacetKey) => ({
    open: open === key,
    onOpenChange: (next: boolean) =>
      setOpen((current) => (next ? key : current === key ? null : current)),
  })
  const more = moreCount(filter)

  return (
    <>
      <Facet
        {...state("rarity")}
        label={t("cards.rarity.label")}
        width={216}
        items={RARITIES.map((rarity) => ({
          value: rarity,
          label: rarityName(rarity, locale),
          icon: (
            <i
              className="album-facet__dot"
              style={{ background: RARITY_COLOR[rarity] }}
              aria-hidden
            />
          ),
        }))}
        selected={filter.rarity}
        onToggle={(rarity) => onChange({ rarity: toggle(filter.rarity, rarity) })}
        onClear={() => onChange({ rarity: [] })}
      />
      <Facet
        {...state("job")}
        label={t("cards.job.label")}
        width={196}
        items={JOB_ORDER.map((job) => ({
          value: job,
          label: jobName(job, t),
          icon: (
            <span className="lib-glyph">
              <JobGlyph job={job} />
            </span>
          ),
        }))}
        selected={filter.job}
        onToggle={(job) => onChange({ job: toggle(filter.job, job) })}
        onClear={() => onChange({ job: [] })}
      />
      <Facet
        {...state("element")}
        label={t("cards.element.label")}
        width={288}
        columns={2}
        items={ELEMENTS.map((element) => ({
          value: element,
          label: elementName(element, t),
          icon: (
            <span
              className="lib-glyph"
              style={{ color: ELEMENT_COLOR[element] }}
            >
              <ElementGlyph element={element} />
            </span>
          ),
        }))}
        selected={filter.element}
        onToggle={(element) =>
          onChange({ element: toggle(filter.element, element) })
        }
        onClear={() => onChange({ element: [] })}
      />
      <FacetShell
        {...state("more")}
        label={t("album.facet.more")}
        extra={more + extraCount > 0 ? String(more + extraCount) : undefined}
        active={more + extraCount > 0}
        width={372}
      >
        <div className="album-more">
          {moreHead}
          <CardFilterMore
            id={moreId}
            inline
            grouped
            filter={filter}
            change={onChange}
          />
        </div>
      </FacetShell>
    </>
  )
}
