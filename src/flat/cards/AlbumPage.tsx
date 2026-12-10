import { useCallback, useMemo, useRef, useState } from "react"
import {
  LuArrowLeft,
  LuCheck,
  LuCopy,
  LuFilterX,
  LuHammer,
  LuLibraryBig,
  LuPackageOpen,
  LuTag,
  LuTrendingUp,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu"
import { RARITIES } from "@/card/types"
import { GameCardFace } from "@/card/GameCardFace"
import { loadAllCards } from "@/desk/expedition/cards"
import { NO_FILTER, matchCardFilter } from "@/desk/panels/cards/cardFilter"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import {
  dismantleCardsBatch,
  fetchDeck,
  fetchRecycleQuota,
  fetchUserCards,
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
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { shardName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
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
import { CardPageTabs, CardPager, useOwnedCardGrid } from "./CardPages"
import {
  OwnedCardToolbar,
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
  const { results, limit } = useOwnedCardGrid()
  const library = useOwnedCardLibrary(userId, limit, "recent")
  const { rows, error, page, pageCount } = library
  const [detail, setDetail] = useState<ApiUserCard | null>(null)
  const listingMode =
    new URLSearchParams(useRouteSearch()).get("mode") === "list"
  const [onlyUpgradable, setOnlyUpgradable] = useState(false)
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)
  const [quickPage, setQuickPage] = useState(0)
  const quickMode = onlyUpgradable || onlyDuplicates
  // 搜索、基础筛选或排序变了：快捷模式的本地页码回到第一页（渲染期调整，不多闪一帧旧页）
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

  // 快捷筛选不在 CardFilter 里：作为附加标签交给工具条，「清除条件」时一并复位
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

  return (
    <section
      className="arc-page arc-page--wide arc-page--fill album-page"
      aria-label={t("nav.album")}
    >
      <h1 className="arc-sr-only">{t("nav.album")}</h1>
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
          {batchToggle}
        </div>
      </div>
      <div className="album-body">
        <div className="album-side">
          {operation && (
            <div className="arc-panel arc-panel--accent album-batch">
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
              {notice && !preview && (
                <p className="album-batch__alert" role="alert">
                  {notice}
                </p>
              )}
            </div>
          )}
          <div className="arc-panel album-filter">
            <OwnedCardToolbar
              library={library}
              extraTags={quickTags}
              onResetExtra={resetQuick}
              showCount={false}
              resultCount={
                quickMode ? (quickFiltered?.length ?? null) : undefined
              }
            >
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
            </OwnedCardToolbar>
          </div>
        </div>
        <div
          className="lib-results album-results"
          role="region"
          aria-label={t("album.aria")}
          data-listing={listingMode || undefined}
          ref={results}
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
            <p className="lib-state" role="status">
              {quickMode ? t("album.quick.loading") : t("album.loading")}
            </p>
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
            <div className="lib-grid arc-stagger">
              {activeRows.map((row) => {
                const checked = selected.includes(row.userCardId)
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
                    className="fl-library-tile lib-tile album-tile"
                    aria-label={`${row.name} · ${rarityName(row.rarity, locale)} · Lv.${row.level}${operation && reason ? ` · ${reason}` : ""}${listingLabel ? ` · ${listingLabel}` : ""}`}
                    aria-pressed={operation ? checked : undefined}
                    disabled={disabled}
                    onClick={() => {
                      if (!operation) setDetail(row)
                      else {
                        setNotice("")
                        setSelected(
                          checked
                            ? selected.filter((id) => id !== row.userCardId)
                            : [...selected, row.userCardId]
                        )
                      }
                    }}
                  >
                    <GameCardFace card={toFace(row)} thumbnail />
                    {operation && reason && (
                      <span className="album-mark album-mark--reason">
                        {reason}
                      </span>
                    )}
                    {operation && !reason && checked && (
                      <span
                        className="album-mark album-mark--check"
                        aria-hidden
                      >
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
          {!!activeTotal && activeRows && (
            <CardPager
              page={activePage}
              pageCount={activePageCount}
              onChange={quickMode ? setQuickPage : library.changePage}
              disabled={busy}
            />
          )}
        </div>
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
      {detail &&
        (listingMode ? (
          <ListCardDialog
            card={detail}
            onClose={() => setDetail(null)}
            onListed={() => {
              setDetail(null)
              refresh()
            }}
          />
        ) : (
          <CardDetail
            card={detail}
            userId={userId}
            onClose={() => setDetail(null)}
            onChanged={refresh}
          />
        ))}
    </section>
  )
}
