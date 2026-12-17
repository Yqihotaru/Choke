import { chatCardDrag } from "@/flat/chat/card-link"
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type UIEvent,
} from "react"
import {
  LuArrowDownWideNarrow,
  LuArrowLeft,
  LuArrowUp,
  LuArrowUpNarrowWide,
  LuCheck,
  LuCopy,
  LuExternalLink,
  LuFilterX,
  LuHammer,
  LuLayers,
  LuLink2,
  LuLock,
  LuLockOpen,
  LuPackageOpen,
  LuRecycle,
  LuSparkles,
  LuStar,
  LuTag,
  LuTrash2,
  LuTrendingUp,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu"
import { playSfx } from "@/audio/sfx"
import { battlePower, formatNo } from "@/card/data"
import { RARITIES, type CardFaceData, type Rarity } from "@/card/types"
import { GameCardFace } from "@/card/GameCardFace"
import { holoEffectText } from "@/card/holo/effects"
import { loadAllCards } from "@/desk/expedition/cards"
import {
  NO_FILTER,
  cardFilterParams,
  isFiltered,
  matchCardFilter,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
import {
  dismantleCard,
  dismantleCardsBatch,
  fetchCardByUuid,
  fetchDeck,
  fetchRecycleQuota,
  fetchUserCards,
  levelUpCard,
  markUserCards,
  recycleCards,
  toFace,
  type ApiUserCard,
  type CardSort,
  type PublicCardDetail,
  type SortOrder,
} from "@/desk/session/api"
import { fetchCurrentExpedition } from "@/expedition/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { ListCardDialog } from "@/flat/market/ListCardDialog"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES, OWN_LISTINGS_PATH, navigate, useRouteSearch } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { jobName, shardName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { emitTutorialEvent } from "@/tutorial/events"
import { featureLockHint } from "@/tutorial/unlocks"
import {
  essenceOf,
  npcRecycleValue,
} from "@choke/shared/economy"
import {
  ITEMS,
  SHARDS_PER_DISMANTLE,
  shardItemId,
  type ItemStack,
} from "@choke/shared/items"
import {
  breakthroughCoinCost,
  constellationCap,
  expToNext,
  isHeroCardId,
  levelCap,
  refundExpOf,
} from "@choke/shared/progression"
import { TRAITS } from "@choke/shared/content"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import { isTraitId } from "@choke/shared/traits"
import { AlbumFacetMenus } from "./AlbumFacetMenus"
import { CardPageTabs, CardSearch, useCardSearch } from "./CardPages"
import { formatHistoryEntry } from "./history-label"
import { InteractiveCardStage } from "./InteractiveCardStage"
import {
  FilterTagRow,
  useCardFilterTags,
  type ExtraFilterTag,
} from "./OwnedCardLibrary"
import { usePagedCards } from "./usePagedCards"
import "./album.css"

type Operation = "dismantle" | "recycle" | "protect" | "favorite"
const VERB: Record<"dismantle" | "recycle", MessageKey> = {
  dismantle: "album.verb.dismantle",
  recycle: "album.verb.recycle",
}
const BATCH_MAX = 60

function readSeenAt(userId: string): number {
  try {
    const key = `choke:album:seenAt:${userId}`
    const raw = window.localStorage.getItem(key)
    if (raw) {
      const parsed = Number(raw)
      if (Number.isFinite(parsed) && parsed > 0) return parsed
    }
    const now = Date.now()
    window.localStorage.setItem(key, String(now))
    return now
  } catch {
    return Date.now()
  }
}

function writeSeenAt(userId: string, ts: number) {
  try {
    window.localStorage.setItem(`choke:album:seenAt:${userId}`, String(ts))
  } catch {
    // 忽略隐私模式存储限制
  }
}

function matchSearchTerm(row: ApiUserCard, term: string): boolean {
  if (!term) return true
  if (row.name.toLowerCase().includes(term)) return true
  for (const ref of row.skillRefs) {
    const def = skillById(ref.skillId)
    if (
      ref.skillId.toLowerCase().includes(term) ||
      def?.name.toLowerCase().includes(term)
    ) {
      return true
    }
  }
  if (row.trait) {
    if (row.trait.toLowerCase().includes(term)) return true
    if (isTraitId(row.trait) && TRAITS[row.trait].name.toLowerCase().includes(term))
      return true
  }
  return false
}

type AlbumSort = CardSort | "bp"
interface AlbumView {
  filter: CardFilter
  sort: AlbumSort
  order: SortOrder
}
function defaultAlbumSortOrder(sort: AlbumSort): SortOrder {
  return sort === "name" ? "asc" : "desc"
}

const SORT_OPTIONS: readonly (readonly [AlbumSort, MessageKey])[] = [
  ["bp", "cards.sort.bp"],
  ["recent", "cards.sort.recent"],
  ["rarity", "cards.sort.rarity"],
  ["level", "cards.sort.level"],
  ["pp", "cards.sort.pp"],
  ["name", "cards.sort.name"],
]

function currentBaseCols(): number {
  if (typeof window === "undefined") return 10
  if (window.matchMedia("(min-width: 1200px)").matches) return 10
  if (window.matchMedia("(min-width: 900px)").matches) return 6
  if (window.matchMedia("(min-width: 620px)").matches) return 4
  return 3
}

function rewardText(
  stacks: readonly ItemStack[],
  essence: number,
  coins: number,
  exp: number,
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
  if (exp) labels.push(t("album.reward.exp", { n: exp.toLocaleString("en-US") }))
  if (essence) labels.push(t("album.reward.essence", { n: essence }))
  return labels.join(" · ")
}

function estimate(
  operation: Operation,
  rows: readonly ApiUserCard[],
  t: Translate,
  locale: Locale
) {
  const refundExp = rows.reduce(
    (sum, row) => sum + refundExpOf(row.level, row.exp, row.rarity, false),
    0
  )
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
    0,
    refundExp,
    t,
    locale
  )
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

const RARITY_RANK = Object.fromEntries(
  RARITIES.map((rarity, idx) => [rarity, idx])
) as Record<Rarity, number>

const faceCache = new WeakMap<ApiUserCard, CardFaceData>()
function cachedToFace(row: ApiUserCard): CardFaceData {
  let cached = faceCache.get(row)
  if (!cached) {
    cached = toFace(row)
    faceCache.set(row, cached)
  }
  return cached
}

const obtainedAtCache = new WeakMap<ApiUserCard, number>()
function obtainedAtMs(row: ApiUserCard): number {
  if (!row.obtainedAt) return 0
  let cached = obtainedAtCache.get(row)
  if (cached === undefined) {
    cached = Date.parse(row.obtainedAt)
    obtainedAtCache.set(row, cached)
  }
  return cached
}

const bpCache = new WeakMap<ApiUserCard, number>()
function bpOf(row: ApiUserCard): number {
  let cached = bpCache.get(row)
  if (cached === undefined) {
    cached = battlePower(cachedToFace(row))
    bpCache.set(row, cached)
  }
  return cached
}

const inspectDetailCache = new Map<string, PublicCardDetail>()

/**
 * 快捷筛选（全量本地）的排序，口径对齐服务端 `GET /users/:id/cards`：
 * 方向作用于主键与 id 兜底；pp 缺失无论升降序都排在最后（nulls last）；按等级同级时高稀有度在前。
 */
function sortLocal(
  rows: readonly ApiUserCard[],
  sort: AlbumSort,
  order: SortOrder
) {
  const sign = order === "asc" ? 1 : -1
  const rank = (row: ApiUserCard) => RARITY_RANK[row.rarity] ?? -1
  const byId = (a: ApiUserCard, b: ApiUserCard) =>
    sign * (a.userCardId - b.userCardId)
  const byPp = (a: ApiUserCard, b: ApiUserCard) => {
    if (a.pp == null || b.pp == null)
      return a.pp == null ? (b.pp == null ? 0 : 1) : -1
    return sign * (Number(a.pp) - Number(b.pp))
  }
  const compare: Record<AlbumSort, (a: ApiUserCard, b: ApiUserCard) => number> =
    {
      bp: (a, b) => sign * (bpOf(a) - bpOf(b)) || byPp(a, b) || byId(a, b),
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
  coins: number,
  btCoins = breakthroughCoinCost(row.level)
): boolean {
  const hero = isHeroCardId(row.id)
  if (row.level >= levelCap(hero)) return false
  const needExp = expToNext(row.level, row.rarity, hero)
  if (btCoins > 0 && coins < btCoins) return false
  return expPool >= needExp
}

interface AlbumTileProps {
  row: ApiUserCard
  face: CardFaceData
  locale: Locale
  isFocused: boolean
  checked: boolean
  operation: Operation | null
  destroyReason: string
  disabled: boolean
  inExpedition: boolean
  inDeck: boolean
  isListed: boolean
  isNew: boolean
  isBreakthroughReady: boolean
  showUpgradeBadge: boolean
  stackCount: number
  listingLabel: string
  dealIndex?: number
  /** 新手引导要点亮的那一张（当前列出的第一张） */
  tutorialAnchor?: boolean
  onTileClick: (
    row: ApiUserCard,
    isFocused: boolean,
    isNew: boolean
  ) => void
  onTileContextMenu: (
    e: MouseEvent<HTMLButtonElement>,
    row: ApiUserCard
  ) => void
}

/** 卡格单独 memo：滚动、点选或切卡时，未变动的卡面不重渲染 */
const AlbumTile = memo(function AlbumTile({
  row,
  face,
  locale,
  isFocused,
  checked,
  operation,
  destroyReason,
  disabled,
  inExpedition,
  inDeck,
  isListed,
  isNew,
  isBreakthroughReady,
  showUpgradeBadge,
  stackCount,
  listingLabel,
  dealIndex,
  tutorialAnchor,
  onTileClick,
  onTileContextMenu,
}: AlbumTileProps) {
  return (
    <button
      type="button"
      className="album-tile"
      {...chatCardDrag(operation ? undefined : row.uuid)}
      style={
        dealIndex !== undefined
          ? ({ "--deal-i": dealIndex } as CSSProperties)
          : undefined
      }
      data-user-card-id={row.userCardId}
      data-tutorial-id={tutorialAnchor ? "album-first-card" : undefined}
      aria-label={`${row.name} · ${rarityName(row.rarity, locale)} · Lv.${row.level}${operation && destroyReason ? ` · ${destroyReason}` : ""}${listingLabel ? ` · ${listingLabel}` : ""}`}
      aria-pressed={operation ? checked : isFocused}
      data-locked={Boolean(operation && destroyReason) || undefined}
      disabled={disabled}
      onContextMenu={(e) => onTileContextMenu(e, row)}
      onClick={() => onTileClick(row, isFocused, isNew)}
    >
      <GameCardFace card={face} />
      <div className="album-tile__badges-tr" aria-hidden="true">
        {isNew && <span className="album-badge album-badge--new">NEW</span>}
        {row.isProtected && (
          <span className="album-badge album-badge--lock" title="已锁定保护">
            <LuLock />
          </span>
        )}
        {row.isFavorite && (
          <span className="album-badge album-badge--fav" title="已收藏">
            <LuStar />
          </span>
        )}
        {showUpgradeBadge && (
          <span
            className="album-badge album-badge--up"
            title={
              isBreakthroughReady ? "可突破" : "可升级（编队 / 收藏卡）"
            }
          >
            ▲
          </span>
        )}
      </div>
      <div className="album-tile__badges-bl" aria-hidden="true">
        {inExpedition && (
          <span className="album-status-pill is-exp">出战中</span>
        )}
        {!inExpedition && inDeck && (
          <span className="album-status-pill is-deck">编队中</span>
        )}
        {isListed && (
          <span className="album-status-pill is-listed">寄售中</span>
        )}
        {stackCount > 1 && (
          <span className="album-stack-pill bk-num">×{stackCount}</span>
        )}
      </div>
      {operation && destroyReason && (
        <span className="album-tile__lock">{destroyReason}</span>
      )}
      {operation && !destroyReason && checked && (
        <span className="album-tile__check" aria-hidden>
          <LuCheck />
        </span>
      )}
      {listingLabel && (
        <span className="album-listing-label">{listingLabel}</span>
      )}
    </button>
  )
})

export function AlbumPage() {
  const t = useT()
  const locale = useLocale()
  const { user, progress, notify, refreshUser, refreshPacks } = useFlat()
  const userId = user.id

  // 右侧详情台当前选中的卡（点击左侧卡面直接切换，不弹窗）；寄售模式下架弹窗用 listModal
  const [focused, setFocused] = useState<ApiUserCard | null>(null)
  const [cachedFocused, setCachedFocused] = useState<ApiUserCard | null>(null)
  const [groupDuplicates, setGroupDuplicates] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const hasInspector = Boolean(operation || focused)
  const [inspectorSide, setInspectorSide] = useState<"left" | "right">("right")
  const [dealPhase, setDealPhase] = useState<"waiting" | "dealing" | "done">(
    "waiting"
  )
  const mountTimeRef = useRef(0)
  useEffect(() => {
    mountTimeRef.current = performance.now()
  }, [])

  const [activeCols, setActiveCols] = useState(currentBaseCols)
  useEffect(() => {
    const sync = () => setActiveCols(currentBaseCols())
    window.addEventListener("resize", sync)
    return () => window.removeEventListener("resize", sync)
  }, [])
  const effectiveGroupDuplicates =
    groupDuplicates && operation !== "dismantle" && operation !== "recycle"

  const [search, setSearch] = useState("")
  const query = useCardSearch(search)
  const [view, setView] = useState<AlbumView>(() => ({
    filter: NO_FILTER,
    sort: "bp",
    order: defaultAlbumSortOrder("bp"),
  }))

  const [listModal, setListModal] = useState<ApiUserCard | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    card: ApiUserCard
    x: number
    y: number
  } | null>(null)
  const [upgrading, setUpgrading] = useState(false)
  const [markBusy, setMarkBusy] = useState(false)
  const [disposeDialog, setDisposeDialog] = useState<{
    kind: "dismantle" | "recycle"
    card: ApiUserCard
  } | null>(null)
  const [disposeBusy, setDisposeBusy] = useState<"dismantle" | "recycle" | null>(
    null
  )
  const [copiedInspector, setCopiedInspector] = useState<{
    cardId: number
    kind: "link" | "uuid"
  } | null>(null)
  const [upgradeNotice, setUpgradeNotice] = useState<{
    text: string
    error?: boolean
  } | null>(null)
  const [seenBeforeMs] = useState(() => readSeenAt(userId))
  const [dismissedNewIds, setDismissedNewIds] = useState<Set<number>>(
    () => new Set()
  )
  useEffect(() => {
    return () => {
      writeSeenAt(userId, Date.now())
    }
  }, [userId])

  const listingMode =
    new URLSearchParams(useRouteSearch()).get("mode") === "list"
  const [onlyUpgradable, setOnlyUpgradable] = useState(false)
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)

  // 默认走服务端分页：筛选、排序、折叠重复都交给接口，只取滚到的那几页。
  // 「可升级」要对着当前经验池和金币现算，接口算不了，开着它时才把全部卡拉回本地算。
  const localMode = onlyUpgradable
  const loadAll = useCallback(
    (signal: AbortSignal) => loadAllCards(userId, signal),
    [userId]
  )
  const allCards = useResource(localMode ? loadAll : null)
  const pagedParams = useMemo(
    () =>
      localMode
        ? null
        : {
            q: query.trim() || undefined,
            sort: view.sort,
            order: view.order,
            groupDuplicates: effectiveGroupDuplicates || undefined,
            duplicatesOnly: onlyDuplicates || undefined,
            ...cardFilterParams(view.filter),
          },
    [localMode, query, view, effectiveGroupDuplicates, onlyDuplicates]
  )
  const paged = usePagedCards(userId, pagedParams)
  // 没有任何条件时的总张数，给「n / 总数」用；一次只取一张，只为拿 total
  const loadCardCount = useCallback(
    (signal: AbortSignal) =>
      fetchUserCards(userId, { limit: 1, signal }).then((res) => res.total),
    [userId]
  )
  // 无筛选时分页响应已含总数，「可升级」模式则复用全量响应。
  const needsTotal =
    !localMode &&
    (isFiltered(view.filter, query.trim()) || onlyDuplicates || effectiveGroupDuplicates)
  const cardCount = useResource(needsTotal ? loadCardCount : null)
  const reloadPaged = paged.reload
  const reloadAllCards = allCards.reload
  const reloadCardCount = cardCount.reload
  const reloadCards = useCallback(() => {
    reloadPaged()
    reloadCardCount()
    if (localMode) reloadAllCards()
  }, [reloadPaged, reloadCardCount, reloadAllCards, localMode])

  const [selected, setSelected] = useState<number[]>([])
  const [preview, setPreview] = useState<ApiUserCard[] | null>(null)
  const [keepOneBase, setKeepOneBase] = useState(true)
  const [skipFoil, setSkipFoil] = useState(true)
  const [smartPicking, setSmartPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [notice, setNotice] = useState("")
  const dismantleLock = featureLockHint("dismantle", progress)
  const recycleLock = featureLockHint("npc-recycle", progress)
  const operationLock =
    operation === "recycle"
      ? recycleLock
      : operation === "dismantle"
        ? dismantleLock
        : null
  const loadQuota = useCallback(
    (signal: AbortSignal) => fetchRecycleQuota(userId, signal),
    [userId]
  )
  const quota = useResource(
    (operation === "recycle" || Boolean(focused)) && !recycleLock
      ? loadQuota
      : null
  )
  const loadExpedition = useCallback(
    (signal: AbortSignal) => fetchCurrentExpedition(userId, signal),
    [userId]
  )
  const expedition = useResource(loadExpedition)
  const loadDeck = useCallback(
    (signal: AbortSignal) => fetchDeck(userId, signal),
    [userId]
  )
  const deck = useResource(loadDeck)
  const locked = useMemo(
    () => new Set(expedition.data?.pool.map((card) => card.userCardId)),
    [expedition.data]
  )
  const deckIds = useMemo(
    () =>
      new Set(
        deck.data?.slots.flatMap((slot) =>
          slot.card ? [slot.card.userCardId] : []
        ) ?? []
      ),
    [deck.data]
  )

  const processedRows = useMemo(() => {
    if (!allCards.data) return undefined
    const allRows = allCards.data.rows
    const counts = new Map<string, number>()
    if (onlyDuplicates) {
      for (const row of allRows)
        counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    }
    const q = query.trim().toLowerCase()
    const expPool = user.expPool ?? 0
    const coins = user.coins ?? 0
    const needsFilter =
      isFiltered(view.filter, q) || onlyUpgradable || onlyDuplicates
    const matched = needsFilter
      ? allRows.filter((row) => {
          if (
            !matchCardFilter(
              view.filter,
              {
                ...row,
                locked: locked.has(row.userCardId) || Boolean(row.locked),
                power:
                  view.filter.minPower != null
                    ? battlePower(cachedToFace(row))
                    : undefined,
              },
              row.skillRefs.map((s) => s.skillId)
            )
          )
            return false
          if (q && !matchSearchTerm(row, q)) return false
          if (onlyUpgradable && !canUpgradeOrBreakthrough(row, expPool, coins))
            return false
          if (onlyDuplicates && (counts.get(row.id) ?? 0) <= 1) return false
          return true
        })
      : allRows
    const sorted = sortLocal(matched, view.sort, view.order)
    if (!effectiveGroupDuplicates) return sorted
    const grouped: ApiUserCard[] = []
    const byKey = new Map<string, number>()
    for (const row of sorted) {
      const key = `${row.id}:${row.foil ? 1 : 0}`
      const idx = byKey.get(key)
      if (idx === undefined) {
        byKey.set(key, grouped.length)
        grouped.push({ ...row, stackCount: 1 })
      } else {
        grouped[idx] = {
          ...grouped[idx]!,
          stackCount: (grouped[idx]!.stackCount ?? 1) + 1,
        }
      }
    }
    return grouped
  }, [
    allCards.data,
    onlyDuplicates,
    onlyUpgradable,
    effectiveGroupDuplicates,
    query,
    view,
    locked,
    user.expPool,
    user.coins,
  ])

  const patchFilter = (next: Partial<CardFilter>) =>
    setView((prev) => ({
      ...prev,
      filter: { ...prev.filter, ...next },
    }))

  const filterTags = useCardFilterTags(view.filter, patchFilter)
  if (search.trim()) {
    filterTags.push({
      key: "query",
      label: t("cards.filter.queryTag", { q: search.trim() }),
      clear: () => setSearch(""),
    })
  }
  const quickTags: ExtraFilterTag[] = []
  if (onlyUpgradable)
    quickTags.push({
      key: "quick-upgradable",
      label: t("album.quick.upgradable"),
      clear: () => setOnlyUpgradable(false),
    })
  if (onlyDuplicates)
    quickTags.push({
      key: "quick-duplicates",
      label: t("album.quick.duplicates"),
      clear: () => setOnlyDuplicates(false),
    })
  if (groupDuplicates)
    quickTags.push({
      key: "quick-group",
      label: t("album.quick.groupDuplicates"),
      clear: () => setGroupDuplicates(false),
    })
  const allTags = [...filterTags, ...quickTags]

  function resetQuick() {
    setOnlyUpgradable(false)
    setOnlyDuplicates(false)
    setGroupDuplicates(false)
  }
  function clearAllFilters() {
    setView((prev) => ({ ...prev, filter: NO_FILTER }))
    setSearch("")
    resetQuick()
  }
  const anyFilter =
    filterTags.length > 0 ||
    onlyUpgradable ||
    onlyDuplicates ||
    search.trim() !== ""

  const unfilteredTotal = localMode ? (allCards.data?.total ?? null) : cardCount.data
  const activeTotal = localMode ? processedRows?.length : paged.total
  const activeRows = localMode ? processedRows : paged.rows
  const activeError = localMode ? allCards.error : paged.error
  const retryCards = localMode ? allCards.reload : paged.reload

  const scrollRef = useRef<HTMLDivElement>(null)
  const inspectorRef = useRef<HTMLDivElement>(null)
  const scrollTopRef = useRef(0)
  const [scrollRow, setScrollRow] = useState(0)
  const [showBackTop, setShowBackTop] = useState(false)
  const [viewportHeight, setViewportHeight] = useState(640)
  const [rowHeight, setRowHeight] = useState(240)

  const syncScrollRow = useCallback(
    (top: number, height: number, scrolling = false) => {
      scrollTopRef.current = top
      const row = Math.max(0, top / height)
      const next = Math.floor(row)
      // 预留区足以覆盖小幅回滚，避免在分界线上反复拆装同一批卡。
      // 批量选择和重新测量必须立即对齐当前行。
      setScrollRow((prev) =>
        scrolling && !operation && row < prev && row > prev - 0.25
          ? prev
          : next
      )
      setShowBackTop(top > 280)
    },
    [operation]
  )

  useLayoutEffect(() => {
    const container = scrollRef.current
    if (!container) return
    let resizeRaf = 0
    const measure = () => {
      const w = container.clientWidth - 24
      const gap = 8
      const colW = Math.max(1, (w - (activeCols - 1) * gap) / activeCols)
      const nextRowHeight = Math.round(colW * 1.5 + gap)
      const nextVpHeight = container.clientHeight
      setRowHeight(nextRowHeight)
      setViewportHeight(nextVpHeight)
      syncScrollRow(container.scrollTop, nextRowHeight)
    }
    measure()
    const observer = new ResizeObserver(() => {
      if (resizeRaf) return
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0
        measure()
      })
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(resizeRaf)
    }
  }, [activeCols, syncScrollRow])

  const handleScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      setDealPhase("done")
      syncScrollRow(e.currentTarget.scrollTop, rowHeight, true)
    },
    [rowHeight, syncScrollRow]
  )

  const totalCount = activeRows?.length ?? 0
  const totalRowsCount = Math.ceil(totalCount / activeCols)
  const overscan = 2
  // 窄屏切回宽屏后总行数可能小于原滚动行号，避免空网格靠顶部占位一直撑高。
  const startRow = Math.max(0, Math.min(scrollRow, totalRowsCount - 1) - overscan)
  const rowsInView = Math.ceil(viewportHeight / rowHeight) + 1
  // 仅用已取回的首屏预留区之后两行，提前加载技能名所需的中文字体分片。
  // 滚动中才补字会让整页重新布局。失败时仍由浏览器按需加载。
  const initialEnd = (rowsInView + overscan) * activeCols
  useEffect(() => {
    if (
      !activeRows ||
      activeRows.length <= initialEnd ||
      scrollTopRef.current > 0 ||
      !document.fonts
    ) return
    const text = activeRows
      .slice(initialEnd, initialEnd + 2 * activeCols)
      .flatMap((row) =>
        row.skillRefs.map((ref) => {
          const def = skillById(ref.skillId)
          return def ? skillName(def.name, locale) : ""
        })
      )
      .join("")
    if (text) {
      void document.fonts.load('14px "Noto Sans SC Variable"', text).catch(() => {})
    }
  }, [activeRows, initialEnd, activeCols, locale])

  const endRow = Math.min(totalRowsCount, scrollRow + rowsInView + overscan)
  const padTop = startRow * rowHeight
  const padBottom = Math.max(0, (totalRowsCount - endRow) * rowHeight)
  const visibleRows = useMemo(
    () =>
      activeRows?.slice(startRow * activeCols, endRow * activeCols) ??
      undefined,
    [activeRows, startRow, endRow, activeCols]
  )

  // 服务端分页：滚到离已加载内容的末尾不远时接着取下一页；换了一份条件就回到顶部
  const { hasMore, loadMore, loadingMore, key: pagedKey } = paged
  useEffect(() => {
    if (localMode || !hasMore || loadingMore) return
    if (endRow >= totalRowsCount - 3) loadMore()
  }, [localMode, hasMore, loadingMore, endRow, totalRowsCount, loadMore])
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [pagedKey])
  // 进入页面：先让主体卡片背景框滑入，再一张一张吐出当前可见卡牌；之后滚动保持零动画
  const dealCount = visibleRows ? Math.min(visibleRows.length, activeCols * 4, 28) : 0
  useEffect(() => {
    if (dealPhase === "done") return
    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches
    if (reduced) {
      const t = window.setTimeout(() => setDealPhase("done"), 0)
      return () => window.clearTimeout(t)
    }
    if (dealPhase === "waiting") {
      if (!activeRows) return
      if (activeRows.length === 0) {
        const t = window.setTimeout(() => setDealPhase("done"), 0)
        return () => window.clearTimeout(t)
      }
      const elapsed = mountTimeRef.current
        ? performance.now() - mountTimeRef.current
        : 0
      const waitMs = Math.max(0, 210 - elapsed)
      const timer = window.setTimeout(() => setDealPhase("dealing"), waitMs)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(
      () => setDealPhase("done"),
      dealCount * 20 + 280
    )
    return () => window.clearTimeout(timer)
  }, [dealPhase, activeRows, dealCount])

  // 若列表更新，同步刷新右侧正在查看的卡牌数据；关闭动画期间保留最后一次查看的卡面
  const activeFocused = useMemo(() => {
    if (!focused) return null
    const fresh = activeRows?.find((r) => r.userCardId === focused.userCardId)
    return fresh ?? focused
  }, [focused, activeRows])
  useEffect(() => {
    if (activeFocused) {
      const raf = window.requestAnimationFrame(() => {
        setCachedFocused(activeFocused)
      })
      return () => window.cancelAnimationFrame(raf)
    }
    if (!hasInspector && cachedFocused) {
      const timer = window.setTimeout(() => {
        setCachedFocused(null)
      }, 240)
      return () => window.clearTimeout(timer)
    }
  }, [activeFocused, hasInspector, cachedFocused])
  const inspectorCard = activeFocused ?? cachedFocused
  const inspectorUuid = activeFocused?.uuid ?? null
  // 扁平新手引导「看一张卡的详情」：检视抽屉展开自己的卡就算看过（每张卡只报一次，
  // 和 CardInspectPage 一致）。卡册列的都是自己的卡；批量模式下抽屉显示的是批量面板，不算
  const announcedInspect = useRef<string | null>(null)
  useEffect(() => {
    if (operation || !inspectorUuid) return
    if (announcedInspect.current === inspectorUuid) return
    announcedInspect.current = inspectorUuid
    emitTutorialEvent("card-detail-opened")
  }, [operation, inspectorUuid])
  const [fetchedInspectorDetail, setFetchedInspectorDetail] =
    useState<PublicCardDetail | null>(null)
  useEffect(() => {
    if (!inspectorUuid) return
    const cached = inspectDetailCache.get(inspectorUuid)
    if (cached) {
      const t = window.setTimeout(() => setFetchedInspectorDetail(cached), 0)
      return () => window.clearTimeout(t)
    }
    const controller = new AbortController()
    void fetchCardByUuid(inspectorUuid, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        inspectDetailCache.set(inspectorUuid, res)
        setFetchedInspectorDetail(res)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [inspectorUuid])
  const inspectorPublicDetail =
    inspectorCard &&
    fetchedInspectorDetail?.card.userCardId === inspectorCard.userCardId
      ? fetchedInspectorDetail
      : null

  // 方向键切卡后，若目标行在可视区域外则滚入视野
  const focusedCardId = activeFocused?.userCardId ?? null
  useLayoutEffect(() => {
    if (focusedCardId && !operation && activeCols <= 4)
      inspectorRef.current?.scrollIntoView({ block: "start" })
  }, [focusedCardId, operation, activeCols])

  useEffect(() => {
    if (!focusedCardId || !activeRows || !scrollRef.current) return
    const idx = activeRows.findIndex((r) => r.userCardId === focusedCardId)
    if (idx < 0) return
    const targetRow = Math.floor(idx / activeCols)
    const rowTop = targetRow * rowHeight
    const rowBottom = rowTop + rowHeight
    const el = scrollRef.current
    if (rowTop < el.scrollTop) {
      el.scrollTop = Math.max(0, rowTop - 8)
    } else if (rowBottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = rowBottom - el.clientHeight + 8
    }
  }, [focusedCardId, activeRows, activeCols, rowHeight])

  // 右键菜单点击外部或滚动时关闭
  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    window.addEventListener("pointerdown", close)
    window.addEventListener("scroll", close, true)
    return () => {
      window.removeEventListener("pointerdown", close)
      window.removeEventListener("scroll", close, true)
    }
  }, [contextMenu])

  const reloadQuota = quota.reload
  const reloadExpedition = expedition.reload
  const reloadDeck = deck.reload
  const switchOperation = useCallback(
    (next: Operation | null) => {
      if (next && !operation && !focused && inspectorSide !== "right") {
        setInspectorSide("right")
      }
      setOperation(next)
      if (next === "recycle") reloadQuota()
      if (next) {
        reloadExpedition()
        reloadDeck()
      }
      setSelected([])
      setPreview(null)
      setNotice("")
    },
    [operation, focused, inspectorSide, reloadQuota, reloadExpedition, reloadDeck]
  )

  // Esc 退回大视野，方向键按当前列数切卡（仅挂载一次监听，避免每次重渲染拆装）
  const keyStateRef = useRef({
    listModal,
    disposeDialog,
    preview,
    contextMenu,
    focused,
    operation,
    activeRows,
    activeCols,
    inspectorSide,
    switchOperation,
  })
  useLayoutEffect(() => {
    keyStateRef.current = {
      listModal,
      disposeDialog,
      preview,
      contextMenu,
      focused,
      operation,
      activeRows,
      activeCols,
      inspectorSide,
      switchOperation,
    }
  })

  const focusCardSmartSide = useCallback((row: ApiUserCard) => {
    const s = keyStateRef.current
    const rows = s.activeRows
    const cols = s.activeCols
    const idx = rows ? rows.findIndex((r) => r.userCardId === row.userCardId) : -1
    const col = idx >= 0 ? idx % cols : 0
    let nextSide: "left" | "right" = s.inspectorSide
    if (!s.focused) {
      // 初次点开：偏右的卡从左边弹出，偏左的卡从右边弹出
      nextSide = col >= cols / 2 ? "left" : "right"
    } else {
      // 已打开状态下若新卡落在当前 50% 抽屉这一侧，切到对侧
      if (nextSide === "right" && col >= cols / 2) nextSide = "left"
      else if (nextSide === "left" && col < cols / 2) nextSide = "right"
    }
    if (nextSide !== s.inspectorSide) {
      setInspectorSide(nextSide)
    }
    setFocused(row)
  }, [])
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = keyStateRef.current
      if (s.listModal || s.disposeDialog || s.preview) return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.key === "Escape") {
        if (s.contextMenu) {
          setContextMenu(null)
        } else if (s.focused) {
          setFocused(null)
          setUpgradeNotice(null)
        } else if (s.operation) {
          s.switchOperation(null)
        }
        return
      }
      if (s.operation || !s.activeRows?.length || !s.focused) return
      let delta: number
      if (e.key === "ArrowLeft") delta = -1
      else if (e.key === "ArrowRight") delta = 1
      else if (e.key === "ArrowUp") delta = -s.activeCols
      else if (e.key === "ArrowDown") delta = s.activeCols
      else return
      const idx = s.activeRows.findIndex(
        (r) => r.userCardId === s.focused!.userCardId
      )
      if (idx < 0) return
      const next = s.activeRows[idx + delta]
      if (!next) return
      e.preventDefault()
      setUpgradeNotice(null)
      focusCardSmartSide(next)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [focusCardSmartSide])

  const isDestroyOp = operation === "dismantle" || operation === "recycle"
  const cap = isDestroyOp ? BATCH_MAX : 200

  const destroyProtectReason = useCallback(
    (row: ApiUserCard): string => {
      if (isHeroCardId(row.id)) return t("album.reason.hero")
      if (row.isProtected) return t("album.reason.protected")
      if (row.isFavorite) return t("album.reason.favorite")
      if (deckIds.has(row.userCardId)) return t("album.reason.deck")
      if (locked.has(row.userCardId) || row.locked) return t("album.reason.busy")
      if (row.listed) return t("album.reason.listed")
      return ""
    },
    [t, deckIds, locked]
  )

  const selectedSet = useMemo(() => new Set(selected), [selected])
  const eligibleVisible = useMemo(
    () =>
      !operation
        ? []
        : (visibleRows?.filter((row) =>
            isDestroyOp
              ? !destroyProtectReason(row) && !(skipFoil && row.foil)
              : true
          ) ?? []),
    [operation, visibleRows, isDestroyOp, destroyProtectReason, skipFoil]
  )
  const allOnPage =
    eligibleVisible.length > 0 &&
    eligibleVisible.every((row) => selectedSet.has(row.userCardId))
  const cancelPage =
    allOnPage ||
    (selected.length >= cap &&
      eligibleVisible.some((row) => selectedSet.has(row.userCardId)))

  const handleTileContextMenu = useCallback(
    (e: MouseEvent<HTMLButtonElement>, row: ApiUserCard) => {
      if (operation || listingMode) return
      e.preventDefault()
      const menuW = 196
      const menuH = 270
      const x = Math.min(e.clientX, window.innerWidth - menuW - 12)
      const y = Math.min(e.clientY, window.innerHeight - menuH - 12)
      setContextMenu({ card: row, x, y })
    },
    [operation, listingMode]
  )

  const handleTileClick = useCallback(
    (
      row: ApiUserCard,
      isFocused: boolean,
      isNew: boolean
    ) => {
      setDealPhase((prev) => (prev === "done" ? prev : "done"))
      if (isNew) {
        setDismissedNewIds((prev) => {
          if (prev.has(row.userCardId)) return prev
          const next = new Set(prev)
          next.add(row.userCardId)
          return next
        })
      }
      if (operation) {
        setNotice("")
        setSelected((prev) =>
          prev.includes(row.userCardId)
            ? prev.filter((id) => id !== row.userCardId)
            : [...prev, row.userCardId]
        )
      } else if (listingMode) {
        setListModal(row)
      } else if (isFocused) {
        setUpgradeNotice(null)
        setFocused(null)
      } else {
        setUpgradeNotice(null)
        focusCardSmartSide(row)
      }
    },
    [operation, listingMode, focusCardSmartSide]
  )

  function copyInspectorText(
    target: ApiUserCard,
    kind: "link" | "uuid",
    value: string
  ) {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedInspector({ cardId: target.userCardId, kind })
      window.setTimeout(() => {
        setCopiedInspector((prev) =>
          prev?.cardId === target.userCardId && prev.kind === kind ? null : prev
        )
      }, 1600)
    })
  }

  function openCardInspect(target: ApiUserCard) {
    if (!target.uuid) {
      setUpgradeNotice({ text: "该卡暂无详情页面链接", error: true })
      return
    }
    window.open(`/cards/${target.uuid}`, "_blank", "noopener,noreferrer")
  }

  function refresh() {
    reloadCards()
    refreshUser()
    refreshPacks()
    void refreshQuests()
  }

  async function handleToggleMark(
    cardsToMark: readonly ApiUserCard[],
    patch: { isProtected?: boolean; isFavorite?: boolean }
  ) {
    if (markBusy || !cardsToMark.length) return
    setMarkBusy(true)
    try {
      const ids = cardsToMark.map((c) => c.userCardId)
      await markUserCards(userId, ids, patch)
      if (focused && ids.includes(focused.userCardId)) {
        setFocused({ ...focused, ...patch })
      }
      playSfx("click")
      reloadCards()
    } catch (err) {
      playSfx("error")
      setNotice(errorText(err, t("album.err.fallback")))
    } finally {
      setMarkBusy(false)
    }
  }

  async function handleSingleDismantle(card: ApiUserCard) {
    if (busy || disposeBusy || destroyProtectReason(card)) return
    setBusy(true)
    setDisposeBusy("dismantle")
    setUpgradeNotice(null)
    try {
      const result = await dismantleCard(userId, card.userCardId)
      if (card.uuid) inspectDetailCache.delete(card.uuid)
      playSfx("click")
      setDisposeDialog(null)
      setFocused(null)
      refresh()
      notify(
        t("album.done.dismantle", {
          n: 1,
          rewards: rewardText(
            result.itemsGained,
            result.essenceGained,
            result.coinsGained,
            result.expGained,
            t,
            locale
          ),
        }),
        "success"
      )
    } catch (err) {
      playSfx("error")
      setUpgradeNotice({
        text: errorText(err, t("album.err.fallback")),
        error: true,
      })
    } finally {
      setBusy(false)
      setDisposeBusy(null)
    }
  }

  async function handleInspectorRecycle(card: ApiUserCard) {
    if (busy || disposeBusy || destroyProtectReason(card)) return
    setBusy(true)
    setDisposeBusy("recycle")
    setUpgradeNotice(null)
    try {
      const result = await recycleCards(userId, [card.userCardId])
      if (card.uuid) inspectDetailCache.delete(card.uuid)
      playSfx("click")
      setDisposeDialog(null)
      setFocused(null)
      refresh()
      quota.reload()
      notify(
        t("album.done.recycle", {
          n: result.recycledCount,
          coins: result.coinsGained,
          exp: result.expGained.toLocaleString("en-US"),
        }),
        "success"
      )
    } catch (err) {
      playSfx("error")
      setUpgradeNotice({
        text: errorText(err, t("album.err.fallback")),
        error: true,
      })
    } finally {
      setBusy(false)
      setDisposeBusy(null)
    }
  }

  async function handleSmartPickDuplicates() {
    if (smartPicking || !isDestroyOp) return
    setSmartPicking(true)
    setNotice("")
    try {
      const source = allCards.data ?? (await loadAllCards(userId))
      const byCardId = new Map<string, ApiUserCard[]>()
      for (const row of source.rows) {
        const list = byCardId.get(row.id) ?? []
        list.push(row)
        byCardId.set(row.id, list)
      }
      const picked: number[] = []
      for (const group of byCardId.values()) {
        if (keepOneBase && group.length <= 1) continue
        // 优先保留：锁定/收藏/出征/编队/闪卡/高等级/高突破
        const sorted = [...group].sort((a, b) => {
          const score = (c: ApiUserCard) =>
            (isHeroCardId(c.id) ? 100000 : 0) +
            (c.isProtected ? 50000 : 0) +
            (c.isFavorite ? 40000 : 0) +
            (deckIds.has(c.userCardId) ? 30000 : 0) +
            (locked.has(c.userCardId) || c.locked ? 20000 : 0) +
            (c.foil ? 10000 : 0) +
            c.constellation * 1000 +
            c.level * 10
          return score(b) - score(a)
        })
        const startIdx = keepOneBase ? 1 : 0
        for (let i = startIdx; i < sorted.length; i++) {
          const candidate = sorted[i]!
          if (destroyProtectReason(candidate)) continue
          if (skipFoil && candidate.foil) continue
          picked.push(candidate.userCardId)
          if (picked.length >= cap) break
        }
        if (picked.length >= cap) break
      }
      setSelected(picked)
      if (!picked.length) {
        setNotice("当前没有符合保护规则的多余重复卡可选")
      }
    } catch (err) {
      setNotice(errorText(err, t("album.err.fallback")))
    } finally {
      setSmartPicking(false)
    }
  }

  async function handleBatchMarks(patch: {
    isProtected?: boolean
    isFavorite?: boolean
  }) {
    if (inFlight.current || !selected.length) return
    inFlight.current = true
    setBusy(true)
    setNotice("")
    try {
      await markUserCards(userId, selected, patch)
      const count = selected.length
      setSelected([])
      reloadCards()
      const label =
        patch.isProtected !== undefined
          ? patch.isProtected
            ? `已锁定 ${count} 张卡`
            : `已解锁 ${count} 张卡`
          : patch.isFavorite
            ? `已收藏 ${count} 张卡`
            : `已取消收藏 ${count} 张卡`
      notify(label, "success")
    } catch (err) {
      setNotice(errorText(err, t("album.err.fallback")))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function handleQuickLevelUp(card: ApiUserCard, count = 1) {
    if (upgrading) return
    setUpgrading(true)
    setUpgradeNotice(null)
    try {
      const res = await levelUpCard(userId, card.userCardId, {
        count,
        usePool: true,
      })
      playSfx("levelup")
      emitTutorialEvent("card-upgraded")
      if (focused?.userCardId === card.userCardId) {
        setFocused(res.card)
      }
      const gained = res.levelsGained ?? 1
      const msg = `升级成功${gained > 1 ? ` +${gained}` : ""} · Lv.${res.card.level}（消耗 ${res.spent.toLocaleString("en-US")} EXP${res.coinsSpent > 0 ? ` · ${res.coinsSpent.toLocaleString("en-US")} 金币` : ""}）`
      setUpgradeNotice({ text: msg })
      notify(msg, "success")
      refresh()
    } catch (err) {
      playSfx("error")
      const errMsg = errorText(err, "升级失败")
      setUpgradeNotice({
        text: errMsg,
        error: true,
      })
      notify(errMsg, "error")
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
      return row &&
        !isHeroCardId(row.id) &&
        !row.isProtected &&
        !row.isFavorite &&
        !row.listed &&
        !activeIds.has(id)
        ? [row]
        : []
    })
    if (valid.length !== selected.length) {
      setSelected(valid.map((row) => row.userCardId))
      reloadCards()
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
      (operation !== "dismantle" && operation !== "recycle") ||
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
          exp: result.expGained.toLocaleString("en-US"),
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
            result.expGained,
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

  const batchToggle = (
    <button
      className="arc-btn arc-btn--sm album-batch-toggle"
      type="button"
      disabled={busy}
      aria-pressed={Boolean(operation)}
      onClick={() =>
        switchOperation(
          operation
            ? null
            : dismantleLock
              ? recycleLock
                ? "protect"
                : "recycle"
              : "dismantle"
        )
      }
    >
      {operation ? <LuX aria-hidden /> : <LuHammer aria-hidden />}
      {operation ? t("album.batch.exit") : t("album.batch.enter")}
    </button>
  )

  const asc = view.order === "asc"
  const resultText =
    activeTotal === undefined
      ? ""
      : (anyFilter || effectiveGroupDuplicates) && unfilteredTotal !== null
        ? t("cards.resultsFiltered", {
            n: activeTotal.toLocaleString("en-US"),
            total: unfilteredTotal.toLocaleString("en-US"),
          })
        : t("cards.results", { n: activeTotal.toLocaleString("en-US") })

  const moreHead = (
    <>
      <section className="lib-more__sec">
        <h3 className="lib-more__title">{t("cards.sort.label")}</h3>
        <div className="album-more__sort">
          <FlatSelect
            label={t("cards.sort.label")}
            value={view.sort}
            options={SORT_OPTIONS.map(
              ([value, key]) => [value, t(key)] as const
            )}
            onChange={(sort) =>
              setView((prev) => ({
                ...prev,
                sort,
                order: defaultAlbumSortOrder(sort),
              }))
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
              setView((prev) => ({
                ...prev,
                order: asc ? "desc" : "asc",
              }))
            }
          >
            {asc ? (
              <LuArrowUpNarrowWide aria-hidden />
            ) : (
              <LuArrowDownWideNarrow aria-hidden />
            )}
          </button>
        </div>
      </section>
      <section className="lib-more__sec">
        <h3 className="lib-more__title">{t("album.more.display")}</h3>
        <div className="lib-chips">
          <button
            type="button"
            className="lib-chip"
            aria-pressed={onlyUpgradable}
            onClick={() => setOnlyUpgradable((v) => !v)}
          >
            <LuTrendingUp aria-hidden />
            {t("album.quick.upgradable")}
          </button>
          <button
            type="button"
            className="lib-chip"
            aria-pressed={onlyDuplicates}
            onClick={() => setOnlyDuplicates((v) => !v)}
          >
            <LuCopy aria-hidden />
            {t("album.quick.duplicates")}
          </button>
          <button
            type="button"
            className="lib-chip"
            aria-pressed={groupDuplicates}
            onClick={() => setGroupDuplicates((v) => !v)}
          >
            <LuLayers aria-hidden />
            {t("album.quick.groupDuplicates")}
          </button>
        </div>
      </section>
    </>
  )

  // 右侧选中卡的升级计算
  const focusedHero = inspectorCard ? isHeroCardId(inspectorCard.id) : false
  const focusedCap = inspectorCard ? levelCap(focusedHero) : 0
  const focusedConCap = inspectorCard ? constellationCap(focusedHero) : 0
  const focusedMax = inspectorCard ? inspectorCard.level >= focusedCap : false
  const focusedNeedExp =
    inspectorCard && !focusedMax
      ? expToNext(inspectorCard.level, inspectorCard.rarity, focusedHero)
      : 0
  const focusedBtCoins =
    inspectorCard && !focusedMax
      ? breakthroughCoinCost(inspectorCard.level)
      : 0
  const userExpPool = user.expPool ?? 0
  const userCoins = user.coins ?? 0
  const canUpgradeNow =
    Boolean(inspectorCard) &&
    !focusedMax &&
    userExpPool + (inspectorCard?.exp ?? 0) >= focusedNeedExp &&
    (focusedBtCoins <= 0 || userCoins >= focusedBtCoins)

  return (
    <section
      className="arc-page arc-page--fill album-page"
      aria-label={t("nav.album")}
    >
      <h1 className="arc-sr-only">{t("nav.album")}</h1>

      {/* 顶栏：居中三联页切换 + 挂牌返回 */}
      <header className="album-topbar">
        <CardPageTabs />
        {listingMode && (
          <div className="album-topbar__side">
            <span className="arc-pill arc-pill--good album-listing">
              <LuTag aria-hidden />
              {t("album.listing.title")}
            </span>
            <Link
              className="arc-btn arc-btn--ghost arc-btn--sm"
              to={OWN_LISTINGS_PATH}
            >
              <LuArrowLeft aria-hidden />
              {t("album.listing.back")}
            </Link>
          </div>
        )}
      </header>

      {/* 主体：全宽大视野卡池 + 右/左智能侧滑 GPU 抽屉 */}
      <div
        className="album-body"
        data-inspector={hasInspector || undefined}
        data-side={inspectorSide}
        data-batch={Boolean(operation) || undefined}
      >
        <section className="album-pool" aria-label={t("album.aria")}>
          <div className="album-pool__head">
            <div className="album-filter-bar">
              <CardSearch
                value={search}
                onChange={setSearch}
                placeholder={t("album.search")}
              />
              <AlbumFacetMenus
                filter={view.filter}
                onChange={patchFilter}
                moreHead={moreHead}
                extraCount={quickTags.length}
              />
              <div className="album-filter-bar__end">{batchToggle}</div>
            </div>

            {allTags.length > 0 && (
              <div className="album-filter-tags">
                {resultText && (
                  <span className="album-filter-count bk-num" aria-hidden>
                    {resultText}
                  </span>
                )}
                <FilterTagRow tags={allTags} onClear={clearAllFilters} />
              </div>
            )}
          </div>

          <div className="album-pool__body">
            <div className="album-depth-veil" aria-hidden="true" />
            <div
              ref={scrollRef}
              className="album-pool__scroll"
              role="region"
              aria-label={t("album.aria")}
              onScroll={handleScroll}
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
                      onClick={retryCards}
                    >
                      {t("common.retry")}
                    </button>
                  </div>
                </div>
              ) : !activeRows || !visibleRows ? (
                <div className="album-grid" aria-busy="true">
                  {Array.from({ length: activeCols * 3 }, (_, i) => (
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
                <div
                  className="album-grid"
                  style={{ paddingTop: padTop, paddingBottom: padBottom }}
                  data-deal={dealPhase !== "done" ? dealPhase : undefined}
                  data-no-light
                >
                  {visibleRows.map((row, idx) => {
                    const checked = selectedSet.has(row.userCardId)
                    const isFocused =
                      !operation &&
                      activeFocused?.userCardId === row.userCardId
                    const hero = isHeroCardId(row.id)
                    const inDeck = deckIds.has(row.userCardId)
                    const inExpedition =
                      locked.has(row.userCardId) || Boolean(row.locked)
                    const isListed = Boolean(row.listed)
                    const destroyReason = isDestroyOp
                      ? destroyProtectReason(row) ||
                        (skipFoil && row.foil ? "保留闪卡" : "")
                      : ""
                    const btCoins = breakthroughCoinCost(row.level)
                    const showUpgradeBadge =
                      !isDestroyOp &&
                      (btCoins > 0 || inDeck || Boolean(row.isFavorite)) &&
                      canUpgradeOrBreakthrough(row, userExpPool, userCoins, btCoins)
                    const isNew =
                      !dismissedNewIds.has(row.userCardId) &&
                      obtainedAtMs(row) > seenBeforeMs
                    const stackCount = row.stackCount ?? 1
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
                          (!checked &&
                            (destroyReason || selected.length >= cap))
                        )
                      : listingMode && hero
                    return (
                      <AlbumTile
                        key={row.userCardId}
                        row={row}
                        face={cachedToFace(row)}
                        locale={locale}
                        isFocused={isFocused}
                        checked={checked}
                        operation={operation}
                        destroyReason={destroyReason}
                        disabled={disabled}
                        inExpedition={inExpedition}
                        inDeck={inDeck}
                        isListed={isListed}
                        isNew={isNew}
                        isBreakthroughReady={showUpgradeBadge && btCoins > 0}
                        showUpgradeBadge={showUpgradeBadge}
                        stackCount={stackCount}
                        listingLabel={listingLabel}
                        dealIndex={
                          dealPhase === "dealing" && idx < 28 ? idx : undefined
                        }
                        tutorialAnchor={idx === 0}
                        onTileClick={handleTileClick}
                        onTileContextMenu={handleTileContextMenu}
                      />
                    )
                  })}
                </div>
              )}
              {!localMode && paged.moreFailed && (
                <div
                  role="alert"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    padding: "8px 0 16px",
                  }}
                >
                  <span className="album-pool__hint">更多卡牌加载失败</span>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => paged.loadMore(true)}
                  >
                    {t("common.retry")}
                  </button>
                </div>
              )}
              {showBackTop && (
                <button
                  type="button"
                  className="arc-btn arc-btn--sm album-back-top"
                  onClick={() =>
                    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })
                  }
                >
                  <LuArrowUp aria-hidden />
                  回到顶部
                </button>
              )}
            </div>
          </div>

          <div className="album-pool__pager">
            {resultText && (
              <span className="album-pool__total bk-num" role="status">
                {resultText}
              </span>
            )}
            <span className="album-pool__hint">
              方向键切卡 · Esc 关闭 · 右键快捷操作
            </span>
          </div>
        </section>

        {/* 悬浮详情 / 批量抽屉（按点击卡所在半区从左或右边缘滑出；key 隔离换边以防跨屏飞入） */}
        <div
          key={inspectorSide}
          ref={inspectorRef}
          className="album-inspector-slot"
          aria-hidden={!hasInspector}
        >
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
                {(["dismantle", "recycle", "protect", "favorite"] as const).map(
                  (op) => {
                    const lock =
                      op === "dismantle"
                        ? dismantleLock
                        : op === "recycle"
                          ? recycleLock
                          : null
                    const label =
                      op === "protect"
                        ? "锁定"
                        : op === "favorite"
                          ? "收藏"
                          : t(VERB[op])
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
                        {label}
                      </button>
                    )
                  }
                )}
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
              {isDestroyOp && (
                <p className="album-batch__hint">
                  {t("album.batch.protectHint")}
                </p>
              )}
              {isDestroyOp && (
                <div className="album-batch__rules">
                  <label className="album-batch__rule">
                    <input
                      type="checkbox"
                      checked={keepOneBase}
                      onChange={(e) => setKeepOneBase(e.target.checked)}
                    />
                    <span>保留至少 1 张本体</span>
                  </label>
                  <label className="album-batch__rule">
                    <input
                      type="checkbox"
                      checked={skipFoil}
                      onChange={(e) => setSkipFoil(e.target.checked)}
                    />
                    <span>跳过闪卡</span>
                  </label>
                </div>
              )}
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
                    !eligibleVisible.length ||
                    (!cancelPage && selected.length >= cap)
                  }
                  onClick={() => {
                    setNotice("")
                    const visible = new Set(
                      eligibleVisible.map((row) => row.userCardId)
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
                {isDestroyOp && (
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    disabled={busy || smartPicking || Boolean(operationLock)}
                    onClick={() => void handleSmartPickDuplicates()}
                  >
                    {smartPicking ? "筛选中…" : "智能选中多余卡"}
                  </button>
                )}
              </div>
              <div className="album-inspector__foot">
                {notice && !preview && (
                  <p className="album-batch__alert" role="alert">
                    {notice}
                  </p>
                )}
                {isDestroyOp ? (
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
                      : t("album.preview", {
                          verb: t(
                            VERB[operation as "dismantle" | "recycle"]
                          ),
                        })}
                  </button>
                ) : operation === "protect" ? (
                  <div className="album-inspector__btns">
                    <button
                      type="button"
                      className="arc-btn arc-btn--primary arc-btn--sm"
                      disabled={busy || !selected.length}
                      onClick={() =>
                        void handleBatchMarks({ isProtected: true })
                      }
                    >
                      <LuLock aria-hidden />
                      批量锁定
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={busy || !selected.length}
                      onClick={() =>
                        void handleBatchMarks({ isProtected: false })
                      }
                    >
                      <LuLockOpen aria-hidden />
                      批量解锁
                    </button>
                  </div>
                ) : (
                  <div className="album-inspector__btns">
                    <button
                      type="button"
                      className="arc-btn arc-btn--primary arc-btn--sm"
                      disabled={busy || !selected.length}
                      onClick={() =>
                        void handleBatchMarks({ isFavorite: true })
                      }
                    >
                      <LuStar aria-hidden />
                      批量收藏
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={busy || !selected.length}
                      onClick={() =>
                        void handleBatchMarks({ isFavorite: false })
                      }
                    >
                      取消收藏
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : inspectorCard ? (
            <div className="album-inspector__inner album-inspector--card">
              <div className="album-inspector__split">
                <div className="album-inspector__left">
                  <div className="album-inspector__stage">
                    <div className="album-inspector__card">
                      <InteractiveCardStage
                        cardIdKey={inspectorCard.userCardId}
                        face={cachedToFace(inspectorCard)}
                      />
                    </div>
                  </div>
                  <div className="album-inspector__archive">
                    <dl className="album-inspector__archive-grid">
                      <div>
                        <dt>持有者</dt>
                        <dd>
                          {inspectorPublicDetail
                            ? `${inspectorPublicDetail.owner.username} #${inspectorPublicDetail.owner.publicId}`
                            : `${user.username}${user.publicId != null ? ` #${user.publicId}` : ""}`}
                        </dd>
                      </div>
                      <div>
                        <dt>卡型</dt>
                        <dd>
                          {focusedHero
                            ? "本体卡"
                            : inspectorCard.cardType === "mirror"
                              ? "镜像卡"
                              : "公共卡池"}
                        </dd>
                      </div>
                      <div>
                        <dt>图鉴 / 序号</dt>
                        <dd className="bk-num">
                          {formatNo(inspectorCard.no, inspectorCard.total)}
                          {inspectorCard.serial
                            ? ` · #${inspectorCard.serial}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>闪卡特效</dt>
                        <dd>
                          {inspectorCard.foil
                            ? holoEffectText(inspectorCard.foilEffect)
                            : "未镀闪"}
                        </dd>
                      </div>
                      <div>
                        <dt>获得时间</dt>
                        <dd>
                          {inspectorCard.obtainedAt
                            ? new Date(
                                inspectorCard.obtainedAt
                              ).toLocaleDateString("zh-CN")
                            : "—"}
                        </dd>
                      </div>
                      {inspectorPublicDetail && (
                        <>
                          <div>
                            <dt>全服累计抽出</dt>
                            <dd className="bk-num">
                              {inspectorPublicDetail.circulation.pulledTotal.toLocaleString(
                                "en-US"
                              )}{" "}
                              张
                            </dd>
                          </div>
                          <div>
                            <dt>当前全服存世</dt>
                            <dd className="bk-num">
                              {inspectorPublicDetail.circulation.activeTotal.toLocaleString(
                                "en-US"
                              )}{" "}
                              张（
                              {inspectorPublicDetail.circulation.activeHolders} 人持有）
                            </dd>
                          </div>
                          <div>
                            <dt>历史抽到过人数</dt>
                            <dd className="bk-num">
                              {inspectorPublicDetail.circulation.everPulledUsers.toLocaleString(
                                "en-US"
                              )}{" "}
                              人
                            </dd>
                          </div>
                          {inspectorPublicDetail.circulation.ownerTorn && (
                            <div>
                              <dt>持有者撕掉 / 消耗</dt>
                              <dd className="bk-num">
                                {inspectorPublicDetail.circulation.ownerTorn.total} 张
                                {inspectorPublicDetail.circulation.ownerTorn.total >
                                  0 && (
                                  <small className="album-inspector__torn-sub">
                                    （分解{" "}
                                    {
                                      inspectorPublicDetail.circulation.ownerTorn
                                        .dismantled
                                    }{" "}
                                    / 回收{" "}
                                    {
                                      inspectorPublicDetail.circulation.ownerTorn
                                        .recycled
                                    }{" "}
                                    / 吞噬{" "}
                                    {
                                      inspectorPublicDetail.circulation.ownerTorn
                                        .fused
                                    }
                                    ）
                                  </small>
                                )}
                              </dd>
                            </div>
                          )}
                        </>
                      )}
                      <div>
                        <dt>UUID</dt>
                        <dd
                          className="album-inspector__uuid"
                          title={inspectorCard.uuid ?? undefined}
                        >
                          {inspectorCard.uuid ?? "—"}
                        </dd>
                      </div>
                    </dl>

                    {inspectorPublicDetail &&
                      inspectorPublicDetail.history.length > 0 && (
                        <div className="album-inspector__history">
                          <span className="album-inspector__history-title">
                            最近流转
                          </span>
                          {inspectorPublicDetail.history
                            .slice(0, 3)
                            .map((item) => (
                              <div
                                key={item.id}
                                className="album-inspector__history-row"
                              >
                                <span>
                                  {formatHistoryEntry(
                                    item.source,
                                    item.kind,
                                    item.delta
                                  )}
                                </span>
                                <time>
                                  {new Date(
                                    item.createdAt
                                  ).toLocaleDateString("zh-CN")}
                                </time>
                              </div>
                            ))}
                        </div>
                      )}
                  </div>
                  {(() => {
                    const protectReason = destroyProtectReason(inspectorCard)
                    const cantDismantle =
                      Boolean(dismantleLock) || Boolean(protectReason)
                    const cantRecycle =
                      Boolean(recycleLock) ||
                      Boolean(protectReason) ||
                      (quota.data != null && quota.data.remaining <= 0)
                    const cantList =
                      Boolean(protectReason) || Boolean(inspectorCard.listed)
                    return (
                      <div className="album-inspector__dispose">
                        {inspectorPublicDetail?.listing && (
                          <div className="album-inspector__market-banner">
                            <span>
                              挂牌中：
                              {inspectorPublicDetail.listing.price.toLocaleString(
                                "en-US"
                              )}{" "}
                              金币
                            </span>
                            <button
                              type="button"
                              className="arc-btn arc-btn--sm"
                              onClick={() => navigate(FLAT_ROUTES.market)}
                            >
                              前往市场
                            </button>
                          </div>
                        )}
                        <div className="album-inspector__dispose-btns">
                          <button
                            type="button"
                            className="arc-btn arc-btn--sm"
                            disabled={
                              busy || disposeBusy !== null || cantList
                            }
                            title={
                              focusedHero
                                ? "本体卡不可上架市场"
                                : inspectorCard.listed
                                  ? "该卡已在市场在售"
                                  : protectReason || "打开市场挂牌与行情分析"
                            }
                            onClick={() => setListModal(inspectorCard)}
                          >
                            <LuTag aria-hidden />
                            {inspectorCard.listed ? "已在售" : "上架市场"}
                          </button>
                          <button
                            type="button"
                            className="arc-btn arc-btn--sm"
                            disabled={
                              busy || disposeBusy !== null || cantDismantle
                            }
                            title={
                              focusedHero
                                ? "本体卡不可分解"
                                : dismantleLock || protectReason || "分解此卡"
                            }
                            onClick={() =>
                              setDisposeDialog({
                                kind: "dismantle",
                                card: inspectorCard,
                              })
                            }
                          >
                            <LuTrash2 aria-hidden />
                            分解
                          </button>
                          <button
                            type="button"
                            className="arc-btn arc-btn--sm"
                            disabled={
                              busy || disposeBusy !== null || cantRecycle
                            }
                            title={
                              focusedHero
                                ? "本体卡不可回收"
                                : recycleLock || protectReason || "回收换取金币"
                            }
                            onClick={() =>
                              setDisposeDialog({
                                kind: "recycle",
                                card: inspectorCard,
                              })
                            }
                          >
                            <LuRecycle aria-hidden />
                            回收
                          </button>
                        </div>
                      </div>
                    )
                  })()}
                  <div className="album-inspector__quick-links">
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={!inspectorCard.uuid}
                      onClick={() =>
                        inspectorCard.uuid &&
                        copyInspectorText(
                          inspectorCard,
                          "link",
                          `${window.location.origin}/cards/${inspectorCard.uuid}`
                        )
                      }
                    >
                      {copiedInspector?.cardId === inspectorCard.userCardId &&
                      copiedInspector.kind === "link" ? (
                        <LuCheck aria-hidden />
                      ) : (
                        <LuLink2 aria-hidden />
                      )}
                      {copiedInspector?.cardId === inspectorCard.userCardId &&
                      copiedInspector.kind === "link"
                        ? "已复制"
                        : "分享"}
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={!inspectorCard.uuid}
                      title={
                        inspectorCard.uuid
                          ? `点击复制完整 UUID：${inspectorCard.uuid}`
                          : undefined
                      }
                      onClick={() =>
                        inspectorCard.uuid &&
                        copyInspectorText(
                          inspectorCard,
                          "uuid",
                          inspectorCard.uuid
                        )
                      }
                    >
                      {copiedInspector?.cardId === inspectorCard.userCardId &&
                      copiedInspector.kind === "uuid" ? (
                        <LuCheck aria-hidden />
                      ) : (
                        <LuCopy aria-hidden />
                      )}
                      {copiedInspector?.cardId === inspectorCard.userCardId &&
                      copiedInspector.kind === "uuid"
                        ? "已复制"
                        : "复制 UUID"}
                    </button>
                    {inspectorCard.profileUrl && (
                      <a
                        className="arc-btn arc-btn--sm"
                        href={inspectorCard.profileUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <LuExternalLink aria-hidden />
                        osu!
                      </a>
                    )}
                  </div>
                  <div className="album-inspector__quick-marks">
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      aria-pressed={Boolean(inspectorCard.isProtected)}
                      disabled={markBusy}
                      onClick={() =>
                        void handleToggleMark([inspectorCard], {
                          isProtected: !inspectorCard.isProtected,
                        })
                      }
                    >
                      {inspectorCard.isProtected ? (
                        <LuLock aria-hidden />
                      ) : (
                        <LuLockOpen aria-hidden />
                      )}
                      {inspectorCard.isProtected ? "已锁定" : "锁定"}
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      aria-pressed={Boolean(inspectorCard.isFavorite)}
                      disabled={markBusy}
                      onClick={() =>
                        void handleToggleMark([inspectorCard], {
                          isFavorite: !inspectorCard.isFavorite,
                        })
                      }
                    >
                      <LuStar aria-hidden />
                      {inspectorCard.isFavorite ? "已收藏" : "收藏"}
                    </button>
                  </div>
                </div>

                <div className="album-inspector__right">
                  <div className="album-inspector__head">
                    <div className="album-inspector__name-wrap">
                      <h2 className="album-inspector__name">
                        {inspectorCard.name}
                      </h2>
                      {(inspectorCard.stackCount ?? 1) > 1 && (
                        <span className="album-inspector__sub">
                          同款 ×{inspectorCard.stackCount}
                        </span>
                      )}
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

                  <div className="album-inspector__stats is-meta">
                    <div className="album-inspector__stat">
                      <span>品质</span>
                      <b>{rarityName(inspectorCard.rarity, locale)}</b>
                    </div>
                    <div className="album-inspector__stat">
                      <span>职业</span>
                      <b>{jobName(inspectorCard.job, t)}</b>
                    </div>
                  </div>

                  <div className="album-inspector__stats bk-num">
                    <div className="album-inspector__stat">
                      <span>Lv.</span>
                      <b>
                        {inspectorCard.level} / {focusedCap}
                      </b>
                    </div>
                    <div className="album-inspector__stat">
                      <span>BP</span>
                      <b>
                        {battlePower(cachedToFace(inspectorCard)).toLocaleString(
                          "en-US"
                        )}
                      </b>
                    </div>
                    <div className="album-inspector__stat">
                      <span>命座</span>
                      <b>
                        {inspectorCard.constellation} / {focusedConCap}
                      </b>
                    </div>
                  </div>

                  <div className="album-inspector__body">
                    <div className="album-inspector__skills">
                      {inspectorCard.skillRefs.map((ref, idx) => {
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

                    {isTraitId(inspectorCard.trait) && (
                      <div className="album-inspector__trait">
                        <div className="album-inspector__trait-head">
                          <b>特质 · {TRAITS[inspectorCard.trait].name}</b>
                          {inspectorCard.traitVerified && (
                            <span className="album-inspector__trait-tag">
                              本人认领
                            </span>
                          )}
                        </div>
                        <p className="album-inspector__skill-desc">
                          {TRAITS[inspectorCard.trait].effect}
                        </p>
                        <p className="album-inspector__trait-quip">
                          「{TRAITS[inspectorCard.trait].quip}」
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="album-inspector__foot">
                    {!focusedMax && (
                      <div
                        className="album-inspector__cost bk-num"
                        data-tutorial-id="card-exp-pool"
                      >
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
                      {inspectorCard.uuid ? (
                        <a
                          className="arc-btn arc-btn--sm"
                          href={`/cards/${inspectorCard.uuid}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <LuSparkles aria-hidden />
                          完整详情 / 养成
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled
                        >
                          <LuSparkles aria-hidden />
                          完整详情 / 养成
                        </button>
                      )}
                      {listingMode && !focusedHero && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          onClick={() => setListModal(inspectorCard)}
                        >
                          <LuTag aria-hidden />
                          上架市场
                        </button>
                      )}
                    </div>
                    <div className="album-inspector__level-btns">
                      <button
                        type="button"
                        className="arc-btn arc-btn--primary"
                        disabled={upgrading || !canUpgradeNow}
                        onClick={() =>
                          void handleQuickLevelUp(inspectorCard, 1)
                        }
                      >
                        {upgrading
                          ? "升级中…"
                          : focusedMax
                            ? "已达等级上限"
                            : focusedBtCoins > 0
                              ? "突破并升级"
                              : "升级 +1"}
                      </button>
                      {!focusedMax && (
                        <button
                          type="button"
                          className="arc-btn"
                          disabled={upgrading || !canUpgradeNow}
                          onClick={() =>
                            void handleQuickLevelUp(inspectorCard, 5)
                          }
                        >
                          连升 +5
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
          </aside>
        </div>
      </div>

      {preview && isDestroyOp && (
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
          <div className="album-dialog__guards">
            {keepOneBase && <span className="arc-pill">保留至少 1 张本体</span>}
            {skipFoil && <span className="arc-pill">保留闪卡</span>}
            <span className="arc-pill">已跳过锁定 / 收藏 / 出战 / 寄售卡</span>
          </div>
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

      {contextMenu && (
        <div
          className="album-context-menu"
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="album-context-menu__head">
            <b>{contextMenu.card.name}</b>
            <span className="bk-num">Lv.{contextMenu.card.level}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className="album-context-menu__item"
            disabled={markBusy}
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              void handleToggleMark([target], {
                isProtected: !target.isProtected,
              })
            }}
          >
            {contextMenu.card.isProtected ? <LuLockOpen /> : <LuLock />}
            {contextMenu.card.isProtected ? "取消锁定" : "锁定保护"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="album-context-menu__item"
            disabled={markBusy}
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              void handleToggleMark([target], {
                isFavorite: !target.isFavorite,
              })
            }}
          >
            <LuStar />
            {contextMenu.card.isFavorite ? "取消收藏" : "加入收藏"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="album-context-menu__item"
            disabled={
              upgrading ||
              contextMenu.card.level >=
                levelCap(isHeroCardId(contextMenu.card.id))
            }
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              void handleQuickLevelUp(target, 1)
            }}
          >
            <LuTrendingUp />
            升 1 级
          </button>
          <button
            type="button"
            role="menuitem"
            className="album-context-menu__item"
            disabled={
              upgrading ||
              contextMenu.card.level >=
                levelCap(isHeroCardId(contextMenu.card.id))
            }
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              void handleQuickLevelUp(target, 5)
            }}
          >
            <LuTrendingUp />
            连升 +5 级
          </button>
          <button
            type="button"
            role="menuitem"
            className="album-context-menu__item"
            disabled={!contextMenu.card.uuid}
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              openCardInspect(target)
            }}
          >
            <LuSparkles />
            完整详情 / 养成
          </button>
          {(() => {
            const reason =
              dismantleLock || destroyProtectReason(contextMenu.card)
            return (
              <button
                type="button"
                role="menuitem"
                className="album-context-menu__item is-danger"
                disabled={busy || Boolean(reason)}
                title={reason || "单卡分解"}
                onClick={() => {
                  const target = contextMenu.card
                  setContextMenu(null)
                  void handleSingleDismantle(target)
                }}
              >
                <LuTrash2 />
                {reason ? `分解（${reason}）` : "单卡分解"}
              </button>
            )
          })()}
        </div>
      )}

      {disposeDialog && (() => {
        const target = disposeDialog.card
        const isDis = disposeDialog.kind === "dismantle"
        const targetHero = isHeroCardId(target.id)
        const disEssence = target.foil ? essenceOf(target.rarity, true) : 0
        const recCoins = npcRecycleValue(
          target.rarity,
          target.level,
          target.exp,
          targetHero,
          quota.data != null && quota.data.remaining <= 0
        )
        const recExp = refundExpOf(
          target.level,
          target.exp,
          target.rarity,
          targetHero
        )
        return (
          <FlatDialog
            title={
              isDis
                ? `确认分解 · ${target.name}`
                : `确认回收 · ${target.name}`
            }
            onClose={() => setDisposeDialog(null)}
            busy={busy || disposeBusy !== null}
          >
            <div className="album-dispose-dialog">
              <p className="album-dialog__hint">
                {rarityName(target.rarity, locale)} · Lv.{target.level}
                {target.foil ? " · 闪卡" : ""}
              </p>
              <div className="album-dispose-dialog__rewards">
                <span className="album-dispose-dialog__label">
                  {isDis ? "分解将获得：" : "回收将获得："}
                </span>
                {isDis ? (
                  <ul>
                    <li>
                      <b>{SHARDS_PER_DISMANTLE}</b> 个{" "}
                      {shardName(
                        target.rarity,
                        ITEMS[shardItemId(target.rarity)].name,
                        locale
                      )}
                    </li>
                    {recExp > 0 && (
                      <li>
                        <b>{recExp.toLocaleString("en-US")}</b> 经验（返还至经验池）
                      </li>
                    )}
                    {disEssence > 0 && (
                      <li>
                        <b>{disEssence}</b> 精华（闪卡额外返还）
                      </li>
                    )}
                  </ul>
                ) : (
                  <ul>
                    <li>
                      <b>{recCoins.toLocaleString("en-US")}</b> 金币
                    </li>
                    {quota.data && (
                      <li>
                        今日剩余回收次数：
                        <b>
                          {quota.data.remaining} / {quota.data.dailyLimit}
                        </b>
                      </li>
                    )}
                  </ul>
                )}
              </div>
              <p className="album-batch__alert">
                {isDis
                  ? "分解后卡牌将永久销毁，已投入经验按比例返还到经验池，操作不可撤回。"
                  : "回收后卡牌将永久移出卡册，操作不可撤回。"}
              </p>
              {upgradeNotice?.error && (
                <p className="album-batch__alert" role="alert">
                  {upgradeNotice.text}
                </p>
              )}
              <div className="album-dialog__actions">
                <button
                  type="button"
                  className="arc-btn arc-btn--ghost"
                  disabled={busy || disposeBusy !== null}
                  onClick={() => setDisposeDialog(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="arc-btn arc-btn--danger"
                  disabled={busy || disposeBusy !== null}
                  onClick={() =>
                    void (isDis
                      ? handleSingleDismantle(target)
                      : handleInspectorRecycle(target))
                  }
                >
                  {disposeBusy
                    ? "处理中…"
                    : isDis
                      ? "确认分解"
                      : "确认回收"}
                </button>
              </div>
            </div>
          </FlatDialog>
        )
      })()}

      {listModal && (
        <ListCardDialog
          card={listModal}
          onClose={() => setListModal(null)}
          onListed={() => {
            if (listModal.uuid) inspectDetailCache.delete(listModal.uuid)
            setFocused((prev) =>
              prev?.userCardId === listModal.userCardId
                ? { ...prev, listed: true }
                : prev
            )
            setListModal(null)
            refresh()
          }}
          onSold={() => {
            if (listModal.uuid) inspectDetailCache.delete(listModal.uuid)
            setFocused((prev) =>
              prev?.userCardId === listModal.userCardId ? null : prev
            )
            setListModal(null)
            refresh()
          }}
        />
      )}
    </section>
  )
}
