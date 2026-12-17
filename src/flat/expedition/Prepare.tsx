import { memo, startTransition, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { FiChevronLeft, FiChevronRight, FiLock } from "react-icons/fi"
import { LuArrowDownWideNarrow, LuArrowUpNarrowWide, LuChevronDown, LuSlidersHorizontal, LuX } from "react-icons/lu"

import { JOB_ORDER } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import type { CardFaceData } from "@/card/types"
import { NO_FILTER, isFiltered, matchCardFilter, type CardFilter } from "@/desk/panels/cards/cardFilter"
import { sortPool, type PoolRow as Row, type PoolSortKey as SortKey } from "@/desk/expedition/poolRows"
import { fetchDeck } from "@/desk/session/api"
import { CardSearch } from "@/flat/cards/CardPages"
import { CardFilterWell, FilterTagRow, useCardFilterTags } from "@/flat/cards/OwnedCardLibrary"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { useLocale } from "@/i18n/locale"
import { localizeLockReason, mapName, mapSummary } from "@/i18n/maps"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityBadge, rarityName } from "@/i18n/rarity"
import {
  BASE_AP_MAX,
  BASE_SLOTS,
  FREE_MAX_RARITY,
  GATED_RARITIES,
  MAX_SLOTS,
  UPGRADED_AP_MAX,
  allocationCost,
  cardAllowed,
  totalPoints,
  type ExpeditionAllocation,
} from "@choke/shared/expedition-points"
import { autoLineup, type AutoCard } from "@choke/shared/auto-lineup"
import { ELEMENTS, type Element, type Job, type Rarity } from "@choke/shared/types"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { benchHpBonusOf } from "@choke/shared/battle/team-stats"

import { startExpedition, type MapListing } from "@/expedition/api"
import type { createCardPool } from "./cards"
import { getChapterVisual } from "./chapterThemes"
import { DifficultyTip } from "./Stars"
import {
  ELEMENT_COLOR,
  JOB_COLOR,
  computeLineupHp,
  formatRatio,
  teamBattleStatsOf,
} from "@/expedition/metrics"
import { endsWithinHour, errorText, remainingText } from "./util"
import { usePrepareDrag, type DragSource } from "./prepareDrag"
import {
  FilterGroup,
  FilterSheet,
  MobileLineup,
  PickerSheet,
  sameSlot,
  useNarrowPrep,
  type SlotRef,
} from "./PrepareMobile"
import "./prepare.css"

const KIND_KEY: Record<MapListing["kind"], MessageKey> = {
  main: "prep.kind.main",
  daily: "prep.kind.daily",
  weekly: "prep.kind.weekly",
  season: "prep.kind.season",
}

const PAGE_ROW_OPTIONS = [3, 4, 5, 6, 7] as const
const DEFAULT_PAGE_ROWS = 3

/** 电脑版卡册每排几张，和 prepare.css 的卡册列数保持一致（手机不在页面里放卡册） */
function currentPoolCols(): number {
  if (typeof window === "undefined") return 8
  return window.matchMedia("(min-width: 1200px)").matches ? 8 : 6
}

/** 手机选卡面板一次多渲染这么多张，滚到底附近再加 */
const PICK_BATCH = 30
/** 手机上长按这么久才能拖起已上场的卡，之前手指一动就是滑页面 */
const TOUCH_HOLD_MS = 300

/** 选稀有度权限时能点的几档：免费档，再加上要花点数的三档 */
const RARITY_STEPS: Rarity[] = [FREE_MAX_RARITY, ...GATED_RARITIES]

interface SliderOption<T extends string | number> {
  value: T
  label: string
  title?: string
  disabled?: boolean
  overBudget?: boolean
}

/** 斜角滑块行：左侧主题色加粗标签，右侧斜角轨道 + 滑动高亮块（支持点击、拖拽滑动与左右方向键） */
function SlantedSlider<T extends string | number>({
  labelId,
  label,
  options,
  value,
  onChange,
}: {
  labelId: string
  label: string
  options: readonly SliderOption<T>[]
  value: T
  onChange: (next: T) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value))

  const pickAtClientX = (clientX: number) => {
    const track = trackRef.current
    if (!track || options.length === 0) return
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width))
    const idx = Math.floor(ratio * options.length)
    const target = options[idx]
    if (target && !target.disabled && target.value !== value) {
      onChange(target.value)
    }
  }

  return (
    <div className="xp-slider-row" role="radiogroup" aria-labelledby={labelId}>
      <span id={labelId} className="xp-slider-row__label">
        {label}
      </span>
      <div
        ref={trackRef}
        className="xp-slider"
        style={{ "--count": options.length, "--active-idx": activeIdx } as CSSProperties}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return
          draggingRef.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          pickAtClientX(e.clientX)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          pickAtClientX(e.clientX)
        }}
        onPointerUp={() => {
          draggingRef.current = false
        }}
        onPointerCancel={() => {
          draggingRef.current = false
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          const step = e.key === "ArrowRight" ? 1 : -1
          let nextIdx = activeIdx + step
          while (nextIdx >= 0 && nextIdx < options.length && options[nextIdx]?.disabled) {
            nextIdx += step
          }
          const next = options[nextIdx]
          if (next && !next.disabled) {
            e.preventDefault()
            onChange(next.value)
          }
        }}
      >
        <div className="xp-slider__thumb" aria-hidden="true" />
        {options.map((opt, idx) => {
          const active = idx === activeIdx
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={opt.title ?? `${label} ${opt.label}`}
              title={opt.title}
              disabled={opt.disabled}
              data-active={active || undefined}
              data-over={opt.overBudget || undefined}
              className="xp-slider__opt"
              onClick={() => {
                if (!opt.disabled) onChange(opt.value)
              }}
            >
              <span>{opt.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const ELEMENT_KEY: Record<Element, MessageKey> = {
  metal: "element.metal",
  wood: "element.wood",
  earth: "element.earth",
  ice: "element.ice",
  fire: "element.fire",
  thunder: "element.thunder",
  light: "element.light",
  dark: "element.dark",
  physical: "element.physical",
}

const JOB_KEY: Record<Job, MessageKey> = {
  tank: "job.tank",
  warrior: "job.warrior",
  mage: "job.mage",
  support: "job.support",
}

const SORT_KEYS: readonly (readonly [SortKey, MessageKey])[] = [
  ["power", "prep.sort.power"],
  ["hp", "prep.sort.hp"],
  ["skill", "prep.sort.skill"],
  ["level", "prep.sort.level"],
  ["rarity", "prep.sort.rarity"],
  ["pp", "prep.sort.pp"],
]

/** 「最低等级」芯片的几档；0 = 不限 */
const MIN_LEVEL_VALUES = [0, 10, 20, 30, 40] as const

export interface PickTileProps {
  id: number
  face: CardFaceData
  power: number
  hpContribution?: number
  elements?: readonly Element[]
  /** 敌方公开弱点集合：命中时属性胶囊高亮并打勾 */
  weaknesses?: ReadonlySet<string>
  inDeck?: boolean
  /** 在已选里排第几（从 1 开始）；0 = 没选 */
  order: number
  /** 自定义徽标文案（如 主1 / 替1），不传则显示数字 order */
  orderLabel?: string
  /** 是否在替补位（切换徽标底色） */
  isBench?: boolean
  /** 稀有度权限不够 */
  locked?: boolean
  /** 不可用原因（已上架 / 出征中）；服务端开战时会拒，编队页优先展示 */
  unavailableReason?: "listed" | "busy"
  /** 已经选满，没选的卡不能再点 */
  full?: boolean
  /** 紧凑模式：不显示卡面底部的属性与战力说明文字 */
  compact?: boolean
  /** 手机选卡面板：这张就是当前格子里的卡 */
  current?: boolean
  onDragPointerDown?: (e: React.PointerEvent<HTMLButtonElement>, source: DragSource) => void
  onToggle: (id: number) => void
}

/** 选卡格：卡面缩略图，选中描粉边并标序号/配队中；出征准备用紧凑大卡，战前选阵附带底部属性说明 */
export const PickTile = memo(function PickTile({
  id,
  face,
  power,
  hpContribution,
  elements,
  weaknesses,
  inDeck = false,
  order,
  orderLabel,
  isBench = false,
  locked = false,
  unavailableReason,
  full = false,
  compact = false,
  current = false,
  onDragPointerDown,
  onToggle,
}: PickTileProps) {
  const t = useT()
  const elName = (el: Element) => t(ELEMENT_KEY[el])
  const on = order > 0
  const inLineup = compact && on
  const reasonText = unavailableReason
    ? t(unavailableReason === "listed" ? "prep.badge.listed" : "prep.badge.busy")
    : undefined
  const disabledReason = reasonText ?? (locked ? t("prep.tip.rarityLocked") : undefined)
  const unavailable = Boolean(unavailableReason)
  const statSummary = `${face.name} · Lv.${face.level}${hpContribution !== undefined ? ` · HP ${hpContribution.toLocaleString("en-US")}` : ""} · BP ${power.toLocaleString("en-US")}${elements && elements.length > 0 ? ` · ${elements.map(elName).join("/")}` : ""}`
  const title =
    unavailableReason === "listed"
      ? t("prep.tip.listed")
      : unavailableReason === "busy"
        ? t("prep.tip.busy")
        : compact
          ? inLineup
            ? t("prep.tip.removeFromLineup", { summary: statSummary })
            : t("prep.tip.dragIn", { summary: statSummary })
          : undefined
  const ariaParts = [
    face.name,
    hpContribution !== undefined ? t("prep.aria.hp", { hp: hpContribution }) : "",
    t("prep.aria.bp", { power }),
    disabledReason ?? (inLineup ? t("prep.inLineup") : ""),
  ].filter(Boolean)
  return (
    <button
      type="button"
      className="xp-pick__tile"
      data-card-id={id}
      data-compact={compact || undefined}
      data-in-lineup={inLineup || undefined}
      data-current={current || undefined}
      aria-pressed={on}
      aria-label={ariaParts.join(t("prep.sep"))}
      disabled={(locked || unavailable || full) && !on}
      data-locked={locked || unavailable || undefined}
      data-full={(full && !on && !locked && !unavailable) || undefined}
      title={title}
      onPointerDown={!locked && !unavailable && !inLineup
        ? (e) => onDragPointerDown?.(e, { source: "pool", cardId: id })
        : undefined}
      onClick={() => onToggle(id)}
    >
      <GameCardFace card={face} />
      {on && (
        <span className={`xp-pick__order bk-num${isBench ? " is-bench" : ""}`}>
          {orderLabel ?? order}
        </span>
      )}
      {inDeck && !on && <span className="xp-pick__deck-tag">{t("prep.deckTag")}</span>}
      {disabledReason ? (
        <span className="xp-pick__lock">{disabledReason}</span>
      ) : (
        inLineup && <span className={`xp-pick__lock is-in-lineup${isBench ? " is-bench" : ""}`}>{t("prep.inLineup")}</span>
      )}
      {!compact && (
        <>
          <div className="xp-pick__meta bk-num">
            {hpContribution !== undefined && (
              <span className="xp-pick__hp">HP {hpContribution.toLocaleString("en-US")}</span>
            )}
            <span className="xp-pick__power">BP {power.toLocaleString("en-US")}</span>
          </div>
          {elements && elements.length > 0 && (
            <div className="xp-pick__els" aria-label={t("prep.aria.elements", { list: elements.map(elName).join("/") })}>
              {elements.slice(0, 3).map((el) => {
                const matched = weaknesses?.has(el) ?? false
                return (
                  <span
                    key={el}
                    className="xp-pick__el"
                    data-matched={matched || undefined}
                    title={`${t("prep.aria.elements", { list: elName(el) })}${matched ? t("prep.hitWeak") : ""}`}
                    style={{ "--c": ELEMENT_COLOR[el] ?? "var(--bk-dim)" } as CSSProperties}
                  >
                    <i aria-hidden />
                    {elName(el)}
                    {matched && <em aria-hidden>✓</em>}
                  </span>
                )
              })}
            </div>
          )}
        </>
      )}
    </button>
  )
})

const allowedBy = (a: Pick<ExpeditionAllocation, "maxRarity">, r: Row) => cardAllowed(a, { rarity: r.row.rarity, isHero: r.isHero })
/** 正在市场挂单或出征中的卡：服务端开战时会拒，编队页直接标出来 */
const unavailable = (r: Row) => r.row.listed === true || r.row.locked === true

/**
 * 新手引导里第一次出征（引导停在序章这一步）的推荐点数：先把 AP 上限点满，剩下的够就开 L 稀有度权限。
 * 只是前端默认值，点数规则和服务端校验都不变，玩家想改照样能改。
 */
function recommendedAllocation(base: ExpeditionAllocation, points: number): ExpeditionAllocation {
  let next = base
  const ap = { ...next, apUpgrade: true }
  if (allocationCost(ap) <= points) next = ap
  const rarity = { ...next, maxRarity: GATED_RARITIES[0] }
  if (allocationCost(rarity) <= points) next = rarity
  return next
}

/** 出征准备页：自由选卡、自定义拖拽上阵/下场、多维筛选排序、分配点数、实时主力基准 HP 预估与确认开始 */
export function Prepare({
  cardPool,
  userId,
  map,
  onBack,
  onStarted,
}: {
  cardPool: ReturnType<typeof createCardPool>
  userId: string
  map: MapListing
  onBack: () => void
  onStarted: (view: ExpeditionView) => void
}) {
  const { progress, notify } = useFlat()
  const t = useT()
  const [cards, setCards] = useState(cardPool.current)
  const [retry, setRetry] = useState(0)
  const rows = cards?.rows ?? null
  const [deckIds, setDeckIds] = useState<number[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [alloc, setAlloc] = useState<ExpeditionAllocation>(() => {
    const base: ExpeditionAllocation = {
      slots: Math.min(map.maxSlots ?? BASE_SLOTS, map.deckSize),
      apUpgrade: false,
      maxRarity: FREE_MAX_RARITY,
    }
    const firstRun = !progress.tutorialDone && progress.tutorialStep === "prologue"
    return firstRun ? recommendedAllocation(base, totalPoints(progress.level)) : base
  })
  const [starterSlots, setStarterSlots] = useState<(number | null)[]>(() => Array.from({ length: MAX_SLOTS }, () => null))
  const [benchIds, setBenchIds] = useState<number[]>([])
  const [query, setQuery] = useState("")
  /** 品质 / 职业 / 属性 / 更多：和卡册同一套条件与口径 */
  const [filter, setFilter] = useState<CardFilter>(NO_FILTER)
  /** 远征专属条件：最低等级、只看有侧面支援的卡 */
  const [minLevel, setMinLevel] = useState(0)
  const [sideOnly, setSideOnly] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const filterCabinId = useId()
  const filterCabinRef = useRef<HTMLDivElement>(null)
  const filterToggleRef = useRef<HTMLButtonElement>(null)
  const [onlyDeck, setOnlyDeck] = useState(false)
  const [onlyAllowed, setOnlyAllowed] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>("power")
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc")
  const [pageRows, setPageRows] = useState<number>(DEFAULT_PAGE_ROWS)
  const [poolCols, setPoolCols] = useState<number>(currentPoolCols)
  const [page, setPage] = useState(1)
  const pageSize = pageRows * poolCols

  useEffect(() => {
    const onResize = () => setPoolCols(currentPoolCols())
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])
  /** 手机：选卡面板正在选的格子（null = 面板收着）、筛选面板开没开、选卡面板渲染到第几张 */
  const narrow = useNarrowPrep()
  const [pickTarget, setPickTarget] = useState<SlotRef | null>(null)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [pickLimit, setPickLimit] = useState(PICK_BATCH)
  const [confirming, setConfirming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const leaveTimerRef = useRef<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const visual = useMemo(() => getChapterVisual(map, 0), [map])

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current)
    }
  }, [])

  const handleBack = () => {
    if (leaving) return
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      onBack()
      return
    }
    setLeaving(true)
    leaveTimerRef.current = window.setTimeout(() => {
      onBack()
    }, 620)
  }

  useEffect(() => {
    const ctl = new AbortController()
    Promise.all([
      // 准备页只取消自己的订阅，预取由大厅持有。
      cardPool.load(),
      fetchDeck(userId, ctl.signal).catch(() => null),
    ])
      .then(([cards, deck]) => {
        if (ctl.signal.aborted) return
        setCards(cards)
        const ids = (deck?.slots ?? [])
          .map((slot) => slot.card?.userCardId)
          .filter((id): id is number => typeof id === "number")
        setDeckIds(ids)
      })
      .catch((reason: unknown) => {
        if (!ctl.signal.aborted) setLoadError(errorText(reason))
      })
    return () => ctl.abort()
  }, [cardPool, userId, retry])

  const deckSet = useMemo(() => new Set(deckIds), [deckIds])
  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.row.userCardId, r])), [rows])
  const benchCount = Math.max(0, map.deckSize - alloc.slots)
  const activeStarters = useMemo(() => starterSlots.slice(0, alloc.slots), [starterSlots, alloc.slots])
  const visibleBench = useMemo(() => benchIds.slice(0, benchCount), [benchIds, benchCount])
  const picked = useMemo(
    () => [...activeStarters.filter((x): x is number => x !== null), ...visibleBench],
    [activeStarters, visibleBench],
  )

  const applyOrderedIds = useCallback(
    (list: readonly number[], nextSlots = alloc.slots, nextDeckSize = map.deckSize) => {
      const unique: number[] = []
      for (const id of list) {
        if (!unique.includes(id)) unique.push(id)
        if (unique.length >= nextDeckSize) break
      }
      setStarterSlots(Array.from({ length: MAX_SLOTS }, (_, i) => (i < nextSlots ? (unique[i] ?? null) : null)))
      setBenchIds(unique.slice(nextSlots, nextDeckSize))
    },
    [alloc.slots, map.deckSize],
  )

  /** 改点数分配；稀有度权限降低后，已选的卡里没权限的要拿掉；上场槽变化时平滑重排 */
  const changeAlloc = (patch: Partial<ExpeditionAllocation>) => {
    const next = { ...alloc, ...patch }
    setAlloc(next)
    if (!rows) return
    const nextBenchCap = Math.max(0, map.deckSize - next.slots)
    const isOk = (id: number | null): id is number => {
      if (id === null) return false
      const r = byId.get(id)
      return r !== undefined && allowedBy(next, r)
    }
    const nextStarters = Array.from({ length: MAX_SLOTS }, (_, i) =>
      i < next.slots && isOk(starterSlots[i]) ? starterSlots[i] : null,
    )
    const overflowStarters = starterSlots.slice(next.slots, MAX_SLOTS).filter(isOk)
    const nextBench = [...overflowStarters, ...benchIds.filter(isOk)].slice(0, nextBenchCap)
    setStarterSlots(nextStarters)
    setBenchIds(nextBench)
  }

  const points = totalPoints(progress.level)
  const cost = allocationCost(alloc)
  const overBudget = cost > points

  const patchFilter = (next: Partial<CardFilter>) => {
    setFilter((cur) => ({ ...cur, ...next }))
    setPage(1)
  }

  /** 浮层筛选舱：点舱外、按 Esc 收起。国家 / 技能下拉虽然走 popover 顶层渲染，
      DOM 仍挂在舱内，contains 判得出来；它们自己吃掉的 Esc 会 preventDefault，这里跳过 */
  useEffect(() => {
    if (!filterOpen) return
    function dismissOutside(event: PointerEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (filterCabinRef.current?.contains(target) || filterToggleRef.current?.contains(target)) return
      setFilterOpen(false)
    }
    function dismissEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return
      setFilterOpen(false)
      filterToggleRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener("pointerdown", dismissOutside)
    // 挂在 window 上：document 上的下拉 Esc 处理先跑完，defaultPrevented 才可信
    window.addEventListener("keydown", dismissEscape)
    return () => {
      document.removeEventListener("pointerdown", dismissOutside)
      window.removeEventListener("keydown", dismissEscape)
    }
  }, [filterOpen])

  /** 筛选舱里的条件（收起时以标签形式露出来，点 × 去掉那一项） */
  const filterTags = useCardFilterTags(filter, patchFilter)
  if (minLevel > 0)
    filterTags.push({
      key: "min-level",
      label: t("prep.minLevel", { n: minLevel }),
      clear: () => {
        setMinLevel(0)
        setPage(1)
      },
    })
  if (sideOnly)
    filterTags.push({
      key: "side",
      label: t("prep.filter.side"),
      clear: () => {
        setSideOnly(false)
        setPage(1)
      },
    })

  /** 手机筛选面板的「清除条件」：搜索词留着，其余复位 */
  const clearConditions = () => {
    setFilter(NO_FILTER)
    setMinLevel(0)
    setSideOnly(false)
    setOnlyDeck(false)
    setOnlyAllowed(false)
    setPage(1)
  }
  /** 筛选按钮上的数：生效条件标签 + 两个远征快捷条件 */
  const conditionCount = filterTags.length + (onlyAllowed ? 1 : 0) + (onlyDeck ? 1 : 0)

  const resetFilters = () => {
    setQuery("")
    setFilter(NO_FILTER)
    setMinLevel(0)
    setSideOnly(false)
    setOnlyDeck(false)
    setOnlyAllowed(false)
    setPage(1)
  }

  // 搜索、过滤和翻页只读排序结果，拖放不重新处理整本卡册。
  // 只有稀有度上限影响卡池资格，改变 AP 和槽位不必重排。
  const limit = useMemo(() => ({ maxRarity: alloc.maxRarity }), [alloc.maxRarity])
  const sorted = useMemo(
    () => sortPool(rows ?? [], sortKey, sortDir === "desc", (r) => !allowedBy(limit, r) || unavailable(r)),
    [rows, sortKey, sortDir, limit],
  )
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    // 「#123」按卡面编号找；名字里也可能带 #（重名账号改名成「名字#编号」），两边都认
    const serial = /^#\d+$/.test(q) ? Number(q.slice(1)) : null
    // 无筛选时直接使用排序结果，主卡组读完也不用重新遍历。
    if (!onlyDeck && !onlyAllowed && !minLevel && !sideOnly && !isFiltered(filter, q)) {
      return sorted
    }
    return sorted.filter(
      (r) =>
        (!q || r.row.name.toLowerCase().includes(q) || (serial !== null && r.face.serial === serial)) &&
        matchCardFilter(filter, r.row, r.skillIds) &&
        (minLevel <= 0 || r.row.level >= minLevel) &&
        (!sideOnly || r.traits.sideSupport) &&
        (!onlyDeck || deckSet.has(r.row.userCardId)) &&
        (!onlyAllowed || (allowedBy(limit, r) && !unavailable(r))),
    )
  }, [sorted, query, filter, minLevel, sideOnly, onlyDeck, deckSet, onlyAllowed, limit])

  const slotInfoById = useMemo(() => {
    const info = new Map<number, { order: number; n: number; isBench: boolean }>()
    activeStarters.forEach((id, i) => {
      if (id !== null) info.set(id, { order: i + 1, n: i + 1, isBench: false })
    })
    visibleBench.forEach((id, i) => {
      info.set(id, { order: alloc.slots + i + 1, n: i + 1, isBench: true })
    })
    return info
  }, [activeStarters, alloc.slots, visibleBench])

  // 实时计算预计主力基准 HP（按当前首发槽计算）与已选总战力
  const previewMetrics = useMemo(() => {
    const starterRows = activeStarters
      .map((id) => (id !== null ? byId.get(id) : undefined))
      .filter((r): r is Row => r !== undefined)
    const allPickedRows = picked.map((id) => byId.get(id)).filter((r): r is Row => r !== undefined)
    const totalPower = allPickedRows.reduce((sum, r) => sum + r.power, 0)
    const mainFaces = starterRows.map((r) => r.face)
    const { max: baseHp } = computeLineupHp(mainFaces, 1)
    return {
      totalPower,
      baseHp,
      mainCount: mainFaces.length,
    }
  }, [activeStarters, byId, picked])

  const checkCardJoinable = useCallback(
    (id: number): boolean => {
      const row = byId.get(id)
      if (!row) return false
      if (row.row.listed === true || row.row.locked === true) {
        notify(row.row.listed ? t("prep.tip.listed") : t("prep.tip.busy"), "info")
        return false
      }
      if (!allowedBy(alloc, row)) {
        notify(t("prep.notify.rarity"), "info")
        return false
      }
      return true
    },
    [alloc, byId, notify, t],
  )

  const commitDropToStarter = useCallback(
    (targetSlot: number, payload: DragSource) => {
      if (targetSlot < 0 || targetSlot >= alloc.slots) return
      if (payload.source === "starter") {
        if (payload.slotIdx === targetSlot) return
        setStarterSlots((cur) => {
          const next = [...cur]
          const tmp = next[targetSlot] ?? null
          next[targetSlot] = next[payload.slotIdx] ?? null
          next[payload.slotIdx] = tmp
          return next
        })
        return
      }

      if (payload.source === "bench") {
        const displaced = starterSlots[targetSlot] ?? null
        setStarterSlots((cur) => cur.map((v, i) => (i === targetSlot ? payload.cardId : v)))
        setBenchIds((cur) => {
          const next = cur.filter((x) => x !== payload.cardId)
          if (displaced !== null && !next.includes(displaced)) {
            next.splice(Math.min(payload.benchIdx, next.length), 0, displaced)
          }
          return next.slice(0, benchCount)
        })
        return
      }

      if (!checkCardJoinable(payload.cardId)) return
      setStarterSlots((cur) => {
        const next = cur.map((v) => (v === payload.cardId ? null : v))
        next[targetSlot] = payload.cardId
        return next
      })
      setBenchIds((cur) => cur.filter((x) => x !== payload.cardId))
    },
    [alloc.slots, benchCount, checkCardJoinable, starterSlots],
  )

  const commitDropToBench = useCallback(
    (payload: DragSource) => {
      if (benchCount <= 0) {
        notify(t("prep.notify.noBench"), "info")
        return
      }
      if (payload.source === "bench") return

      if (payload.source === "starter") {
        if (visibleBench.length >= benchCount) {
          const swapped = visibleBench[benchCount - 1] ?? null
          setStarterSlots((cur) => cur.map((v, i) => (i === payload.slotIdx ? swapped : v)))
          setBenchIds((cur) => [...cur.slice(0, benchCount - 1), payload.cardId])
        } else {
          setStarterSlots((cur) => cur.map((v, i) => (i === payload.slotIdx ? null : v)))
          setBenchIds((cur) => (cur.includes(payload.cardId) ? cur : [...cur.slice(0, benchCount), payload.cardId]))
        }
        return
      }

      if (!checkCardJoinable(payload.cardId)) return
      setStarterSlots((cur) => cur.map((v) => (v === payload.cardId ? null : v)))
      setBenchIds((cur) => {
        const cleaned = cur.filter((x) => x !== payload.cardId).slice(0, benchCount)
        if (cleaned.length < benchCount) return [...cleaned, payload.cardId]
        return [...cleaned.slice(0, benchCount - 1), payload.cardId]
      })
    },
    [benchCount, checkCardJoinable, notify, t, visibleBench],
  )

  const commitDropToPool = useCallback((payload: DragSource) => {
    if (payload.source === "starter") {
      setStarterSlots((cur) => cur.map((v, i) => (i === payload.slotIdx ? null : v)))
    } else if (payload.source === "bench") {
      setBenchIds((cur) => cur.filter((x) => x !== payload.cardId))
    }
  }, [])

  /** 手机：某个格子里现在是哪张卡（替补是紧凑排列，空位都在后面） */
  const slotOfCard = (id: number): SlotRef | null => {
    const s = activeStarters.indexOf(id)
    if (s >= 0) return { bench: false, i: s }
    const b = visibleBench.indexOf(id)
    return b >= 0 ? { bench: true, i: b } : null
  }
  const cardAt = (ref: SlotRef) => (ref.bench ? visibleBench[ref.i] : activeStarters[ref.i]) ?? null

  /**
   * 手机：把一张卡放进某个格子。卡已经在别的格子上就和这格的卡互换（这格空着就直接移过来）；
   * 从卡册来的卡顶掉这格原来的卡。返回放完后的首发和替补，没放成返回 null
   */
  const placeCard = (target: SlotRef, id: number) => {
    const from = slotOfCard(id)
    if (sameSlot(from, target)) return null
    if (!from && !checkCardJoinable(id)) return null
    const starters = starterSlots.slice()
    const bench: (number | null)[] = Array.from({ length: benchCount }, (_, i) => visibleBench[i] ?? null)
    const list = (ref: SlotRef) => (ref.bench ? bench : starters)
    const displaced = list(target)[target.i] ?? null
    list(target)[target.i] = id
    if (from) list(from)[from.i] = displaced
    const nextBench = bench.filter((v): v is number => v !== null)
    setStarterSlots(starters)
    setBenchIds(nextBench)
    return { starters, bench: nextBench }
  }

  /** 手机：从 from 往后找下一个空位（首发从前往后，然后替补），找一圈都满了返回 null */
  const nextEmptySlot = (starters: readonly (number | null)[], bench: readonly number[], from: SlotRef) => {
    const order: SlotRef[] = [
      ...Array.from({ length: alloc.slots }, (_, i) => ({ bench: false, i })),
      ...Array.from({ length: benchCount }, (_, i) => ({ bench: true, i })),
    ]
    const start = Math.max(0, order.findIndex((ref) => sameSlot(ref, from)))
    for (let k = 1; k <= order.length; k++) {
      const ref = order[(start + k) % order.length]
      if ((ref.bench ? bench[ref.i] : starters[ref.i]) == null) return ref
    }
    return null
  }

  /** 手机：点格子打开选卡面板。替补是紧凑排列，点后面的空格等于选第一个空替补位 */
  const openPicker = (ref: SlotRef) => {
    setPickLimit(PICK_BATCH)
    setPickTarget(ref.bench ? { bench: true, i: Math.min(ref.i, visibleBench.length) } : ref)
  }
  const closePicker = () => {
    setFilterSheetOpen(false)
    setPickTarget(null)
  }

  /** 手机：让某一格的卡下场，面板目标改成空出来的那一格（替补往前补位，空位落在最后） */
  const removeAt = (ref: SlotRef) => {
    if (ref.bench) {
      setBenchIds((cur) => cur.filter((_, i) => i !== ref.i))
      setPickTarget({ bench: true, i: Math.max(0, visibleBench.length - 1) })
    } else {
      setStarterSlots((cur) => cur.map((v, i) => (i === ref.i ? null : v)))
      setPickTarget(ref)
    }
  }

  /**
   * 手机选卡面板里点了一张卡：
   * 已经上场（不管在哪一格）就是取消，让它下场；没上场就放进当前格子，然后跳到下一个空位，都满了就收起面板
   */
  const pickIntoTarget = (id: number) => {
    if (!pickTarget) return
    const from = slotOfCard(id)
    if (from) {
      removeAt(from)
      return
    }
    const placed = placeCard(pickTarget, id)
    if (!placed) return
    const next = nextEmptySlot(placed.starters, placed.bench, pickTarget)
    if (next) setPickTarget(next)
    else closePicker()
  }

  /** 手机选卡面板的「移出」：这格的卡下场，面板留着接着给这格选 */
  const removeTarget = () => {
    if (pickTarget && cardAt(pickTarget) !== null) removeAt(pickTarget)
  }

  const { workspaceRef, ghostRef, beginPendingDrag, animateToggle } = usePrepareDrag(
    {
      // 手机上两边都是一格一格换：有卡互换，空着就移过去
      toStarter: narrow ? (slot, card) => void placeCard({ bench: false, i: slot }, card.cardId) : commitDropToStarter,
      toBench: commitDropToBench,
      toPool: commitDropToPool,
      toBenchSlot: (slot, card) => void placeCard({ bench: true, i: slot }, card.cardId),
    },
    picked,
    { touchHoldMs: narrow ? TOUCH_HOLD_MS : 0 },
  )

  const toggle = (id: number) => {
    const starterIdx = activeStarters.indexOf(id)
    if (starterIdx >= 0) {
      animateToggle(id, "pool")
      setStarterSlots((cur) => cur.map((v, i) => (i === starterIdx ? null : v)))
      return
    }
    if (visibleBench.includes(id)) {
      animateToggle(id, "pool")
      setBenchIds((cur) => cur.filter((x) => x !== id))
      return
    }
    if (!checkCardJoinable(id)) return

    const emptySlot = activeStarters.findIndex((v) => v === null)
    if (emptySlot >= 0) {
      animateToggle(id, emptySlot)
      setStarterSlots((cur) => cur.map((v, i) => (i === emptySlot ? id : v)))
      return
    }
    if (visibleBench.length < benchCount) {
      animateToggle(id, "bench")
      setBenchIds((cur) => [...cur.slice(0, benchCount), id])
      return
    }
    notify(t("prep.notify.full", { n: map.deckSize }), "info")
  }

  // 卡册只接收稳定的事件入口，配队变化时读取最新回调，不让整页卡格跟着重绘。
  const handlers = { changeAlloc, toggle, pickIntoTarget }
  const handlersRef = useRef(handlers)
  useLayoutEffect(() => {
    handlersRef.current = handlers
  })
  const updateAllocation = useCallback(
    (patch: Partial<ExpeditionAllocation>) => handlersRef.current.changeAlloc(patch),
    [],
  )
  const togglePoolCard = useCallback((id: number) => handlersRef.current.toggle(id), [])
  const pickPoolCard = useCallback((id: number) => handlersRef.current.pickIntoTarget(id), [])

  const autoPick = () => {
    const best = (rows ?? [])
      .filter((r) => allowedBy(alloc, r) && !unavailable(r))
      .sort((a, b) => b.power - a.power || a.row.userCardId - b.row.userCardId)
      .slice(0, map.deckSize)
    applyOrderedIds(best.map((r) => r.row.userCardId))
  }

  /** 一键配队：按当前列表（已过滤）直接搭配出战阵容，不强绑主卡组 */
  const oneClick = () => {
    if (!rows || busy) return
    const pool: AutoCard[] = shown
      .filter((r) => allowedBy(alloc, r) && !unavailable(r))
      .map((r) => ({
        key: r.row.userCardId,
        job: r.row.job,
        rarity: r.row.rarity,
        power: r.power,
        skillIds: r.skillIds,
      }))
    const want = map.deckSize
    const chosen = autoLineup(pool, want).map((pick) => pick.key)
    if (chosen.length === 0) {
      notify(t("prep.notify.noCards"), "info")
      return
    }
    applyOrderedIds(chosen)
    if (chosen.length < want) {
      notify(t("prep.notify.partial", { found: chosen.length, want }), "info")
    } else {
      notify(t("prep.notify.filled", { n: chosen.length }), "success")
    }
  }

  const applyCurrentDeck = () => {
    if (!rows || deckIds.length === 0) return
    const valid: number[] = []
    let skippedByRarity = 0
    let skippedByBusy = 0
    for (const id of deckIds) {
      if (valid.length >= map.deckSize) break
      const row = byId.get(id)
      if (!row) continue
      if (unavailable(row)) {
        skippedByBusy += 1
        continue
      }
      if (!allowedBy(alloc, row)) {
        skippedByRarity += 1
        continue
      }
      if (!valid.includes(id)) valid.push(id)
    }
    applyOrderedIds(valid)
    const sep = t("prep.clauseSep")
    if (valid.length === 0) {
      const reasons: string[] = []
      if (skippedByRarity > 0) reasons.push(t("prep.reason.rarity", { n: skippedByRarity }))
      if (skippedByBusy > 0) reasons.push(t("prep.reason.busy", { n: skippedByBusy }))
      notify(
        reasons.length > 0
          ? t("prep.notify.deckBlocked", { reasons: reasons.join(t("prep.listSep")) })
          : t("prep.notify.deckNone"),
        "info",
      )
    } else if (skippedByRarity > 0 || skippedByBusy > 0 || valid.length < map.deckSize) {
      const reasons: string[] = []
      if (skippedByRarity > 0) reasons.push(t("prep.reason.skipRarity", { n: skippedByRarity }))
      if (skippedByBusy > 0) reasons.push(t("prep.reason.busy", { n: skippedByBusy }))
      if (valid.length < map.deckSize) reasons.push(t("prep.reason.needMore", { n: map.deckSize - valid.length }))
      notify(t("prep.notify.deckPartial", { valid: valid.length, reasons: reasons.join(sep) }), "info")
    } else {
      notify(t("prep.notify.deckFull", { valid: valid.length }), "success")
    }
  }
  const full = picked.length === map.deckSize
  const canStart = full && !overBudget && map.startable && !busy
  const mobile = narrow
  const startLabel = mobile || full ? t("prep.go.start") : t("prep.go.need", { n: map.deckSize - picked.length })
  const startButton = (
    <button
      type="button"
      className="bk-btn bk-btn--main bk-btn--block xp-prep__go"
      data-tutorial-id="prep-start"
      disabled={!canStart}
      onClick={() => setConfirming(true)}
    >
      {startLabel}
    </button>
  )
  const nearEnd = endsWithinHour(map.endsAt)

  const starting = useRef(false)
  const start = async () => {
    if (!canStart || starting.current) return
    starting.current = true
    setBusy(true)
    setError(null)
    try {
      const view = await startExpedition(userId, { mapId: map.id, cardIds: picked, allocation: alloc })
      onStarted(view)
    } catch (reason) {
      const text = errorText(reason)
      setError(text)
      notify(text, "error")
      setConfirming(false)
    } finally {
      starting.current = false
      setBusy(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(shown.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedShown = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize
    return shown.slice(startIdx, startIdx + pageSize)
  }, [shown, safePage, pageSize])

  const benchRows = useMemo(
    () => visibleBench.map((id) => byId.get(id)).filter((r): r is Row => r !== undefined),
    [byId, visibleBench],
  )
  const starterRows = useMemo(
    () => activeStarters.map((id) => (id !== null ? byId.get(id) : undefined)).filter((r): r is Row => r !== undefined),
    [activeStarters, byId],
  )
  const mapMaxSlots = Math.min(MAX_SLOTS, map.maxSlots ?? MAX_SLOTS, map.deckSize)

  const faceOf = (id: number) => byId.get(id)?.face

  // 远征专属的筛选 / 排序控件：电脑版排在卡册筛选栏和筛选舱里，手机版放进筛选面板
  const onlyAllowedChip = (
    <button
      type="button"
      className="lib-chip"
      aria-pressed={onlyAllowed}
      onClick={() => {
        setOnlyAllowed((v) => !v)
        setPage(1)
      }}
    >
      {t("prep.filter.onlyAllowed")}
    </button>
  )
  const onlyDeckChip = deckIds.length > 0 && (
    <button
      type="button"
      className="lib-chip"
      aria-pressed={onlyDeck}
      onClick={() => {
        setOnlyDeck((v) => !v)
        setPage(1)
      }}
    >
      {t("prep.filter.onlyDeck")}
    </button>
  )
  const sideChip = (
    <button
      type="button"
      className="lib-chip"
      aria-pressed={sideOnly}
      onClick={() => {
        setSideOnly((v) => !v)
        setPage(1)
      }}
    >
      {t("prep.filter.side")}
    </button>
  )
  const minLevelChips = (
    <div className="lib-chips" role="group" aria-label={t("prep.filter.minLevelLabel")}>
      {MIN_LEVEL_VALUES.map((value) => (
        <button
          type="button"
          key={value}
          className={value === 0 ? "lib-chip lib-chip--all" : "lib-chip"}
          aria-pressed={minLevel === value}
          onClick={() => {
            setMinLevel(value)
            setPage(1)
          }}
        >
          {value === 0 ? t("cards.filter.all") : t("prep.minLevel", { n: value })}
        </button>
      ))}
    </div>
  )
  const sortControls = (
    <div className="lib-sort">
      <FlatSelect
        label={t("prep.sort.label")}
        value={sortKey}
        options={SORT_KEYS.map(([key, labelKey]) => [key, t(labelKey)] as const)}
        onChange={(v) => {
          setSortKey(v)
          setPage(1)
        }}
      />
      <button
        type="button"
        className="arc-btn arc-btn--sm lib-order"
        aria-label={sortDir === "desc" ? t("prep.sort.descAria") : t("prep.sort.ascAria")}
        title={sortDir === "desc" ? t("prep.sort.desc") : t("prep.sort.asc")}
        onClick={() => {
          setSortDir((d) => (d === "desc" ? "asc" : "desc"))
          setPage(1)
        }}
      >
        {sortDir === "desc" ? <LuArrowDownWideNarrow aria-hidden /> : <LuArrowUpNarrowWide aria-hidden />}
      </button>
    </div>
  )

  // 手机选卡面板：只在手机布局、且格子还在当前配置里时打开
  const picking =
    narrow && pickTarget && pickTarget.i < (pickTarget.bench ? benchCount : alloc.slots) ? pickTarget : null
  const pickingCardId = picking ? cardAt(picking) : null

  return (
    <div
      className="fl-page xp-prep"
      data-leaving={leaving || undefined}
      style={
        {
          "--xp-prep-accent": visual.accentHex,
          "--xp-prep-soft": visual.accentSoft,
          "--xp-prep-border": visual.accentBorder,
        } as CSSProperties
      }
    >
      <div className="xp-prep__board">
        {/* ==================== 左 2/3：上 1/3 编队槽 + 下 2/3 卡池分页 ==================== */}
        <div className="xp-prep__workspace" ref={workspaceRef}>
          {/* 手机：首发、替补各一排四格，点格子弹选卡面板，长按拖动换位；卡册不在页面里 */}
          {narrow && (
            <MobileLineup
              slots={alloc.slots}
              benchCount={benchCount}
              starters={activeStarters}
              bench={visibleBench}
              faceOf={faceOf}
              deckSize={map.deckSize}
              picking={picking}
              onOpen={openPicker}
              onDragStart={beginPendingDrag}
            />
          )}
          {/* 左上 1/3：卡面配队（前 7 列首发槽 + 第 8 列替补拖拽区，与下方 8 列卡池对齐） */}
          {!narrow && (
          <section className="xp-prep__lineup-zone" data-tutorial-id="prep-lineup" aria-label={t("prep.aria.lineupZone")}>
            <div className="xp-prep__zone-head">
              <div className="xp-prep__zone-title">
                <i className="xp-prep__zone-bar" aria-hidden />
                <h2>{t("prep.lineup.title")}</h2>
                <span className="xp-prep__count" aria-live="polite">
                  {t("prep.lineup.picked")} <b className="bk-num">{picked.length} / {map.deckSize}</b>
                  <small>{t("prep.lineup.hint")}</small>
                </span>
              </div>
            </div>

            <div className="xp-prep__lineup-body">
              <div className="xp-prep__slots-row" data-no-light>
                {/* 固定 7 主槽：1..alloc.slots 已解锁，其余虚化/暗化。
                    未解锁的槽包在 .xp-prep__locked-slots 里：宽屏 display: contents，和原来一样排在同一排；
                    窄屏单独成一行小药丸，不占真卡的位置。--cols 是窄屏每排放几张首发 */}
                <div
                  className="xp-prep__main-slots"
                  role="list"
                  aria-label={t("prep.aria.mainSlots", { n: MAX_SLOTS })}
                  style={{ "--cols": Math.min(alloc.slots, 4) } as CSSProperties}
                >
                  {Array.from({ length: alloc.slots }, (_, i) => {
                    const slotNo = i + 1
                    const id = activeStarters[i] ?? null
                    const r = id !== null ? byId.get(id) : undefined

                    return r ? (
                      <button
                        key={`starter-${id}`}
                        type="button"
                        className="xp-prep__slot is-filled"
                        data-card-id={id}
                        data-drop-slot={i}
                        aria-label={t("prep.slot.filledAria", { n: slotNo, name: r.face.name })}
                        onPointerDown={(e) =>
                          beginPendingDrag(e, { source: "starter", slotIdx: i, cardId: id! })
                        }
                        onClick={() => toggle(id!)}
                      >
                        <GameCardFace card={r.face} eager />
                        <span className="xp-prep__slot-badge bk-num">{slotNo}</span>
                      </button>
                    ) : (
                      <div
                        key={`slot-empty-${slotNo}`}
                        className="xp-prep__slot is-empty"
                        data-drop-slot={i}
                        aria-label={t("prep.slot.emptyAria", { n: slotNo })}
                      >
                        <b className="bk-num">{slotNo}</b>
                        <small>
                          <span className="xp-prep__idle-label">{t("prep.slot.starter")}</span>
                          <span className="xp-prep__drop-label">{t("prep.slot.dropHere")}</span>
                        </small>
                      </div>
                    )
                  })}
                  <div className="xp-prep__locked-slots">
                    {Array.from({ length: MAX_SLOTS - alloc.slots }, (_, k) => {
                      const slotNo = alloc.slots + k + 1
                      const canUnlockThis = slotNo <= mapMaxSlots
                      return (
                        <button
                          key={`slot-locked-${slotNo}`}
                          type="button"
                          className="xp-prep__slot is-locked"
                          disabled={!canUnlockThis}
                          title={
                            canUnlockThis
                              ? t("prep.slot.unlockTitle", { slot: slotNo, cost: allocationCost({ ...alloc, slots: slotNo }) })
                              : t("prep.slot.capTitle", { n: mapMaxSlots })
                          }
                          onClick={() => {
                            if (canUnlockThis) changeAlloc({ slots: slotNo })
                          }}
                        >
                          <FiLock aria-hidden />
                          <span className="bk-num">{t("prep.slot.label", { n: slotNo })}</span>
                          <small>{canUnlockThis ? t("prep.slot.locked") : t("prep.slot.closed")}</small>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* 第 8 列：替补阵容拖拽接收区 */}
              <div
                className="xp-prep__bench-drop"
                data-drop-bench={benchCount > 0 || undefined}
                data-disabled={benchCount <= 0 || undefined}
                aria-label={t("prep.bench.aria", { n: benchRows.length, cap: benchCount })}
              >
                <div className="xp-prep__bench-head">
                  <span>{t("prep.bench.title")}</span>
                  <b className="bk-num">
                    {benchRows.length}/{benchCount}
                  </b>
                </div>
                {benchCount <= 0 ? (
                  <p className="xp-prep__bench-empty">{t("prep.bench.none")}</p>
                ) : benchRows.length === 0 ? (
                  <p className="xp-prep__bench-empty">
                    <span className="xp-prep__idle-label">{t("prep.bench.dragHere")}</span>
                    <span className="xp-prep__drop-label">{t("prep.bench.dropHere")}</span>
                  </p>
                ) : null}
                {benchCount > 0 && (
                  <div className="xp-prep__bench-list" data-no-light data-empty={benchRows.length === 0 || undefined}>
                    {benchRows.map((r, bIdx) => (
                      <button
                        key={`bench-card-${r.row.userCardId}`}
                        type="button"
                        className="xp-prep__bench-card"
                        data-card-id={r.row.userCardId}
                        data-bench-replace={bIdx === benchCount - 1 || undefined}
                        title={t("prep.bench.cardTitle", { name: r.face.name, n: bIdx + 1 })}
                        onPointerDown={(e) =>
                          beginPendingDrag(e, {
                            source: "bench",
                            benchIdx: bIdx,
                            cardId: r.row.userCardId,
                          })
                        }
                        onClick={() => toggle(r.row.userCardId)}
                      >
                        <GameCardFace card={r.face} eager />
                        <span className="xp-prep__slot-badge is-bench bk-num">{t("prep.role.bench", { n: bIdx + 1 })}</span>
                      </button>
                    ))}
                    {/* 剩下的替补空位：窄屏显示成小虚线格，一眼看出还能放几张；宽屏藏起 */}
                    {Array.from({ length: benchCount - benchRows.length }, (_, k) => (
                      <span key={`bench-hole-${k}`} className="xp-prep__bench-hole bk-num" aria-hidden>
                        {t("prep.role.bench", { n: benchRows.length + k + 1 })}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
          )}

          {mobile && startButton}

          {/* 左下 2/3：筛选排序 + 分页卡池（只有电脑版有，手机在选卡面板里挑） */}
          {!narrow && (
          <section
            className="xp-prep__pool-zone"
            aria-label={t("prep.pool.title")}
            data-drop-pool="true"
          >
              <div className="xp-prep__pool-head">
                {/* 常驻主条：标题 · 搜索 · 筛选开关 · 远征快捷芯片 · 排序 */}
                <div className="xp-prep__filter-bar">
                  <div className="xp-prep__zone-title">
                    <i className="xp-prep__zone-bar" aria-hidden />
                    <h2>{t("prep.pool.title")}</h2>
                  </div>
                  <CardSearch
                    value={query}
                    onChange={(value) => {
                      setQuery(value)
                      setPage(1)
                    }}
                  />
                  <button
                    type="button"
                    ref={filterToggleRef}
                    className="lib-chip xp-prep__filter-toggle"
                    aria-expanded={filterOpen}
                    aria-controls={filterCabinId}
                    data-sfx="toggle"
                    onClick={() => setFilterOpen((v) => !v)}
                  >
                    <LuSlidersHorizontal aria-hidden />
                    {t("cards.filter.open")}
                    {filterTags.length > 0 && <small>{filterTags.length}</small>}
                    <LuChevronDown aria-hidden className="xp-prep__filter-caret" />
                  </button>
                  {onlyAllowedChip}
                  {onlyDeckChip}
                  {sortControls}
                </div>

                {/* 生效条件：点 × 去掉单项，「清除条件」连同搜索和快捷芯片一起复位 */}
                {!filterOpen && filterTags.length > 0 && (
                  <div className="xp-prep__filter-tags">
                    <FilterTagRow tags={filterTags} onClear={resetFilters} />
                  </div>
                )}
              </div>

              <div className="xp-prep__pool-body">
                {/* 展开：浮在卡格上方的毛玻璃筛选舱（不挤卡格高度），条件排两列；最后两组是远征专属条件 */}
                {filterOpen && (
                  <div
                    ref={filterCabinRef}
                    className="xp-prep__filter-cabin"
                    id={filterCabinId}
                    role="region"
                    aria-label={t("cards.filter.open")}
                  >
                    <button
                      type="button"
                      className="arc-btn arc-btn--ghost arc-btn--sm xp-prep__filter-close"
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
                      filter={filter}
                      onChange={patchFilter}
                      extraGroups={
                        <>
                          <div className="lib-group">
                            <span className="lib-group__label" aria-hidden>
                              {t("prep.filter.minLevelLabel")}
                            </span>
                            {minLevelChips}
                          </div>
                          <div className="lib-group">
                            <span className="lib-group__label" aria-hidden>
                              {t("prep.filter.supportLabel")}
                            </span>
                            <div className="lib-chips" role="group" aria-label={t("prep.filter.supportLabel")}>
                              {sideChip}
                            </div>
                          </div>
                        </>
                      }
                    />
                    {filterTags.length > 0 && (
                      <div className="xp-prep__filter-cabin-foot">
                        <FilterTagRow tags={filterTags} onClear={resetFilters} />
                      </div>
                    )}
                  </div>
                )}

                <div className="xp-prep__pool-drop-box" aria-hidden="true">
                  <b>{t("prep.pool.dropTitle")}</b>
                  <span>{t("prep.pool.dropHint")}</span>
                </div>
                <div className="xp-prep__pool-scroll">
                {!rows && !loadError && (
                  <div className="xp-pick" aria-busy="true" aria-label={t("prep.pool.loadingAria")}>
                    {Array.from({ length: 12 }, (_, i) => (
                      <div key={i} className="xp-pick__skel" />
                    ))}
                  </div>
                )}
                {rows && rows.length === 0 && <div className="bk-empty">{t("prep.pool.empty")}</div>}
                {rows && rows.length > 0 && shown.length === 0 && <div className="bk-empty">{t("prep.pool.noMatch")}</div>}
                {cards?.truncated && (
                  <p className="bk-note">{t("prep.pool.truncated", { n: cards.rows.length, total: cards.total })}</p>
                )}
                {pagedShown.length > 0 && (
                  <div className="xp-pick" data-no-light>
                    {pagedShown.map((r) => {
                      const id = r.row.userCardId
                      const unavailableReason = r.row.listed ? "listed" : r.row.locked ? "busy" : undefined
                      const slotInfo = slotInfoById.get(id)
                      return (
                        <PickTile
                          key={id}
                          id={id}
                          face={r.face}
                          power={r.power}
                          hpContribution={r.hp}
                          elements={r.traits.elements}
                          inDeck={deckSet.has(id)}
                          order={slotInfo?.order ?? 0}
                          orderLabel={slotInfo ? t(slotInfo.isBench ? "prep.role.bench" : "prep.role.main", { n: slotInfo.n }) : undefined}
                          isBench={slotInfo?.isBench ?? false}
                          locked={!allowedBy(alloc, r)}
                          unavailableReason={unavailableReason}
                          full={picked.length >= map.deckSize}
                          compact
                          onDragPointerDown={beginPendingDrag}
                          onToggle={togglePoolCard}
                        />
                      )
                    })}
                  </div>
                )}
              </div>
              </div>

              {/* 底部分页条：按当前每行列数的 3~7 倍整数排布，避免最后一行留白 */}
              <div className="xp-prep__pager">
                <div className="xp-prep__page-size" role="group" aria-label={t("prep.page.sizeAria")}>
                  <span>{t("prep.page.per")}</span>
                  {PAGE_ROW_OPTIONS.map((rc) => {
                    const sz = rc * poolCols
                    return (
                      <button
                        key={rc}
                        type="button"
                        className="xp-prep__size-btn bk-num"
                        title={t("prep.page.rowsTitle", { rows: rc, count: sz })}
                        aria-pressed={pageRows === rc}
                        onClick={() => {
                          setPageRows(rc)
                          setPage(1)
                        }}
                      >
                        {sz}
                      </button>
                    )
                  })}
                  <span>{t("prep.page.unit")}</span>
                </div>

                <div className="xp-prep__page-nav">
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm bk-btn--ghost"
                    disabled={safePage <= 1}
                    aria-label={t("prep.page.prev")}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <FiChevronLeft aria-hidden />
                  </button>
                  <span className="bk-num">
                    {safePage} / {totalPages} <small>{t("prep.page.total", { n: shown.length })}</small>
                  </span>
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm bk-btn--ghost"
                    disabled={safePage >= totalPages}
                    aria-label={t("prep.page.next")}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <FiChevronRight aria-hidden />
                  </button>
                </div>
              </div>
            </section>
          )}
          </div>

        {/* ==================== 右 1/3：关卡概况 + 点数分配 + 队伍实时数据（承接翻面落地卡片） ==================== */}
        <aside className="xp-prep__brief" aria-label={t("prep.aside.aria")}>
          <div className="xp-prep__brief-bg" aria-hidden="true">
            <div className="xp-prep__brief-glow" />
            <span className="xp-prep__brief-wm">{visual.watermark}</span>
          </div>

          <div className="xp-prep__brief-scroll">
            <div className="xp-prep__brief-top">
              <div className="xp-prep__eyebrow">
                <i aria-hidden />
                <span>{t(KIND_KEY[map.kind])}</span>
                <b className="bk-num">{visual.code}</b>
              </div>
              <button type="button" className="xp-prep__exit" onClick={handleBack} disabled={leaving}>
                <span className="xp-prep__exit-inner">
                  <FiChevronLeft aria-hidden />
                  <span>{t("prep.back")}</span>
                </span>
              </button>
            </div>

            <div className="xp-prep__brief-head">
              <h1 className="xp-prep__title">{mapName(map.id, map.name)}</h1>
              {map.summary && <p className="xp-prep__summary">{mapSummary(map.id, map.summary)}</p>}
            </div>

            <div className="xp-prep__facts">
              {map.kind === "daily" || map.kind === "weekly" ? (
                <div className="xp-stat">
                  <span>{t("prep.fact.remaining")}</span>
                  <b>{remainingText(map.endsAt)}</b>
                </div>
              ) : (
                <div className="xp-stat">
                  <span>{t("prep.fact.fights")}</span>
                  <b className="bk-num">{t("prep.fact.fightsCount", { n: map.fights })}</b>
                </div>
              )}
              <div className="xp-stat">
                <span>{t("prep.fact.deckSize")}</span>
                <b className="bk-num">{t("prep.fact.deckDetail", { deck: map.deckSize, slots: alloc.slots })}</b>
              </div>
              <div className="xp-stat">
                <span>{t("prep.fact.difficulty")}</span>
                <b>
                  <DifficultyTip tier={visual.difficultyTier} tip={t(visual.difficultyTip)} />
                </b>
              </div>
              <div className="xp-stat">
                <span>{t("prep.fact.squad")}</span>
                <b>{t(visual.squadTip, visual.squadVars)}</b>
              </div>
            </div>

            <AllocationControls
              alloc={alloc}
              maxSlots={mapMaxSlots}
              points={points}
              cost={cost}
              changeAlloc={updateAllocation}
            />
            <DeferredTeamStats
              starterRows={starterRows}
              benchRows={benchRows}
              alloc={alloc}
              deckSize={map.deckSize}
              previewMetrics={previewMetrics}
            />
          </div>

          <div className="xp-prep__brief-foot">
            {loadError && (
              <p className="bk-error" role="alert">
                {loadError}
                <button type="button" className="bk-btn" onClick={() => {
                  setLoadError(null)
                  setRetry((n) => n + 1)
                }}>{t("common.retry")}</button>
              </p>
            )}
            {nearEnd && (map.kind === "daily" || map.kind === "weekly") && (
              <p className="xp-prep__warn">{t("prep.warn.nearEnd")}</p>
            )}
            {!map.startable && map.lockedReason && <p className="xp-danger">{localizeLockReason(map.lockedReason)}</p>}
            {error && (
              <p className="bk-error" role="alert">
                {error}
              </p>
            )}
            <div className="xp-prep__foot-actions" aria-label={t("prep.act.aria")}>
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                onClick={applyCurrentDeck}
                disabled={!rows || deckIds.length === 0}
                title={deckIds.length === 0 ? t("prep.act.noDeck") : t("prep.act.applyDeckTitle", { n: deckIds.length })}
              >
                {t("prep.act.applyDeck")}
              </button>
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                data-act="primary"
                data-tutorial-id="prep-auto"
                onClick={oneClick}
                disabled={!rows || busy}
              >
                {t("prep.act.oneClick")}
              </button>
              <button type="button" className="bk-btn bk-btn--sm" onClick={autoPick} disabled={!rows}>
                {t("prep.act.autoPick")}
              </button>
              <button
                type="button"
                className="bk-btn bk-btn--sm bk-btn--ghost"
                data-act="clear"
                onClick={() => applyOrderedIds([])}
                disabled={picked.length === 0}
              >
                {t("prep.act.clear")}
              </button>
            </div>
            {!mobile && startButton}
          </div>
        </aside>
      </div>

      {confirming && (
        <FlatDialog title={t("prep.confirm.title")} onClose={() => setConfirming(false)} busy={busy}>
          <p className="bk-note">{t("prep.lockText")}</p>
          <dl className="xp-prep__confirm">
            <div>
              <dt>{t("prep.confirm.map")}</dt>
              <dd>{mapName(map.id, map.name)}</dd>
            </div>
            <div>
              <dt>{t("prep.confirm.cards")}</dt>
              <dd>
                {t("prep.confirm.cardsDetail", { n: picked.length, slots: alloc.slots, hp: previewMetrics.baseHp.toLocaleString("en-US") })}
              </dd>
            </div>
            <div>
              <dt>{t("prep.confirm.points")}</dt>
              <dd>
                {cost} / {points}
              </dd>
            </div>
          </dl>
          {nearEnd && (map.kind === "daily" || map.kind === "weekly") && (
            <p className="xp-prep__warn">{t("prep.warn.confirmNearEnd")}</p>
          )}
          <div className="xp-dialog-actions">
            <button type="button" className="bk-btn" onClick={() => setConfirming(false)} disabled={busy}>
              {t("prep.confirm.cancel")}
            </button>
            <button type="button" className="bk-btn bk-btn--main" onClick={start} disabled={busy}>
              {busy ? t("prep.confirm.busy") : t("prep.confirm.ok")}
            </button>
          </div>
        </FlatDialog>
      )}

      {picking && (
        <PickerSheet
          title={t(picking.bench ? "prep.pick.bench" : "prep.pick.starter", { n: picking.i + 1 })}
          canRemove={pickingCardId !== null}
          onRemove={removeTarget}
          onClose={closePicker}
          query={query}
          onQuery={(value) => {
            setQuery(value)
            setPage(1)
          }}
          filterCount={conditionCount}
          onOpenFilter={() => setFilterSheetOpen(true)}
          shownCount={Math.min(pickLimit, shown.length)}
          hasMore={pickLimit < shown.length}
          onMore={() => setPickLimit((n) => n + PICK_BATCH)}
        >
          {!rows && !loadError && (
            <div className="xp-pick" aria-busy="true" aria-label={t("prep.pool.loadingAria")}>
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className="xp-pick__skel" />
              ))}
            </div>
          )}
          {loadError && <p className="bk-error" role="alert">{loadError}</p>}
          {rows && rows.length === 0 && <div className="bk-empty">{t("prep.pool.empty")}</div>}
          {rows && rows.length > 0 && shown.length === 0 && <div className="bk-empty">{t("prep.pool.noMatch")}</div>}
          {cards?.truncated && (
            <p className="bk-note">{t("prep.pool.truncated", { n: cards.rows.length, total: cards.total })}</p>
          )}
          {shown.length > 0 && (
            <div className="xp-pick" data-no-light>
              {shown.slice(0, pickLimit).map((r) => {
                const id = r.row.userCardId
                const slotInfo = slotInfoById.get(id)
                return (
                  <PickTile
                    key={id}
                    id={id}
                    face={r.face}
                    power={r.power}
                    order={slotInfo?.order ?? 0}
                    orderLabel={slotInfo ? t(slotInfo.isBench ? "prep.pick.bench" : "prep.pick.starter", { n: slotInfo.n }) : undefined}
                    isBench={slotInfo?.isBench ?? false}
                    locked={!allowedBy(alloc, r)}
                    unavailableReason={r.row.listed ? "listed" : r.row.locked ? "busy" : undefined}
                    inDeck={deckSet.has(id)}
                    current={id === pickingCardId}
                    compact
                    onToggle={pickPoolCard}
                  />
                )
              })}
            </div>
          )}
        </PickerSheet>
      )}

      {picking && filterSheetOpen && (
        <FilterSheet
          active={conditionCount > 0}
          resultCount={shown.length}
          onClear={clearConditions}
          onClose={() => setFilterSheetOpen(false)}
        >
          <FilterGroup label={t("cards.sort.label")}>{sortControls}</FilterGroup>
          <FilterGroup label={t("prep.filter.show")}>
            <div className="lib-chips" role="group" aria-label={t("prep.filter.show")}>
              {onlyAllowedChip}
              {onlyDeckChip}
              {sideChip}
            </div>
          </FilterGroup>
          <FilterGroup label={t("prep.filter.minLevelLabel")}>{minLevelChips}</FilterGroup>
          <CardFilterWell filter={filter} onChange={patchFilter} />
        </FilterSheet>
      )}

      {createPortal(
        <div ref={ghostRef} className="xp-prep__drag-ghost" hidden aria-hidden="true" data-no-light>
          <div className="xp-prep__drag-card" />
          <div className="xp-prep__drag-hint">
            {activeStarters.map((_, i) => (
              <span key={i} data-hint={i}>{t("prep.drag.toStarter", { n: i + 1 })}</span>
            ))}
            <span data-hint="bench">{t("prep.drag.toBench")}</span>
            <span data-hint="pool">{t("prep.drag.toPool")}</span>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

/** 分配选项只随点数和配置变化，拖卡换位时复用。 */
const AllocationControls = memo(function AllocationControls({
  alloc,
  maxSlots,
  points,
  cost,
  changeAlloc,
}: {
  alloc: ExpeditionAllocation
  maxSlots: number
  points: number
  cost: number
  changeAlloc: (patch: Partial<ExpeditionAllocation>) => void
}) {
  const t = useT()
  const locale = useLocale()
  const overBudget = cost > points
  const costOf = (patch: Partial<ExpeditionAllocation>) => allocationCost({ ...alloc, ...patch })
  const slotChoices = Array.from({ length: MAX_SLOTS - BASE_SLOTS + 1 }, (_, i) => BASE_SLOTS + i)
  const meterTone = overBudget ? "low" : cost / Math.max(1, points) >= 0.85 ? "mid" : undefined
  const pointPct = Math.min(100, (cost / Math.max(1, points)) * 100)
  return (
    <div className="xp-prep__config" data-tutorial-id="prep-points">
      <div className="xp-prep__budget">
        <div className="xp-prep__budget-line">
          <span>{t("prep.budget.points")}</span>
          <b className={`bk-num${overBudget ? " xp-danger" : ""}`}>
            {cost} / {points}
          </b>
        </div>
        <div
          className="xp-meter"
          style={{ "--p": pointPct } as CSSProperties}
          data-tone={meterTone}
          role="progressbar"
          aria-label={t("prep.budget.points")}
          aria-valuemin={0}
          aria-valuemax={points}
          aria-valuenow={cost}
        />
        {overBudget && (
          <p className="xp-danger" role="alert">
            {t("prep.budget.short", { cost, points })}
          </p>
        )}
      </div>

      <SlantedSlider
        labelId="xp-f-slots"
        label={t("prep.slider.slots")}
        value={alloc.slots}
        onChange={(n) => changeAlloc({ slots: n })}
        options={slotChoices.map((n) => {
          const c = costOf({ slots: n })
          const lockedByMap = n > maxSlots
          return {
            value: n,
            label: String(n),
            disabled: lockedByMap,
            overBudget: !lockedByMap && c > points,
            title: lockedByMap
              ? t("prep.slot.capTitle", { n: maxSlots })
              : t("prep.slider.slotsTitle", { n, cost: c }),
          }
        })}
      />

      <SlantedSlider
        labelId="xp-f-ap"
        label={t("prep.slider.ap")}
        value={alloc.apUpgrade ? 1 : 0}
        onChange={(v) => changeAlloc({ apUpgrade: v === 1 })}
        options={[
          {
            value: 0,
            label: String(BASE_AP_MAX),
            overBudget: costOf({ apUpgrade: false }) > points,
            title: t("prep.slider.apTitle", { n: BASE_AP_MAX, cost: costOf({ apUpgrade: false }) }),
          },
          {
            value: 1,
            label: String(UPGRADED_AP_MAX),
            overBudget: costOf({ apUpgrade: true }) > points,
            title: t("prep.slider.apTitle", { n: UPGRADED_AP_MAX, cost: costOf({ apUpgrade: true }) }),
          },
        ]}
      />

      <SlantedSlider
        labelId="xp-f-rarity"
        label={t("prep.slider.rarity")}
        value={alloc.maxRarity}
        onChange={(r) => changeAlloc({ maxRarity: r })}
        options={RARITY_STEPS.map((r) => {
          const c = costOf({ maxRarity: r })
          return {
            value: r,
            label: rarityBadge(r, locale),
            overBudget: c > points,
            title: t("prep.slider.rarityTitle", { name: rarityName(r, locale), cost: c }),
          }
        })}
      />
      <p className="xp-prep__alloc-note">{t("prep.budget.heroNote")}</p>
    </div>
  )
})

interface TeamStatsProps {
  starterRows: Row[]
  benchRows: Row[]
  alloc: ExpeditionAllocation
  deckSize: number
  previewMetrics: { mainCount: number; baseHp: number; totalPower: number }
}

/** 拖放本身就是过渡更新。再让出一帧给卡槽，连续换位时只重算最新的侧栏。 */
const DeferredTeamStats = memo(function DeferredTeamStats(props: TeamStatsProps) {
  const [snapshot, setSnapshot] = useState(props)
  useEffect(() => {
    const frame = requestAnimationFrame(() => startTransition(() => setSnapshot(props)))
    return () => cancelAnimationFrame(frame)
  }, [props])
  return <TeamStats {...snapshot} />
})

const TeamStats = memo(function TeamStats({
  starterRows,
  benchRows,
  alloc,
  deckSize,
  previewMetrics,
}: TeamStatsProps) {
  const t = useT()
  const locale = useLocale()
  const apMax = alloc.apUpgrade ? UPGRADED_AP_MAX : BASE_AP_MAX
  const pickedRows = useMemo(() => [...starterRows, ...benchRows], [benchRows, starterRows])

  const battleTeam = useMemo(
    () => teamBattleStatsOf(starterRows.map((r) => r.face), benchRows.map((r) => r.face)),
    [benchRows, starterRows],
  )

  const teamStats = useMemo(() => {
    const jobCounts = new Map<Job, number>()
    const coveredElements = new Set<Element>()
    let sideSupportCount = 0
    let heroCount = 0
    let levelSum = 0
    let skillStrengthSum = 0

    for (const r of pickedRows) {
      jobCounts.set(r.row.job, (jobCounts.get(r.row.job) ?? 0) + 1)
      for (const el of r.traits.elements) coveredElements.add(el)
      if (r.traits.sideSupport) sideSupportCount += 1
      if (r.isHero) heroCount += 1
      levelSum += r.face.level
      skillStrengthSum += r.traits.skillStrength
    }

    return {
      jobCounts,
      coveredElements,
      sideSupportCount,
      heroCount,
      avgLevel: pickedRows.length > 0 ? Math.round(levelSum / pickedRows.length) : 0,
      skillStrengthSum,
      benchHpSum: benchHpBonusOf(benchRows.map((r) => r.hp)),
    }
  }, [benchRows, pickedRows])

  return (
    <div className="xp-prep__brief-stats" aria-label={t("prep.stats.title")}>
      <div className="xp-prep__stats-head">
        <h2>{t("prep.stats.title")}</h2>
        <span className="bk-num">
          {pickedRows.length} / {deckSize}
        </span>
      </div>

      <div className="xp-prep__kpi-grid">
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.baseHp", { n: alloc.slots })}</span>
          <b className="bk-num is-good">
            {previewMetrics.mainCount > 0 ? previewMetrics.baseHp.toLocaleString("en-US") : "—"}
          </b>
        </div>
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.totalPower")}</span>
          <b className="bk-num">{previewMetrics.totalPower.toLocaleString("en-US")} BP</b>
        </div>
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.avgLevel")}</span>
          <b className="bk-num">{teamStats.avgLevel > 0 ? `Lv.${teamStats.avgLevel}` : "—"}</b>
        </div>
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.skillSum")}</span>
          <b className="bk-num">{teamStats.skillStrengthSum.toLocaleString("en-US")}</b>
        </div>
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.apCap")}</span>
          <b className="bk-num">{apMax}</b>
        </div>
        <div className="xp-prep__kpi">
          <span>{t("prep.kpi.benchHp")}</span>
          <b className="bk-num is-good">
            {teamStats.benchHpSum > 0 ? `+${teamStats.benchHpSum.toLocaleString("en-US")}` : "—"}
          </b>
        </div>
      </div>

      <div className="xp-prep__stat-block">
        <h3>{t("prep.stats.battle")}</h3>
        <div className="xp-prep__kpi-grid">
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.hp")}</span>
            <b className="bk-num">{battleTeam.hpMax > 0 ? battleTeam.hpMax.toLocaleString("en-US") : "—"}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.atk")}</span>
            <b className="bk-num">{battleTeam.atk > 0 ? battleTeam.atk.toLocaleString("en-US") : "—"}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.int")}</span>
            <b className="bk-num">{battleTeam.int > 0 ? battleTeam.int.toLocaleString("en-US") : "—"}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.phys")}</span>
            <b className="bk-num">{formatRatio(battleTeam.physicalReduction)}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.magic")}</span>
            <b className="bk-num">{formatRatio(battleTeam.magicReduction)}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.crit")}</span>
            <b className="bk-num">{formatRatio(battleTeam.crit / 100)}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.hit")}</span>
            <b className="bk-num">{formatRatio(battleTeam.hit / 100)}</b>
          </div>
          <div className="xp-prep__kpi">
            <span>{t("prep.kpi.swift")}</span>
            <b className="bk-num">{battleTeam.swiftCount}</b>
          </div>
        </div>
      </div>

      <div className="xp-prep__stat-block">
        <h3>{t("prep.stats.elements", { n: teamStats.coveredElements.size, total: ELEMENTS.length })}</h3>
        <div className="xp-prep__el-grid">
          {ELEMENTS.map((el) => {
            const has = teamStats.coveredElements.has(el)
            return (
              <span
                key={el}
                className="xp-prep__el-badge"
                data-has={has ? "" : undefined}
                style={{ "--c": ELEMENT_COLOR[el] } as CSSProperties}
              >
                <i aria-hidden />
                <span>{t(ELEMENT_KEY[el])}</span>
              </span>
            )
          })}
        </div>
      </div>

      <div className="xp-prep__stat-block">
        <h3>{t("prep.stats.jobs")}</h3>
        <div className="xp-prep__job-bars">
          {JOB_ORDER.map((job) => {
            const cnt = teamStats.jobCounts.get(job) ?? 0
            const pct = pickedRows.length > 0 ? Math.round((cnt / pickedRows.length) * 100) : 0
            return (
              <div key={job} className="xp-prep__job-row" data-empty={cnt === 0 ? "" : undefined}>
                <span className="xp-prep__job-name">
                  <i style={{ "--c": JOB_COLOR[job] } as CSSProperties} aria-hidden />
                  {t(JOB_KEY[job])}
                </span>
                <div className="xp-prep__job-track">
                  <i style={{ transform: `scaleX(${pct / 100})`, background: JOB_COLOR[job] }} />
                </div>
                <b className="bk-num">{cnt}</b>
              </div>
            )
          })}
        </div>
      </div>

      <div className="xp-prep__stat-block">
        <h3>{t("prep.stats.traits")}</h3>
        <div className="xp-prep__trait-row">
          <span>
            {t("prep.trait.side", { n: teamStats.sideSupportCount })}
          </span>
          <span>
            {t("prep.trait.hero", { n: teamStats.heroCount })}
          </span>
          <span>
            {t("prep.slider.rarity")} <b>{rarityName(alloc.maxRarity, locale)}</b>
          </span>
        </div>
      </div>

      <div className="xp-prep__stat-block">
        <h3>{t("prep.stats.members")}</h3>
        {pickedRows.length === 0 ? (
          <p className="bk-note">{t("prep.members.empty")}</p>
        ) : (
          <ul className="xp-prep__member-list">
            {pickedRows.map((r, idx) => (
              <li key={r.row.userCardId}>
                <span className="xp-prep__member-role" data-main={idx < alloc.slots || undefined}>
                  {idx < alloc.slots
                    ? t("prep.role.main", { n: idx + 1 })
                    : t("prep.role.bench", { n: idx - alloc.slots + 1 })}
                </span>
                <span className="xp-prep__member-name" title={r.face.name}>
                  {r.face.name}
                </span>
                <small className="bk-num">Lv.{r.face.level}</small>
                <small className="bk-num is-good">HP {r.hp.toLocaleString("en-US")}</small>
                <b className="bk-num">{r.power.toLocaleString("en-US")}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
})
