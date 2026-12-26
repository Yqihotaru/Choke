import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import {
  LuArrowDownWideNarrow,
  LuArrowUpNarrowWide,
  LuChevronDown,
  LuX,
} from "react-icons/lu"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR } from "@/card/data"
import { ELEMENTS, RARITIES } from "@/card/types"
import {
  NO_FILTER,
  cardFilterParams,
  defaultSortOrder,
  isFiltered,
  moreCount,
  sameFilter,
  toggle,
  type CardFilter,
  type CardTypeFilter,
} from "@/desk/panels/cards/cardFilter"
import {
  fetchUserCards,
  type ApiUserCard,
  type CardPage,
  type CardSort,
  type SortOrder,
} from "@/desk/session/api"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useResource } from "@/flat/ui/useResource"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { JOB_ORDER, SKILLS } from "@choke/shared/skills"
import { TRAITS } from "@choke/shared/content"
import { isTraitId } from "@choke/shared/traits"

import { CardFilterMore } from "./CardFilterMenus"
import {
  CardSearch,
  countryName,
  useCardPageSize,
  useCardSearch,
} from "./CardPages"

/** 接口另外支持按战力排，桌面卡册的下拉不提供 */
type LibrarySort = CardSort | "bp"
const SORT_OPTIONS: readonly (readonly [LibrarySort, MessageKey])[] = [
  ["bp", "cards.sort.power"],
  ["recent", "cards.sort.recent"],
  ["rarity", "cards.sort.rarity"],
  ["level", "cards.sort.level"],
  ["pp", "cards.sort.pp"],
  ["name", "cards.sort.name"],
]
const TYPE_TAG: Record<Exclude<CardTypeFilter, "all">, MessageKey> = {
  pool: "cards.type.pool",
  hero: "cards.type.hero",
  mirror: "cards.type.mirror",
}

/** 卡册 / 卡组候选区的查询条件：筛选条件（和桌面卡册共用）加排序与方向 */
export interface LibraryView {
  filter: CardFilter
  sort: LibrarySort
  order: SortOrder
}

/** 卡册工具条外面的附加条件（例如卡册页的「仅看可升级 / 重复」），并进生效标签与「清除条件」 */
export interface ExtraFilterTag {
  key: string
  label: string
  clear: () => void
}

export interface OwnedCardLibrary {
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
  initialSort: LibrarySort
  reload: () => void
  changeSearch: (query: string) => void
  changeView: (view: LibraryView) => void
  changePage: (page: number) => void
}

export function useOwnedCardLibrary(
  userId: string,
  limit: number,
  initialSort: LibrarySort,
  keepPage = false,
  groupDuplicates = false
): OwnedCardLibrary {
  const [search, setSearch] = useState("")
  const [view, setView] = useState<LibraryView>(() => ({
    filter: NO_FILTER,
    sort: initialSort,
    order: defaultSortOrder(initialSort),
  }))
  const [position, setPosition] = useState({ page: 0, limit, groupDuplicates })
  const query = useCardSearch(search)
  const page =
    position.limit === limit && position.groupDuplicates === groupDuplicates
      ? position.page
      : 0
  const settling = search.trim() !== query
  const scope = useMemo(
    () => ({ userId, limit, query, view, groupDuplicates }),
    [userId, limit, query, view, groupDuplicates]
  )
  const [lastPage, setLastPage] = useState<{
    scope: typeof scope
    data: CardPage
  } | null>(null)
  const load = useCallback(
    (signal: AbortSignal) =>
      fetchUserCards(userId, {
        q: query || undefined,
        limit,
        page,
        signal,
        sort: view.sort,
        order: view.order,
        groupDuplicates,
        ...cardFilterParams(view.filter),
      }),
    [userId, query, limit, page, view, groupDuplicates]
  )
  const { data, error, reload } = useResource(settling ? null : load)
  // 卡组翻页时，上一次成功页继续占位；筛选、尺寸或账号变化不能复用旧卡。
  if (keepPage && data && data !== lastPage?.data) setLastPage({ scope, data })
  const retained =
    keepPage && !data && !settling && lastPage?.scope === scope
      ? lastPage.data
      : null
  const visible = data ?? retained
  const pageCount = Math.max(1, Math.ceil((visible?.total ?? 0) / limit))
  if (position.limit !== limit || position.groupDuplicates !== groupDuplicates)
    setPosition({ page: 0, limit, groupDuplicates })
  else if (data && page >= pageCount)
    setPosition({ page: pageCount - 1, limit, groupDuplicates })

  return {
    search,
    view,
    page,
    pageCount,
    error,
    reload,
    total: visible?.total,
    shownPage: retained ? Math.floor(retained.offset / limit) : page,
    retainingPage: retained !== null,
    rows: page < pageCount ? visible?.rows : undefined,
    filtered: isFiltered(view.filter, query),
    initialSort,
    changeSearch(next: string) {
      if (next.trim() !== search.trim())
        setPosition({ page: 0, limit, groupDuplicates })
      setSearch(next)
    },
    changeView(next: LibraryView) {
      if (
        next.sort === view.sort &&
        next.order === view.order &&
        sameFilter(next.filter, view.filter)
      )
        return
      setView(next)
      setPosition({ page: 0, limit, groupDuplicates })
    },
    changePage(next: number) {
      setPosition({ page: next, limit, groupDuplicates })
    },
  }
}

/** 排序键 + 方向键：换排序键时方向回到该键的默认值（名字升序、其余降序），方向键可自由翻转 */
function SortSelect({
  view,
  change,
}: {
  view: LibraryView
  change: (view: LibraryView) => void
}) {
  const t = useT()
  const asc = view.order === "asc"
  return (
    <div className="lib-sort">
      <FlatSelect
        label={t("cards.sort.label")}
        value={view.sort}
        options={SORT_OPTIONS.map(([value, key]) => [value, t(key)] as const)}
        onChange={(sort) =>
          change({ ...view, sort, order: defaultSortOrder(sort) })
        }
      />
      <button
        type="button"
        className="arc-btn arc-btn--sm lib-order"
        aria-label={t("cards.sort.orderAria", {
          dir: t(asc ? "cards.sort.asc" : "cards.sort.desc"),
        })}
        title={t("cards.sort.toggleOrder")}
        onClick={() => change({ ...view, order: asc ? "desc" : "asc" })}
      >
        {asc ? (
          <LuArrowUpNarrowWide aria-hidden />
        ) : (
          <LuArrowDownWideNarrow aria-hidden />
        )}
        {t(asc ? "cards.sort.asc" : "cards.sort.desc")}
      </button>
    </div>
  )
}

/** 多选的一排芯片：标签列写明条件，「全部」= 清空这个条件，其余点一下增减 */
export function ChipRow<T extends string>({
  label,
  items,
  selected,
  onToggle,
  onClear,
}: {
  label: string
  items: readonly { value: T; label: ReactNode }[]
  selected: readonly T[]
  onToggle: (value: T) => void
  onClear: () => void
}) {
  const t = useT()
  return (
    <div className="lib-group">
      <span className="lib-group__label" aria-hidden>
        {label}
      </span>
      <div className="lib-chips" role="group" aria-label={label}>
        <button
          type="button"
          className="lib-chip lib-chip--all"
          aria-pressed={selected.length === 0}
          onClick={onClear}
        >
          {t("cards.filter.all")}
        </button>
        {items.map((item) => (
          <button
            type="button"
            key={item.value}
            className="lib-chip"
            aria-pressed={selected.includes(item.value)}
            onClick={() => onToggle(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * 正在生效的筛选条件：每个值一个标签，点一下去掉。卡册工具条和远征配队卡池共用，口径一致。
 */
export function useCardFilterTags(
  filter: CardFilter,
  patch: (next: Partial<CardFilter>) => void
): ExtraFilterTag[] {
  const t = useT()
  const locale = useLocale()
  const tags: ExtraFilterTag[] = []
  for (const item of filter.rarity)
    tags.push({
      key: `rarity-${item}`,
      label: rarityName(item, locale),
      clear: () => patch({ rarity: toggle(filter.rarity, item) }),
    })
  for (const item of filter.job)
    tags.push({
      key: `job-${item}`,
      label: jobName(item, t),
      clear: () => patch({ job: toggle(filter.job, item) }),
    })
  for (const item of filter.element)
    tags.push({
      key: `element-${item}`,
      label: t("cards.element.tag", { name: elementName(item, t) }),
      clear: () => patch({ element: toggle(filter.element, item) }),
    })
  if (filter.skill)
    tags.push({
      key: "skill",
      label: t("cards.filter.skillTag", {
        name: skillName(SKILLS[filter.skill]?.name ?? filter.skill, locale),
      }),
      clear: () => patch({ skill: "" }),
    })
  if (filter.cardType !== "all")
    tags.push({
      key: "type",
      label: t(TYPE_TAG[filter.cardType]),
      clear: () => patch({ cardType: "all" }),
    })
  if (filter.foil)
    tags.push({
      key: "foil",
      label: t("cards.foilTag"),
      clear: () => patch({ foil: false }),
    })
  if (filter.isProtected)
    tags.push({
      key: "protected",
      label: "已锁定",
      clear: () => patch({ isProtected: false }),
    })
  if (filter.inExpedition)
    tags.push({
      key: "inExpedition",
      label: "出战中",
      clear: () => patch({ inExpedition: false }),
    })
  if (filter.trait)
    tags.push({
      key: "trait",
      label: `特质：${isTraitId(filter.trait) ? TRAITS[filter.trait].name : filter.trait}`,
      clear: () => patch({ trait: "" }),
    })
  if (filter.minLevel != null && filter.minLevel > 1)
    tags.push({
      key: "minLevel",
      label: `Lv. ≥ ${filter.minLevel}`,
      clear: () => patch({ minLevel: null }),
    })
  if (filter.minPower != null && filter.minPower > 0)
    tags.push({
      key: "minPower",
      label: `战力 ≥ ${filter.minPower.toLocaleString("en-US")}`,
      clear: () => patch({ minPower: null }),
    })
  for (const item of filter.country)
    tags.push({
      key: `country-${item}`,
      label: t("cards.filter.countryTag", { name: countryName(item, locale) }),
      clear: () => patch({ country: toggle(filter.country, item) }),
    })
  return tags
}

/**
 * 筛选舱的内凹槽：「品质 / 职业 / 属性 / 更多」四组芯片。
 * children 接在「更多」那组的最后；extraGroups 是页面自己的整组条件（远征的最低等级、侧面支援），排在最后
 */
export function CardFilterWell({
  filter,
  onChange,
  children,
  extraGroups,
}: {
  filter: CardFilter
  onChange: (next: Partial<CardFilter>) => void
  children?: ReactNode
  extraGroups?: ReactNode
}) {
  const t = useT()
  const locale = useLocale()
  const [moreOpen, setMoreOpen] = useState(false)
  const moreId = useId()
  const inlineMenus = useCardPageSize(false, true)
  const extra = moreCount(filter)
  return (
    <div className="arc-well lib-filter__well">
      <ChipRow
        label={t("cards.rarity.label")}
        selected={filter.rarity}
        onClear={() => onChange({ rarity: [] })}
        onToggle={(rarity) =>
          onChange({ rarity: toggle(filter.rarity, rarity) })
        }
        items={RARITIES.map((rarity) => ({
          value: rarity,
          label: rarityName(rarity, locale),
        }))}
      />
      <ChipRow
        label={t("cards.job.label")}
        selected={filter.job}
        onClear={() => onChange({ job: [] })}
        onToggle={(job) => onChange({ job: toggle(filter.job, job) })}
        items={JOB_ORDER.map((job) => ({
          value: job,
          label: (
            <>
              <JobGlyph job={job} />
              {jobName(job, t)}
            </>
          ),
        }))}
      />
      <ChipRow
        label={t("cards.element.label")}
        selected={filter.element}
        onClear={() => onChange({ element: [] })}
        onToggle={(element) =>
          onChange({ element: toggle(filter.element, element) })
        }
        items={ELEMENTS.map((element) => ({
          value: element,
          label: (
            <>
              <span
                className="lib-glyph"
                style={{ color: ELEMENT_COLOR[element] }}
              >
                <ElementGlyph element={element} />
              </span>
              {elementName(element, t)}
            </>
          ),
        }))}
      />
      <div className="lib-group">
        <span className="lib-group__label" aria-hidden>
          {t("cards.filter.more")}
        </span>
        <div className="lib-more">
          <button
            type="button"
            className="lib-chip lib-more-toggle"
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? moreId : undefined}
            onClick={() => setMoreOpen(!moreOpen)}
          >
            {t("cards.filter.more")}
            {extra > 0 && <small>{extra}</small>}
            <LuChevronDown aria-hidden />
          </button>
          {(!inlineMenus || moreOpen) && (
            <CardFilterMore
              id={moreId}
              inline={inlineMenus}
              filter={filter}
              change={onChange}
            />
          )}
          {children}
        </div>
      </div>
      {extraGroups}
    </div>
  )
}

/** 生效条件标签行：点标签去掉那一项，「清除条件」一次全复位 */
export function FilterTagRow({
  tags,
  onClear,
}: {
  tags: readonly ExtraFilterTag[]
  onClear: () => void
}) {
  const t = useT()
  return (
    <div
      className="lib-tags"
      role="group"
      aria-label={t("cards.filter.active")}
    >
      {tags.map((tag) => (
        <button
          type="button"
          key={tag.key}
          className="lib-tag"
          aria-label={t("cards.filter.remove", { label: tag.label })}
          onClick={tag.clear}
        >
          {tag.label}
          <LuX aria-hidden />
        </button>
      ))}
      <button
        type="button"
        className="arc-btn arc-btn--ghost arc-btn--sm lib-tags__clear"
        onClick={onClear}
      >
        {t("cards.filter.clear")}
      </button>
    </div>
  )
}

/**
 * 街机筛选舱的内容（外面那块板由页面给，免得面板套面板），现在只有配队页的卡册在用：
 * 平时只有一行搜索 + 「筛选」键 + 排序，键上写着开了几项；点开才摊开内凹槽，
 * 里面按「品质 / 职业 / 属性 / 更多」分组排芯片，children 接在槽的最后一组；
 * 有条件生效时，收着也在底行列出命中张数、每个条件和「清除条件」
 */
export function OwnedCardToolbar({
  library,
  extraTags = [],
  onResetExtra,
  resultCount,
  showCount = true,
  floating = false,
  tagsHost,
  quick,
  children,
}: {
  library: OwnedCardLibrary
  /** 摊开的筛选浮在卡上面（位置由页面的样式给），点外面、按 Esc 收起 */
  floating?: boolean
  /** 生效条件改放到页面别处的这个元素里；不给就留在工具条底行 */
  tagsHost?: HTMLElement | null
  /** 页面自己的常用开关（配队页的「未上阵」），排在搜索框和「筛选」之间 */
  quick?: ReactNode
  /** 附加条件生效时的真实命中张数（null = 还在算）；不给就用服务端这一页的总数 */
  resultCount?: number | null
  /** 工具条外的附加条件：同样显示为生效标签，并让「清除条件」入口出现 */
  extraTags?: readonly ExtraFilterTag[]
  /** 「清除条件」时一并复位附加条件 */
  onResetExtra?: () => void
  /** 命中张数已经写在页面别处（卡册顶栏）时关掉 */
  showCount?: boolean
  /** 页面自己的附加芯片（卡册的快捷筛选），排进内凹槽最后一组 */
  children?: ReactNode
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const wellId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const { view, changeView, changeSearch } = library
  const { filter } = view
  const patch = (next: Partial<CardFilter>) =>
    changeView({ ...view, filter: { ...filter, ...next } })
  const query = library.search.trim()

  const tags = useCardFilterTags(filter, patch)
  const activeCount = tags.length + extraTags.length
  if (query)
    tags.push({
      key: "query",
      label: t("cards.filter.queryTag", { q: query }),
      clear: () => changeSearch(""),
    })
  tags.push(...extraTags)

  useEffect(() => {
    if (!floating || !open) return
    const controller = new AbortController()
    const { signal } = controller
    document.addEventListener(
      "pointerdown",
      ({ target }) => {
        if (
          target instanceof Node &&
          !panelRef.current?.contains(target) &&
          !toggleRef.current?.contains(target)
        )
          setOpen(false)
      },
      { signal }
    )
    // 国家 / 技能下拉自己用掉的 Esc 会 preventDefault；这里用掉的也标上，旁边的详情面板就不跟着关
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return
        event.preventDefault()
        setOpen(false)
        toggleRef.current?.focus({ preventScroll: true })
      },
      { signal }
    )
    return () => controller.abort()
  }, [floating, open])

  // 没有条件时不写总张数，底行整行收起，省一行给卡
  const count =
    !showCount || tags.length === 0
      ? ""
      : resultCount !== undefined
        ? resultCount === null
          ? ""
          : t("cards.results", { n: resultCount.toLocaleString("en-US") })
        : library.rows && library.total !== undefined
          ? t("cards.results", { n: library.total.toLocaleString("en-US") })
          : ""

  const tagRow = tags.length > 0 && (
    <FilterTagRow
      tags={tags}
      onClear={() => {
        changeView({ ...view, filter: NO_FILTER })
        changeSearch("")
        onResetExtra?.()
      }}
    />
  )

  return (
    <div className="lib-filter">
      <div className="lib-filter__top">
        <CardSearch value={library.search} onChange={changeSearch} />
        {quick}
        <button
          ref={toggleRef}
          type="button"
          className="arc-btn arc-btn--sm lib-filter__toggle"
          aria-expanded={open}
          aria-controls={open ? wellId : undefined}
          data-on={activeCount > 0 || undefined}
          onClick={() => setOpen(!open)}
        >
          {t("cards.filter.open")}
          {activeCount > 0 && <small className="arc-num">{activeCount}</small>}
          <LuChevronDown aria-hidden />
        </button>
        <SortSelect view={view} change={changeView} />
      </div>
      {open && (
        <div id={wellId} ref={panelRef} className="lib-filter__panel">
          <CardFilterWell filter={filter} onChange={patch}>
            {children}
          </CardFilterWell>
        </div>
      )}
      <div className="lib-filter__foot">
        <span className="lib-count" role="status">
          {count}
        </span>
        {tagsHost === undefined && tagRow}
      </div>
      {tagsHost && tagRow && createPortal(tagRow, tagsHost)}
    </div>
  )
}
