import { useCallback, useId, useMemo, useState, type ReactNode } from "react"
import { FiChevronDown, FiX } from "react-icons/fi"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR } from "@/card/data"
import { ELEMENTS, RARITIES } from "@/card/types"
import {
  NO_FILTER, cardFilterParams, isFiltered, moreCount, sameFilter, toggle,
  type CardFilter, type CardTypeFilter,
} from "@/desk/panels/cards/cardFilter"
import { fetchUserCards, type ApiUserCard, type CardPage, type CardSort } from "@/desk/session/api"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useResource } from "@/flat/ui/useResource"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { JOB_ORDER, SKILLS } from "@choke/shared/skills"

import { CardFilterMore } from "./CardFilterMenus"
import { CardSearch, countryName, useCardPageSize, useCardSearch } from "./CardPages"

const SORT_OPTIONS: readonly (readonly [CardSort, MessageKey])[] = [["recent", "cards.sort.recent"], ["rarity", "cards.sort.rarity"], ["pp", "cards.sort.pp"], ["name", "cards.sort.name"]]
const TYPE_TAG: Record<Exclude<CardTypeFilter, "all">, MessageKey> = { pool: "cards.type.pool", hero: "cards.type.hero", mirror: "cards.type.mirror" }

/** 卡册 / 卡组候选区的查询条件：筛选条件（和桌面卡册共用）加排序 */
export interface LibraryView { filter: CardFilter; sort: CardSort }

interface OwnedCardLibrary {
  search: string
  view: LibraryView
  page: number
  shownPage: number
  retainingPage: boolean
  pageCount: number
  rows: ApiUserCard[] | undefined
  total: number | undefined
  error: string | null
  filtered: boolean
  initialSort: CardSort
  reload: () => void
  changeSearch: (query: string) => void
  changeView: (view: LibraryView) => void
  changePage: (page: number) => void
}

export function useOwnedCardLibrary(userId: string, limit: number, initialSort: CardSort, keepPage = false): OwnedCardLibrary {
  const [search, setSearch] = useState("")
  const [view, setView] = useState<LibraryView>(() => ({ filter: NO_FILTER, sort: initialSort }))
  const [position, setPosition] = useState({ page: 0, limit })
  const query = useCardSearch(search)
  const page = position.limit === limit ? position.page : 0
  const settling = search.trim() !== query
  const scope = useMemo(() => ({ userId, limit, query, view }), [userId, limit, query, view])
  const [lastPage, setLastPage] = useState<{ scope: typeof scope; data: CardPage } | null>(null)
  const load = useCallback((signal: AbortSignal) => fetchUserCards(userId, {
    q: query || undefined, limit, page, signal, sort: view.sort, ...cardFilterParams(view.filter),
  }), [userId, query, limit, page, view])
  const { data, error, reload } = useResource(settling ? null : load)
  // 卡组翻页时，上一次成功页继续占位；筛选、尺寸或账号变化不能复用旧卡。
  if (keepPage && data && data !== lastPage?.data) setLastPage({ scope, data })
  const retained = keepPage && !data && !settling && lastPage?.scope === scope ? lastPage.data : null
  const visible = data ?? retained
  const pageCount = Math.max(1, Math.ceil((visible?.total ?? 0) / limit))
  if (position.limit !== limit) setPosition({ page: 0, limit })
  else if (data && page >= pageCount) setPosition({ page: pageCount - 1, limit })

  return {
    search, view, page, pageCount, error, reload, total: visible?.total,
    shownPage: retained ? Math.floor(retained.offset / limit) : page,
    retainingPage: retained !== null,
    rows: page < pageCount ? visible?.rows : undefined,
    filtered: isFiltered(view.filter, query),
    initialSort,
    changeSearch(next: string) {
      if (next.trim() !== search.trim()) setPosition({ page: 0, limit })
      setSearch(next)
    },
    changeView(next: LibraryView) {
      if (next.sort === view.sort && sameFilter(next.filter, view.filter)) return
      setView(next)
      setPosition({ page: 0, limit })
    },
    changePage(next: number) { setPosition({ page: next, limit }) },
  }
}

function SortSelect({ view, change }: { view: LibraryView; change: (view: LibraryView) => void }) {
  const t = useT()
  return <FlatSelect label={t("cards.sort.label")} value={view.sort} options={SORT_OPTIONS.map(([value, key]) => [value, t(key)] as const)} onChange={(sort) => change({ ...view, sort })} />
}

/** 多选的一排胶囊：行首小字标明条件，「全部」= 清空这个条件，其余点一下增减 */
function ChipRow<T extends string>({ label, items, selected, onToggle, onClear }: {
  label: string
  items: readonly { value: T; label: ReactNode }[]
  selected: readonly T[]
  onToggle: (value: T) => void
  onClear: () => void
}) {
  const t = useT()
  return <div className="fl-library-group">
    <span className="fl-library-group__label" aria-hidden>{label}</span>
    <div className="fl-library-chips" role="group" aria-label={label}>
      <button type="button" className="bk-chip" aria-pressed={selected.length === 0} onClick={onClear}>{t("cards.filter.all")}</button>
      {items.map((item) => (
        <button type="button" key={item.value} className="bk-chip" aria-pressed={selected.includes(item.value)} onClick={() => onToggle(item.value)}>{item.label}</button>
      ))}
    </div>
  </div>
}

export function OwnedCardToolbar({ library }: { library: OwnedCardLibrary }) {
  const t = useT()
  const locale = useLocale()
  const { view, changeView, changeSearch } = library
  const { filter } = view
  const [moreOpen, setMoreOpen] = useState(false)
  const moreId = useId()
  const inlineMenus = useCardPageSize(false, true)
  const patch = (next: Partial<CardFilter>) => changeView({ ...view, filter: { ...filter, ...next } })
  const query = library.search.trim()
  const extra = moreCount(filter)

  const tags: { key: string; label: string; clear: () => void }[] = []
  for (const item of filter.rarity) tags.push({ key: `rarity-${item}`, label: rarityName(item, locale), clear: () => patch({ rarity: toggle(filter.rarity, item) }) })
  for (const item of filter.job) tags.push({ key: `job-${item}`, label: jobName(item, t), clear: () => patch({ job: toggle(filter.job, item) }) })
  for (const item of filter.element) tags.push({ key: `element-${item}`, label: t("cards.element.tag", { name: elementName(item, t) }), clear: () => patch({ element: toggle(filter.element, item) }) })
  if (filter.skill) tags.push({ key: "skill", label: t("cards.filter.skillTag", { name: skillName(SKILLS[filter.skill]?.name ?? filter.skill, locale) }), clear: () => patch({ skill: "" }) })
  if (filter.cardType !== "all") tags.push({ key: "type", label: t(TYPE_TAG[filter.cardType]), clear: () => patch({ cardType: "all" }) })
  if (filter.foil) tags.push({ key: "foil", label: t("cards.foilTag"), clear: () => patch({ foil: false }) })
  for (const item of filter.country) tags.push({ key: `country-${item}`, label: t("cards.filter.countryTag", { name: countryName(item, locale) }), clear: () => patch({ country: toggle(filter.country, item) }) })
  if (query) tags.push({ key: "query", label: t("cards.filter.queryTag", { q: query }), clear: () => changeSearch("") })

  return <>
    <div className="fl-library-toolbar">
      <CardSearch value={library.search} onChange={changeSearch} />
      <div className="fl-library-desktop fl-library-fields">
        <SortSelect view={view} change={changeView} />
      </div>
    </div>
    <div className="fl-library-filters">
      <ChipRow label={t("cards.rarity.label")} selected={filter.rarity} onClear={() => patch({ rarity: [] })} onToggle={(rarity) => patch({ rarity: toggle(filter.rarity, rarity) })}
        items={RARITIES.map((rarity) => ({ value: rarity, label: rarityName(rarity, locale) }))} />
      <div className="fl-library-pair">
        <ChipRow label={t("cards.job.label")} selected={filter.job} onClear={() => patch({ job: [] })} onToggle={(job) => patch({ job: toggle(filter.job, job) })}
          items={JOB_ORDER.map((job) => ({ value: job, label: <><JobGlyph job={job} />{jobName(job, t)}</> }))} />
        <ChipRow label={t("cards.element.label")} selected={filter.element} onClear={() => patch({ element: [] })} onToggle={(element) => patch({ element: toggle(filter.element, element) })}
          items={ELEMENTS.map((element) => ({ value: element, label: <><span className="fl-library-glyph" style={{ color: ELEMENT_COLOR[element] }}><ElementGlyph element={element} /></span>{elementName(element, t)}</> }))} />
      </div>
      <button type="button" className="bk-chip fl-library-more-toggle" aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined} onClick={() => setMoreOpen(!moreOpen)}>
        {t("cards.filter.more")}{extra > 0 && <small>{extra}</small>}<FiChevronDown aria-hidden />
      </button>
      {(!inlineMenus || moreOpen) && <CardFilterMore id={moreId} inline={inlineMenus} filter={filter} change={patch} />}
      <div className="fl-library-results">
        <span className="bk-note" role="status">{library.rows && library.total !== undefined ? t("cards.results", { n: library.total.toLocaleString("en-US") }) : ""}</span>
        <div className="fl-library-mobile"><SortSelect view={view} change={changeView} /></div>
      </div>
      {library.filtered && <div className="fl-library-tags" role="group" aria-label={t("cards.filter.active")}>
        {tags.map((tag) => (
          <button type="button" key={tag.key} className="bk-chip is-on" aria-label={t("cards.filter.remove", { label: tag.label })} onClick={tag.clear}>
            {tag.label}<FiX aria-hidden />
          </button>
        ))}
        <button type="button" className="bk-btn bk-btn--ghost fl-library-tags__clear" onClick={() => { changeView({ ...view, filter: NO_FILTER }); changeSearch("") }}>{t("cards.filter.clear")}</button>
      </div>}
    </div>
  </>
}
