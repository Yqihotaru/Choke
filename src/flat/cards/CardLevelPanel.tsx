import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { LuCheck, LuChevronDown, LuCircleHelp, LuLayers, LuSparkles } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { bpColor } from "@/card/data"
import { HoverTip } from "@/components/HoverTip"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  allocateExpPool,
  feedCardShards,
  feedCardsToCard,
  fetchFodderCandidates,
  levelUpCard,
  ApiError,
  type ApiFodderCandidate,
  type ApiUserCard,
} from "@/desk/session/api"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { emitTutorialEvent } from "@/tutorial/events"
import { battlePowerBreakdown } from "@choke/shared/battle/types"
import { shardItemId } from "@choke/shared/items"
import {
  applyExpWithBreakthrough,
  cardFeedExpValue,
  expToNext,
  investedExp,
  levelCap,
  shardFeedExpPerUnit,
  totalExpAtLevel,
} from "@choke/shared/progression"
import { RARITIES, type CardFaceData, type Rarity } from "@choke/shared/types"

import { maxShardCount, workbenchTargetLevel } from "./workbench-level"

type FodderRarityFilter = "all" | "C" | "UC" | "R" | "E"
type FodderSort = "exp-asc" | "iv-asc" | "recent"

export interface CardLevelPanelProps {
  ownerId?: string
  isOwner: boolean
  card: ApiUserCard
  face: CardFaceData
  isHero: boolean
  wallet: {
    coins: number
    essence: number
    expPool: number
    items: Record<string, number>
  } | null
  busy: string | null
  onBusy: (key: string | null) => void
  /** code 是接口错误码（如 in_expedition），父组件据此给出下一步入口 */
  onError: (text: string | null, code?: string) => void
  onRefresh: () => void
}

export function CardLevelPanel({
  ownerId,
  isOwner,
  card,
  face,
  isHero,
  wallet,
  busy,
  onBusy,
  onError,
  onRefresh,
}: CardLevelPanelProps) {
  const cap = levelCap(isHero)
  const isMaxLevel = card.level >= cap
  const needExp = expToNext(card.level, card.rarity, isHero)
  const totalInvested = investedExp(card.level, card.exp, card.rarity, isHero)
  const expRoom = Math.max(
    0,
    totalExpAtLevel(cap, card.rarity, isHero) - totalExpAtLevel(card.level, card.rarity, isHero) - card.exp,
  )

  const [wbOpen, setWbOpen] = useState(false)
  const [fodderFilter, setFodderFilter] = useState<FodderRarityFilter>("all")
  const [fodderSort, setFodderSort] = useState<FodderSort>("exp-asc")
  const [fodderQuery, setFodderQuery] = useState("")
  const [onlyLv1, setOnlyLv1] = useState(true)
  const [lowIvOnly, setLowIvOnly] = useState(true)
  const [excludeFoil, setExcludeFoil] = useState(true)
  const [keepLastCopy, setKeepLastCopy] = useState(true)
  const [fodderRenderLimit, setFodderRenderLimit] = useState(60)

  // 经验池灌注
  const [pourAmount, setPourAmount] = useState(0)
  // 碎片喂卡
  const [shardCounts, setShardCounts] = useState<Partial<Record<Rarity, number>>>({})
  // 多余卡牌喂卡：候选列表按目标卡缓存在内存里，收起再展开不重新请求
  const [fodderCache, setFodderCache] = useState<{
    targetId: number
    rows: ApiFodderCandidate[]
  } | null>(null)
  const [selectedFodderIds, setSelectedFodderIds] = useState<number[]>([])
  const [loadingFodder, setLoadingFodder] = useState(false)
  const activeTargetRef = useRef(card.userCardId)
  const fetchingTargetRef = useRef<number | null>(null)
  const fetchAbortRef = useRef<AbortController | null>(null)
  const onErrorRef = useRef(onError)

  useEffect(() => {
    activeTargetRef.current = card.userCardId
    onErrorRef.current = onError
  })

  // 换卡或等级经验变化后清空置物台待投入内容（渲染期对比 key，避免 effect 里同步 setState）
  const workbenchKey = `${card.userCardId}:${card.level}:${card.exp}`
  const [prevWorkbenchKey, setPrevWorkbenchKey] = useState(workbenchKey)
  if (prevWorkbenchKey !== workbenchKey) {
    setPrevWorkbenchKey(workbenchKey)
    setPourAmount(0)
    setShardCounts({})
    setSelectedFodderIds([])
  }

  useEffect(() => () => fetchAbortRef.current?.abort(), [])

  const cacheHit = fodderCache?.targetId === card.userCardId

  useEffect(() => {
    if (!isOwner || !ownerId || isMaxLevel || !wbOpen || cacheHit) return
    const targetId = card.userCardId
    if (fetchingTargetRef.current === targetId) return
    fetchAbortRef.current?.abort()
    const controller = new AbortController()
    fetchAbortRef.current = controller
    fetchingTargetRef.current = targetId
    setLoadingFodder(true)
    fetchFodderCandidates(ownerId, targetId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || activeTargetRef.current !== targetId) return
        setFodderCache({ targetId, rows: res.rows })
      })
      .catch((err) => {
        if (controller.signal.aborted || activeTargetRef.current !== targetId) return
        onErrorRef.current(
          err instanceof Error ? err.message : "读取可用卡牌失败",
          err instanceof ApiError ? err.code : undefined,
        )
      })
      .finally(() => {
        if (fetchingTargetRef.current === targetId) fetchingTargetRef.current = null
        if (!controller.signal.aborted && activeTargetRef.current === targetId) setLoadingFodder(false)
      })
  }, [isOwner, ownerId, isMaxLevel, wbOpen, cacheHit, card.userCardId])

  const removeFodderFromCache = useCallback((consumedIds: readonly number[]) => {
    if (consumedIds.length === 0) return
    const consumed = new Set(consumedIds)
    setFodderCache((prev) =>
      prev ? { ...prev, rows: prev.rows.filter((c) => !consumed.has(c.userCardId)) } : prev,
    )
  }, [])

  const expPool = wallet?.expPool ?? 0
  const coins = wallet?.coins ?? 0

  // 置物台待投入经验（与外层进度条、等级与四维预览实时联动）
  const allShards = useMemo(
    () =>
      RARITIES.map((r) => ({
        rarity: r,
        owned: wallet?.items[shardItemId(r)] ?? 0,
        perUnit: shardFeedExpPerUnit(r, card.rarity),
      })),
    [wallet?.items, card.rarity],
  )

  const pendingShardCount = useMemo(
    () => allShards.reduce((sum, s) => sum + (shardCounts[s.rarity] ?? 0), 0),
    [allShards, shardCounts],
  )

  const pendingShardExp = useMemo(
    () =>
      allShards.reduce(
        (sum, s) => sum + (shardCounts[s.rarity] ?? 0) * s.perUnit,
        0,
      ),
    [allShards, shardCounts],
  )

  const consumableFodders = useMemo(
    () => (fodderCache?.targetId === card.userCardId ? fodderCache.rows : []),
    [fodderCache, card.userCardId],
  )

  const feedExpOf = useCallback(
    (c: ApiFodderCandidate) => c.feedExp ?? cardFeedExpValue(c.rarity, c.level, c.exp, card.rarity),
    [card.rarity],
  )

  const filteredFodders = useMemo(() => {
    const q = fodderQuery.trim().toLowerCase()
    const list = consumableFodders.filter((c) => {
      if (fodderFilter !== "all" && c.rarity !== fodderFilter) return false
      if (onlyLv1 && c.level > 1) return false
      if (lowIvOnly && c.rollBp >= 1000) return false
      if (excludeFoil && c.foil) return false
      if (q) {
        const nameMatch = c.name.toLowerCase().includes(q)
        const noMatch = String(c.no).includes(q) || c.cardId.toLowerCase().includes(q)
        if (!nameMatch && !noMatch) return false
      }
      return true
    })

    // 排序（先排序再保留最后 1 张底卡，避免优先保留最差卡）
    const sorted = [...list].sort((a, b) => {
      if (fodderSort === "exp-asc") {
        const ea = feedExpOf(a)
        const eb = feedExpOf(b)
        if (ea !== eb) return ea - eb
        return a.rollBp - b.rollBp
      }
      if (fodderSort === "iv-asc") {
        if (a.rollBp !== b.rollBp) return a.rollBp - b.rollBp
        return feedExpOf(a) - feedExpOf(b)
      }
      const ta = a.obtainedAt ? Date.parse(a.obtainedAt) : a.userCardId
      const tb = b.obtainedAt ? Date.parse(b.obtainedAt) : b.userCardId
      return tb - ta
    })

    if (!keepLastCopy) return sorted

    // 候选之外已有底卡的图鉴卡无需扣留；否则（isLastCopy）从候选里保留排序最靠后的 1 张
    const keptOne = new Set<string>()
    const result: ApiFodderCandidate[] = []
    for (let i = sorted.length - 1; i >= 0; i--) {
      const c = sorted[i]
      if (c.isLastCopy && !keptOne.has(c.cardId)) {
        keptOne.add(c.cardId)
        continue
      }
      result.push(c)
    }
    result.reverse()
    return result
  }, [
    consumableFodders,
    fodderFilter,
    onlyLv1,
    lowIvOnly,
    excludeFoil,
    fodderQuery,
    fodderSort,
    keepLastCopy,
    feedExpOf,
  ])

  const hasCustomFodderFilters =
    fodderQuery.trim() !== "" ||
    fodderFilter !== "all" ||
    !onlyLv1 ||
    !lowIvOnly ||
    !excludeFoil ||
    !keepLastCopy

  const resetFodderFilters = () => {
    setFodderQuery("")
    setFodderFilter("all")
    setOnlyLv1(true)
    setLowIvOnly(true)
    setExcludeFoil(true)
    setKeepLastCopy(true)
    setFodderRenderLimit(60)
  }

  const fodderMap = useMemo(() => {
    const map = new Map<number, ApiFodderCandidate>()
    for (const c of consumableFodders) map.set(c.userCardId, c)
    return map
  }, [consumableFodders])

  const pendingFodderExp = useMemo(
    () =>
      selectedFodderIds.reduce((sum, id) => {
        const f = fodderMap.get(id)
        if (!f) return sum
        return sum + feedExpOf(f)
      }, 0),
    [selectedFodderIds, fodderMap, feedExpOf],
  )

  const totalPendingExp = pourAmount + pendingShardExp + pendingFodderExp
  const wbPreview = useMemo(
    () =>
      applyExpWithBreakthrough(
        card.level,
        card.exp,
        totalPendingExp,
        card.rarity,
        isHero,
        coins,
      ),
    [card.level, card.exp, totalPendingExp, card.rarity, isHero, coins],
  )

  const pendingWorkbenchExp = wbOpen ? totalPendingExp : 0
  const previewLevel = wbOpen ? wbPreview.level : card.level
  const willUpgrade = previewLevel > card.level
  const canCommit = wbOpen && (totalPendingExp > 0 || willUpgrade)
  const curBp = useMemo(() => battlePowerBreakdown(face), [face])
  const nextBp = useMemo(
    () =>
      previewLevel > card.level
        ? battlePowerBreakdown({ ...face, level: previewLevel })
        : curBp,
    [face, previewLevel, card.level, curBp],
  )

  const currentPct = isMaxLevel ? 100 : needExp > 0 ? Math.min(100, (card.exp / needExp) * 100) : 0
  const previewExpTotal = card.exp + pendingWorkbenchExp
  const previewPct = isMaxLevel
    ? 100
    : needExp > 0
      ? Math.min(100, (previewExpTotal / needExp) * 100)
      : 0

  const clearWorkbench = () => {
    setPourAmount(0)
    setShardCounts({})
    setSelectedFodderIds([])
  }

  const doCommitWorkbench = async () => {
    if (!ownerId || busy !== null || !canCommit) return
    const shardEntries = allShards
      .map((s) => ({ rarity: s.rarity, count: shardCounts[s.rarity] ?? 0 }))
      .filter((e) => e.count > 0)

    onBusy(willUpgrade ? "wb-upgrade" : "wb-commit")
    onError(null)
    let feeding = false
    let upgrading = false
    let injected = false
    let latestCard = card
    try {
      if (pourAmount > 0) {
        latestCard = (await allocateExpPool(ownerId, card.userCardId, pourAmount)).card
        injected = true
        setPourAmount(0)
      }
      if (shardEntries.length > 0) {
        for (const entry of shardEntries) {
          latestCard = (await feedCardShards(ownerId, card.userCardId, entry.rarity, entry.count)).card
          injected = true
        }
        setShardCounts({})
      }
      if (selectedFodderIds.length > 0) {
        feeding = true
        const fed = await feedCardsToCard(ownerId, card.userCardId, selectedFodderIds)
        feeding = false
        injected = true
        latestCard = fed.card
        removeFodderFromCache(fed.consumedIds)
        setSelectedFodderIds([])
      }

      const count = workbenchTargetLevel(latestCard, isHero, coins, previewLevel) - latestCard.level
      if (count > 0) {
        upgrading = true
        const { card: upgradedCard } = await levelUpCard(ownerId, card.userCardId, { count })
        if (upgradedCard.level > latestCard.level) {
          playSfx("levelup")
          emitTutorialEvent("card-upgraded")
        }
      }
    } catch (err) {
      // 喂卡失败说明缓存可能已过期（卡被上架 / 编队等），丢掉缓存让置物台重新拉一次
      if (feeding) setFodderCache(null)
      const reason = err instanceof Error ? err.message : null
      const message = upgrading
        ? `升级失败${reason ? `（${reason}）` : ""}`
        : `${injected ? "部分材料已注入，后面的没成功：" : ""}${reason ?? "经验注入失败"}`
      onError(
        upgrading && totalPendingExp > 0 ? `经验已存入卡牌，${message}` : message,
        err instanceof ApiError ? err.code : undefined,
      )
    } finally {
      onRefresh()
      onBusy(null)
    }
  }

  const selectSafeFodder = () => {
    const picked: number[] = []
    let accExp = pourAmount + pendingShardExp
    for (const c of filteredFodders) {
      const safeRarity = c.rarity === "C" || c.rarity === "UC" || c.rarity === "R"
      if (!safeRarity) continue
      if (c.isFavorite || c.foil) continue
      if (accExp >= expRoom || picked.length >= 200) break
      picked.push(c.userCardId)
      accExp += feedExpOf(c)
    }
    setSelectedFodderIds(picked)
  }

  const canLevel = isOwner && !isMaxLevel
  const maxPour = Math.max(0, Math.min(expPool, expRoom - pendingShardExp - pendingFodderExp))
  // 别的材料后选时已灌的量可能高于上限：滑块仍要如实显示、能往回拖
  const sliderMax = Math.max(maxPour, pourAmount)
  const bpDelta = nextBp.total - curBp.total
  const hpDelta = nextBp.finalStats.hpContribution - curBp.finalStats.hpContribution
  const atkDelta = nextBp.finalStats.atk - curBp.finalStats.atk
  const defDelta = nextBp.finalStats.def - curBp.finalStats.def
  const intDelta = nextBp.finalStats.int - curBp.finalStats.int

  return (
    <section className="card-inspect__flat">
      <div className="card-inspect__panel-head">
        <h3>
          等级提升
          <span className="card-inspect__title-stat">
            Lv.{card.level} / {cap}
          </span>
        </h3>
        <div className="card-inspect__tip-wrap">
          <span
            className="card-inspect__muted card-inspect__invested-tip"
            tabIndex={0}
          >
            总投入 {totalInvested.toLocaleString("en-US")} EXP
            <LuCircleHelp aria-hidden />
          </span>
          <div className="card-inspect__tip-bubble" role="tooltip">
            分解返还已投入经验：C~E 卡 25%，L 及以上 65%；NPC 回收则按返还经验折算少量金币。
          </div>
        </div>
      </div>

      <div className="card-inspect__lv-split">
        {/* 左栏：进度与收益预览 */}
        <div className="card-inspect__lv-left">
          <div className="card-inspect__exp-block">
            <div className="card-inspect__exp-row">
              <span>
                {isMaxLevel
                  ? "MAX · 已达等级上限"
                  : `EXP ${card.exp.toLocaleString("en-US")} / ${needExp.toLocaleString("en-US")}`}
              </span>
              {!isMaxLevel && (
                <span className="card-inspect__muted">
                  还差 {Math.max(0, needExp - card.exp).toLocaleString("en-US")} EXP
                </span>
              )}
            </div>
            <div
              className="card-inspect__exp-track"
              role="progressbar"
              aria-valuenow={Math.round(currentPct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              {previewPct > currentPct && (
                <div
                  className="card-inspect__exp-preview"
                  style={{ width: `${previewPct}%` }}
                />
              )}
              <div
                className="card-inspect__exp-fill"
                style={{ width: `${currentPct}%` }}
              />
            </div>
          </div>

          {/* 置物台一展开就占好位置：选的经验还不够升级时各项是 +0，拖滑块时版面不跳 */}
          {!isMaxLevel && (wbOpen || previewLevel > card.level) && (
            <div className="card-inspect__lv-preview-card">
              <div className="card-inspect__lv-preview-head">
                <span className="card-inspect__lv-jump">
                  Lv.{card.level}
                  {previewLevel > card.level && ` → Lv.${previewLevel}`}
                </span>
                <span
                  className="card-inspect__lv-bp"
                  style={{ "--bp": bpColor(nextBp.total) } as CSSProperties}
                >
                  BP +{bpDelta.toLocaleString("en-US")}
                </span>
              </div>
              <div className="card-inspect__lv-preview-stats">
                <span className="card-inspect__lv-stat is-hp">HP +{hpDelta}</span>
                <span className="card-inspect__lv-stat-sep" aria-hidden>·</span>
                <span className="card-inspect__lv-stat is-atk">ATK +{atkDelta}</span>
                <span className="card-inspect__lv-stat-sep" aria-hidden>·</span>
                <span className="card-inspect__lv-stat is-def">DEF +{defDelta}</span>
                <span className="card-inspect__lv-stat-sep" aria-hidden>·</span>
                <span className="card-inspect__lv-stat is-int">INT +{intDelta}</span>
              </div>
            </div>
          )}
        </div>

        {/* 右栏：主操作按钮（只有持有者有，满级后不需要） */}
        {canLevel && (
          <div className="card-inspect__lv-right">
            <div className="card-inspect__lv-cta" data-tutorial-id="card-exp-pool">
              <button
                type="button"
                aria-expanded={wbOpen}
                className={`arc-btn card-inspect__lv-main-btn${wbOpen ? " is-open" : " arc-btn--primary"}`}
                onClick={() => setWbOpen((v) => !v)}
              >
                <LuLayers aria-hidden />
                <span>{wbOpen ? "收起置物台" : "升级 / 投喂经验"}</span>
                <LuChevronDown
                  className={`card-inspect__wb-chevron${wbOpen ? " is-up" : ""}`}
                  aria-hidden
                />
              </button>
              {wallet &&
                (expPool > 0 ? (
                  <span className="card-inspect__lv-pool-hint">
                    经验余额：{expPool.toLocaleString("en-US")}
                  </span>
                ) : (
                  <span className="card-inspect__lv-pool-hint">
                    经验是空的 · <Link to={FLAT_ROUTES.supply}>去补给箱领取</Link>
                  </span>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* 经验置物台：原位向下展开区（CSS Grid 0fr -> 1fr 平滑过渡） */}
      {isOwner && !isMaxLevel && (
        <div
          className={`card-inspect__wb-collapse${wbOpen ? " is-open" : ""}`}
          aria-hidden={!wbOpen}
        >
          <div className="card-inspect__wb-collapse-inner">
            <div className="card-inspect__wb-drawer">
          {/* 上区：经验微调 + 7 品质碎片 */}
          <div className="card-inspect__wb-upper">
            <div className="card-inspect__wb-box card-inspect__wb-pool">
              <div className="card-inspect__wb-box-head">
                <span className="card-inspect__wb-box-title">经验微调</span>
                <span className="card-inspect__wb-pool-val">
                  {pourAmount.toLocaleString("en-US")} / {expPool.toLocaleString("en-US")}
                </span>
              </div>
              <input
                type="range"
                className="card-inspect__wb-slider"
                min={0}
                max={sliderMax}
                step={Math.max(1, Math.floor(sliderMax / 100))}
                value={pourAmount}
                disabled={sliderMax <= 0 || busy !== null}
                onChange={(e) => setPourAmount(Number(e.target.value))}
              />
              <div className="card-inspect__wb-pool-btns">
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  disabled={maxPour <= 0 || pourAmount >= maxPour || busy !== null}
                  onClick={() => setPourAmount((v) => Math.min(maxPour, v + 500))}
                >
                  +500
                </button>
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  disabled={maxPour <= 0 || busy !== null}
                  onClick={() => setPourAmount(Math.min(maxPour, Math.max(0, needExp - card.exp)))}
                >
                  补满本级
                </button>
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  disabled={pourAmount <= 0 || busy !== null}
                  onClick={() => setPourAmount(0)}
                >
                  清空
                </button>
              </div>
              {wallet && expPool <= 0 && (
                <p className="card-inspect__muted card-inspect__wb-pool-empty">
                  经验是空的。补给箱离线也会攒经验，
                  <Link to={FLAT_ROUTES.supply}>去补给箱领取</Link>；也可以先用下面的碎片或多余卡牌喂卡。
                </p>
              )}
            </div>

            <div className="card-inspect__wb-box card-inspect__wb-shards-box">
              <div className="card-inspect__wb-box-head">
                <span className="card-inspect__wb-box-title">碎片投喂</span>
                <span className="card-inspect__muted">
                  已选 {pendingShardCount} 片 · +{pendingShardExp.toLocaleString("en-US")} EXP
                </span>
              </div>
              <div className="card-inspect__wb-shards-grid">
                {allShards.map((s) => {
                  const count = shardCounts[s.rarity] ?? 0
                  const empty = s.owned <= 0
                  const maxCount = maxShardCount(
                    expRoom - (totalPendingExp - count * s.perUnit),
                    s.perUnit,
                    s.owned,
                    selectedFodderIds.length > 0,
                  )
                  // 上限只拦增加：减少时按玩家要的数减
                  const setCount = (next: number) =>
                    setShardCounts((prev) => ({
                      ...prev,
                      [s.rarity]: Math.max(
                        0,
                        Math.min(s.owned, next > count ? Math.max(count, Math.min(next, maxCount)) : next),
                      ),
                    }))
                  return (
                    <div
                      key={s.rarity}
                      className={`card-inspect__wb-shard-cell${empty ? " is-empty" : ""}${count > 0 ? " is-picked" : ""}`}
                    >
                      <span
                        className="card-inspect__wb-shard-name"
                        style={{ color: RARITY_COLOR[s.rarity] }}
                      >
                        {rarityName(s.rarity, getLocale())}
                      </span>
                      <span className="card-inspect__wb-shard-meta">
                        库存 {s.owned} · +{s.perUnit}
                      </span>
                      <div className="card-inspect__wb-stepper">
                        <button
                          type="button"
                          onClick={() => setCount(count - 1)}
                          disabled={empty || count <= 0 || busy !== null}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          className="card-inspect__wb-shard-input"
                          min={0}
                          max={s.owned}
                          value={count}
                          disabled={empty || busy !== null}
                          aria-label={`${rarityName(s.rarity, getLocale())}碎片数量`}
                          onChange={(e) => {
                            const parsed = Number.parseInt(e.target.value, 10)
                            setCount(Number.isFinite(parsed) ? Math.max(0, parsed) : 0)
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setCount(count + 1)}
                          disabled={empty || count >= maxCount || busy !== null}
                        >
                          +
                        </button>
                      </div>
                      <div className="card-inspect__wb-shard-jumps">
                        <button
                          type="button"
                          onClick={() => setCount(count + 10)}
                          disabled={empty || count >= maxCount || busy !== null}
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => setCount(count + 100)}
                          disabled={empty || count >= maxCount || busy !== null}
                        >
                          +100
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* 中区：多余卡牌狗粮 */}
          <div className="card-inspect__wb-box card-inspect__wb-fodder-sec">
            <div className="card-inspect__wb-fodder-head">
              <span className="card-inspect__wb-box-title">
                多余卡牌（已选 {selectedFodderIds.length} / 共 {filteredFodders.length} 张可用）
              </span>
              <div className="card-inspect__wb-fodder-tools">
                <select
                  className="card-inspect__wb-sort-select"
                  value={fodderSort}
                  aria-label="狗粮排序方式"
                  onChange={(e) => setFodderSort(e.target.value as FodderSort)}
                >
                  <option value="exp-asc">经验从低到高</option>
                  <option value="iv-asc">个体值从低到高</option>
                  <option value="recent">最新获得</option>
                </select>
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  disabled={loadingFodder || filteredFodders.length === 0 || busy !== null || totalPendingExp >= expRoom}
                  onClick={selectSafeFodder}
                >
                  <LuSparkles aria-hidden />
                  一键勾选安全狗粮
                </button>
              </div>
            </div>

            <div className="card-inspect__wb-fodder-filters">
              <input
                type="search"
                className="card-inspect__wb-search"
                placeholder="搜卡名 / 编号"
                value={fodderQuery}
                onChange={(e) => {
                  setFodderQuery(e.target.value)
                  setFodderRenderLimit(60)
                }}
              />
              <div className="card-inspect__wb-filter-pills" role="group" aria-label="狗粮稀有度筛选">
                {(["all", "C", "UC", "R", "E"] as const).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    className={`card-inspect__wb-filter-pill${fodderFilter === rf ? " is-active" : ""}`}
                    onClick={() => {
                      setFodderFilter(rf)
                      setFodderRenderLimit(60)
                    }}
                  >
                    {rf === "all" ? "全部" : rf}
                  </button>
                ))}
              </div>
              <div className="card-inspect__wb-filter-pills" role="group" aria-label="防误吃筛选">
                <button
                  type="button"
                  className={`card-inspect__wb-filter-pill${onlyLv1 ? " is-active" : ""}`}
                  onClick={() => setOnlyLv1((v) => !v)}
                >
                  仅 Lv.1
                </button>
                <button
                  type="button"
                  className={`card-inspect__wb-filter-pill${lowIvOnly ? " is-active" : ""}`}
                  onClick={() => setLowIvOnly((v) => !v)}
                >
                  个体值 &lt; 100%
                </button>
                <button
                  type="button"
                  className={`card-inspect__wb-filter-pill${excludeFoil ? " is-active" : ""}`}
                  onClick={() => setExcludeFoil((v) => !v)}
                >
                  排除闪卡
                </button>
                <div className="card-inspect__tip-wrap">
                  <button
                    type="button"
                    className={`card-inspect__wb-filter-pill${keepLastCopy ? " is-active" : ""}`}
                    onClick={() => setKeepLastCopy((v) => !v)}
                  >
                    仅重复卡
                  </button>
                  <div className="card-inspect__tip-bubble is-compact" role="tooltip">
                    同图鉴卡只剩最后 1 张时不作为狗粮列出
                  </div>
                </div>
              </div>
              {hasCustomFodderFilters && (
                <button
                  type="button"
                  className="card-inspect__wb-reset-btn"
                  onClick={resetFodderFilters}
                >
                  重置筛选
                </button>
              )}
            </div>

            {loadingFodder ? (
              <p className="card-inspect__wb-empty">正在读取全部可消耗卡牌…</p>
            ) : filteredFodders.length === 0 ? (
              <p className="card-inspect__wb-empty">
                {consumableFodders.length === 0
                  ? "暂无可用于喂卡的空闲非保护卡牌"
                  : "当前筛选条件下暂无可用卡牌"}
              </p>
            ) : (
              <div className="card-inspect__wb-fodders">
                {filteredFodders.slice(0, fodderRenderLimit).map((f) => {
                  const selected = selectedFodderIds.includes(f.userCardId)
                  const expVal = feedExpOf(f)
                  const rollBp = f.rollBp
                  const ivPct = (rollBp / 10).toFixed(1).replace(/\.0$/, "")
                  const rarityColor = RARITY_COLOR[f.rarity]
                  return (
                    <HoverTip key={f.userCardId} block tip={f.name}>
                    <button
                      type="button"
                      style={{ "--fodder-rarity": rarityColor } as CSSProperties}
                      className={`card-inspect__wb-fodder${selected ? " is-selected" : ""}`}
                      disabled={!selected && totalPendingExp >= expRoom}
                      onClick={() =>
                        setSelectedFodderIds((prev) =>
                          selected
                            ? prev.filter((id) => id !== f.userCardId)
                            : prev.length < 200
                              ? [...prev, f.userCardId]
                              : prev,
                        )
                      }
                    >
                      <span className="card-inspect__wb-fodder-bar" aria-hidden />
                      {f.art ? (
                        <img
                          className="card-inspect__wb-fodder-avatar"
                          src={f.art}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                        />
                      ) : (
                        <span className="card-inspect__wb-fodder-avatar is-fallback" aria-hidden>
                          {f.name.slice(0, 1)}
                        </span>
                      )}
                      <div className="card-inspect__wb-fodder-body">
                        <div className="card-inspect__wb-fodder-top">
                          <span className="card-inspect__wb-fodder-name">{f.name}</span>
                          <span className="card-inspect__wb-fodder-exp">+{expVal}</span>
                        </div>
                        <div className="card-inspect__wb-fodder-sub">
                          <span className="card-inspect__wb-fodder-rarity">
                            {rarityName(f.rarity, getLocale())}
                          </span>
                          <span
                            className={`card-inspect__wb-fodder-lv${f.level > 1 ? " is-high" : ""}`}
                          >
                            Lv.{f.level}
                          </span>
                          <span
                            className={`card-inspect__wb-fodder-iv${rollBp >= 1000 ? " is-high" : ""}`}
                          >
                            IV {ivPct}%
                          </span>
                        </div>
                      </div>
                      {selected && (
                        <span className="card-inspect__wb-fodder-check" aria-hidden>
                          <LuCheck />
                        </span>
                      )}
                    </button>
                    </HoverTip>
                  )
                })}
                {filteredFodders.length > fodderRenderLimit && (
                  <button
                    type="button"
                    className="card-inspect__wb-fodder-more"
                    onClick={() => setFodderRenderLimit((n) => n + 60)}
                  >
                    显示更多（剩余 {filteredFodders.length - fodderRenderLimit} 张）
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 底栏：统一提交 */}
          <div className="card-inspect__wb-footer">
            <div className="card-inspect__wb-summary-line">
              <span>
                已选：经验 {pourAmount.toLocaleString("en-US")} + 碎片 {pendingShardCount} + 卡牌 {selectedFodderIds.length}（共 +{totalPendingExp.toLocaleString("en-US")} EXP）
              </span>
              {wbPreview.coinsSpent > 0 && (
                <span>突破 {wbPreview.coinsSpent.toLocaleString("en-US")} 金币</span>
              )}
              {wbPreview.blockedCost > 0 && (
                <span className="card-inspect__shortage">
                  跨突破门槛需 {wbPreview.blockedCost.toLocaleString("en-US")} 金币（当前不足，经验将暂存卡内）
                </span>
              )}
            </div>
            <div className="card-inspect__btn-row">
              <button
                type="button"
                className="arc-btn arc-btn--sm"
                disabled={totalPendingExp <= 0 || busy !== null}
                onClick={clearWorkbench}
              >
                清空
              </button>
              <button
                type="button"
                className="arc-btn arc-btn--sm arc-btn--primary"
                disabled={!canCommit || busy !== null}
                onClick={() => void doCommitWorkbench()}
              >
                {busy === "wb-upgrade" ? "升级中…"
                  : busy === "wb-commit" ? "注入中…"
                  : willUpgrade ? `升级到 Lv.${previewLevel}` : "确认注入"}
              </button>
            </div>
          </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
