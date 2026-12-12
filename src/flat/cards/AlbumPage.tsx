import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  LuArrowDownWideNarrow,
  LuArrowLeft,
  LuArrowUp,
  LuArrowUpNarrowWide,
  LuCheck,
  LuChevronDown,
  LuCopy,
  LuFilterX,
  LuHammer,
  LuLayers,
  LuLock,
  LuLockOpen,
  LuPackageOpen,
  LuRotateCcw,
  LuSlidersHorizontal,
  LuSparkles,
  LuStar,
  LuTag,
  LuTrash2,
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
  dismantleCard,
  dismantleCardsBatch,
  fetchDeck,
  fetchRecycleQuota,
  fetchUserCards,
  levelUpCard,
  markUserCards,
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
import { TRAITS } from "@choke/shared/content"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import { isTraitId } from "@choke/shared/traits"
import { CardPageTabs, CardSearch, useCardSearch } from "./CardPages"
import {
  CardFilterWell,
  FilterTagRow,
  useCardFilterTags,
  type ExtraFilterTag,
  type LibraryView,
} from "./OwnedCardLibrary"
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

const SORT_OPTIONS: readonly (readonly [CardSort, MessageKey])[] = [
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

  // 右侧详情台当前选中的卡（点击左侧卡面直接切换，不弹窗）；打开完整弹窗时用 detailModal
  const [focused, setFocused] = useState<ApiUserCard | null>(null)
  const [groupDuplicates, setGroupDuplicates] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const hasInspector = Boolean(operation || focused)
  const [layoutNarrow, setLayoutNarrow] = useState(false)
  const [expandClip, setExpandClip] = useState<"none" | "start" | "run" | "settle">("none")
  const scrimActive =
    (hasInspector && !layoutNarrow) ||
    expandClip === "start" ||
    expandClip === "run"

  useEffect(() => {
    if (hasInspector) {
      const clearClip = window.setTimeout(() => setExpandClip("none"), 0)
      const narrowTimer = window.setTimeout(() => {
        setLayoutNarrow(true)
      }, 430)
      return () => {
        window.clearTimeout(clearClip)
        window.clearTimeout(narrowTimer)
      }
    }
    let raf1 = 0
    let raf2 = 0
    const startExpandTimer = window.setTimeout(() => {
      setExpandClip("start")
      setLayoutNarrow(false)
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setExpandClip("run")
        })
      })
    }, 0)
    const settleTimer = window.setTimeout(() => {
      setExpandClip("settle")
    }, 430)
    const doneTimer = window.setTimeout(() => {
      setExpandClip("none")
    }, 710)
    return () => {
      window.clearTimeout(startExpandTimer)
      window.clearTimeout(settleTimer)
      window.clearTimeout(doneTimer)
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [hasInspector])

  const [poolCols, setPoolCols] = useState(currentBaseCols)
  useEffect(() => {
    const sync = () => setPoolCols(currentBaseCols())
    window.addEventListener("resize", sync)
    return () => window.removeEventListener("resize", sync)
  }, [])
  const activeCols = layoutNarrow && poolCols > 6 ? 6 : poolCols
  const effectiveGroupDuplicates =
    groupDuplicates && operation !== "dismantle" && operation !== "recycle"

  const [search, setSearch] = useState("")
  const query = useCardSearch(search)
  const [view, setView] = useState<LibraryView>(() => ({
    filter: NO_FILTER,
    sort: "recent",
    order: defaultSortOrder("recent"),
  }))

  const [detailModal, setDetailModal] = useState<ApiUserCard | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    card: ApiUserCard
    x: number
    y: number
  } | null>(null)
  const [upgrading, setUpgrading] = useState(false)
  const [markBusy, setMarkBusy] = useState(false)
  const [confirmSingleDismantle, setConfirmSingleDismantle] = useState(false)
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

  const [filterOpen, setFilterOpen] = useState(false)
  const filterRootRef = useRef<HTMLDivElement>(null)
  const filterToggleRef = useRef<HTMLButtonElement>(null)
  const filterCabinId = useId()
  useDismiss(filterRootRef, filterOpen, () => setFilterOpen(false))

  const listingMode =
    new URLSearchParams(useRouteSearch()).get("mode") === "list"
  const [onlyUpgradable, setOnlyUpgradable] = useState(false)
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)

  const loadAll = useCallback(
    (signal: AbortSignal) => loadAllCards(userId, signal),
    [userId]
  )
  const allCards = useResource(loadAll)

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
    operation === "recycle" && !recycleLock ? loadQuota : null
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
    const matched = allRows.filter((row) => {
      if (
        !matchCardFilter(
          view.filter,
          {
            ...row,
            locked: locked.has(row.userCardId) || Boolean(row.locked),
            power:
              view.filter.minPower != null
                ? battlePower(toFace(row))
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

  const unfilteredTotal = allCards.data?.rows.length ?? null
  const activeTotal = processedRows?.length
  const activeRows = processedRows
  const activeError = allCards.error

  // 虚拟滚动状态：仅渲染可见行 + 上下缓冲 2 行
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(640)
  const [rowHeight, setRowHeight] = useState(240)

  useLayoutEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const measure = () => {
      const w = container.clientWidth - 24
      const gap = 10
      const colW = Math.max(80, (w - (activeCols - 1) * gap) / activeCols)
      setRowHeight(Math.max(120, Math.round(colW * 1.5 + gap)))
      setViewportHeight(container.clientHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [activeCols])

  const totalCount = activeRows?.length ?? 0
  const totalRowsCount = Math.ceil(totalCount / activeCols)
  const overscan = 2
  const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const endRow = Math.min(
    totalRowsCount,
    Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan
  )
  const padTop = startRow * rowHeight
  const padBottom = Math.max(0, (totalRowsCount - endRow) * rowHeight)
  const visibleRows = useMemo(
    () =>
      activeRows?.slice(startRow * activeCols, endRow * activeCols) ??
      undefined,
    [activeRows, startRow, endRow, activeCols]
  )

  // 若列表更新，同步刷新右侧正在查看的卡牌数据；关闭动画期间保留最后一次查看的卡面
  const activeFocused = useMemo(() => {
    if (!focused) return null
    const fresh = activeRows?.find((r) => r.userCardId === focused.userCardId)
    return fresh ?? focused
  }, [focused, activeRows])
  const [cachedFocused, setCachedFocused] = useState<ApiUserCard | null>(null)
  if (activeFocused && activeFocused !== cachedFocused) {
    setCachedFocused(activeFocused)
  }
  const inspectorCard = activeFocused ?? cachedFocused

  // 切到 6 列或方向键切卡后，立即在虚拟滚动容器里定位到目标行
  const focusedCardId = activeFocused?.userCardId ?? null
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
  }, [focusedCardId, layoutNarrow, activeRows, activeCols, rowHeight])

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

  // Esc 退回大视野，方向键按当前列数切卡
  useEffect(() => {
    if (detailModal || preview) return
    const onKeyDown = (e: KeyboardEvent) => {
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
        if (contextMenu) {
          setContextMenu(null)
        } else if (focused) {
          setFocused(null)
          setUpgradeNotice(null)
          setConfirmSingleDismantle(false)
        } else if (operation) {
          switchOperation(null)
        }
        return
      }
      if (operation || !activeRows?.length || !focused) return
      let delta: number
      if (e.key === "ArrowLeft") delta = -1
      else if (e.key === "ArrowRight") delta = 1
      else if (e.key === "ArrowUp") delta = -activeCols
      else if (e.key === "ArrowDown") delta = activeCols
      else return
      const idx = activeRows.findIndex(
        (r) => r.userCardId === focused.userCardId
      )
      if (idx < 0) return
      const next = activeRows[idx + delta]
      if (!next) return
      e.preventDefault()
      setUpgradeNotice(null)
      setConfirmSingleDismantle(false)
      setFocused(next)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const isDestroyOp = operation === "dismantle" || operation === "recycle"
  const cap =
    operation === "recycle"
      ? Math.min(quota.data?.remaining ?? 0, NPC_RECYCLE_DAILY_LIMIT)
      : isDestroyOp
        ? BATCH_MAX
        : 200

  function destroyProtectReason(row: ApiUserCard): string {
    if (isHeroCardId(row.id)) return t("album.reason.hero")
    if (row.isProtected) return t("album.reason.protected")
    if (row.isFavorite) return t("album.reason.favorite")
    if (deckIds.has(row.userCardId)) return t("album.reason.deck")
    if (locked.has(row.userCardId) || row.locked) return t("album.reason.busy")
    if (row.listed) return t("album.reason.listed")
    return ""
  }

  const eligibleVisible =
    visibleRows?.filter((row) =>
      isDestroyOp
        ? !destroyProtectReason(row) && !(skipFoil && row.foil)
        : true
    ) ?? []
  const allOnPage =
    eligibleVisible.length > 0 &&
    eligibleVisible.every((row) => selected.includes(row.userCardId))
  const cancelPage =
    allOnPage ||
    (selected.length >= cap &&
      eligibleVisible.some((row) => selected.includes(row.userCardId)))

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
    allCards.reload()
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
      allCards.reload()
    } catch (err) {
      playSfx("error")
      setNotice(errorText(err, t("album.err.fallback")))
    } finally {
      setMarkBusy(false)
    }
  }

  async function handleSingleDismantle(card: ApiUserCard) {
    if (busy || destroyProtectReason(card)) return
    setBusy(true)
    setUpgradeNotice(null)
    try {
      const result = await dismantleCard(userId, card.userCardId)
      playSfx("click")
      setConfirmSingleDismantle(false)
      setFocused(null)
      refresh()
      notify(
        t("album.done.dismantle", {
          n: 1,
          rewards: rewardText(
            result.itemsGained,
            result.essenceGained,
            result.coinsGained,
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
      allCards.reload()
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
      allCards.reload()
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
  const activeFilterCount = filterTags.length

  // 右侧选中卡的升级计算
  const focusedHero = inspectorCard ? isHeroCardId(inspectorCard.id) : false
  const focusedCap = inspectorCard ? levelCap(focusedHero) : 0
  const focusedMax = inspectorCard ? inspectorCard.level >= focusedCap : false
  const focusedNeedExp =
    inspectorCard && !focusedMax
      ? expToNext(inspectorCard.level, inspectorCard.rarity, focusedHero)
      : 0
  const focusedBtCoins =
    inspectorCard && !focusedMax
      ? breakthroughCoinCost(inspectorCard.level, focusedHero)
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

      {/* 主体：纯 GPU clip-path 收缩/拉长左侧 + 右侧抽屉飞入飞出 */}
      <div
        className="album-body"
        data-inspector={hasInspector || undefined}
        data-narrow={layoutNarrow || undefined}
        data-scrim={scrimActive || undefined}
        data-expand-clip={expandClip !== "none" ? expandClip : undefined}
      >
        <section className="album-pool" aria-label={t("album.aria")}>
          <div className="album-pool__head" ref={filterRootRef}>
            <div className="album-filter-bar">
              <CardSearch
                value={search}
                onChange={setSearch}
                placeholder={t("album.search")}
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
                  value={view.sort}
                  options={SORT_OPTIONS.map(
                    ([value, key]) => [value, t(key)] as const
                  )}
                  onChange={(sort) =>
                    setView((prev) => ({
                      ...prev,
                      sort,
                      order: defaultSortOrder(sort),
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
              {batchToggle}
            </div>

            {allTags.length > 0 && (
              <div className="album-filter-tags">
                <FilterTagRow tags={allTags} onClear={clearAllFilters} />
              </div>
            )}
          </div>

          <div className="album-pool__body">
            <div className="album-scrim" aria-hidden="true" />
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
                  filter={view.filter}
                  onChange={patchFilter}
                />
                {(allTags.length > 0 || anyFilter) && (
                  <div className="album-filter-cabin__foot">
                    {allTags.length > 0 ? (
                      <FilterTagRow tags={allTags} onClear={clearAllFilters} />
                    ) : (
                      <span />
                    )}
                    {anyFilter && (
                      <button
                        type="button"
                        className="arc-btn arc-btn--ghost arc-btn--sm"
                        onClick={clearAllFilters}
                      >
                        <LuRotateCcw aria-hidden />
                        {t("cards.filter.clearAll")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div
              ref={scrollRef}
              className="album-pool__scroll"
              role="region"
              aria-label={t("album.aria")}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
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
                      onClick={allCards.reload}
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
                >
                  {visibleRows.map((row, idx) => {
                    const checked = selected.includes(row.userCardId)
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
                    const isBreakthroughReady =
                      breakthroughCoinCost(
                        row.level,
                        isHeroCardId(row.id)
                      ) > 0 && canUpgradeOrBreakthrough(row, userExpPool, userCoins)
                    const showUpgradeBadge =
                      !isDestroyOp &&
                      (isBreakthroughReady ||
                        ((inDeck || Boolean(row.isFavorite)) &&
                          canUpgradeOrBreakthrough(row, userExpPool, userCoins)))
                    const isNew =
                      !dismissedNewIds.has(row.userCardId) &&
                      Boolean(row.obtainedAt) &&
                      Date.parse(row.obtainedAt!) > seenBeforeMs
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
                      <button
                        key={row.userCardId}
                        type="button"
                        className="album-tile"
                        style={{ animationDelay: `${(idx % activeCols) * 16}ms` }}
                        data-user-card-id={row.userCardId}
                        aria-label={`${row.name} · ${rarityName(row.rarity, locale)} · Lv.${row.level}${operation && destroyReason ? ` · ${destroyReason}` : ""}${listingLabel ? ` · ${listingLabel}` : ""}`}
                        aria-pressed={operation ? checked : isFocused}
                        data-locked={
                          Boolean(operation && destroyReason) || undefined
                        }
                        disabled={disabled}
                        onContextMenu={(e) => {
                          if (operation || listingMode) return
                          e.preventDefault()
                          const menuW = 196
                          const menuH = 270
                          const x = Math.min(
                            e.clientX,
                            window.innerWidth - menuW - 12
                          )
                          const y = Math.min(
                            e.clientY,
                            window.innerHeight - menuH - 12
                          )
                          setContextMenu({ card: row, x, y })
                        }}
                        onClick={() => {
                          if (isNew) {
                            setDismissedNewIds((prev) => {
                              const next = new Set(prev)
                              next.add(row.userCardId)
                              return next
                            })
                          }
                          if (operation) {
                            setNotice("")
                            setSelected(
                              checked
                                ? selected.filter((id) => id !== row.userCardId)
                                : [...selected, row.userCardId]
                            )
                          } else if (listingMode) {
                            setDetailModal(row)
                          } else if (isFocused) {
                            setUpgradeNotice(null)
                            setConfirmSingleDismantle(false)
                            setFocused(null)
                          } else {
                            setUpgradeNotice(null)
                            setConfirmSingleDismantle(false)
                            setFocused(row)
                          }
                        }}
                      >
                        <GameCardFace card={toFace(row)} />
                        <div
                          className="album-tile__badges-tr"
                          aria-hidden="true"
                        >
                          {isNew && (
                            <span className="album-badge album-badge--new">
                              NEW
                            </span>
                          )}
                          {row.isProtected && (
                            <span
                              className="album-badge album-badge--lock"
                              title="已锁定保护"
                            >
                              <LuLock />
                            </span>
                          )}
                          {row.isFavorite && (
                            <span
                              className="album-badge album-badge--fav"
                              title="已收藏"
                            >
                              <LuStar />
                            </span>
                          )}
                          {showUpgradeBadge && (
                            <span
                              className="album-badge album-badge--up"
                              title={
                                isBreakthroughReady
                                  ? "可突破"
                                  : "可升级（编队 / 收藏卡）"
                              }
                            >
                              ▲
                            </span>
                          )}
                        </div>
                        <div
                          className="album-tile__badges-bl"
                          aria-hidden="true"
                        >
                          {inExpedition && (
                            <span className="album-status-pill is-exp">
                              出战中
                            </span>
                          )}
                          {!inExpedition && inDeck && (
                            <span className="album-status-pill is-deck">
                              编队中
                            </span>
                          )}
                          {isListed && (
                            <span className="album-status-pill is-listed">
                              寄售中
                            </span>
                          )}
                          {stackCount > 1 && (
                            <span className="album-stack-pill bk-num">
                              ×{stackCount}
                            </span>
                          )}
                        </div>
                        {operation && destroyReason && (
                          <span className="album-tile__lock">
                            {destroyReason}
                          </span>
                        )}
                        {operation && !destroyReason && checked && (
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
              {scrollTop > 280 && (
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
            {activeTotal !== undefined && (
              <span className="album-pool__total bk-num" role="status">
                {(anyFilter || effectiveGroupDuplicates) &&
                unfilteredTotal !== null
                  ? t("cards.resultsFiltered", {
                      n: activeTotal.toLocaleString("en-US"),
                      total: unfilteredTotal.toLocaleString("en-US"),
                    })
                  : t("cards.results", {
                      n: activeTotal.toLocaleString("en-US"),
                    })}
              </span>
            )}
            <span className="album-pool__hint">
              方向键切卡 · Esc 关闭 · 右键快捷操作
            </span>
          </div>
        </section>

        {/* 右侧占位槽：负责宽度平滑伸缩；内层 aside 负责飞入飞出 */}
        <div className="album-inspector-slot" aria-hidden={!hasInspector}>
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
                        onContextMenu={(e) => {
                          if (operation || listingMode) return
                          e.preventDefault()
                          const menuW = 196
                          const menuH = 270
                          const x = Math.min(
                            e.clientX,
                            window.innerWidth - menuW - 12
                          )
                          const y = Math.min(
                            e.clientY,
                            window.innerHeight - menuH - 12
                          )
                          setContextMenu({ card: row, x, y })
                        }}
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
            <div className="album-inspector__inner">
              <div className="album-inspector__head">
                <div className="album-inspector__name-wrap">
                  <h2 className="album-inspector__name">{inspectorCard.name}</h2>
                  <span className="album-inspector__sub">
                    {rarityName(inspectorCard.rarity, locale)} ·{" "}
                    {jobName(inspectorCard.job, t)}
                    {(inspectorCard.stackCount ?? 1) > 1
                      ? ` · 同款 ×${inspectorCard.stackCount}`
                      : ""}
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
                    <GameCardFace card={toFace(inspectorCard)} />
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
                      {battlePower(toFace(inspectorCard)).toLocaleString("en-US")}
                    </b>
                  </div>
                  <div className="album-inspector__stat">
                    <span>{t("cards.sort.pp")}</span>
                    <b>
                      {inspectorCard.pp != null
                        ? Math.round(Number(inspectorCard.pp)).toLocaleString(
                            "en-US"
                          )
                        : "—"}
                    </b>
                  </div>
                </div>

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
                  {(() => {
                    const reason =
                      dismantleLock || destroyProtectReason(inspectorCard)
                    return (
                      <button
                        type="button"
                        className={`arc-btn arc-btn--sm ${confirmSingleDismantle ? "arc-btn--danger" : ""}`}
                        disabled={busy || Boolean(reason)}
                        title={reason || "单卡分解"}
                        onContextMenu={(e) => {
                          if (operation || listingMode) return
                          e.preventDefault()
                          const menuW = 196
                          const menuH = 270
                          const x = Math.min(
                            e.clientX,
                            window.innerWidth - menuW - 12
                          )
                          const y = Math.min(
                            e.clientY,
                            window.innerHeight - menuH - 12
                          )
                          setContextMenu({ card: row, x, y })
                        }}
                        onClick={() => {
                          if (!confirmSingleDismantle) {
                            setConfirmSingleDismantle(true)
                          } else {
                            void handleSingleDismantle(inspectorCard)
                          }
                        }}
                      >
                        <LuTrash2 aria-hidden />
                        {confirmSingleDismantle ? "确认分解？" : "分解"}
                      </button>
                    )
                  })()}
                </div>
                <div className="album-inspector__btns">
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => setDetailModal(inspectorCard)}
                  >
                    <LuSparkles aria-hidden />
                    完整详情 / 养成
                  </button>
                  {listingMode && !focusedHero && (
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      onClick={() => setDetailModal(inspectorCard)}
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
                    onClick={() => void handleQuickLevelUp(inspectorCard, 1)}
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
                      onClick={() => void handleQuickLevelUp(inspectorCard, 5)}
                    >
                      连升 +5
                    </button>
                  )}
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
            onClick={() => {
              const target = contextMenu.card
              setContextMenu(null)
              setDetailModal(target)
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
