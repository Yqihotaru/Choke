import { useCallback, useMemo, useState } from "react"
import { FiFilter } from "react-icons/fi"

import { RARITIES, type Job } from "@/card/types"
import { fetchCardCountries, fetchUserCards, type ApiUserCard, type CardPage, type CardSort } from "@/desk/session/api"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { FlatSwitch } from "@/flat/ui/FlatSwitch"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { jobName } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { JOB_ORDER } from "@choke/shared/skills"

import { CardSearch, CountrySelect, useCardSearch } from "./CardPages"

type TypeFilter = "" | "pool" | "hero" | "mirror"
const SORT_OPTIONS: readonly (readonly [CardSort, MessageKey])[] = [["recent", "cards.sort.recent"], ["rarity", "cards.sort.rarity"], ["pp", "cards.sort.pp"], ["name", "cards.sort.name"]]
const TYPE_OPTIONS: readonly (readonly [TypeFilter, MessageKey])[] = [["", "cards.type.all"], ["pool", "cards.type.pool"], ["hero", "cards.type.hero"], ["mirror", "cards.type.mirror"]]
const NO_COUNTRIES: readonly { code: string }[] = []

type Filters = { type: TypeFilter; country: string; job: Job | ""; foil: boolean; rarity: string; sort: CardSort }
const defaults = (sort: CardSort): Filters => ({ type: "", country: "", job: "", foil: false, rarity: "", sort })

interface OwnedCardLibrary {
  search: string
  filters: Filters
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
  changeFilters: (filters: Filters) => void
  changePage: (page: number) => void
}

export function useOwnedCardLibrary(userId: string, limit: number, initialSort: CardSort, keepPage = false): OwnedCardLibrary {
  const [search, setSearch] = useState("")
  const [filters, setFilters] = useState(() => defaults(initialSort))
  const [position, setPosition] = useState({ page: 0, limit })
  const query = useCardSearch(search)
  const page = position.limit === limit ? position.page : 0
  const settling = search.trim() !== query
  const scope = useMemo(() => ({ userId, limit, query, filters }), [userId, limit, query, filters])
  const [lastPage, setLastPage] = useState<{ scope: typeof scope; data: CardPage } | null>(null)
  const load = useCallback((signal: AbortSignal) => fetchUserCards(userId, {
    q: query || undefined, limit, page, signal, sort: filters.sort,
    rarity: filters.rarity || undefined, type: filters.type || undefined,
    country: filters.country || undefined, job: filters.job || undefined,
    foil: filters.foil || undefined,
  }), [userId, query, limit, page, filters])
  const { data, error, reload } = useResource(settling ? null : load)
  // 卡组翻页时，上一次成功页继续占位；筛选、尺寸或账号变化不能复用旧卡。
  if (keepPage && data && data !== lastPage?.data) setLastPage({ scope, data })
  const retained = keepPage && !data && !settling && lastPage?.scope === scope ? lastPage.data : null
  const visible = data ?? retained
  const pageCount = Math.max(1, Math.ceil((visible?.total ?? 0) / limit))
  if (position.limit !== limit) setPosition({ page: 0, limit })
  else if (data && page >= pageCount) setPosition({ page: pageCount - 1, limit })

  return {
    search, filters, page, pageCount, error, reload, total: visible?.total,
    shownPage: retained ? Math.floor(retained.offset / limit) : page,
    retainingPage: retained !== null,
    rows: page < pageCount ? visible?.rows : undefined,
    filtered: Boolean(query || filters.rarity || filters.type || filters.country || filters.job || filters.foil),
    initialSort,
    changeSearch(next: string) {
      if (next.trim() !== search.trim()) setPosition({ page: 0, limit })
      setSearch(next)
    },
    changeFilters(next: Filters) {
      if (next.sort === filters.sort && next.type === filters.type && next.country === filters.country &&
          next.job === filters.job && next.foil === filters.foil && next.rarity === filters.rarity) return
      setFilters(next)
      setPosition({ page: 0, limit })
    },
    changePage(next: number) { setPosition({ page: next, limit }) },
  }
}

function useLibraryOptions() {
  const t = useT()
  const locale: Locale = useLocale()
  return {
    sort: SORT_OPTIONS.map(([value, key]) => [value, t(key)] as const),
    type: TYPE_OPTIONS.map(([value, key]) => [value, t(key)] as const),
    job: [["", t("cards.job.all")], ...JOB_ORDER.map((job) => [job, jobName(job, t)] as const)] as readonly (readonly [Job | "", string])[],
    rarity: RARITIES.map((rarity) => [rarity, rarityName(rarity, locale)] as const),
  }
}

function SortSelect({ filters, change }: { filters: Filters; change: (filters: Filters) => void }) {
  const t = useT()
  const options = useLibraryOptions()
  return <FlatSelect label={t("cards.sort.label")} value={filters.sort} options={options.sort} onChange={(sort) => change({ ...filters, sort })} />
}

function FilterFields({ filters, change, countries }: { filters: Filters; change: (filters: Filters) => void; countries: readonly { code: string }[] }) {
  const t = useT()
  const options = useLibraryOptions()
  return <>
    <SortSelect filters={filters} change={change} />
    <FlatSelect label={t("cards.type.label")} value={filters.type} options={options.type} onChange={(type) => change({ ...filters, type })} />
    <CountrySelect value={filters.country} countries={countries} onChange={(country) => change({ ...filters, country })} />
    <FlatSelect label={t("cards.job.label")} value={filters.job} options={options.job} onChange={(job) => change({ ...filters, job })} />
    <FlatSwitch label={t("cards.foil")} checked={filters.foil} onChange={(foil) => change({ ...filters, foil })} />
  </>
}

export function OwnedCardToolbar({ library }: { library: OwnedCardLibrary }) {
  const t = useT()
  const options = useLibraryOptions()
  const { filters, changeFilters } = library
  const [draft, setDraft] = useState<Filters | null>(null)
  const countries = useResource(fetchCardCountries)
  const countryOptions = countries.data ?? NO_COUNTRIES
  const fieldError = countries.error && <div className="fl-library-filter-error" role="alert">
    {countries.error} <button type="button" className="bk-btn bk-btn--ghost" onClick={countries.reload}>{t("cards.filter.retryCountries")}</button>
  </div>

  return <>
    <div className="fl-library-toolbar">
      <CardSearch value={library.search} onChange={library.changeSearch} />
      <div className="fl-library-desktop fl-library-fields">
        <FilterFields filters={filters} change={changeFilters} countries={countryOptions} />
      </div>
      <button type="button" className="bk-btn fl-library-filter-trigger" aria-haspopup="dialog" onClick={() => setDraft(filters)}>
        <FiFilter aria-hidden /> {t("cards.filter.open")}
      </button>
    </div>
    {fieldError}
    <div className="fl-library-rarity">
      <div className="fl-library-chips" role="group" aria-label={t("cards.rarity.label")}>
        {[["", t("cards.rarity.all")], ...options.rarity].map(([rarity, label]) => (
          <button type="button" key={rarity} className="bk-chip" aria-pressed={filters.rarity === rarity} onClick={() => changeFilters({ ...filters, rarity })}>{label}</button>
        ))}
      </div>
      <div className="fl-library-results">
        <span className="bk-note" role="status">{library.rows && library.total !== undefined ? t("cards.results", { n: library.total.toLocaleString("en-US") }) : ""}</span>
        <div className="fl-library-mobile"><SortSelect filters={filters} change={changeFilters} /></div>
      </div>
    </div>
    {draft && <FlatDialog title={t("cards.filter.title")} onClose={() => setDraft(null)}>
      <div className="fl-library-filter-sheet">
        <FlatSelect label={t("cards.rarity.label")} value={draft.rarity} options={[["", t("cards.rarity.allOption")], ...options.rarity]} onChange={(rarity) => setDraft({ ...draft, rarity })} />
        <FilterFields filters={draft} change={setDraft} countries={countryOptions} />
        {fieldError}
      </div>
      <div className="fl-library-filter-actions">
        <button type="button" className="bk-btn bk-btn--ghost" onClick={() => setDraft(defaults(library.initialSort))}>{t("cards.filter.clear")}</button>
        <button type="button" className="bk-btn bk-btn--main" onClick={() => { changeFilters(draft); setDraft(null) }}>{t("cards.filter.apply")}</button>
      </div>
    </FlatDialog>}
  </>
}
