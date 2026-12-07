import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
} from "react"

import { playSfx } from "@/audio/sfx"
import { JobGlyph } from "@/card/CardFace"
import { JOB_LABEL, JOB_ORDER } from "@/card/data"
import { PoolFilters } from "@/desk/expedition/PoolFilters"
import {
  POOL_SORT_OPTIONS,
  rarityCounts,
  sortPool,
  toPoolRow,
  type PoolRow,
  type PoolSortKey,
} from "@/desk/expedition/poolRows"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { HudTitle, usePanel } from "@/desk/hud/HudPanel"
import { HudSelect } from "@/desk/hud/HudSelect"
import { CardDetail } from "@/desk/panels/cards/DeskCardDetail"
import {
  NO_FILTER,
  countryCounts,
  matchCardFilter,
  type CardFilter,
} from "@/desk/panels/cards/cardFilter"
import { ApiError, fetchDeck, type ApiUserCard } from "@/desk/session/api"
import {
  EXPEDITION_OFFER_EVENT,
  type ExpeditionOfferDetail,
} from "@/desk/session/events"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import { loadAllCards } from "@/desk/expedition/cards"
import { makeCardSlots, placeCard, removeCard, type CardSlots } from "@/desk/expedition/cardSlots"
import {
  PickCard,
  PickSlots,
  usePickLineup,
  type PickCardInfo,
} from "@/desk/expedition/PickBoard"
import { errorText } from "@/desk/expedition/util"
import { autoLineup } from "@choke/shared/auto-lineup"
import { DECK_SIZE } from "@choke/shared/config"

import { deckSaves, readDeck } from "./deckSession"

import "./deck-panel.css"

type Notify = (text: string, kind?: "info" | "success" | "error") => void

/** 卡池一次摆多少张，往下点「显示更多」再加 */
const PAGE = 24

/** 这张卡为什么放不进卡组：在售 / 出征中（服务端存卡组时也查这两样）；能放返回 undefined */
function blockOf(r: PoolRow): string | undefined {
  if (r.row.listed) return "在售"
  if (r.row.locked) return "出征中"
  return undefined
}

const EMPTY_SLOTS = makeCardSlots(DECK_SIZE)

const timeOf = (iso: string | null) => {
  const date = iso ? new Date(iso) : null
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
    : null
}

/**
 * 配队（桌上的卡套槽）：编排主卡组。远征出征只能从主卡组里带卡，所以这里是出征前的那一步。
 * 布局和远征准备页一样：左边卡池（搜索、排序、同一套筛选），右边 14 格卡组。
 * 点卡池里的卡放进下一个空格，点格子里的卡拿下；拖卡在格子之间换位置，拖回卡池拿下。
 * 改完自己存（停一会儿没再动就存），存不上留着改动给重试。
 */
export function DeckPanel({
  userId,
  notify,
}: {
  userId: string | null
  notify: Notify
}) {
  if (!userId) {
    return (
      <>
        <HudTitle icon="deck" name="配队" />
        <HudLogin
          icon="deck"
          title="登录后配队"
          text="从卡册里挑 14 张组成主卡组，出征时从这队里带人。"
        />
      </>
    )
  }
  return <DeckBuilder key={userId} userId={userId} notify={notify} />
}

function DeckBuilder({ userId, notify }: { userId: string; notify: Notify }) {
  const panel = usePanel()
  const rootRef = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<PoolRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const subscribe = useCallback(
    (listener: () => void) =>
      deckSaves.watch(userId, listener, (reason) =>
        notify(`卡组没存上：${errorText(reason)}。重开配队可重试。`, "error")
      ),
    [userId, notify]
  )
  const { saved, picked: draft, dirty, saving, supplementing, failure } = useSyncExternalStore(
    subscribe,
    () => deckSaves.read(userId)
  )
  const picked = draft ?? EMPTY_SLOTS
  const conflicted = failure?.reason instanceof ApiError && failure.reason.code === "deck_conflict"
  const [filter, setFilter] = useState<CardFilter>(NO_FILTER)
  const [onlyUsable, setOnlyUsable] = useState(false)
  const [sortKey, setSortKey] = useState<PoolSortKey>("power")
  const [sortDesc, setSortDesc] = useState(true)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const [detail, setDetail] = useState<ApiUserCard | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const leaving = useRef(false)

  useEffect(() => {
    const ctl = new AbortController()
    Promise.all([
      loadAllCards(userId, ctl.signal),
      deckSaves.read(userId).saved ? null : fetchDeck(userId, ctl.signal),
    ])
      .then(([cards, deck]) => {
        if (ctl.signal.aborted) return
        setRows(cards.rows.map(toPoolRow))
        setLoadError(null)
        if (deck) deckSaves.forUser(userId)?.initialize(readDeck(deck))
      })
      .catch((reason: unknown) => {
        if (!ctl.signal.aborted) setLoadError(errorText(reason))
      })
    return () => ctl.abort()
  }, [userId, reloadKey])

  const byId = useMemo(
    () => new Map((rows ?? []).map((r) => [r.row.userCardId, r])),
    [rows]
  )
  /** 卡组里有卡正在出征：服务端这时不让存卡组，整页只能看 */
  const marching = saved?.slots.filter((id) => id !== null && byId.get(id)?.row.locked).length ?? 0
  const frozen = marching > 0
  const pickedIds = useMemo(() => picked.filter((id) => id !== null), [picked])
  const full = pickedIds.length === DECK_SIZE

  useLayoutEffect(() => {
    if (rows) deckSaves.forUser(userId)?.setFrozen(frozen)
  }, [userId, rows, frozen])
  useLayoutEffect(
    () => () => {
      leaving.current = false
    },
    []
  )

  /** 编辑卡组都走这里：出征中改不了；改了就清掉上次的保存失败，重新排队存 */
  const edit = (next: CardSlots | ((current: CardSlots) => CardSlots)) => {
    if (!rows) return false
    if (frozen) {
      notify("卡组里有卡正在出征，远征结束后再改", "info")
      return false
    }
    return deckSaves.forUser(userId)?.edit(next) ?? false
  }

  // ---------- 卡池 ----------
  const rarities = useMemo(() => rarityCounts(rows ?? []), [rows])
  const countries = useMemo(
    () => countryCounts((rows ?? []).map((r) => r.row)),
    [rows]
  )
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const blocked = (r: PoolRow) => !!blockOf(r)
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
  }, [rows, filter, onlyUsable, query, sortKey, sortDesc])
  const page = shown.slice(0, limit)
  const filterBy = (apply: () => void) => {
    apply()
    setLimit(PAGE)
  }

  const cards = useMemo(() => {
    const out = new Map<number, PickCardInfo>()
    for (const r of rows ?? []) {
      out.set(r.row.userCardId, {
        id: r.row.userCardId,
        face: r.face,
        blocked: blockOf(r),
        meta: <span>BP {r.power.toLocaleString("en-US")}</span>,
      })
    }
    return out
  }, [rows])

  const explainBlocked = (r: PoolRow) =>
    notify(
      r.row.listed
        ? "这张卡正在市场挂单，先下架再放进卡组"
        : "这张卡正在出征中，远征结束后才能放进卡组",
      "info"
    )

  /** 点卡池里的卡：没放就补到下一个空格，放了就拿下 */
  const toggle = (id: number) => {
    const r = byId.get(id)
    if (!r) return
    if (picked.includes(id)) {
      if (edit((current) => removeCard(current, id))) playSfx("tick")
      return
    }
    if (blockOf(r)) return explainBlocked(r)
    if (full) {
      notify(`卡组最多 ${DECK_SIZE} 张：先拿下一张，或拖到格子上换下来`, "info")
      return
    }
    if (edit((current) => placeCard(current, id, current.indexOf(null)))) playSfx("deal")
  }

  // 拖放：卡池 ↔ 格子、格子之间换位（和远征准备页同一套）
  usePickLineup(rootRef, picked, (next) => void edit(next), frozen)

  // 桌上的卡拖到格子 / 卡池上：和从卡池拖进来一样
  const offerFromDesk = useEffectEvent((offer: ExpeditionOfferDetail) => {
    const r = byId.get(offer.userCardId)
    if (!r) {
      notify("这张卡不在卡册里了", "info")
      return
    }
    if (blockOf(r)) return explainBlocked(r)
    if (offer.slot === -1 && picked.includes(offer.userCardId)) return
    const to = offer.slot === -1 ? picked.indexOf(null) : offer.slot
    if (to < 0) {
      notify(`卡组最多 ${DECK_SIZE} 张：拖到有卡的格子上换下来`, "info")
      return
    }
    const placed = edit((current) => placeCard(current, offer.userCardId, to))
    if (placed) playSfx("deal")
  })
  useEffect(() => {
    const onOffer = (event: Event) =>
      offerFromDesk((event as CustomEvent<ExpeditionOfferDetail>).detail)
    window.addEventListener(EXPEDITION_OFFER_EVENT, onOffer)
    return () => window.removeEventListener(EXPEDITION_OFFER_EVENT, onOffer)
  }, [])

  /** 一键配队：按当前筛选从卡池里挑一队（职业搭配、品质、属性），之后可以逐张改 */
  const oneClick = () => {
    const pool = shown
      .filter((r) => !blockOf(r))
      .map((r) => ({
        key: r.row.userCardId,
        job: r.row.job,
        rarity: r.row.rarity,
        power: r.power,
        skillIds: r.skillIds,
      }))
    const chosen = autoLineup(pool, DECK_SIZE).map((pick) => pick.key)
    if (chosen.length === 0) {
      notify("当前筛选下没有能放进卡组的卡", "info")
      return
    }
    if (!edit(makeCardSlots(DECK_SIZE, chosen))) return
    playSfx("deal")
    notify(
      chosen.length < DECK_SIZE
        ? `只找到 ${chosen.length} 张能放的卡，先配上这些`
        : "已按当前筛选一键配队",
      chosen.length < DECK_SIZE ? "info" : "success"
    )
  }

  /** 去远征前先把没存的改动存上：远征准备页一打开就按服务端的卡组摆卡 */
  const goExpedition = async () => {
    if (leaving.current) return
    const account = deckSaves.forUser(userId)
    if (!account) return
    leaving.current = true
    const flushed = await account.flush()
    if (!leaving.current) return
    leaving.current = false
    if (!flushed) return
    const latest = account.read()
    if (latest.dirty || !latest.picked?.some((id) => id !== null)) return
    panel.open("battle")
  }

  const discard = async () => {
    const account = deckSaves.forUser(userId)
    if (!account) return
    const failed = account.read().failure
    try {
      const latest = conflicted ? readDeck(await fetchDeck(userId)) : undefined
      if (account.read().failure === failed) account.discard(latest)
    } catch (reason) {
      notify(errorText(reason), "error")
    }
  }

  // 卡上右键看详情（卡池和格子都行）
  const onContextMenu = (event: MouseEvent) => {
    const el = (event.target as Element).closest<HTMLElement>("[data-pick-id]")
    const r = el ? byId.get(Number(el.dataset.pickId)) : undefined
    if (!r) return
    event.preventDefault()
    setDetail(r.row)
  }

  // ---------- 右边的统计 ----------
  const pickedRows = pickedIds
    .map((id) => byId.get(id))
    .filter((r): r is PoolRow => r !== undefined)
  const totalPower = pickedRows.reduce((sum, r) => sum + r.power, 0)
  const jobCount = new Map<string, number>()
  for (const r of pickedRows)
    jobCount.set(r.row.job, (jobCount.get(r.row.job) ?? 0) + 1)

  const savedTime = timeOf(saved?.updatedAt ?? null)
  const status = saving
    ? "正在保存……"
    : dirty
      ? "有改动，马上保存"
      : savedTime
        ? `已保存 · ${savedTime}`
        : "还没保存过"

  return (
    <>
      <HudTitle
        icon="deck"
        name="配队"
        status={`主卡组 ${pickedIds.length} / ${DECK_SIZE}`}
      />
      <div
        ref={rootRef}
        className="xd-prep dk-prep"
        onContextMenu={onContextMenu}
      >
        <section className="xd-prep__pool hud-plate" aria-label="卡池">
          <div className="xd-prep__head">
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
            usableLabel="只看能放的"
            usableTitle="藏起在售、出征中的卡"
            onChange={(patch) =>
              filterBy(() => setFilter({ ...filter, ...patch }))
            }
            onClearQuery={() => filterBy(() => setQuery(""))}
            onOnlyUsable={(on) => filterBy(() => setOnlyUsable(on))}
          />
          {loadError && !rows ? (
            <div className="hud-empty" role="alert">
              <HudIcon name="warn" />
              <span>{loadError}</span>
              <button
                type="button"
                className="hud-btn hud-btn--sm"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                再取一次
              </button>
            </div>
          ) : rows === null ? (
            <div className="hud-empty" role="status">
              <span>正在翻卡册……</span>
            </div>
          ) : rows.length === 0 ? (
            <div className="hud-empty" role="status">
              <HudIcon name="album" />
              <span>卡册还是空的，回桌面按发牌机开一包。</span>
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
                    label={`${r.row.name}，战力 ${r.power}${order ? `，在卡组第 ${order} 格` : ""}`}
                    onClick={() => toggle(id)}
                  />
                )
              })}
              {shown.length > page.length && (
                <button
                  type="button"
                  className="hud-btn hud-btn--ghost xd-prep__more"
                  onClick={() => setLimit((value) => value + PAGE)}
                >
                  显示更多（{page.length} / {shown.length}）
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="xd-prep__side hud-plate">
          <div className="xd-prep__scroll">
            <h2 className="xd-prep__map">主卡组</h2>

            <section className="xd-team" aria-label="卡组">
              <div className="xd-alloc__head">
                <span>卡组</span>
                <b className="hud-num" aria-live="polite">
                  {pickedIds.length} / {DECK_SIZE}
                </b>
              </div>
              <PickSlots
                slots={DECK_SIZE}
                cards={picked}
                byId={cards}
                onTap={toggle}
                className="xd-prep__slots dk-slots"
                style={{ "--cols": 7 } as CSSProperties}
              />
              <p className="xd-prep__tip">
                <HudIcon name="arrow-left" />
                从左边卡池或桌上拖卡进格子，拖到别的格子换位置；右键卡看详情
              </p>
              <div className="dk-stats">
                <p className="xd-prep__note">
                  总战力{" "}
                  <b className="hud-num">
                    {totalPower.toLocaleString("en-US")}
                  </b>{" "}
                  BP
                </p>
                <ul className="dk-jobs" aria-label="职业分布">
                  {JOB_ORDER.map((job) => {
                    const count = jobCount.get(job) ?? 0
                    return (
                      <li
                        key={job}
                        data-empty={count === 0 || undefined}
                        title={`${JOB_LABEL[job]} ${count} 张`}
                      >
                        <JobGlyph job={job} />
                        <span>{JOB_LABEL[job]}</span>
                        <b className="hud-num">{count}</b>
                      </li>
                    )
                  })}
                </ul>
              </div>
              <div className="xd-aside__row">
                <button
                  type="button"
                  className="hud-btn hud-btn--sm"
                  disabled={!rows || frozen || supplementing}
                  onClick={oneClick}
                >
                  <HudIcon name="sparkle" />
                  一键配队
                </button>
                <button
                  type="button"
                  className="hud-btn hud-btn--sm hud-btn--ghost"
                  disabled={pickedIds.length === 0 || frozen || supplementing}
                  onClick={() => setConfirmClear(true)}
                >
                  清空
                </button>
              </div>
              {confirmClear && (
                <ConfirmBar
                  message={`把 ${pickedIds.length} 张卡都拿出卡组？卡还在卡册里。`}
                  confirmLabel="清空"
                  danger
                  onCancel={() => setConfirmClear(false)}
                  onConfirm={() => {
                    setConfirmClear(false)
                    if (edit(makeCardSlots(DECK_SIZE))) playSfx("tick")
                  }}
                />
              )}
            </section>

            <p className="xd-prep__note">
              出征只能带主卡组里的卡：远征准备页从这 {DECK_SIZE}{" "}
              张里挑这一趟要带的。一键配队按左边当前的筛选来挑。
            </p>
          </div>

          <div className="xd-prep__foot">
            {frozen && (
              <p className="dk-save" role="note">
                <HudIcon name="lock" />
                卡组里有 {marching} 张卡正在出征，远征结算后才能改卡组。
              </p>
            )}
            {failure ? (
              <div className="dk-save dk-save--bad" role="alert">
                <HudIcon name="warn" />
                <span>没存上：{errorText(failure.reason)}</span>
                {!conflicted && (
                  <button
                    type="button"
                    className="hud-btn hud-btn--sm"
                    disabled={frozen}
                    onClick={() => void deckSaves.forUser(userId)?.flush()}
                  >
                    重试
                  </button>
                )}
                <button
                  type="button"
                  className="hud-btn hud-btn--sm hud-btn--ghost"
                  onClick={() => void discard()}
                >
                  {conflicted ? "放弃草稿并刷新" : "改回去"}
                </button>
              </div>
            ) : (
              !frozen && (
                <p
                  className="dk-save"
                  role="status"
                  data-dirty={dirty || saving || undefined}
                >
                  <HudIcon name={dirty || saving ? "refresh" : "check"} />
                  {status}
                </p>
              )
            )}
            <button
              type="button"
              className="hud-btn hud-btn--primary hud-btn--lg hud-btn--block"
              disabled={!rows || pickedIds.length === 0 || saving || supplementing || (frozen && dirty)}
              onClick={() => void goExpedition()}
            >
              带这队去远征
              <HudIcon name="arrow-right" />
            </button>
          </div>
        </aside>
      </div>
      {detail && (
        <CardDetail
          key={detail.userCardId}
          hud
          card={detail}
          userId={userId}
          onClose={() => setDetail(null)}
          onDismantled={(id) => {
            deckSaves.forUser(userId)?.remove(id)
            setRows((current) => current?.filter((row) => row.row.userCardId !== id) ?? null)
          }}
          onChanged={() => setReloadKey((key) => key + 1)}
        />
      )}
    </>
  )
}
