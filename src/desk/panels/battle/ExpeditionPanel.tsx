import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react"

import { playSfx } from "@/audio/sfx"
import { RARITY_SHORT } from "@/desk/lib/rarity"
import { ApiError, fetchDeck } from "@/desk/session/api"
import {
  NO_FILTER,
  countryCounts,
  matchCardFilter,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
import { deckSaves, readDeck } from "@/desk/panels/cards/deckSession"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import {
  EXPEDITION_OFFER_EVENT,
  type ExpeditionOfferDetail,
} from "@/desk/session/events"
import type { DeskRun } from "@/desk/expedition/useDeskRun"
import { PoolFilters } from "@/desk/expedition/PoolFilters"
import {
  POOL_SORT_OPTIONS,
  rarityCounts,
  sortPool,
  toPoolRow,
  type PoolRow,
  type PoolSortKey,
} from "@/desk/expedition/poolRows"
import { Settlement } from "@/desk/expedition/Settlement"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { HudTitle, usePanel } from "@/desk/hud/HudPanel"
import { HudSelect } from "@/desk/hud/HudSelect"
import { startExpedition, type MapListing } from "@/flat/expedition/api"
import { loadAllCards } from "@/desk/expedition/cards"
import { Lobby } from "@/desk/expedition/Lobby"
import {
  defaultAllocation,
  restorePrep,
  savePrep,
} from "@/desk/expedition/memory"
import { makeCardSlots, placeCard, removeCard, type CardSlots } from "@/desk/expedition/cardSlots"
import { computeLineupHp } from "@/flat/expedition/metrics"
import {
  PickCard,
  PickSlots,
  pickCols,
  usePickLineup,
  type PickCardInfo,
} from "@/desk/expedition/PickBoard"
import { errorText } from "@/desk/expedition/util"
import { autoLineup } from "@choke/shared/auto-lineup"
import { DECK_SIZE } from "@choke/shared/config"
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
import type { ExpeditionView } from "@choke/shared/expedition/view"
import type { Rarity } from "@choke/shared/types"
import "@/desk/expedition/expedition.css"

const RARITY_STEPS: Rarity[] = [FREE_MAX_RARITY, ...GATED_RARITIES]
/** 准备页一次只铺这么多张卡：每张卡面几十个节点，几百张全铺开会把整个面板拖到每帧上秒 */
const PICK_PAGE = 24

interface Props {
  userId: string | null
  level: number
  run: DeskRun
  notify: (text: string, kind?: "info" | "success" | "error") => void
}

/** "序章 · 鼠标萌新与神秘 MP 房" → 章名 + 副标题 */
function splitName(name: string): [string, string] {
  const [head, ...rest] = name.split(" · ")
  return [head ?? name, rest.join(" · ")]
}

/** 大厅复用章节卡；备战、铺开地图和结算由桌面管理。 */
export function ExpeditionPanel({ userId, level, run, notify }: Props) {
  const panel = usePanel()
  const [confirm, setConfirm] = useState<"settle" | "abandon" | null>(null)
  const [preparing, setPreparing] = useState<MapListing | null>(null)

  // 每次打开都重新取地图：解锁状态跟着教程步骤和等级变，页面加载时取的那份可能已经过期
  // （比如新号刚进来时主线还锁着，教程走到序章后服务端已经放开）
  const reload = run.reload
  useEffect(() => {
    reload()
  }, [reload])

  if (!userId) {
    return (
      <>
        <HudTitle icon="battle" name="远征" />
        <HudLogin
          icon="battle"
          title="登录后开始远征"
          text="挑卡出征，走地图、连打几场战斗，奖励攒到最后一次结算。"
        />
      </>
    )
  }

  if (run.screen.name === "settled") {
    const { result, mapName, pool } = run.screen
    return (
      <>
        <HudTitle icon="battle" name="远征" status="远征结算" />
        <Settlement
          result={result}
          mapName={mapName}
          pool={pool}
          onDone={() => {
            playSfx("flip")
            run.closeSettlement()
          }}
        />
      </>
    )
  }

  if (preparing) {
    return (
      <Prepare
        key={preparing.id}
        userId={userId}
        level={level}
        map={preparing}
        notify={notify}
        onBack={() => {
          playSfx("flip")
          setPreparing(null)
        }}
        onStarted={(view) => {
          setPreparing(null)
          run.started(view)
          panel.close()
        }}
        onConflict={() => {
          // 别处（扁平页面 / 另一个标签页）已经开了一局：回地图台，重新取进行中的那一局
          setPreparing(null)
          run.reload()
        }}
      />
    )
  }

  const maps = run.maps

  return (
    <>
      <HudTitle
        icon="battle"
        name="远征"
        status={
          run.current
            ? `进行中 · ${run.current.map.name}`
            : maps
              ? `${maps.length} 张地图`
              : "读取中"
        }
      />
      <div className="xd-lobby" data-tutorial-id="expedition-entry">
        {run.error && (
          <p className="xd-aside__error" role="alert">
            {run.error}
          </p>
        )}
        {confirm && run.current && (
          <ConfirmBar
            danger={confirm === "abandon"}
            busy={run.busy}
            message={
              confirm === "abandon"
                ? "放弃后拿不到任何奖励，攒下的战利品清空。"
                : run.current.atEnd
                  ? "通关结算，奖励一次发放。"
                  : "还没走到终点，现在结算只拿已攒的奖励。"
            }
            confirmLabel={confirm === "abandon" ? "确认放弃" : "结算"}
            onCancel={() => setConfirm(null)}
            onConfirm={() => {
              setConfirm(null)
              if (confirm === "abandon") run.abandon()
              else run.settle()
            }}
          />
        )}
        <Lobby
          notify={notify}
          maps={maps}
          mapsError={run.mapsError}
          onRetry={reload}
          current={run.current}
          busy={run.busy || (!!confirm && !!run.current)}
          onResume={() => {
            run.resume()
            panel.close()
          }}
          onSettle={() => setConfirm("settle")}
          onAbandon={() => setConfirm("abandon")}
          onPick={setPreparing}
          compact
        />
      </div>
    </>
  )
}

type Row = PoolRow

function lineupIds(rows: readonly Row[], size: number): number[] {
  return autoLineup(
    rows.map((r) => ({
      key: r.row.userCardId,
      job: r.row.job,
      rarity: r.row.rarity,
      power: r.power,
      skillIds: r.skillIds,
    })),
    size
  ).map(({ key }) => key)
}

/** 这张卡为什么带不了：在售 / 出征中 / 不在主卡组 / 超出稀有度权限；能带返回 undefined */
function blockOf(
  r: Row,
  alloc: ExpeditionAllocation,
  deck: ReadonlySet<number>
): string | undefined {
  if (r.row.listed) return "在售"
  if (r.row.locked) return "出征中"
  if (!deck.has(r.row.userCardId)) return "不在卡组"
  if (!cardAllowed(alloc, { rarity: r.row.rarity, isHero: r.isHero }))
    return "权限不够"
  return undefined
}

/**
 * 准备页：左边卡池，右边点数分配、要带的卡和出征。
 * 卡从左边拖到右边的槽里（槽之间拖 = 换位置，拖回卡池 = 拿下），点一下也能带上 / 拿下。
 * 打开时摆上上次出征带的卡和点数分配（memory.ts）。
 */
function Prepare({
  userId,
  level,
  map,
  notify,
  onBack,
  onStarted,
  onConflict,
}: {
  userId: string
  level: number
  map: MapListing
  notify: Props["notify"]
  onBack: () => void
  onStarted: (view: ExpeditionView) => void
  onConflict: () => void
}) {
  const panel = usePanel()
  const [rows, setRows] = useState<Row[] | null>(null)
  /** 主卡组里的卡：出征只能从这里带（服务端开征时也查） */
  const [deckSlots, setDeckSlots] = useState<(number | null)[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  // 这张图最多上场几张：点数上限、地图张数、地图自己的上场上限取最小
  const maxSlots = Math.min(MAX_SLOTS, map.deckSize, map.maxSlots)
  const minSlots = Math.min(BASE_SLOTS, maxSlots)
  const fitSlots = (a: ExpeditionAllocation): ExpeditionAllocation =>
    a.slots > maxSlots ? { ...a, slots: maxSlots } : a
  const [alloc, setAlloc] = useState<ExpeditionAllocation>(() =>
    fitSlots(defaultAllocation(map.deckSize))
  )
  const [picked, setPicked] = useState(() => makeCardSlots(map.deckSize))
  const [filter, setFilter] = useState<CardFilter>(NO_FILTER)
  const [onlyUsable, setOnlyUsable] = useState(false)
  const [sortKey, setSortKey] = useState<PoolSortKey>("power")
  const [sortDesc, setSortDesc] = useState(true)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PICK_PAGE)
  const [busy, setBusy] = useState(false)
  const [addToDeck, setAddToDeck] = useState<{
    extra: number[]
    expectedSlots: CardSlots
    lineup: number[]
  } | null>(null)
  const teamLocked = busy || addToDeck !== null
  const [error, setError] = useState<string | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  const confirming = useRef(false)

  const points = totalPoints(level)
  useEffect(() => {
    const ctl = new AbortController()
    Promise.all([
      loadAllCards(userId, ctl.signal),
      fetchDeck(userId, ctl.signal),
    ])
      .then(([cards, deck]) => {
        if (ctl.signal.aborted) return
        const { slots } = readDeck(deck)
        const inDeck = new Set(slots.filter((id) => id !== null))
        const loaded = cards.rows.map(toPoolRow)
        const index = new Map(loaded.map((r) => [r.row.userCardId, r]))
        const memory = restorePrep(
          userId,
          map.deckSize,
          points,
          (id, allocation) => {
            const r = index.get(id)
            return r !== undefined && !blockOf(r, fitSlots(allocation), inDeck)
          }
        )
        setRows(loaded)
        setDeckSlots(slots)
        setAlloc(fitSlots(memory.allocation))
        setPicked(memory.cardIds)
      })
      .catch((reason: unknown) => {
        if (!ctl.signal.aborted) setLoadError(errorText(reason))
      })
    return () => ctl.abort()
    // 等级变了不重摆：只在打开这一页时摆一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, map.deckSize])

  const byId = useMemo(
    () => new Map((rows ?? []).map((r) => [r.row.userCardId, r])),
    [rows]
  )
  const deckSet = useMemo(
    () => new Set(deckSlots.filter((id) => id !== null)),
    [deckSlots]
  )
  const pickedIds = useMemo(() => picked.filter((id) => id !== null), [picked])
  const allowed = (a: ExpeditionAllocation, r: Row) =>
    cardAllowed(a, { rarity: r.row.rarity, isHero: r.isHero })
  const blockedOf = (r: Row) => blockOf(r, alloc, deckSet)

  const cost = allocationCost(alloc)
  const over = cost > points
  const costOf = (patch: Partial<ExpeditionAllocation>) =>
    allocationCost({ ...alloc, ...patch })

  const changeAlloc = (patch: Partial<ExpeditionAllocation>) => {
    const next = { ...alloc, ...patch }
    setAlloc(next)
    // 稀有度权限降了：已选里没权限的拿掉，并说一声
    const kept = picked.map((id) => {
      if (id === null) return null
      const r = byId.get(id)
      return r !== undefined && allowed(next, r) ? id : null
    })
    const removed = pickedIds.length - kept.filter((id) => id !== null).length
    if (removed > 0) {
      setPicked(kept)
      notify(
        `权限降低，拿下了 ${removed} 张超出权限的卡`,
        "info"
      )
    }
  }

  const rarities = useMemo(() => rarityCounts(rows ?? []), [rows])

  /** 卡池里出现过的国家 / 地区和张数：地区下拉只列这些 */
  const countries = useMemo(
    () => countryCounts((rows ?? []).map((r) => r.row)),
    [rows]
  )

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    // 带不了的卡（在售 / 出征中 / 不在卡组 / 超出权限）排到最后，能带的卡留在前面
    const blocked = (r: Row) => !!blockOf(r, alloc, deckSet)
    return sortPool(
      (rows ?? []).filter(
        (r) =>
          matchCardFilter(filter, r.row, r.skillIds) &&
          (!q || r.row.name.toLowerCase().includes(q)) &&
          (!onlyUsable || !blocked(r))
      ),
      sortKey,
      sortDesc,
      blocked
    )
  }, [rows, filter, onlyUsable, query, sortKey, sortDesc, alloc, deckSet])
  const page = shown.slice(0, limit)
  const filterBy = (apply: () => void) => {
    apply()
    setLimit(PICK_PAGE)
  }

  const cards = useMemo(() => {
    const out = new Map<number, PickCardInfo>()
    for (const r of rows ?? []) {
      const blocked = blockOf(r, alloc, deckSet)
      out.set(r.row.userCardId, {
        id: r.row.userCardId,
        face: r.face,
        blocked,
        meta: (
          <>
            <span>BP {r.power.toLocaleString("en-US")}</span>
            <span>HP {r.hp.toLocaleString("en-US")}</span>
          </>
        ),
      })
    }
    return out
  }, [rows, alloc, deckSet])

  const explainBlocked = (r: Row) =>
    notify(
      r.row.listed
        ? "这张卡正在市场挂单，先下架再带出征"
        : r.row.locked
          ? "这张卡正在出征中"
          : !deckSet.has(r.row.userCardId)
            ? "只能带主卡组里的卡：去桌上的卡套槽配队，或点『一键配队』挑一队"
            : "超出稀有度权限：在右边上面提高权限再带它",
      "info"
    )

  /** 点卡池里的卡：没带就补到下一个空槽，带了就拿下 */
  const toggle = (id: number) => {
    if (teamLocked) return
    const r = byId.get(id)
    if (!r) return
    if (picked.includes(id)) {
      setPicked((current) => removeCard(current, id))
      playSfx("tick")
      return
    }
    if (blockedOf(r)) return explainBlocked(r)
    if (!picked.includes(null)) {
      notify(`最多带 ${map.deckSize} 张：先拿下一张，或拖到槽上换下来`, "info")
      return
    }
    setPicked((current) => placeCard(current, id, current.indexOf(null)))
    playSfx("deal")
  }

  usePickLineup(rootRef, picked, setPicked, teamLocked)

  // 桌上的卡拖到卡槽 / 卡池上：和从卡池拖进来一样
  const offerFromDesk = useEffectEvent((offer: ExpeditionOfferDetail) => {
    if (teamLocked) return
    const r = byId.get(offer.userCardId)
    if (!r) {
      notify("这张卡不在卡册里了", "info")
      return
    }
    if (blockedOf(r)) return explainBlocked(r)
    if (offer.slot === -1 && picked.includes(offer.userCardId)) return
    const to = offer.slot === -1 ? picked.indexOf(null) : offer.slot
    if (to < 0) {
      notify(`最多带 ${map.deckSize} 张：拖到有卡的槽上换下来`, "info")
      return
    }
    setPicked((current) => placeCard(current, offer.userCardId, to))
    playSfx("deal")
  })
  useEffect(() => {
    const onOffer = (event: Event) =>
      offerFromDesk((event as CustomEvent<ExpeditionOfferDetail>).detail)
    window.addEventListener(EXPEDITION_OFFER_EVENT, onOffer)
    return () => window.removeEventListener(EXPEDITION_OFFER_EVENT, onOffer)
  }, [])

  /** 主卡组够用时只调整本次出征；需要补卡时，先算齐整队再请玩家确认。 */
  const oneClick = () => {
    if (!rows || teamLocked) return
    const want = map.deckSize
    const canTake = (r: Row) => !r.row.listed && !r.row.locked && allowed(alloc, r)
    const visibleDeck = shown.filter(
      (r) => deckSet.has(r.row.userCardId) && canTake(r)
    )
    if (visibleDeck.length >= want) {
      setPicked(makeCardSlots(want, lineupIds(visibleDeck, want)))
      notify("已从主卡组配好本次出征阵容", "success")
      return
    }

    // 筛选只影响候选，不会让本来就够用的主卡组触发补卡。
    const inDeck = []
    for (const id of deckSet) {
      const r = byId.get(id)
      if (r && canTake(r)) inDeck.push(r)
    }
    const missing = want - inDeck.length
    if (missing <= 0) {
      notify(`当前筛选下主卡组还差 ${want - visibleDeck.length} 张，试试放宽筛选`, "info")
      return
    }
    if (missing > DECK_SIZE - deckSet.size) {
      notify(`主卡组空槽不够，无法补齐 ${want} 张；请去配队调整，或提高稀有度权限`, "info")
      return
    }
    const extra = lineupIds(
      shown.filter((r) => !deckSet.has(r.row.userCardId) && canTake(r)),
      missing
    )
    if (extra.length < missing) {
      notify(
        `还差 ${missing - extra.length} 张，试试放宽筛选或提高稀有度权限`,
        "info"
      )
      return
    }
    if (over || !map.startable) {
      notify(over ? "先调整点数分配，再补齐主卡组" : "解锁这张图后才能为它补齐主卡组", "info")
      return
    }
    const lineup = lineupIds([...inDeck, ...extra.map((id) => byId.get(id)!)], want)
    setAddToDeck({ extra, lineup, expectedSlots: deckSlots })
  }

  const confirmDeck = async () => {
    if (!addToDeck || busy || confirming.current) return
    confirming.current = true
    setBusy(true)
    const { expectedSlots, extra, lineup } = addToDeck

    try {
      // 只占用最前面的空槽，不移动原卡，也不压缩其余空槽。
      let added = 0
      const slots = expectedSlots.map((id) => id ?? extra[added++] ?? null)
      const saved = await deckSaves.supplement(userId, expectedSlots, slots).catch((reason: unknown) => {
        if (reason instanceof ApiError && reason.code === "deck_conflict") return null
        throw reason
      })
      if (saved) {
        const current = new Set(saved.slots)
        setDeckSlots(saved.slots)
        setPicked(makeCardSlots(map.deckSize, lineup.map((id) => current.has(id) ? id : null)))
        notify(`已向主卡组加入 ${extra.length} 张卡，并配好本次出征阵容`, "success")
      } else {
        const { slots: latest } = readDeck(await fetchDeck(userId))
        const current = new Set(latest)
        setDeckSlots(latest)
        setPicked((ids) => ids.map((id) => (current.has(id) ? id : null)))
        notify("主卡组需要重新确认，请先保存配队草稿（如有），再重新一键配队", "info")
      }
    } catch (reason) {
      notify(errorText(reason), "error")
    } finally {
      confirming.current = false
      setAddToDeck(null)
      setBusy(false)
    }
  }

  const pickedRows = pickedIds
    .map((id) => byId.get(id))
    .filter((r): r is Row => r !== undefined)
  const totalPower = pickedRows.reduce((sum, r) => sum + r.power, 0)
  const mainFaces = [...pickedRows]
    .sort((a, b) => b.power - a.power)
    .slice(0, alloc.slots)
    .map((r) => r.face)
  const baseHp = computeLineupHp(mainFaces, 1).max
  const full = pickedIds.length === map.deckSize
  const canStart = full && !over && map.startable && !teamLocked
  /** 手上能带的卡（不在售、不在出征）比地图要的少：怎么配都凑不满，得先回桌面开包 */
  const freeCount = rows
    ? rows.filter((r) => !r.row.listed && !r.row.locked).length
    : null
  const short = freeCount !== null && freeCount < map.deckSize
  const costPct = Math.min(100, (cost / Math.max(1, points)) * 100)
  const meterTone = over
    ? "is-low"
    : cost / Math.max(1, points) >= 0.85
      ? "is-mid"
      : ""

  const start = async () => {
    if (!canStart) return
    setBusy(true)
    setError(null)
    try {
      const view = await startExpedition(userId, {
        mapId: map.id,
        cardIds: pickedIds,
        allocation: alloc,
      })
      savePrep(userId, { cardIds: pickedIds, allocation: alloc })
      onStarted(view)
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "expedition_open") {
        notify("你在别处已经开了一局远征，先继续或结算它", "info")
        onConflict()
        return
      }
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const [head] = splitName(map.name)

  return (
    <>
      <HudTitle icon="battle" name="远征" status={`${head} · 出征准备`} />
      <div ref={rootRef} className="xd-prep">
        <section className="xd-prep__pool hud-plate" aria-label="卡池">
          <div className="xd-prep__head">
            <button
              type="button"
              className="hud-btn hud-btn--sm hud-btn--ghost"
              disabled={busy}
              data-sfx="none"
              onClick={onBack}
            >
              <HudIcon name="arrow-left" />
              地图台
            </button>
            <label className="hud-search xd-prep__search">
              <HudIcon name="search" />
              <input
                className="hud-input"
                value={query}
                onChange={(event) =>
                  filterBy(() => setQuery(event.target.value))
                }
                placeholder="搜索玩家名"
                aria-label="搜索玩家名"
              />
            </label>
            <HudSelect
              label="排序方式"
              minWidth={140}
              value={sortKey}
              options={POOL_SORT_OPTIONS}
              onChange={(next) => filterBy(() => setSortKey(next))}
            />
            <button
              type="button"
              className="hud-icon-btn hud-icon-btn--sm xd-prep__dir"
              aria-label={
                sortDesc
                  ? "当前从高到低，切换为从低到高"
                  : "当前从低到高，切换为从高到低"
              }
              title={sortDesc ? "从高到低" : "从低到高"}
              data-desc={sortDesc || undefined}
              onClick={() => filterBy(() => setSortDesc((value) => !value))}
            >
              <HudIcon name="sort" />
            </button>
          </div>
          <PoolFilters
            filter={filter}
            query={query}
            rarities={rarities}
            countries={countries}
            onlyUsable={onlyUsable}
            onChange={(patch) =>
              filterBy(() => setFilter({ ...filter, ...patch }))
            }
            onClearQuery={() => filterBy(() => setQuery(""))}
            onOnlyUsable={(on) => filterBy(() => setOnlyUsable(on))}
          />
          {loadError ? (
            <div className="hud-empty" role="alert">
              <HudIcon name="warn" />
              <span>{loadError}</span>
            </div>
          ) : rows === null ? (
            <div className="hud-empty" role="status">
              <span>正在翻卡册……</span>
            </div>
          ) : (
            <div
              className="xp-pickpool xd-prep__grid"
              data-card-drop="pick"
              data-pick-slot={-1}
            >
              {page.length === 0 && (
                <p className="xd-prep__more hud-muted">没有符合条件的卡。</p>
              )}
              {page.map((r) => {
                const id = r.row.userCardId
                const order = picked.indexOf(id) + 1
                return (
                  <PickCard
                    key={id}
                    card={cards.get(id)!}
                    zone="pool"
                    from={-1}
                    order={order}
                    dim={full}
                    label={`${r.row.name}，战力 ${r.power}，HP ${r.hp}${order ? `，带在第 ${order} 格` : ""}`}
                    onClick={() => toggle(id)}
                  />
                )
              })}
              {shown.length > page.length && (
                <button
                  type="button"
                  className="hud-btn hud-btn--ghost xd-prep__more"
                  onClick={() => setLimit((value) => value + PICK_PAGE)}
                >
                  显示更多（{page.length} / {shown.length}）
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="xd-prep__side hud-plate">
          <div className="xd-prep__scroll">
            <h2 className="xd-prep__map">{map.name}</h2>

            {/* 点数分配放最上面：它决定哪些卡能带 */}
            <section className="xd-alloc" aria-label="分配点数">
              <div className="xd-alloc__head">
                <span>分配点数</span>
                <b className={`hud-num ${over ? "is-over" : ""}`}>
                  {cost} / {points}
                </b>
              </div>
              <div
                className={`hud-meter ${meterTone}`}
                role="progressbar"
                aria-label="点数花费"
                aria-valuemin={0}
                aria-valuemax={points}
                aria-valuenow={cost}
              >
                <i style={{ width: `${costPct}%` }} />
              </div>
              <div className="xd-alloc__row">
                <span>上场卡槽</span>
                <div className="hud-seg hud-seg--sm" data-sfx="tick">
                  {Array.from(
                    { length: maxSlots - minSlots + 1 },
                    (_, i) => minSlots + i
                  ).map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={alloc.slots === n}
                      disabled={teamLocked}
                      data-over={costOf({ slots: n }) > points || undefined}
                      title={`选这档共 ${costOf({ slots: n })} 点`}
                      onClick={() => changeAlloc({ slots: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="xd-alloc__row">
                <span>AP 上限</span>
                <div className="hud-seg hud-seg--sm" data-sfx="tick">
                  {[false, true].map((up) => (
                    <button
                      key={String(up)}
                      type="button"
                      disabled={teamLocked}
                      aria-pressed={alloc.apUpgrade === up}
                      data-over={
                        costOf({ apUpgrade: up }) > points || undefined
                      }
                      title={`选这档共 ${costOf({ apUpgrade: up })} 点`}
                      onClick={() => changeAlloc({ apUpgrade: up })}
                    >
                      {up ? UPGRADED_AP_MAX : BASE_AP_MAX}
                    </button>
                  ))}
                </div>
              </div>
              <div className="xd-alloc__row xd-alloc__row--wrap">
                <span>稀有度权限</span>
                <div className="hud-seg hud-seg--sm" data-sfx="tick">
                  {RARITY_STEPS.map((rarity) => (
                    <button
                      key={rarity}
                      type="button"
                      disabled={teamLocked}
                      aria-pressed={alloc.maxRarity === rarity}
                      data-over={
                        costOf({ maxRarity: rarity }) > points || undefined
                      }
                      title={`${rarityName(rarity, getLocale())}：选这档共 ${costOf({ maxRarity: rarity })} 点`}
                      onClick={() => changeAlloc({ maxRarity: rarity })}
                    >
                      {RARITY_SHORT[rarity]}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="xd-team" aria-label="带的卡">
              <div className="xd-alloc__head">
                <span>带的卡</span>
                <b className="hud-num" aria-live="polite">
                  {pickedIds.length} / {map.deckSize}
                </b>
              </div>
              <PickSlots
                slots={map.deckSize}
                cards={picked}
                byId={cards}
                onTap={toggle}
                className="xd-prep__slots"
                style={{ "--cols": pickCols(map.deckSize) } as CSSProperties}
              />
              <p className="xd-prep__tip">
                <HudIcon name="arrow-left" />
                从左边卡池或桌上拖卡到格子里，拖到别的格子换位置
              </p>
              <p className="xd-prep__note">
                总战力{" "}
                <b className="hud-num">{totalPower.toLocaleString("en-US")}</b>{" "}
                BP · 预计开场 HP{" "}
                <b className="hud-num">{baseHp.toLocaleString("en-US")}</b>
                （按战力前 {alloc.slots} 张估算，上场的卡每场战斗前再选）
              </p>
              <div className="xd-aside__row">
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  disabled={!rows || teamLocked}
                  onClick={oneClick}
                >
                  <HudIcon name="sparkle" />
                  一键配队
                </button>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm hud-btn--ghost"
                  disabled={teamLocked || pickedIds.length === 0}
                  onClick={() => setPicked(makeCardSlots(map.deckSize))}
                >
                  清空
                </button>
              </div>
              {addToDeck && (
                <ConfirmBar
                  message={`本次出征要带 ${map.deckSize} 张卡。向主卡组的空槽补入 ${addToDeck.extra.length} 张卡？原有卡不会移动。`}
                  confirmLabel="补入主卡组"
                  busy={busy}
                  onCancel={() => {
                    if (!busy) setAddToDeck(null)
                  }}
                  onConfirm={() => void confirmDeck()}
                />
              )}
            </section>

            <p className="xd-prep__note">
              出征期间带去的卡锁定：不能出售或分解，强化不生效。
            </p>
          </div>
          {/* 出征按钮钉在底部：上面内容再多也不会被挤出去 */}
          <div className="xd-prep__foot">
            {!short && rows && deckSet.size < map.deckSize && (
              <div className="xd-prep__short" role="note">
                <p>
                  出征只能带主卡组里的卡，主卡组现在有{" "}
                  <b className="hud-num">{deckSet.size}</b> 张，这张图要带{" "}
                  <b className="hud-num">{map.deckSize}</b>{" "}
                  张。去配队自己挑，或用一键配队向空槽补卡。
                </p>
                <div className="xd-aside__row">
                  <button
                    type="button"
                    className="hud-btn hud-btn--sm hud-btn--ghost"
                    disabled={teamLocked}
                    onClick={() => panel.open("deck")}
                  >
                    <HudIcon name="deck" />
                    去配队
                  </button>
                  <button
                    type="button"
                    className="hud-btn hud-btn--sm"
                    disabled={teamLocked}
                    onClick={oneClick}
                  >
                    <HudIcon name="sparkle" />
                    一键配队
                  </button>
                </div>
              </div>
            )}
            {short && (
              <div className="xd-prep__short" role="note">
                <p>
                  这张图要带 <b className="hud-num">{map.deckSize}</b>{" "}
                  张卡，你手上能带的只有 <b className="hud-num">{freeCount}</b>{" "}
                  张。回桌面按发牌机再开一包，开出来的卡直接进卡册。
                </p>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={panel.close}
                >
                  回桌面开包
                </button>
              </div>
            )}
            {!map.startable && map.lockedReason && (
              <p className="xd-aside__error" role="alert">
                {map.lockedReason}
              </p>
            )}
            {error && (
              <p className="xd-aside__error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="hud-btn hud-btn--primary hud-btn--lg hud-btn--block"
              data-tutorial-id="expedition-start"
              disabled={!canStart}
              onClick={() => void start()}
            >
              {busy
                ? addToDeck
                  ? "正在补卡……"
                  : "正在出发……"
                : over
                  ? "点数超了"
                  : full
                    ? "出征"
                    : `还差 ${map.deckSize - pickedIds.length} 张`}
              {canStart && <HudIcon name="arrow-right" />}
            </button>
          </div>
        </aside>
      </div>
    </>
  )
}
