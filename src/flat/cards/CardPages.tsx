import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { LuChevronFirst,
  LuChevronLast,
  LuChevronLeft, LuChevronRight, LuSearch } from "react-icons/lu"

import { NavEntry } from "@/flat/Nav"
import { NAV_ICONS } from "@/flat/nav-icons"
import { CARD_PAGES } from "@/flat/nav-items"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"

import "./card-pages.css"

const PHONE = "(max-width: 619px)"
const DESKTOP = "(min-width: 900px)"
const phone = () => window.matchMedia(PHONE).matches
function subscribePhone(notify: () => void) {
  const media = window.matchMedia(PHONE)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

export function useCardPageSize<T>(desktop: T, mobile: T) {
  return useSyncExternalStore(subscribePhone, phone) ? mobile : desktop
}

/** 桌面上按结果区的实际宽高量出每页张数：列数来自 CSS 的 --library-columns，行数按剩余高度排 */
export function useOwnedCardGrid(fixedLimit?: number) {
  const results = useRef<HTMLDivElement>(null)
  const baseLimit = useCardPageSize(24, 9)
  const [desktopLimit, setDesktopLimit] = useState<number | null>(null)

  useLayoutEffect(() => {
    if (fixedLimit !== undefined) return
    const area = results.current
    if (!area) return
    const desktop = window.matchMedia(DESKTOP)
    const measure = () => {
      if (!desktop.matches) {
        setDesktopLimit(null)
        return
      }
      const style = getComputedStyle(area)
      const columns = Number(style.getPropertyValue("--library-columns"))
      const gap = parseFloat(style.getPropertyValue("--library-row-gap"))
      const columnGap = parseFloat(
        style.getPropertyValue("--library-column-gap")
      )
      const tileCap = parseFloat(style.getPropertyValue("--owned-tile-width"))
      const caption = parseFloat(
        style.getPropertyValue("--owned-caption-height")
      )
      const pager =
        parseFloat(style.getPropertyValue("--library-pager-height")) +
        parseFloat(style.rowGap)
      const available = area.clientHeight - pager
      const columnWidth =
        (area.clientWidth - (columns - 1) * columnGap) / columns
      const fit = (rows: number) =>
        Math.min(
          tileCap,
          columnWidth,
          ((available - gap * (rows - 1)) / rows - caption) / 1.5
        )
      // 行数优先：尽量排满多行，卡面不小于 150px；列宽本来就压在 150px 以下时，只要多一行不让卡再变小就照排
      const floor = Math.min(150, fit(1))
      const maxRows = Math.max(1, Math.floor(24 / columns))
      let rows = maxRows
      while (rows > 1 && fit(rows) < floor) rows--
      area.style.setProperty(
        "--owned-tile-fit",
        `${Math.max(0, Math.floor(fit(rows)))}px`
      )
      setDesktopLimit(columns * rows)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    desktop.addEventListener("change", measure)
    return () => {
      observer.disconnect()
      desktop.removeEventListener("change", measure)
    }
  }, [fixedLimit])

  return { results, limit: fixedLimit ?? desktopLimit ?? baseLimit }
}

export function useCardSearch(value: string) {
  const [query, setQuery] = useState(() => value.trim())
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(value.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [value])
  return query
}

/** 卡册 / 展示与预设队 / 图鉴三页顶栏分段切换（参照远征主线/每日/每周风格） */
export function CardPageTabs() {
  const t = useT()
  return (
    <nav className="card-tabs" aria-label={t("cards.tabs.aria")}>
      {CARD_PAGES.map((item, idx) => {
        const Icon = NAV_ICONS[item.id]
        return (
          <span key={item.id} className="card-tabs__entry">
            {idx > 0 && <i className="card-tabs__sep" aria-hidden="true" />}
            <NavEntry item={item} className="card-tabs__item">
              {Icon && <Icon aria-hidden />}
              <span>{t(item.labelKey)}</span>
            </NavEntry>
          </span>
        )
      })}
    </nav>
  )
}

/** 搜索框：fl-library-search 留给市场页的布局规则认 */
export function CardSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const t = useT()
  const label = placeholder ?? t("cards.search")
  return (
    <label className="fl-library-search lib-search">
      <LuSearch aria-hidden />
      <input
        className="lib-search__input"
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={64}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

const regions: Record<Locale, Intl.DisplayNames> = {
  zh: new Intl.DisplayNames(["zh-CN"], { type: "region" }),
  en: new Intl.DisplayNames(["en"], { type: "region" }),
}
export function countryName(code: string, locale: Locale) {
  try {
    return regions[locale].of(code) ?? code
  } catch {
    return code
  }
}

export function CountrySelect({
  value,
  onChange,
  countries,
}: {
  value: string
  onChange: (value: string) => void
  countries: readonly { code: string }[]
}) {
  const t = useT()
  const locale = useLocale()
  return (
    <FlatSelect
      label={t("cards.country.label")}
      value={value}
      options={[
        ["", t("cards.country.all")],
        ...countries.map(
          ({ code }) =>
            [
              code,
              t("cards.country.option", {
                name: countryName(code, locale),
                code,
              }),
            ] as const
        ),
      ]}
      onChange={onChange}
    />
  )
}

const number = new Intl.NumberFormat("en-US")
/** 分页器：两枚方键夹一颗可直达页码的胶囊；pending 时照样可见但点了不翻（卡组翻页占位期间） */
export function CardPager({
  page,
  pageCount,
  onChange,
  disabled = false,
  pending = false,
  edges = false,
}: {
  page: number
  pageCount: number
  onChange: (next: number) => void
  disabled?: boolean
  pending?: boolean
  /** 两端再加「首页 / 末页」键：图鉴页数多，光靠前后翻走不到头 */
  edges?: boolean
}) {
  const t = useT()
  const maxPage = Math.max(1, pageCount)
  const here = Math.min(page, maxPage - 1)
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? String(here + 1)

  const commitJump = () => {
    if (draft === null) return
    const raw = draft.trim()
    setDraft(null)
    if (!raw || disabled || pending) return
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return
    const target = Math.max(1, Math.min(maxPage, parsed)) - 1
    if (target !== here) onChange(target)
  }

  return (
    <nav
      className="fl-library-pager lib-pager"
      aria-label={t("cards.pager.aria")}
    >
      {edges && (
        <button
          type="button"
          className="arc-btn arc-btn--icon"
          aria-label={t("codex.pager.first")}
          title={t("codex.pager.first")}
          disabled={disabled || here === 0}
          aria-disabled={pending || undefined}
          onClick={() => {
            if (!pending) onChange(0)
          }}
        >
          <LuChevronFirst aria-hidden />
        </button>
      )}
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.prev")}
        disabled={disabled || here === 0}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending) onChange(here - 1)
        }}
      >
        <LuChevronLeft aria-hidden />
      </button>
      <span className="lib-pager__count" aria-live="polite">
        {t("cards.pager.before")}
        <input
          type="text"
          inputMode="numeric"
          className="lib-pager__input arc-num"
          aria-label={t("cards.pager.jumpAria")}
          value={shown}
          disabled={disabled || maxPage <= 1}
          onFocus={(e) => {
            setDraft(String(here + 1))
            e.currentTarget.select()
          }}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "")
            setDraft(digits)
          }}
          onBlur={commitJump}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur()
            } else if (e.key === "Escape") {
              setDraft(null)
              e.currentTarget.blur()
            }
          }}
        />
        <b className="arc-num">/ {number.format(maxPage)}</b>
        {t("cards.pager.after")}
      </span>
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.next")}
        disabled={disabled || here + 1 >= pageCount}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending) onChange(here + 1)
        }}
      >
        <LuChevronRight aria-hidden />
      </button>
      {edges && (
        <button
          type="button"
          className="arc-btn arc-btn--icon"
          aria-label={t("codex.pager.last")}
          title={t("codex.pager.last")}
          disabled={disabled || here + 1 >= pageCount}
          aria-disabled={pending || undefined}
          onClick={() => {
            if (!pending) onChange(maxPage - 1)
          }}
        >
          <LuChevronLast aria-hidden />
        </button>
      )}
    </nav>
  )
}
