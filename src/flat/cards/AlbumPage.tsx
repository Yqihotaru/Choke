import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react"
import { GiNotebook } from "react-icons/gi"
import { RARITIES } from "@/card/types"
import { GameCardFace } from "@/card/GameCardFace"
import { loadAllCards } from "@/desk/expedition/cards"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { matchCardFilter } from "@/desk/panels/cards/cardFilter"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import { dismantleCardsBatch, fetchDeck, fetchRecycleQuota, fetchUserCards, recycleCards, toFace, type ApiUserCard } from "@/desk/session/api"
import { fetchCurrentExpedition } from "@/flat/expedition/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { ListCardDialog } from "@/flat/market/ListCardDialog"
import { refreshQuests } from "@/flat/quests/store"
import { OWN_LISTINGS_PATH, useRouteSearch } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { shardName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { featureLockHint } from "@/tutorial/unlocks"
import { dismantleCoins, essenceOf, npcRecycleValue, NPC_RECYCLE_DAILY_LIMIT } from "@choke/shared/economy"
import { ITEMS, SHARD_ITEMS, SHARDS_PER_DISMANTLE, shardItemId, type ItemStack } from "@choke/shared/items"
import { breakthroughCoinCost, expToNext, isHeroCardId, levelCap } from "@choke/shared/progression"
import { CardPageTabs, CardPager, useOwnedCardGrid } from "./CardPages"
import { OwnedCardToolbar, useOwnedCardLibrary } from "./OwnedCardLibrary"
import "./album.css"

type Operation = "dismantle" | "recycle"
const VERB: Record<Operation, MessageKey> = { dismantle: "album.verb.dismantle", recycle: "album.verb.recycle" }
const BATCH_MAX = 60

function rewardText(stacks: readonly ItemStack[], essence: number, coins: number, t: Translate, locale: Locale) {
  const counts = new Map<ItemStack["itemId"], number>()
  for (const { itemId, count } of stacks) {
    counts.set(itemId, (counts.get(itemId) ?? 0) + count)
  }
  const labels = [...counts].map(([id, count]) => `${shardName(ITEMS[id].rarity, ITEMS[id].name, locale)} ×${count}`)
  if (coins) labels.push(t("album.reward.coins", { n: coins }))
  if (essence) labels.push(t("album.reward.essence", { n: essence }))
  return labels.join(" · ")
}

function estimate(operation: Operation, rows: readonly ApiUserCard[], t: Translate, locale: Locale) {
  if (operation === "recycle") return t("album.reward.coins", { n: rows.reduce((sum, row) => sum + npcRecycleValue(row.rarity, row.level, row.exp, false), 0) })
  return rewardText(
    rows.map(({ rarity }) => ({ itemId: shardItemId(rarity), count: SHARDS_PER_DISMANTLE })),
    rows.reduce((sum, row) => sum + essenceOf(row.rarity, row.foil), 0),
    rows.reduce((sum, row) => sum + dismantleCoins(row.rarity), 0),
    t,
    locale,
  )
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

function canUpgradeOrBreakthrough(row: ApiUserCard, expPool: number, coins: number): boolean {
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
  const listingMode = new URLSearchParams(useRouteSearch()).get("mode") === "list"
  const [onlyUpgradable, setOnlyUpgradable] = useState(false)
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)
  const [quickPage, setQuickPage] = useState(0)
  const quickMode = onlyUpgradable || onlyDuplicates

  const loadAll = useCallback((signal: AbortSignal) => loadAllCards(userId, signal), [userId])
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
  const loadQuota = useCallback((signal: AbortSignal) => fetchRecycleQuota(userId, signal), [userId])
  const quota = useResource(operation === "recycle" && !recycleLock ? loadQuota : null)
  const loadExpedition = useCallback((signal: AbortSignal) => fetchCurrentExpedition(userId, signal), [userId])
  const expedition = useResource(operation ? loadExpedition : null)
  const loadDeck = useCallback((signal: AbortSignal) => fetchDeck(userId, signal), [userId])
  const deck = useResource(operation ? loadDeck : null)
  const locked = new Set(expedition.data?.pool.map((card) => card.userCardId))
  const deckIds = useMemo(
    () => new Set(deck.data?.slots.flatMap((slot) => (slot.card ? [slot.card.userCardId] : [])) ?? []),
    [deck.data],
  )

  const quickFiltered = useMemo(() => {
    if (!quickMode || !allCards.data) return null
    const allRows = allCards.data.rows
    const counts = new Map<string, number>()
    if (onlyDuplicates) {
      for (const row of allRows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    }
    const q = library.search.trim().toLowerCase()
    const expPool = user.expPool ?? 0
    const coins = user.coins ?? 0
    const matched = allRows.filter((row) => {
      if (!matchCardFilter(library.view.filter, row, row.skillRefs.map((s) => s.skillId))) return false
      if (q && !row.name.toLowerCase().includes(q)) return false
      if (onlyUpgradable && !canUpgradeOrBreakthrough(row, expPool, coins)) return false
      if (onlyDuplicates && (counts.get(row.id) ?? 0) <= 1) return false
      return true
    })
    const sorted = [...matched]
    switch (library.view.sort) {
      case "recent":
        sorted.sort((a, b) => b.userCardId - a.userCardId)
        break
      case "rarity":
        sorted.sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || b.userCardId - a.userCardId)
        break
      case "pp":
        sorted.sort((a, b) => Number(b.pp ?? 0) - Number(a.pp ?? 0) || b.userCardId - a.userCardId)
        break
      case "name":
        sorted.sort((a, b) => a.name.localeCompare(b.name) || b.userCardId - a.userCardId)
        break
    }
    return sorted
  }, [quickMode, allCards.data, onlyDuplicates, onlyUpgradable, library.search, library.view, user.expPool, user.coins])

  const activeTotal = quickMode ? quickFiltered?.length : library.total
  const activePageCount = quickMode ? Math.max(1, Math.ceil((quickFiltered?.length ?? 0) / limit)) : pageCount
  const activePage = quickMode ? Math.min(quickPage, activePageCount - 1) : page
  const activeRows = quickMode
    ? quickFiltered?.slice(activePage * limit, (activePage + 1) * limit)
    : rows
  const activeError = quickMode ? allCards.error : error

  const cap = operation === "recycle" ? Math.min(quota.data?.remaining ?? 0, NPC_RECYCLE_DAILY_LIMIT) : BATCH_MAX
  const eligibleOnPage = activeRows?.filter((row) => !isHeroCardId(row.id) && !deckIds.has(row.userCardId) && !locked.has(row.userCardId)) ?? []
  const allOnPage = eligibleOnPage.length > 0 && eligibleOnPage.every((row) => selected.includes(row.userCardId))
  const cancelPage = allOnPage || (selected.length >= cap && eligibleOnPage.some((row) => selected.includes(row.userCardId)))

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
      operation === "recycle" ? fetchRecycleQuota(userId) : Promise.resolve(null),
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
    if (!operation || operationLock || inFlight.current || !selected.length || selected.length > cap || (confirm && !preview)) return
    inFlight.current = true
    setBusy(true)
    setNotice("")
    try {
      const fresh = await validateSelection()
      if (!confirm) {
        setPreview(fresh)
        return
      }
      if (preview && estimate(operation, fresh, t, locale) !== estimate(operation, preview, t, locale)) {
        setPreview(fresh)
        setNotice(t("album.err.rewardChanged"))
        return
      }
      const ids = fresh.map((row) => row.userCardId)
      let message: string
      if (operation === "recycle") {
        const result = await recycleCards(userId, ids)
        message = t("album.done.recycle", { n: result.recycledCount, coins: result.coinsGained })
        quota.reload()
      } else {
        const result = await dismantleCardsBatch(userId, ids)
        message = t("album.done.dismantle", { n: result.removedUserCardIds.length, rewards: rewardText(result.itemsGained, result.essenceGained, result.coinsGained, t, locale) })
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

  return <div className="fl-page fl-album">
    <header className="fl-page__head">
      <h1 className="fl-page__title">{t("nav.album")}</h1>
      <span className="fl-page__spacer" />
      <button className="bk-btn bk-btn--sm" type="button" disabled={busy || Boolean(dismantleLock && recycleLock)} title={dismantleLock && recycleLock ? dismantleLock : undefined}
        aria-pressed={Boolean(operation)} onClick={() => switchOperation(operation ? null : dismantleLock ? "recycle" : "dismantle")}>{operation ? t("album.batch.exit") : t("album.batch.enter")}</button>
    </header>
    <CardPageTabs />
    {listingMode && <div className="fl-card__head">
      <strong>{t("album.listing.title")}</strong>
      <Link className="fl-link" to={OWN_LISTINGS_PATH}>{t("album.listing.back")}</Link>
    </div>}
    <section className="fl-album-panel" aria-label={t("album.aria")}>
      <div className="fl-album-wallet" aria-label={t("album.wallet.expPool")}>
        <div className="fl-album-wallet__exp">
          <GiNotebook className="fl-album-wallet__icon" aria-hidden />
          <span className="fl-album-wallet__label">{t("album.wallet.expPool")}</span>
          <strong className="bk-num">{(user.expPool ?? 0).toLocaleString("en-US")} EXP</strong>
          <small>{t("album.wallet.expHint")}</small>
        </div>
        {user.items && (
          <div className="fl-album-wallet__shards" aria-label={t("album.wallet.shards")}>
            {SHARD_ITEMS.map((item) => {
              const count = user.items?.[item.id] ?? 0
              return (
                <span key={item.id} className="fl-album-shard" data-empty={count === 0 || undefined}>
                  <i style={{ "--shard-color": RARITY_COLOR[item.rarity] } as CSSProperties} aria-hidden />
                  <span>{rarityName(item.rarity, locale)}</span>
                  <b className="bk-num">×{count.toLocaleString("en-US")}</b>
                </span>
              )
            })}
          </div>
        )}
      </div>
      <OwnedCardToolbar library={library} />
      <div className="fl-album-quick" role="group" aria-label={t("cards.filter.more")}>
        <button
          type="button"
          className="bk-chip"
          aria-pressed={onlyUpgradable}
          onClick={() => { setOnlyUpgradable((v) => !v); setQuickPage(0) }}
        >
          {t("album.quick.upgradable")}
        </button>
        <button
          type="button"
          className="bk-chip"
          aria-pressed={onlyDuplicates}
          onClick={() => { setOnlyDuplicates((v) => !v); setQuickPage(0) }}
        >
          {t("album.quick.duplicates")}
        </button>
      </div>
      {operation && <div className="fl-album-batch" aria-label={t("album.batchAria")}>
        <p className="bk-note fl-album-protect-hint">{t("album.batch.protectHint")}</p>
        <div className="fl-album-actions">
          {(["dismantle", "recycle"] as const).map((op) => {
            const lock = op === "dismantle" ? dismantleLock : recycleLock
            return <button key={op} className="bk-btn" type="button" aria-pressed={operation === op} disabled={busy || Boolean(lock)} title={lock ?? undefined} onClick={() => { if (operation !== op) switchOperation(op) }}>{t(VERB[op])}</button>
          })}
          <span>{t("album.selected", { n: selected.length, cap })}</span>
          {operation === "recycle" && quota.data && <span>{t("album.quotaLeft", { n: quota.data.remaining, max: quota.data.dailyLimit })}</span>}
        </div>
        {operationLock && <span role="status">{operationLock}</span>}
        {operation === "recycle" && !operationLock && !quota.data && !quota.error && <span role="status">{t("album.quotaLoading")}</span>}
        {operation === "recycle" && quota.error && <div role="alert">{quota.error} <button type="button" className="bk-btn" onClick={quota.reload}>{t("album.retryQuota")}</button></div>}
        {expedition.error && <div role="alert">{t("album.expFail", { e: expedition.error })} <button type="button" className="bk-btn" onClick={expedition.reload}>{t("common.retry")}</button></div>}
        <div className="fl-album-actions">
          <button type="button" className="bk-btn" disabled={busy || Boolean(operationLock) || !eligibleOnPage.length || (!cancelPage && selected.length >= cap)} onClick={() => {
            setNotice("")
            const visible = new Set(eligibleOnPage.map((row) => row.userCardId))
            setSelected(cancelPage ? selected.filter((id) => !visible.has(id)) : [...new Set([...selected, ...visible])].slice(0, cap))
          }}>{cancelPage ? t("album.page.deselect") : t("album.page.select")}</button>
          <button type="button" className="bk-btn" disabled={busy || !selected.length} onClick={() => { setSelected([]); setNotice("") }}>{t("album.clearSelection")}</button>
          <button type="button" className="bk-btn bk-btn--main" disabled={busy || Boolean(operationLock) || !selected.length || selected.length > cap} onClick={() => void handleBatch(false)}>{busy ? t("album.checking") : t("album.preview", { verb: t(VERB[operation]) })}</button>
        </div>
        {notice && !preview && <div role="alert">{notice}</div>}
      </div>}
      <div className="fl-owned-results" data-listing={listingMode || undefined} ref={results}>
      {activeError ? <div className="fl-album-state" role="alert">{activeError} <button className="bk-btn" type="button" onClick={quickMode ? allCards.reload : library.reload}>{t("common.retry")}</button></div>
        : !activeRows ? <p className="fl-album-state" role="status">{quickMode ? t("album.quick.loading") : t("album.loading")}</p>
          : activeRows.length === 0 ? <p className="fl-album-state" role="status">{library.filtered || quickMode ? t("cards.noMatch") : t("cards.empty")}</p>
            : <div className="fl-library-grid">
              {activeRows.map((row) => {
                const checked = selected.includes(row.userCardId)
                const hero = isHeroCardId(row.id)
                const inDeck = deckIds.has(row.userCardId)
                const reason = hero ? t("album.reason.hero") : inDeck ? t("album.reason.deck") : locked.has(row.userCardId) ? t("album.reason.busy") : ""
                const listingLabel = listingMode && !operation
                  ? hero ? t("album.listing.heroNo") : `${row.id.startsWith("mirror-") ? t("cards.type.mirror") : t("cards.type.pool")}${row.serial ? ` #${row.serial}` : ""}`
                  : ""
                const disabled = operation ? Boolean(busy || operationLock || (!checked && (reason || selected.length >= cap))) : listingMode && hero
                return <button key={row.userCardId} type="button" className="fl-library-tile fl-album-tile"
                  aria-label={`${row.name} · ${rarityName(row.rarity, locale)} · Lv.${row.level}${operation && reason ? ` · ${reason}` : ""}${listingLabel ? ` · ${listingLabel}` : ""}`}
                  aria-pressed={operation ? checked : undefined} disabled={disabled} onClick={() => {
                    if (!operation) setDetail(row)
                    else {
                      setNotice("")
                      setSelected(checked ? selected.filter((id) => id !== row.userCardId) : [...selected, row.userCardId])
                    }
                  }}>
                  <GameCardFace card={toFace(row)} thumbnail />
                  {operation && (reason || checked) && <span className="fl-album-mark">{reason || "✓"}</span>}
                  {listingLabel && <span className="fl-album-listing-label">{listingLabel}</span>}
                </button>
              })}
            </div>}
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
    {preview && operation && <FlatDialog title={t("album.previewTitle", { verb: t(VERB[operation]) })} onClose={() => setPreview(null)} busy={busy}>
      <p>{t("album.previewText", { verb: t(VERB[operation]), n: preview.length })}</p>
      <p>{t("album.estimate", { v: estimate(operation, preview, t, locale) })}</p>
      <details>
        <summary>{t("album.viewList")}</summary>
        <ul>{preview.map((row) => <li key={row.userCardId}>{row.name} · {rarityName(row.rarity, locale)} · Lv.{row.level}{row.foil ? ` · ${t("cards.foilTag")}` : ""}</li>)}</ul>
      </details>
      {notice && <p role="alert">{notice}</p>}
      <div className="fl-album-dialog-actions">
        <button className="bk-btn" type="button" disabled={busy} onClick={() => setPreview(null)}>{t("album.cancel")}</button>
        <button className="bk-btn bk-btn--main" type="button" disabled={busy || Boolean(operationLock) || selected.length > cap} onClick={() => void handleBatch(true)}>{busy ? t("album.processing") : t("album.confirm", { verb: t(VERB[operation]) })}</button>
      </div>
    </FlatDialog>}
    {detail && (listingMode ? (
      <ListCardDialog card={detail} onClose={() => setDetail(null)} onListed={() => { setDetail(null); refresh() }} />
    ) : (
      <CardDetail card={detail} userId={userId} onClose={() => setDetail(null)} onChanged={refresh} />
    ))}
  </div>
}
