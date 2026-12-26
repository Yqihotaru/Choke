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
import { ApiError } from "@/desk/session/api"
import {
  NO_FILTER,
  countryCounts,
  matchCardFilter,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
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
  toExpeditionRow,
  type PoolRow,
  type PoolSortKey,
} from "@/desk/expedition/poolRows"
import { RunSettlement } from "@/expedition/settle/RunSettlement"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { DeskStage } from "@/desk/hud/DeskStage"
import { usePanel } from "@/desk/hud/HudPanel"
import { HudSelect } from "@/desk/hud/HudSelect"
import { startExpedition, type MapListing } from "@/expedition/api"
import { loadCardPages } from "@/desk/expedition/cards"
import { Lobby } from "@/desk/expedition/Lobby"
import { CardDetail } from "@/desk/panels/cards/DeskCardDetail"
import { fetchUserCards, type ApiUserCard } from "@/desk/session/api"
import {
  defaultAllocation,
  restorePrep,
  savePrep,
} from "@/desk/expedition/memory"
import {
  makeCardSlots,
  placeCard,
  removeCard,
} from "@/desk/expedition/cardSlots"
import { computeLineupHp } from "@/expedition/metrics"
import {
  PickCard,
  PickSlots,
  pickCols,
  usePickLineup,
  type PickCardInfo,
} from "@/desk/expedition/PickBoard"
import { errorText } from "@/desk/expedition/util"
import {
  autoLineup,
  lineupGaps,
  suggestLineupFix,
  type AutoCard,
  type LineupFix,
} from "@choke/shared/auto-lineup"
import { HoverTip } from "@/components/HoverTip"
import { useT, translate } from "@/i18n/messages"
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
  const t = useT()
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
      <DeskStage tag={t("desk.battle.stageTag")} en="EXPEDITION">
        <div className="ds-card">
          <HudLogin
            icon="battle"
            title={t("desk.battle.loginToStart")}
            text={t("desk.battle.introText")}
          />
        </div>
    </DeskStage>
    )
  }

  if (run.screen.name === "settled") {
    const { recap } = run.screen
    const again = run.maps?.find((map) => map.id === recap.mapId && map.startable)
    return (
      <DeskStage tag={t("desk.battle.stageTag")} en="EXPEDITION" title={t("desk.battle.settleTitle")}>
        <RunSettlement
          recap={recap}
          skin="desk"
          onAgain={
            again &&
            (() => {
              setPreparing(again)
              run.closeSettlement()
            })
          }
          onDone={() => {
            playSfx("flip")
            run.closeSettlement()
          }}
        />
    </DeskStage>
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
    <DeskStage
      tag={t("desk.battle.stageTag")}
      en="EXPEDITION"
      title={t("desk.battle.mapTable")}
      extra={
        run.current
          ? t("desk.battle.inProgress", { name: run.current.map.name })
          : maps
            ? t("desk.battle.mapCount", { length: maps.length })
            : t("desk.battle.loading")
      }
    >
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
                ? t("desk.battle.abandonWarn")
                : run.current.atEnd
                  ? t("desk.battle.clearSettle")
                  : t("desk.battle.earlySettle")
            }
            confirmLabel={confirm === "abandon" ? t("desk.battle.confirmAbandon") : t("desk.battle.settle")}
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
    </DeskStage>
  )
}

type Row = PoolRow

const toAutoCard = (r: Row): AutoCard => ({
  key: r.row.userCardId,
  job: r.row.job,
  rarity: r.row.rarity,
  power: r.power,
  skillIds: r.skillIds,
})

function lineupIds(rows: readonly Row[], size: number, fieldSize: number): number[] {
  return autoLineup(rows.map(toAutoCard), size, {}, { fieldSize }).map(
    ({ key }) => key
  )
}

/** 这张卡为什么带不了：在售 / 出征中 / 超出稀有度权限；能带返回 undefined */
function blockOf(r: Row, alloc: ExpeditionAllocation): string | undefined {
  if (r.row.listed) return translate(getLocale(), "desk.battle.statusListed")
  if (r.row.locked) return translate(getLocale(), "desk.battle.statusOnExpedition")
  if (!cardAllowed(alloc, { rarity: r.row.rarity, isHero: r.isHero }))
    return translate(getLocale(), "desk.battle.aboveRarityLimit")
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
  const t = useT()
  const [{ rows, byId }, setPool] = useState(() => ({
    rows: null as Row[] | null,
    byId: new Map<number, Row>(),
  }))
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
  const [detailCard, setDetailCard] = useState<ApiUserCard | null>(null)
  const openDetail = async (id: number) => {
    const row = byId.get(id)
    if (!row) return
    try {
      const res = await fetchUserCards(userId, { q: row.row.name, limit: 60 })
      const hit = res.rows.find((c) => c.userCardId === id)
      if (hit) setDetailCard(hit)
    } catch {
      /* 忽略瞬时拉取失败 */
    }
  }
  const [busy, setBusy] = useState(false)
  const teamLocked = busy
  const [error, setError] = useState<string | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)

  const points = totalPoints(level)
  useEffect(() => {
    const ctl = new AbortController()
    loadCardPages(userId, toExpeditionRow, ctl.signal)
      .then((cards) => {
        if (ctl.signal.aborted) return
        const index = new Map<number, Row>()
        for (const r of cards.rows) index.set(r.row.userCardId, r)
        const memory = restorePrep(
          userId,
          map.deckSize,
          points,
          (id, allocation) => {
            const r = index.get(id)
            return r !== undefined && !blockOf(r, fitSlots(allocation))
          }
        )
        setPool({ rows: cards.rows, byId: index })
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

  const pickedIds = useMemo(() => picked.filter((id) => id !== null), [picked])
  const allowed = (a: ExpeditionAllocation, r: Row) =>
    cardAllowed(a, { rarity: r.row.rarity, isHero: r.isHero })
  const blockedOf = (r: Row) => blockOf(r, alloc)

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
      notify(t("desk.battle.limitLowered", { removed }), "info")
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
    // 带不了的卡（在售 / 出征中 / 超出权限）排到最后，能带的卡留在前面
    const blocked = (r: Row) => !!blockOf(r, alloc)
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
  }, [rows, filter, onlyUsable, query, sortKey, sortDesc, alloc])
  const page = shown.slice(0, limit)
  const filterBy = (apply: () => void) => {
    apply()
    setLimit(PICK_PAGE)
  }

  const pickedRows = pickedIds
    .map((id) => byId.get(id))
    .filter((r): r is Row => r !== undefined)
  // 保留全量筛选和配队，只为已显示的卡和槽位中的卡创建展示内容。
  const cards = new Map<number, PickCardInfo>()
  for (const r of [...page, ...pickedRows]) {
    cards.set(r.row.userCardId, {
      id: r.row.userCardId,
      face: r.face,
      blocked: blockOf(r, alloc),
      meta: (
        <>
          <span>BP {r.power.toLocaleString("en-US")}</span>
          <span>HP {r.hp.toLocaleString("en-US")}</span>
        </>
      ),
    })
  }

  const explainBlocked = (r: Row) =>
    notify(
      r.row.listed
        ? t("desk.battle.cardListedWarn")
        : r.row.locked
          ? t("desk.battle.cardOnExpedition")
          : t("desk.battle.raiseLimitHint"),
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
      notify(t("desk.battle.deckFullSwap", { deckSize: map.deckSize }), "info")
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
      notify(t("desk.battle.cardNotInAlbum"), "info")
      return
    }
    if (blockedOf(r)) return explainBlocked(r)
    if (offer.slot === -1 && picked.includes(offer.userCardId)) return
    const to = offer.slot === -1 ? picked.indexOf(null) : offer.slot
    if (to < 0) {
      notify(t("desk.battle.deckFullDropSwap", { deckSize: map.deckSize }), "info")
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

  /** 按当前列表（已过滤）直接搭配出战阵容 */
  const oneClick = () => {
    if (!rows || teamLocked) return
    const want = map.deckSize
    const canTake = (r: Row) =>
      !r.row.listed && !r.row.locked && allowed(alloc, r)
    const candidates = shown.filter(canTake)
    if (candidates.length < want) {
      notify(
        t("desk.battle.notEnoughPicks", { length: candidates.length, want }),
        "info"
      )
      return
    }
    setPicked(makeCardSlots(want, lineupIds(candidates, want, alloc.slots)))
    notify(t("desk.battle.lineupSet"), "success")
  }

  const totalPower = pickedRows.reduce((sum, r) => sum + r.power, 0)
  const mainFaces = [...pickedRows]
    .sort((a, b) => b.power - a.power)
    .slice(0, alloc.slots)
    .map((r) => r.face)
  const baseHp = computeLineupHp(mainFaces, 1).max
  const full = pickedIds.length >= alloc.slots && pickedIds.length <= map.deckSize

  /** 体检：只看前 alloc.slots 格（一键配队把上场的卡排在前面），上场没配满不下结论 */
  const lineupCheck = useMemo(() => {
    const fieldRows = picked
      .slice(0, alloc.slots)
      .map((id) => (id === null ? undefined : byId.get(id)))
    if (fieldRows.length === 0 || fieldRows.some((r) => r === undefined)) return []
    const field = (fieldRows as Row[]).map(toAutoCard)
    const bench = picked
      .slice(alloc.slots)
      .flatMap((id) => (id === null ? [] : [byId.get(id)]))
      .filter((r): r is Row => r !== undefined)
      .map(toAutoCard)
    const gaps = lineupGaps(field, bench)
    if (gaps.length === 0) return []
    const pool = (rows ?? [])
      .filter((r) => !r.row.listed && !r.row.locked && cardAllowed(alloc, { rarity: r.row.rarity, isHero: r.isHero }))
      .map(toAutoCard)
    return gaps.map((gap) => {
      const fix = suggestLineupFix(pool, field, bench, gap.id)
      return {
        gap,
        fix,
        outName: fix ? (byId.get(fix.outKey)?.face.name ?? "") : "",
        inName: fix ? (byId.get(fix.inKey)?.face.name ?? "") : "",
      }
    })
  }, [alloc, byId, picked, rows])
  const fieldReady = picked.slice(0, alloc.slots).every((id) => id !== null)

  /** 体检的一键换人：上场里的那张和建议的卡对调；建议的卡原本在替补就互换位置 */
  const applyFix = (fix: LineupFix) => {
    if (teamLocked) return
    const outSlot = picked.indexOf(fix.outKey)
    if (outSlot < 0) return
    const inSlot = picked.indexOf(fix.inKey)
    setPicked((current) =>
      current.map((id, index) =>
        index === outSlot ? fix.inKey : index === inSlot ? fix.outKey : id
      )
    )
    playSfx("tick")
    notify(t("prep.check.fixed"), "success")
  }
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
        notify(t("desk.battle.runElsewhere"), "info")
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
    <DeskStage tag={t("desk.battle.stageTag")} en="EXPEDITION" title={head} subtitle={t("desk.battle.prepSubtitle")}>
      {/* 卡池和右栏之间的缝也能拖板子（data-window-grip 只认 .xd-prep 自己） */}
      <div ref={rootRef} className="xd-prep" data-window-grip>
        <section className="xd-prep__pool hud-plate" aria-label={t("desk.battle.poolAria")}>
          <div className="xd-prep__head">
            <button
              type="button"
              className="hud-btn hud-btn--sm hud-btn--ghost"
              disabled={busy}
              data-sfx="none"
              onClick={onBack}
            >
              <HudIcon name="arrow-left" />
              {t("desk.battle.mapTable")}
            </button>
            <label className="hud-search xd-prep__search">
              <HudIcon name="search" />
              <input
                className="hud-input"
                value={query}
                maxLength={64}
                onChange={(event) =>
                  filterBy(() => setQuery(event.target.value))
                }
                placeholder={t("desk.battle.searchPlayer")}
                aria-label={t("desk.battle.searchPlayer")}
              />
            </label>
            <HudSelect
              label={t("desk.battle.sortBy")}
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
                  ? t("desk.battle.sortToLowToHigh")
                  : t("desk.battle.sortToHighToLow")
              }
              title={sortDesc ? t("desk.battle.highToLow") : t("desk.battle.lowToHigh")}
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
              <span>{t("desk.battle.flippingAlbum")}</span>
            </div>
          ) : (
            <div
              className="xp-pickpool xd-prep__grid"
              data-card-drop="pick"
              data-pick-slot={-1}
            >
              {page.length === 0 && (
                <p className="xd-prep__more hud-muted">{t("desk.battle.noMatchingCards")}</p>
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
                    label={t("desk.battle.memberAria", { name: r.row.name, power: r.power, hp: r.hp, order: order ? t("desk.battle.memberSlot", { order }) : "" })}
                    onClick={() => toggle(id)}
                    onDetail={() => void openDetail(id)}
                  />
                )
              })}
              {shown.length > page.length && (
                <button
                  type="button"
                  className="hud-btn hud-btn--ghost xd-prep__more"
                  onClick={() => setLimit((value) => value + PICK_PAGE)}
                >
                  {t("desk.battle.showMore", { length: page.length, length2: shown.length })}
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="xd-prep__side hud-plate">
          <div className="xd-prep__scroll">
            <h2 className="xd-prep__map">{map.name}</h2>

            {/* 点数分配放最上面：它决定哪些卡能带 */}
            <section className="xd-alloc" aria-label={t("desk.battle.allocPoints")}>
              <div className="xd-alloc__head">
                <span>{t("desk.battle.allocPoints")}</span>
                <b className={`hud-num ${over ? "is-over" : ""}`}>
                  {cost} / {points}
                </b>
              </div>
              <div
                className={`hud-meter ${meterTone}`}
                role="progressbar"
                aria-label={t("desk.battle.pointCosts")}
                aria-valuemin={0}
                aria-valuemax={points}
                aria-valuenow={cost}
              >
                <i style={{ width: `${costPct}%` }} />
              </div>
              <div className="xd-alloc__row">
                <span>{t("desk.battle.activeSlots")}</span>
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
                      title={t("desk.battle.tierCost", { costOf: costOf({ slots: n }) })}
                      onClick={() => changeAlloc({ slots: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="xd-alloc__row">
                <span>{t("desk.battle.apCap")}</span>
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
                      title={t("desk.battle.tierCost", { costOf: costOf({ apUpgrade: up }) })}
                      onClick={() => changeAlloc({ apUpgrade: up })}
                    >
                      {up ? UPGRADED_AP_MAX : BASE_AP_MAX}
                    </button>
                  ))}
                </div>
              </div>
              <div className="xd-alloc__row xd-alloc__row--wrap">
                <span>{t("desk.battle.rarityLimit")}</span>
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
                      title={t("desk.battle.rarityTierCost", { rarity: rarityName(rarity, getLocale()), costOf: costOf({ maxRarity: rarity }) })}
                      onClick={() => changeAlloc({ maxRarity: rarity })}
                    >
                      {RARITY_SHORT[rarity]}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="xd-team" aria-label={t("desk.battle.yourSquad")}>
              <div className="xd-alloc__head">
                <span>{t("desk.battle.yourSquad")}</span>
                <b className="hud-num" aria-live="polite">
                  {pickedIds.length} / {map.deckSize}
                </b>
              </div>
              <PickSlots
                slots={map.deckSize}
                cards={picked}
                byId={cards}
                onTap={toggle}
                onDetail={(id) => void openDetail(id)}
                className="xd-prep__slots"
                style={{ "--cols": pickCols(map.deckSize) } as CSSProperties}
              />
              <p className="xd-prep__tip">
                <HudIcon name="arrow-left" />
                {t("desk.battle.dragTip")}
              </p>
              <p className="xd-prep__note">
                {t("desk.battle.totalPower")}
                <b className="hud-num">{totalPower.toLocaleString("en-US")}</b>{t("desk.battle.bpEstHp")}
                <b className="hud-num">{baseHp.toLocaleString("en-US")}</b>
                {t("desk.battle.estimateNote", { slots: alloc.slots })}
              </p>
              {fieldReady && pickedIds.length > 0 && (
                <div className="xd-check" aria-label={t("prep.check.title")}>
                  {lineupCheck.length === 0 ? (
                    <p className="xd-check__ok">
                      <HudIcon name="check" />
                      <span>{t("prep.check.ok")}</span>
                    </p>
                  ) : (
                    <ul className="xd-check__list">
                      {lineupCheck.map(({ gap, fix, outName, inName }) => (
                        <li key={gap.id} className="xd-check__line">
                          <HoverTip
                            className="xd-check__tip"
                            side="bottom"
                            align="start"
                            tip={
                              <>
                                <strong>{t(`prep.check.${gap.id}`, { n: gap.count })}</strong>
                                <span>{t(`prep.check.${gap.id}.tip`, { n: gap.count })}</span>
                              </>
                            }
                          >
                            <span className="xd-check__msg" tabIndex={0}>
                              <HudIcon name="warn" />
                              <span>{t(`prep.check.${gap.id}`, { n: gap.count })}</span>
                            </span>
                          </HoverTip>
                          {fix ? (
                            <HoverTip
                              side="bottom"
                              align="end"
                              tip={<span>{t("prep.check.fix.tip", { out: outName, in: inName })}</span>}
                            >
                              <button
                                type="button"
                                className="xd-check__fix"
                                disabled={teamLocked}
                                onClick={() => applyFix(fix)}
                              >
                                {t("prep.check.fix")}
                              </button>
                            </HoverTip>
                          ) : (
                            <HoverTip side="bottom" align="end" tip={<span>{t("prep.check.noFix")}</span>}>
                              <span className="xd-check__nofix" tabIndex={0}>
                                {t("prep.check.noFix.short")}
                              </span>
                            </HoverTip>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="xd-aside__row">
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  disabled={!rows || teamLocked}
                  onClick={oneClick}
                >
                  <HudIcon name="sparkle" />
                  {t("desk.battle.autoLineup")}
                </button>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm hud-btn--ghost"
                  disabled={teamLocked || pickedIds.length === 0}
                  onClick={() => setPicked(makeCardSlots(map.deckSize))}
                >
                  {t("desk.battle.clear")}
                </button>
              </div>
            </section>

            <p className="xd-prep__note">
              {t("desk.battle.lockNote")}
            </p>
          </div>
          {/* 出征按钮钉在底部：上面内容再多也不会被挤出去 */}
          <div className="xd-prep__foot">
            {short && (
              <div className="xd-prep__short" role="note">
                <p>
                  {t("desk.battle.shortLead")} <b className="hud-num">{map.deckSize}</b>{t("desk.battle.shortMid")} <b className="hud-num">{freeCount}</b>{t("desk.battle.shortTail")}
                </p>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  onClick={panel.close}
                >
                  {t("desk.battle.backToOpen")}
                </button>
              </div>
            )}
            {full && pickedIds.length < map.deckSize && (
              <p className="xd-prep__note">
                {t("prep.warn.benchShort", { n: pickedIds.length - alloc.slots, max: map.deckSize - alloc.slots })}
              </p>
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
              data-telemetry="expedition.start"
              disabled={!canStart}
              onClick={() => void start()}
            >
              {busy
                ? t("desk.battle.settingOut")
                : over
                  ? t("desk.battle.overPoints")
                  : full
                    ? t("desk.battle.setOut")
                    : t("desk.battle.needMore", { deckSize: Math.max(1, alloc.slots - pickedIds.length) })}
              {canStart && <HudIcon name="arrow-right" />}
            </button>
          </div>
        </aside>
      </div>
      {detailCard && (
        <CardDetail
          hud
          card={detailCard}
          userId={userId}
          onClose={() => setDetailCard(null)}
        />
      )}
    </DeskStage>
  )
}
