import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  LuArrowDownWideNarrow,
  LuArrowLeft,
  LuArrowUpNarrowWide,
  LuCheck,
  LuChevronDown,
  LuCopy,
  LuFilterX,
  LuHammer,
  LuLibraryBig,
  LuPackageOpen,
  LuRotateCcw,
  LuSlidersHorizontal,
  LuSparkles,
  LuTag,
  LuTrendingUp,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu"
import { playSfx } from "@/audio/sfx"
import { battlePower } from "@/card/data"
import { RARITIES } from "@/card/types"
import { GameCardFace } from "@/card/GameCardFace"
import { loadAllCards } from "@/desk/expedition/cards"
import {
  NO_FILTER,
  defaultSortOrder,
  matchCardFilter,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import {
  dismantleCardsBatch,
  fetchDeck,
  fetchRecycleQuota,
  fetchUserCards,
  levelUpCard,
  recycleCards,
  toFace,
  type ApiUserCard,
  type CardSort,
  type SortOrder,
} from "@/desk/session/api"
import { fetchCurrentExpedition } from "@/flat/expedition/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { ListCardDialog } from "@/flat/market/ListCardDialog"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES, OWN_LISTINGS_PATH, useRouteSearch } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useDismiss } from "@/flat/ui/useDismiss"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { jobName, shardName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { emitTutorialEvent } from "@/tutorial/events"
import { featureLockHint } from "@/tutorial/unlocks"
import {
  dismantleCoins,
  essenceOf,
  npcRecycleValue,
  NPC_RECYCLE_DAILY_LIMIT,
} from "@choke/shared/economy"
import {
  ITEMS,
  SHARDS_PER_DISMANTLE,
  shardItemId,
  type ItemStack,
} from "@choke/shared/items"
import {
  breakthroughCoinCost,
  expToNext,
  isHeroCardId,
  levelCap,
} from "@choke/shared/progression"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import { CardPageTabs, CardPager, CardSearch } from "./CardPages"
import {
  CardFilterWell,
  FilterTagRow,
  useCardFilterTags,
  useOwnedCardLibrary,
  type ExtraFilterTag,
} from "./OwnedCardLibrary"
import "./album.css"

type Operation = "dismantle" | "recycle"
const VERB: Record<Operation, MessageKey> = {
  dismantle: "album.verb.dismantle",
  recycle: "album.verb.recycle",
}
const BATCH_MAX = 60

const SORT_OPTIONS: readonly (readonly [CardSort, MessageKey])[] = [
  ["recent", "cards.sort.recent"],
  ["rarity", "cards.sort.rarity"],
  ["level", "cards.sort.level"],
  ["pp", "cards.sort.pp"],
  ["name", "cards.sort.name"],
]

const PAGE_ROW_OPTIONS = [3, 4, 5, 6, 7] as const
const DEFAULT_PAGE_ROWS = 3

function currentPoolCols(): number {
  if (typeof window === "undefined") return 8
  if (window.matchMedia("(min-width: 1200px)").matches) return 8
  if (window.matchMedia("(min-width: 900px)").matches) return 6
  if (window.matchMedia("(min-width: 620px)").matches) return 4
  return 3
}

function rewardText(
  stacks: readonly ItemStack[],
  essence: number,
  coins: number,
  t: Translate,
  locale: Locale
) {
  const counts = new Map<ItemStack["itemId"], number>()
  for (const { itemId, count } of stacks) {
    counts.set(itemId, (counts.get(itemId) ?? 0) + count)
  }
  const labels = [...counts].map(
    ([id, count]) =>
      `${shardName(ITEMS[id].rarity, ITEMS[id].name, locale)} ×${count}`
  )
  if (coins) labels.push(t("album.reward.coins", { n: coins }))
  if (essence) labels.push(t("album.reward.essence", { n: essence }))
  return labels.join(" · ")
}

function estimate(
  operation: Operation,
  rows: readonly ApiUserCard[],
  t: Translate,
  locale: Locale
) {
  if (operation === "recycle")
    return t("album.reward.coins", {
      n: rows.reduce(
        (sum, row) =>
          sum + npcRecycleValue(row.rarity, row.level, row.exp, false),
        0
      ),
    })
  return rewardText(
    rows.map(({ rarity }) => ({
      itemId: shardItemId(rarity),
      count: SHARDS_PER_DISMANTLE,
    })),
    rows.reduce((sum, row) => sum + essenceOf(row.rarity, row.foil), 0),
    rows.reduce((sum, row) => sum + dismantleCoins(row.rarity), 0),
    t,
    locale
  )
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

/**
 * 快捷筛选（全量本地）的排序，口径对齐服务端 `GET /users/:id/cards`：
 * 方向作用于主键与 id 兜底；pp 缺失无论升降序都排在最后（nulls last）；按等级同级时高稀有度在前。
 */
function sortLocal(
  rows: readonly ApiUserCard[],
  sort: CardSort,
  order: SortOrder
) {
  const sign = order === "asc" ? 1 : -1
  const rank = (row: ApiUserCard) => RARITIES.indexOf(row.rarity)
  const byId = (a: ApiUserCard, b: ApiUserCard) =>
    sign * (a.userCardId - b.userCardId)
  const byPp = (a: ApiUserCard, b: ApiUserCard) => {
    if (a.pp == null || b.pp == null)
      return a.pp == null ? (b.pp == null ? 0 : 1) : -1
    return sign * (Number(a.pp) - Number(b.pp))
  }
  const compare: Record<CardSort, (a: ApiUserCard, b: ApiUserCard) => number> =
    {
      recent: byId,
      rarity: (a, b) => sign * (rank(a) - rank(b)) || byPp(a, b) || byId(a, b),
      pp: (a, b) => byPp(a, b) || byId(a, b),
      level: (a, b) =>
        sign * (a.level - b.level) || rank(b) - rank(a) || byId(a, b),
      name: (a, b) => sign * a.name.localeCompare(b.name) || byId(a, b),
    }
  return [...rows].sort(compare[sort])
}

function canUpgradeOrBreakthrough(
  row: ApiUserCard,
  expPool: number,
  coins: number
): boolean {
  const hero = isHeroCardId(row.id)
  if (row.level >= levelCap(hero)) return false
  const needExp = expToNext(row.level, row.rarity, hero)
  const btCoins = breakthroughCoinCost(row.level, hero)
  if (btCoins > 0 && coins < btCoins) return false
  return expPool >= needExp
}

export function AlbumPage() {
  const t = useT()
  const locale = useLocale()
  const { user, progress, notify, refreshUser, refreshPacks } = useFlat()
  const userId = user.id

  const [poolCols, setPoolCols] = useState(currentPoolCols)
  const [pageRows, setPageRows] = useState<number>(DEFAULT_PAGE_ROWS)
  useEffect(() => {
    const sync = () => setPoolCols(currentPoolCols())
    window.addEventListener("resize", sync)
    return () => window.removeEventListener("resize", sync)
  }, [])
  const limit = pageRows * poolCols

  const library = useOwnedCardLibrary(userId, limit, "recent")
  const { rows, error, page, pageCount } = library

  // 右侧详情台当前选中的卡（点击左侧卡面直接切换，不弹窗）；打开完整弹窗时用 detailModal
  const [focused, setFocused] = useState<ApiUserCard | null>(null)
  const [detailModal, setDetailModal] = useState<ApiUserCard | null>(null)
  const [upgrading, setUpgrading] = useState(false)
  const [upgradeNotice, setUpgradeNotice] = useState<{
    text: string
    error?: boolean
  } | null>(null)

  const [filterOpen, setFilterOpen] = useState(false)
  const filterRootRef = useRef<HTMLDivElement>(null)
  const filterToggleRef = useRef<HTMLButtonElement>(null)
  const filterCabinId = useId()
  useDismiss(filterRootRef, filterOpen, () => setFilterOpen(false))

  const listingMode =
    new URLSearchParams(useRouteSearch()).get("mode") === "list"
  const [onlyUpgradable, setOnlyUpgradable] = useState(false)
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)
  const [quickPage, setQuickPage] = useState(0)
  const quickMode = onlyUpgradable || onlyDuplicates
  const quickBasis = `${library.search.trim()}\n${JSON.stringify(library.view)}`
  const [seenQuickBasis, setSeenQuickBasis] = useState(quickBasis)
  if (seenQuickBasis !== quickBasis) {
    setSeenQuickBasis(quickBasis)
    setQuickPage(0)
  }

  const loadAll = useCallback(
    (signal: AbortSignal) => loadAllCards(userId, signal),
    [userId]
  )
  const allCards = useResource(quickMode ? loadAll : null)

  const [operation, setOperation] = useState<Operation | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [preview, setPreview] = useState<ApiUserCard[] | null>(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [notice, setNotice] = useState("")
  const dismantleLock = featureLockHint("dismantle", progress)
  const recycleLock = featureLockHint("npc-recycle", progress)
  const operationLock = operation === "recycle" ? recycleLock : dismantleLock
  const loadQuota = useCallback(
    (signal: AbortSignal) => fetchRecycleQuota(userId, signal),
    [userId]
  )
  const quota = useResource(
    operation === "recycle" && !recycleLock ? loadQuota : null
  )
  const loadExpedition = useCallback(
    (signal: AbortSignal) => fetchCurrentExpedition(userId, signal),
    [userId]
  )
  const expedition = useResource(operation ? loadExpedition : null)
  const loadDeck = useCallback(
    (signal: AbortSignal) => fetchDeck(userId, signal),
    [userId]
  )
  const deck = useResource(operation ? loadDeck : null)
  const locked = new Set(expedition.data?.pool.map((card) => card.userCardId))
  const deckIds = useMemo(
    () =>
      new Set(
        deck.data?.slots.flatMap((slot) =>
          slot.card ? [slot.card.userCardId] : []
        ) ?? []
      ),
    [deck.data]
  )

  const quickFiltered = useMemo(() => {
    if (!quickMode || !allCards.data) return null
    const allRows = allCards.data.rows
    const counts = new Map<string, number>()
    if (onlyDuplicates) {
      for (const row of allRows)
        counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    }
    const q = library.search.trim().toLowerCase()
    const expPool = user.expPool ?? 0
    const coins = user.coins ?? 0
    const matched = allRows.filter((row) => {
      if (
        !matchCardFilter(
          library.view.filter,
          row,
          row.skillRefs.map((s) => s.skillId)
        )
      )
        return false
      if (q && !row.name.toLowerCase().includes(q)) return false
      if (onlyUpgradable && !canUpgradeOrBreakthrough(row, expPool, coins))
        return false
      if (onlyDuplicates && (counts.get(row.id) ?? 0) <= 1) return false
      return true
    })
    return sortLocal(matched, library.view.sort, library.view.order)
  }, [
    quickMode,
    allCards.data,
    onlyDuplicates,
    onlyUpgradable,
    library.search,
    library.view,
    user.expPool,
    user.coins,
  ])

  const patchFilter = (next: Partial<CardFilter>) =>
    library.changeView({
      ...library.view,
      filter: { ...library.view.filter, ...next },
    })

  const filterTags = useCardFilterTags(library.view.filter, patchFilter)
  if (library.search.trim()) {
    filterTags.push({
      key: "query",
      label: t("cards.filter.queryTag", { q: library.search.trim() }),
      clear: () => library.changeSearch(""),
    })
  }
  const quickTags: ExtraFilterTag[] = []
  if (onlyUpgradable)
    quickTags.push({
      key: "quick-upgradable",
      label: t("album.quick.upgradable"),
      clear: () => {
        setOnlyUpgradable(false)
        setQuickPage(0)
      },
    })
  if (onlyDuplicates)
    quickTags.push({
      key: "quick-duplicates",
      label: t("album.quick.duplicates"),
      clear: () => {
        setOnlyDuplicates(false)
        setQuickPage(0)
      },
    })
  const allTags = [...filterTags, ...quickTags]

  function resetQuick() {
    setOnlyUpgradable(false)
    setOnlyDuplicates(false)
    setQuickPage(0)
  }
  function clearAllFilters() {
    library.changeView({ ...library.view, filter: NO_FILTER })
    library.changeSearch("")
    resetQuick()
  }
  const anyFilter =
    library.filtered || quickMode || library.search.trim() !== ""

  const activeTotal = quickMode ? quickFiltered?.length : library.total
  const activePageCount = quickMode
    ? Math.max(1, Math.ceil((quickFiltered?.length ?? 0) / limit))
    : pageCount
  const activePage = quickMode ? Math.min(quickPage, activePageCount - 1) : page
  const activeRows = quickMode
    ? quickFiltered?.slice(activePage * limit, (activePage + 1) * limit)
    : rows
  const activeError = quickMode ? allCards.error : error

  // 若列表更新，同步刷新右侧正在查看的卡牌数据
  const activeFocused = useMemo(() => {
    if (!focused) return null
    const fresh = activeRows?.find((r) => r.userCardId === focused.userCardId)
    return fresh ?? focused
  }, [focused, activeRows])

  const cap =
    operation === "recycle"
      ? Math.min(quota.data?.remaining ?? 0, NPC_RECYCLE_DAILY_LIMIT)
      : BATCH_MAX
  const eligibleOnPage =
    activeRows?.filter(
      (row) =>
        !isHeroCardId(row.id) &&
        !deckIds.has(row.userCardId) &&
        !locked.has(row.userCardId)
    ) ?? []
  const allOnPage =
    eligibleOnPage.length > 0 &&
    eligibleOnPage.every((row) => selected.includes(row.userCardId))
  const cancelPage =
    allOnPage ||
    (selected.length >= cap &&
      eligibleOnPage.some((row) => selected.includes(row.userCardId)))

  function switchOperation(next: Operation | null) {
    setOperation(next)
    if (next === "recycle") quota.reload()
    if (next) {
      expedition.reload()
      deck.reload()
    }
    setSelected([])
    setPreview(null)
    setNotice("")
  }

  function refresh() {
    library.reload()
    if (quickMode) allCards.reload()
    refreshUser()
    refreshPacks()
    void refreshQuests()
  }

  async function handleQuickLevelUp(card: ApiUserCard) {
    if (upgrading) return
    setUpgrading(true)
    setUpgradeNotice(null)
    try {
      const res = await levelUpCard(userId, card.userCardId)
      playSfx("levelup")
      emitTutorialEvent("card-upgraded")
      setFocused(res.card)
      setUpgradeNotice({
        text: `升级成功 · Lv.${res.card.level}（消耗 ${res.spent.toLocaleString("en-US")} EXP）`,
      })
      refresh()
    } catch (err) {
      playSfx("error")
      setUpgradeNotice({
        text: errorText(err, "升级失败"),
        error: true,
      })
    } finally {
      setUpgrading(false)
    }
  }

  // Resolve selected IDs again without page filters, then check quota and expedition locks.
  async function validateSelection() {
    const [fresh, active, currentQuota] = await Promise.all([
      fetchUserCards(userId, { ids: selected, limit: BATCH_MAX }),
      fetchCurrentExpedition(userId),
      operation === "recycle"
        ? fetchRecycleQuota(userId)
        : Promise.resolve(null),
    ])
    const activeIds = new Set(active?.pool.map((card) => card.userCardId))
    const owned = new Map(fresh.rows.map((row) => [row.userCardId, row]))
    const valid = selected.flatMap((id) => {
      const row = owned.get(id)
      return row && !isHeroCardId(row.id) && !activeIds.has(id) ? [row] : []
    })
    if (valid.length !== selected.length) {
      setSelected(valid.map((row) => row.userCardId))
      library.reload()
      expedition.reload()
      throw new Error(t("album.err.stale"))
    }
    if (currentQuota && valid.length > currentQuota.remaining) {
      throw new Error(t("album.err.quota", { n: currentQuota.remaining }))
    }
    return valid
  }

  async function handleBatch(confirm: boolean) {
    if (
      !operation ||
      operationLock ||
      inFlight.current ||
      !selected.length ||
      selected.length > cap ||
      (confirm && !preview)
    )
      return
    inFlight.current = true
    setBusy(true)
    setNotice("")
    try {
      const fresh = await validateSelection()
      if (!confirm) {
        setPreview(fresh)
        return
      }
      if (
        preview &&
        estimate(operation, fresh, t, locale) !==
          estimate(operation, preview, t, locale)
      ) {
        setPreview(fresh)
        setNotice(t("album.err.rewardChanged"))
        return
      }
      const ids = fresh.map((row) => row.userCardId)
      let message: string
      if (operation === "recycle") {
        const result = await recycleCards(userId, ids)
        message = t("album.done.recycle", {
          n: result.recycledCount,
          coins: result.coinsGained,
        })
        quota.reload()
      } else {
        const result = await dismantleCardsBatch(userId, ids)
        message = t("album.done.dismantle", {
          n: result.removedUserCardIds.length,
          rewards: rewardText(
            result.itemsGained,
            result.essenceGained,
            result.coinsGained,
            t,
            locale
          ),
        })
      }
      setSelected([])
      setPreview(null)
      refresh()
      notify(message, "success")
    } catch (error) {
      setPreview(null)
      setNotice(errorText(error, t("album.err.fallback")))
      if (operation === "recycle") quota.reload()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const totalText =
    activeTotal === undefined
      ? null
      : t("cards.results", { n: activeTotal.toLocaleString("en-US") })

  const batchToggle = (
    <button
      className="arc-btn arc-btn--sm album-batch-toggle"
      type="button"
      disabled={busy || Boolean(dismantleLock && recycleLock)}
      title={dismantleLock && recycleLock ? dismantleLock : undefined}
      aria-pressed={Boolean(operation)}
      onClick={() =>
        switchOperation(
          operation ? null : dismantleLock ? "recycle" : "dismantle"
        )
      }
    >
      {operation ? <LuX aria-hidden /> : <LuHammer aria-hidden />}
      {operation ? t("album.batch.exit") : t("album.batch.enter")}
    </button>
  )

  const asc = library.view.order === "asc"
  const activeFilterCount = filterTags.length

  // 右侧选中卡的升级计算
  const focusedHero = activeFocused ? isHeroCardId(activeFocused.id) : false
  const focusedCap = activeFocused ? levelCap(focusedHero) : 0
  const focusedMax = activeFocused ? activeFocused.level >= focusedCap : false
  const focusedNeedExp =
    activeFocused && !focusedMax
      ? expToNext(activeFocused.level, activeFocused.rarity, focusedHero)
      : 0
  const focusedBtCoins =
    activeFocused && !focusedMax
      ? breakthroughCoinCost(activeFocused.level, focusedHero)
      : 0
  const userExpPool = user.expPool ?? 0
  const userCoins = user.coins ?? 0
  const canUpgradeNow =
    Boolean(activeFocused) &&
    !focusedMax &&
    userExpPool >= focusedNeedExp &&
    (focusedBtCoins <= 0 || userCoins >= focusedBtCoins)

  return (
    <section
      className="arc-page arc-page--fill album-page"
      aria-label={t("nav.album")}
    >
      <h1 className="arc-sr-only">{t("nav.album")}</h1>

      {/* 顶栏：三联页切换 + 命中计数 + 挂牌返回 */}
      <div className="arc-toolbar">
        <CardPageTabs />
        <span className="arc-toolbar__spacer" />
        <div className="arc-toolbar__group">
          {listingMode && (
            <span className="arc-pill arc-pill--good album-listing">
              <LuTag aria-hidden />
              {t("album.listing.title")}
            </span>
          )}
          {listingMode && (
            <Link
              className="arc-btn arc-btn--ghost arc-btn--sm"
              to={OWN_LISTINGS_PATH}
            >
              <LuArrowLeft aria-hidden />
              {t("album.listing.back")}
            </Link>
          )}
          <span className="arc-pill album-total" role="status">
            <LuLibraryBig aria-hidden />
            {totalText && <b className="arc-num">{totalText}</b>}
          </span>
        </div>
      </div>

      {/* 主体：左 72% 卡池操作区 + 右 28% 详情/操作台 */}
      <div className="album-body">
        <section className="album-pool" aria-label={t("album.aria")}>
          <div className="album-pool__head" ref={filterRootRef}>
            <div className="album-filter-bar">
              <CardSearch
                value={library.search}
                onChange={library.changeSearch}
              />
              <button
                type="button"
                ref={filterToggleRef}
                className="lib-chip album-filter-toggle"
                aria-expanded={filterOpen}
                aria-controls={filterCabinId}
                onClick={() => setFilterOpen((v) => !v)}
              >
                <LuSlidersHorizontal aria-hidden />
                {t("cards.filter.open")}
                {activeFilterCount > 0 && <small>{activeFilterCount}</small>}
                <LuChevronDown aria-hidden className="album-filter-caret" />
              </button>
              <button
                type="button"
                className="lib-chip"
                aria-pressed={onlyUpgradable}
                onClick={() => {
                  setOnlyUpgradable((v) => !v)
                  setQuickPage(0)
                }}
              >
                <LuTrendingUp aria-hidden />
                {t("album.quick.upgradable")}
              </button>
              <button
                type="button"
                className="lib-chip"
                aria-pressed={onlyDuplicates}
                onClick={() => {
                  setOnlyDuplicates((v) => !v)
                  setQuickPage(0)
                }}
              >
                <LuCopy aria-hidden />
                {t("album.quick.duplicates")}
              </button>
              {anyFilter && (
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm"
                  onClick={clearAllFilters}
                  title={t("cards.filter.clear")}
                >
                  <LuRotateCcw aria-hidden />
                  {t("cards.filter.clear")}
                </button>
              )}
              <div className="lib-sort album-sort">
                <FlatSelect
                  label={t("cards.sort.label")}
                  value={library.view.sort}
                  options={SORT_OPTIONS.map(
                    ([value, key]) => [value, t(key)] as const
                  )}
                  onChange={(sort) =>
                    library.changeView({
                      ...library.view,
                      sort,
                      order: defaultSortOrder(sort),
                    })
                  }
                />
                <button
                  type="button"
                  className="arc-btn arc-btn--sm lib-order"
                  aria-label={t("cards.sort.orderAria", {
                    dir: t(asc ? "cards.sort.asc" : "cards.sort.desc"),
                  })}
                  title={t("cards.sort.toggleOrder")}
                  onClick={() =>
                    library.changeView({
                      ...library.view,
                      order: asc ? "desc" : "asc",
                    })
                  }
                >
                  {asc ? (
                    <LuArrowUpNarrowWide aria-hidden />
                  ) : (
                    <LuArrowDownWideNarrow aria-hidden />
                  )}
                </button>
              </div>
              {batchToggle}
            </div>

            {!filterOpen && allTags.length > 0 && (
              <div className="album-filter-tags">
                <FilterTagRow tags={allTags} onClear={clearAllFilters} />
              </div>
            )}
          </div>

          <div className="album-pool__body">
            {filterOpen && (
              <div
                className="album-filter-cabin"
                id={filterCabinId}
                role="region"
                aria-label={t("cards.filter.open")}
              >
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm album-filter-cabin__close"
                  aria-label={t("common.close")}
                  title={t("common.close")}
                  onClick={() => {
                    setFilterOpen(false)
                    filterToggleRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <LuX aria-hidden />
                </button>
                <CardFilterWell
                  filter={library.view.filter}
                  onChange={patchFilter}
                />
                {allTags.length > 0 && (
                  <div className="album-filter-cabin__foot">
                    <FilterTagRow tags={allTags} onClear={clearAllFilters} />
                  </div>
                )}
              </div>
            )}

            <div
              className="album-pool__scroll"
              role="region"
              aria-label={t("album.aria")}
            >
              {activeError ? (
                <div className="arc-empty lib-error" role="alert">
                  <span className="arc-empty__icon" aria-hidden>
                    <LuTriangleAlert />
                  </span>
                  <p className="arc-empty__text">{activeError}</p>
                  <div className="arc-empty__actions">
                    <button
                      className="arc-btn"
                      type="button"
                      onClick={quickMode ? allCards.reload : library.reload}
                    >
                      {t("common.retry")}
                    </button>
                  </div>
                </div>
              ) : !activeRows ? (
                <div className="album-grid" aria-busy="true">
                  {Array.from({ length: limit }, (_, i) => (
                    <div key={i} className="album-skel" />
                  ))}
                </div>
              ) : activeRows.length === 0 ? (
                anyFilter ? (
                  <div className="arc-empty" role="status">
                    <span className="arc-empty__icon" aria-hidden>
                      <LuFilterX />
                    </span>
                    <p className="arc-empty__title">{t("cards.noMatchHint")}</p>
                    <div className="arc-empty__actions">
                      <button
                        className="arc-btn"
                        type="button"
                        onClick={clearAllFilters}
                      >
                        {t("cards.filter.clearAll")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="arc-empty" role="status">
                    <span className="arc-empty__icon" aria-hidden>
                      <LuPackageOpen />
                    </span>
                    <p className="arc-empty__title">{t("cards.empty")}</p>
                    <p className="arc-empty__text">{t("cards.emptyHint")}</p>
                    <div className="arc-empty__actions">
                      <Link
                        className="arc-btn arc-btn--primary"
                        to={FLAT_ROUTES.packs}
                      >
                        <LuPackageOpen aria-hidden />
                        {t("cards.goPacks")}
                      </Link>
                    </div>
                  </div>
                )
              ) : (
                <div className="album-grid arc-stagger">
                  {activeRows.map((row) => {
                    const checked = selected.includes(row.userCardId)
                    const isFocused =
                      !operation &&
                      activeFocused?.userCardId === row.userCardId
                    const hero = isHeroCardId(row.id)
                    const inDeck = deckIds.has(row.userCardId)
                    const reason = hero
                      ? t("album.reason.hero")
                      : inDeck
                        ? t("album.reason.deck")
                        : locked.has(row.userCardId)
                          ? t("album.reason.busy")
                          : ""
                    const listingLabel =
                      listingMode && !operation
                        ? hero
                          ? t("album.listing.heroNo")
                          : `${row.id.startsWith("mirror-") ? t("cards.type.mirror") : t("cards.type.pool")}${row.serial ? ` #${row.serial}` : ""}`
                        : ""
                    const disabled = operation
                      ? Boolean(
                          busy ||
                          operationLock ||
                          (!checked && (reason || selected.length >= cap))
                        )
                      : listingMode && hero
                    return (
                      <button
                        key={row.userCardId}
                        type="button"
                        className="album-tile"
                        aria-label={`${row.name} · ${rarityName(row.rarity, locale)} · Lv.${row.level}${operation && reason ? ` · ${reason}` : ""}${listingLabel ? ` · ${listingLabel}` : ""}`}
                        aria-pressed={operation ? checked : isFocused}
                        data-locked={Boolean(operation && reason) || undefined}
                        disabled={disabled}
                        onClick={() => {
                          if (operation) {
                            setNotice("")
                            setSelected(
                              checked
                                ? selected.filter((id) => id !== row.userCardId)
                                : [...selected, row.userCardId]
                            )
                          } else if (listingMode) {
                            setDetailModal(row)
                          } else {
                            setUpgradeNotice(null)
                            setFocused(row)
                          }
                        }}
                      >
                        <GameCardFace card={toFace(row)} thumbnail />
                        {operation && reason && (
                          <span className="album-tile__lock">{reason}</span>
                        )}
                        {operation && !reason && checked && (
                          <span className="album-tile__check" aria-hidden>
                            <LuCheck />
                          </span>
                        )}
                        {listingLabel && (
                          <span className="album-listing-label">
                            {listingLabel}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="album-pool__pager">
            <div
              className="album-page-size"
              role="group"
              aria-label={t("prep.page.sizeAria")}
            >
              <span>{t("prep.page.per")}</span>
              {PAGE_ROW_OPTIONS.map((rc) => {
                const sz = rc * poolCols
                return (
                  <button
                    key={rc}
                    type="button"
                    className="album-size-btn bk-num"
                    aria-pressed={pageRows === rc}
                    title={t("prep.page.rowsTitle", { rows: rc, count: sz })}
                    onClick={() => {
                      setPageRows(rc)
                      setQuickPage(0)
                    }}
                  >
                    {sz}
                  </button>
                )
              })}
              <span>{t("prep.page.unit")}</span>
            </div>
            {!!activeTotal && activeRows && (
              <CardPager
                page={activePage}
                pageCount={activePageCount}
                onChange={quickMode ? setQuickPage : library.changePage}
                disabled={busy}
              />
            )}
          </div>
        </section>

        {/* 右侧 28%：批量处理 / 选中卡牌详情台 / 卡册总览 */}
        <aside className="album-inspector" aria-label={t("album.aria")}>
          {operation ? (
            <div className="album-inspector__inner album-inspector--batch">
              <div className="album-inspector__head">
                <div className="album-pool__title">
                  <i className="album-pool__bar is-amber" aria-hidden />
                  <h2>{t("album.batchAria")}</h2>
                </div>
                {batchToggle}
              </div>
              <div
                className="arc-seg arc-seg--block"
                role="group"
                aria-label={t("album.batchAria")}
              >
                {(["dismantle", "recycle"] as const).map((op) => {
                  const lock = op === "dismantle" ? dismantleLock : recycleLock
                  return (
                    <button
                      key={op}
                      className="arc-seg__item"
                      type="button"
                      aria-pressed={operation === op}
                      disabled={busy || Boolean(lock)}
                      title={lock ?? undefined}
                      onClick={() => {
                        if (operation !== op) switchOperation(op)
                      }}
                    >
                      {t(VERB[op])}
                    </button>
                  )
                })}
              </div>
              <div className="album-batch__counts">
                <span className="arc-pill arc-pill--osu">
                  <LuCheck aria-hidden />
                  <b className="arc-num">
                    {t("album.selected", { n: selected.length, cap })}
                  </b>
                </span>
                {operation === "recycle" && quota.data && (
                  <span className="arc-pill arc-pill--gold">
                    <b className="arc-num">
                      {t("album.quotaLeft", {
                        n: quota.data.remaining,
                        max: quota.data.dailyLimit,
                      })}
                    </b>
                  </span>
                )}
              </div>
              <p className="album-batch__hint">
                {t("album.batch.protectHint")}
              </p>
              {operationLock && (
                <p className="album-batch__note" role="status">
                  {operationLock}
                </p>
              )}
              {operation === "recycle" &&
                !operationLock &&
                !quota.data &&
                !quota.error && (
                  <p className="album-batch__note" role="status">
                    {t("album.quotaLoading")}
                  </p>
                )}
              {operation === "recycle" && quota.error && (
                <div className="album-batch__alert" role="alert">
                  {quota.error}{" "}
                  <button
                    type="button"
                    className="arc-btn arc-btn--ghost arc-btn--sm"
                    onClick={quota.reload}
                  >
                    {t("album.retryQuota")}
                  </button>
                </div>
              )}
              {expedition.error && (
                <div className="album-batch__alert" role="alert">
                  {t("album.expFail", { e: expedition.error })}{" "}
                  <button
                    type="button"
                    className="arc-btn arc-btn--ghost arc-btn--sm"
                    onClick={expedition.reload}
                  >
                    {t("common.retry")}
                  </button>
                </div>
              )}
              <div className="album-batch__actions">
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  disabled={
                    busy ||
                    Boolean(operationLock) ||
                    !eligibleOnPage.length ||
                    (!cancelPage && selected.length >= cap)
                  }
                  onClick={() => {
                    setNotice("")
                    const visible = new Set(
                      eligibleOnPage.map((row) => row.userCardId)
                    )
                    setSelected(
                      cancelPage
                        ? selected.filter((id) => !visible.has(id))
                        : [...new Set([...selected, ...visible])].slice(0, cap)
                    )
                  }}
                >
                  {cancelPage
                    ? t("album.page.deselect")
                    : t("album.page.select")}
                </button>
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm"
                  disabled={busy || !selected.length}
                  onClick={() => {
                    setSelected([])
                    setNotice("")
                  }}
                >
                  {t("album.clearSelection")}
                </button>
              </div>
              <div className="album-inspector__foot">
                {notice && !preview && (
                  <p className="album-batch__alert" role="alert">
                    {notice}
                  </p>
                )}
                <button
                  type="button"
                  className="arc-btn arc-btn--primary arc-btn--block"
                  disabled={
                    busy ||
                    Boolean(operationLock) ||
                    !selected.length ||
                    selected.length > cap
                  }
                  onClick={() => void handleBatch(false)}
                >
                  {busy
                    ? t("album.checking")
                    : t("album.preview", { verb: t(VERB[operation]) })}
                </button>
              </div>
            </div>
          ) : activeFocused ? (
            <div className="album-inspector__inner">
              <div className="album-inspector__head">
                <div className="album-inspector__name-wrap">
                  <h2 className="album-inspector__name">{activeFocused.name}</h2>
                  <span className="album-inspector__sub">
                    {rarityName(activeFocused.rarity, locale)} ·{" "}
                    {jobName(activeFocused.job, t)}
                  </span>
                </div>
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost arc-btn--sm"
                  aria-label={t("common.close")}
                  onClick={() => {
                    setFocused(null)
                    setUpgradeNotice(null)
                  }}
                >
                  <LuX aria-hidden />
                </button>
              </div>

              <div className="album-inspector__scroll">
                <div className="album-inspector__stage">
                  <div className="album-inspector__card">
                    <GameCardFace card={toFace(activeFocused)} />
                  </div>
                </div>

                <div className="album-inspector__stats bk-num">
                  <div className="album-inspector__stat">
                    <span>Lv.</span>
                    <b>
                      {activeFocused.level} / {focusedCap}
                    </b>
                  </div>
                  <div className="album-inspector__stat">
                    <span>BP</span>
                    <b>
                      {battlePower(toFace(activeFocused)).toLocaleString("en-US")}
                    </b>
                  </div>
                  <div className="album-inspector__stat">
                    <span>{t("cards.sort.pp")}</span>
                    <b>
                      {activeFocused.pp != null
                        ? Math.round(Number(activeFocused.pp)).toLocaleString(
                            "en-US"
                          )
                        : "—"}
                    </b>
                  </div>
                </div>

                <div className="album-inspector__skills">
                  {activeFocused.skillRefs.map((ref, idx) => {
                    const def = skillById(ref.skillId)
                    const name = def
                      ? skillName(def.name, locale)
                      : ref.skillId
                    const desc = def ? describeSkill(def) : ""
                    return (
                      <div
                        key={`${ref.skillId}-${idx}`}
                        className="album-inspector__skill"
                      >
                        <div className="album-inspector__skill-head">
                          <b>{name}</b>
                          {def && (
                            <span className="album-inspector__ap bk-num">
                              {def.ap} AP
                            </span>
                          )}
                        </div>
                        {desc && (
                          <p className="album-inspector__skill-desc">{desc}</p>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="album-inspector__foot">
                {!focusedMax && (
                  <div className="album-inspector__cost bk-num">
                    <span>
                      EXP {userExpPool.toLocaleString("en-US")} /{" "}
                      {focusedNeedExp.toLocaleString("en-US")}
                    </span>
                    {focusedBtCoins > 0 && (
                      <span>
                        金币 {focusedBtCoins.toLocaleString("en-US")}
                      </span>
                    )}
                  </div>
                )}
                {upgradeNotice && (
                  <p
                    className={
                      upgradeNotice.error
                        ? "album-batch__alert"
                        : "album-inspector__ok"
                    }
                    role="status"
                  >
                    {upgradeNotice.text}
                  </p>
                )}
                <div className="album-inspector__btns">
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => setDetailModal(activeFocused)}
                  >
                    <LuSparkles aria-hidden />
                    完整详情 / 养成
                  </button>
                  {listingMode && !focusedHero && (
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      onClick={() => setDetailModal(activeFocused)}
                    >
                      <LuTag aria-hidden />
                      上架市场
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="arc-btn arc-btn--primary arc-btn--block"
                  disabled={upgrading || !canUpgradeNow}
                  onClick={() => void handleQuickLevelUp(activeFocused)}
                >
                  {upgrading
                    ? "升级中…"
                    : focusedMax
                      ? "已达等级上限"
                      : focusedBtCoins > 0
                        ? "突破并升级"
                        : "升级"}
                </button>
              </div>
            </div>
          ) : (
            <div className="album-inspector__inner album-inspector--overview">
              <div className="album-inspector__head">
                <div className="album-pool__title">
                  <i className="album-pool__bar" aria-hidden />
                  <h2>卡册总览</h2>
                </div>
              </div>
              <div className="album-overview">
                <div className="album-overview__hero">
                  <span className="album-overview__label">当前命中藏卡</span>
                  <strong className="album-overview__count bk-num">
                    {activeTotal !== undefined
                      ? activeTotal.toLocaleString("en-US")
                      : "—"}
                  </strong>
                </div>
                <p className="album-overview__hint">
                  点击左侧任意卡牌，即可在此查看高清大卡面、完整技能说明，并直接进行升级与突破。
                </p>
                <div className="album-overview__shortcuts">
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm arc-btn--block"
                    aria-pressed={onlyUpgradable}
                    onClick={() => {
                      setOnlyUpgradable((v) => !v)
                      setQuickPage(0)
                    }}
                  >
                    <LuTrendingUp aria-hidden />
                    {t("album.quick.upgradable")}
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm arc-btn--block"
                    aria-pressed={onlyDuplicates}
                    onClick={() => {
                      setOnlyDuplicates((v) => !v)
                      setQuickPage(0)
                    }}
                  >
                    <LuCopy aria-hidden />
                    {t("album.quick.duplicates")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>

      {preview && operation && (
        <FlatDialog
          title={t("album.previewTitle", { verb: t(VERB[operation]) })}
          onClose={() => setPreview(null)}
          busy={busy}
        >
          <p>
            {t("album.previewText", {
              verb: t(VERB[operation]),
              n: preview.length,
            })}
          </p>
          <p className="album-dialog__estimate">
            {t("album.estimate", {
              v: estimate(operation, preview, t, locale),
            })}
          </p>
          <details className="album-dialog__list">
            <summary>{t("album.viewList")}</summary>
            <ul>
              {preview.map((row) => (
                <li key={row.userCardId}>
                  {row.name} · {rarityName(row.rarity, locale)} · Lv.{row.level}
                  {row.foil ? ` · ${t("cards.foilTag")}` : ""}
                </li>
              ))}
            </ul>
          </details>
          {notice && (
            <p className="album-batch__alert" role="alert">
              {notice}
            </p>
          )}
          <div className="album-dialog__actions">
            <button
              className="arc-btn arc-btn--ghost"
              type="button"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              {t("album.cancel")}
            </button>
            <button
              className="arc-btn arc-btn--danger"
              type="button"
              disabled={busy || Boolean(operationLock) || selected.length > cap}
              onClick={() => void handleBatch(true)}
            >
              {busy
                ? t("album.processing")
                : t("album.confirm", { verb: t(VERB[operation]) })}
            </button>
          </div>
        </FlatDialog>
      )}

      {detailModal &&
        (listingMode ? (
          <ListCardDialog
            card={detailModal}
            onClose={() => setDetailModal(null)}
            onListed={() => {
              setDetailModal(null)
              refresh()
            }}
          />
        ) : (
          <CardDetail
            card={detailModal}
            userId={userId}
            onClose={() => setDetailModal(null)}
            onChanged={refresh}
          />
        ))}
    </section>
  )
}
