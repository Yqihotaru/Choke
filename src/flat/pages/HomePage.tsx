import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  GiBookCover,
  GiCardPlay,
  GiChest,
  GiCompactDisc,
  GiPlayButton,
  GiShop,
  GiSwapBag,
  GiTrophyCup,
} from "react-icons/gi"

import { LuCheck, LuPencil } from "react-icons/lu"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { ApiError, checkOsuDaily, claimQuest, fetchDeck, fetchOsuDaily, fetchUserCards, toFace, type ApiDeck, type ApiUserCard } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { computeRunHp } from "@/expedition/metrics"
import { useCurrentExpedition } from "@/flat/home/ExpeditionCard"
import { useQuestActions } from "@/flat/quests/actions"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "@/flat/quests/store"
import { FLAT_ROUTES, navigate } from "@/flat/router"
import type { SupplyGain } from "@/flat/supply/api"
import { refreshSupplyUnlessPending, useSupply } from "@/flat/supply/store"
import { SupplyGainsDialog, useSupplyActions } from "@/flat/supply/supplyUi"
import { rewardText } from "@/flat/ui/Rewards"
import { useNow } from "@/flat/ui/time"
import { useDismiss } from "@/flat/ui/useDismiss"
import { useT, type MessageKey } from "@/i18n/messages"
import { refreshProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"
import { DECK_SIZE } from "@choke/shared/config"
import type { OsuDailyView } from "@choke/shared/osu-daily"

import "@/flat/supply/supply.css"
import "./arcade-lobby.css"

const num = (value: number) => value.toLocaleString("en-US")

type ShowcaseMode = "deck" | "collection" | "random"

const SHOWCASE_MODES: readonly { id: ShowcaseMode; labelKey: MessageKey; descKey: MessageKey }[] = [
  { id: "deck", labelKey: "home.showcase.deck", descKey: "home.showcase.deckDesc" },
  { id: "collection", labelKey: "home.showcase.collection", descKey: "home.showcase.collectionDesc" },
  { id: "random", labelKey: "home.showcase.random", descKey: "home.showcase.randomDesc" },
]

function readShowcaseMode(userId: string): ShowcaseMode {
  try {
    const raw = localStorage.getItem(`choke:showcase-mode:${userId}`)
    if (raw === "deck" || raw === "collection" || raw === "random") return raw
  } catch {
    /* ignore */
  }
  return "deck"
}

function pickRandomCards(cards: readonly ApiUserCard[], count: number): ApiUserCard[] {
  const pool = [...cards]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  return pool.slice(0, count)
}

interface HomeCache {
  deck: ApiDeck | null
  randomCards: ApiUserCard[] | null
  /** 收藏卡（星标），按稀有度从高到低，最多 7 张 */
  favorites: ApiUserCard[] | null
  daily: { view: OsuDailyView; cooldownUntil: number } | null
}
const homeCache = new Map<string, HomeCache>()

function getHomeCache(userId: string): HomeCache {
  let entry = homeCache.get(userId)
  if (!entry) {
    entry = { deck: null, randomCards: null, favorites: null, daily: null }
    homeCache.set(userId, entry)
  }
  return entry
}

/** 街机卡牌风游戏大厅主界面（`/`）：左宽幅 3D 卡组舞台 + 右行动中控台 */
export function HomePage() {
  const { user, progress, packs, notify, refreshUser, refreshPacks } = useFlat()
  const t = useT()
  const cached = getHomeCache(user.id)
  const expedition = useCurrentExpedition(user.id)
  const { data: supply } = useSupply()
  const { claiming: supplyClaiming, claim: claimSupply } = useSupplyActions()
  const { data: quests } = useQuests()
  const questActions = useQuestActions()

  const [deck, setDeck] = useState<ApiDeck | null>(() => cached.deck)
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseMode>(() => readShowcaseMode(user.id))
  const [randomCards, setRandomCards] = useState<ApiUserCard[] | null>(() => cached.randomCards)
  const [favoriteCards, setFavoriteCards] = useState<ApiUserCard[] | null>(() => cached.favorites)
  const [favoritesFailed, setFavoritesFailed] = useState(false)
  // 切换账号（页面没卸载）时，按新账号重读展示模式并清掉随机卡：在渲染里比对上一次的 id，比 effect 里 setState 少一次多余渲染
  const [showcaseOwner, setShowcaseOwner] = useState(user.id)
  if (showcaseOwner !== user.id) {
    setShowcaseOwner(user.id)
    setShowcaseMode(readShowcaseMode(user.id))
    setRandomCards(cached.randomCards)
    setFavoriteCards(cached.favorites)
    setFavoritesFailed(false)
  }
  const [popOpen, setPopOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  useDismiss(popRef, popOpen, () => setPopOpen(false))
  const [supplyGains, setSupplyGains] = useState<SupplyGain[] | null>(null)
  const [daily, setDaily] = useState<{ view: OsuDailyView; cooldownUntil: number } | null>(() => cached.daily)
  const [dailyBusy, setDailyBusy] = useState<"check" | "claim" | null>(null)
  const [brokenCover, setBrokenCover] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchDeck(user.id, controller.signal)
      .then((res) => {
        getHomeCache(user.id).deck = res
        setDeck(res)
      })
      .catch(() => {
        /* 卡组取不回来时保持提示，不打断大厅其他模块 */
      })
    return () => controller.abort()
  }, [user.id])

  const questsLocked = featureLockHint("quests", progress) !== null

  const loadDaily = useCallback(() => {
    if (questsLocked) return Promise.resolve()
    return fetchOsuDaily(user.id).then(
      (view) => {
        if (!mounted.current) return
        const nextDaily = {
          view,
          cooldownUntil: view.cooldownSeconds > 0 ? Date.now() + view.cooldownSeconds * 1000 : 0,
        }
        getHomeCache(user.id).daily = nextDaily
        setDaily(nextDaily)
      },
      () => {
        /* 暂无推荐谱面或读取失败时静默隐藏该模块 */
      },
    )
  }, [questsLocked, user.id])

  useEffect(() => {
    void refreshSupplyUnlessPending()
    void refreshQuestsUnlessPending()
    void loadDaily()
  }, [loadDaily])

  useEffect(() => {
    if (showcaseMode !== "random" || getHomeCache(user.id).randomCards) return
    const controller = new AbortController()
    fetchUserCards(user.id, { limit: 60, signal: controller.signal })
      .then((res) => {
        if (!mounted.current) return
        const picked = pickRandomCards(res.rows, 7)
        getHomeCache(user.id).randomCards = picked
        setRandomCards(picked)
      })
      .catch(() => {
        /* 读取失败时保持空态提示 */
      })
    return () => controller.abort()
  }, [user.id, showcaseMode])

  // 收藏随时可能在卡册里改：每次进首页（或切到收藏模式）都重新取，先用缓存顶着，避免闪空
  useEffect(() => {
    if (showcaseMode !== "collection") return
    const controller = new AbortController()
    fetchUserCards(user.id, { isFavorite: true, sort: "rarity", order: "desc", limit: 7, signal: controller.signal })
      .then((res) => {
        if (!mounted.current) return
        getHomeCache(user.id).favorites = res.rows
        setFavoriteCards(res.rows)
        setFavoritesFailed(false)
      })
      .catch(() => {
        if (controller.signal.aborted || !mounted.current) return
        setFavoritesFailed(true)
      })
    return () => controller.abort()
  }, [user.id, showcaseMode])

  // 战力按整队计算，扇面只展示前七张。菜单和任务状态变化时复用已转换的卡面。
  const { showcaseCards, totalPower, filledCount } = useMemo(() => {
    const filled = deck?.slots.flatMap(({ card }) => card ? [card] : []) ?? []
    const source = showcaseMode === "deck" ? filled : showcaseMode === "random" ? randomCards ?? [] : favoriteCards ?? []
    const faces = source.map((row) => ({ uid: row.userCardId, uuid: row.uuid, face: toFace(row) }))
    return {
      showcaseCards: faces.slice(0, 7),
      totalPower: faces.reduce((sum, { face }) => sum + battlePower(face), 0),
      filledCount: filled.length,
    }
  }, [deck, randomCards, favoriteCards, showcaseMode])
  const currentModeInfo = SHOWCASE_MODES.find((m) => m.id === showcaseMode) ?? SHOWCASE_MODES[0]

  const selectShowcaseMode = (mode: ShowcaseMode) => {
    setShowcaseMode(mode)
    setPopOpen(false)
    try {
      localStorage.setItem(`choke:showcase-mode:${user.id}`, mode)
    } catch {
      /* ignore */
    }
    if (mode === "random" && randomCards !== null) {
      fetchUserCards(user.id, { limit: 60 })
        .then((res) => {
          if (mounted.current) setRandomCards(pickRandomCards(res.rows, 7))
        })
        .catch(() => {})
    }
  }

  const currentExp = expedition.status === "ready" ? expedition.current : null
  const runHp = currentExp ? computeRunHp(currentExp) : null

  const packTotal = packs ? Object.values(packs).reduce((sum, count) => sum + count, 0) : 0

  const dailyBeatmap = daily?.view.beatmap
  const dailyQuest = quests?.quests.find((entry) => entry.event === "osu-daily-pass")

  const onCheckDaily = async () => {
    if (dailyBusy !== null) return
    setDailyBusy("check")
    try {
      const result = await checkOsuDaily(user.id)
      if (result.passed) {
        notify(t("home.notify.passed"), "success")
        await refreshQuests()
      } else if (result.reason === "no-score") {
        notify(t("home.notify.noScore"))
      } else {
        notify(t("home.notify.notMet"))
      }
      if (mounted.current) await loadDaily()
    } catch (error) {
      notify(error instanceof Error ? error.message : t("home.notify.checkFail"), "error")
      if (
        mounted.current &&
        error instanceof ApiError &&
        (error.code === "cooldown" || error.code === "osu_busy")
      ) {
        const seconds = error.extra.cooldownSeconds
        if (typeof seconds === "number") {
          setDaily((last) => last && { ...last, cooldownUntil: Date.now() + seconds * 1000 })
        }
      }
    } finally {
      if (mounted.current) setDailyBusy(null)
    }
  }

  const onClaimDaily = async (questId: string) => {
    if (dailyBusy !== null) return
    setDailyBusy("claim")
    try {
      const { rewards } = await claimQuest(user.id, questId)
      notify(rewards.length > 0 ? t("home.notify.gained", { rewards: rewardText(rewards) }) : t("home.notify.claimed"), "success")
      refreshUser()
      refreshPacks()
      void refreshProgress()
      await refreshQuests()
    } catch (error) {
      notify(error instanceof Error ? error.message : t("home.notify.claimFail"), "error")
      await refreshQuests()
    } finally {
      if (mounted.current) setDailyBusy(null)
    }
  }

  const onClaimSupply = async () => {
    const res = await claimSupply()
    if (res && res.length > 0) setSupplyGains(res)
  }

  return (
    <div className="arcade-lobby">
      <h1 className="sr-only">{t("home.title")}</h1>

      <div className="arc-stage">
        {/* 左侧 58%：3D 透视全息卡组展示 */}
        <section className="arc-deck-stage arc-stage-hero-fan" aria-label={t("home.showcase.aria")}>
          <div className="arc-deck-stage__aura" aria-hidden />

          <div className="arc-deck-head" ref={popRef}>
            <span className="arc-deck-tag">{t(currentModeInfo.labelKey)}</span>
            <button
              type="button"
              className="arc-deck-edit"
              aria-expanded={popOpen}
              aria-haspopup="menu"
              aria-label={t("home.showcase.switch")}
              title={t("home.showcase.switchTitle")}
              data-sfx="toggle"
              onClick={() => setPopOpen((v) => !v)}
            >
              <LuPencil aria-hidden />
            </button>
            <div className={`arc-showcase-drawer ${popOpen ? "is-open" : ""}`} aria-hidden={!popOpen}>
              <div className="arc-showcase-pop arc-glass-console" role="menu" aria-label={t("home.showcase.menu")}>
                {SHOWCASE_MODES.map((item) => {
                  const active = item.id === showcaseMode
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      tabIndex={popOpen ? 0 : -1}
                      title={t(item.descKey)}
                      className={`arc-showcase-pop__item ${active ? "is-active" : ""}`}
                      data-sfx="tab"
                      onClick={() => selectShowcaseMode(item.id)}
                    >
                      <strong>{t(item.labelKey)}</strong>
                      {active && <LuCheck className="arc-showcase-pop__check" aria-hidden />}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="arc-showcase-fan7">
            {showcaseCards.length > 0 ? (
              showcaseCards.map(({ uid, uuid, face: card }, index, list) => {
                const mid = (list.length - 1) / 2
                const offset = index - mid
                const dist = Math.abs(offset)
                // 收藏模式点卡看这张卡的详情；出战 / 随机模式点卡去编队
                const toDetail = showcaseMode === "collection" && uuid
                const target = toDetail ? `/cards/${uuid}` : FLAT_ROUTES.deck
                return (
                  <div
                    key={uid}
                    className="arc-s7-card"
                    style={{ ["--offset" as string]: offset, ["--dist" as string]: dist, ["--idx" as string]: index }}
                    role="button"
                    tabIndex={0}
                    aria-label={t(toDetail ? "home.showcase.cardDetailAria" : "home.showcase.cardAria", { name: card.name })}
                    onClick={() => navigate(target)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault()
                        navigate(target)
                      }
                    }}
                  >
                    <GameCardFace card={card} eager />
                    <div className="arc-holo-foil" aria-hidden />
                  </div>
                )
              })
            ) : (
              <div className="arc-deck-empty arc-glass-console">
                {showcaseMode === "collection" ? (
                  <>
                    <p className="arc-card__title">
                      {favoriteCards === null
                        ? favoritesFailed
                          ? t("home.showcase.collectionFailed")
                          : t("home.showcase.collectionLoading")
                        : t("home.showcase.collectionEmpty")}
                    </p>
                    <p className="arc-card__sub">
                      {favoriteCards === null && favoritesFailed
                        ? t("home.showcase.collectionFailedBody")
                        : t("home.showcase.collectionBody")}
                    </p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.album}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        {t("home.showcase.goAlbum")}
                      </span>
                    </Link>
                  </>
                ) : showcaseMode === "random" ? (
                  <>
                    <p className="arc-card__title">{randomCards === null ? t("home.showcase.randomLoading") : t("home.showcase.randomEmpty")}</p>
                    <p className="arc-card__sub">{t("home.showcase.randomBody")}</p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.packs}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        {t("home.showcase.goPacks")}
                      </span>
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="arc-card__title">{deck ? t("home.showcase.deckEmpty") : t("home.showcase.deckLoading")}</p>
                    <p className="arc-card__sub">{t("home.showcase.deckBody")}</p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.deck}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        {t("home.showcase.goDeck")}
                      </span>
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="arc-deck-meta">
            <div className="arc-power">
              <span className="arc-power__label">{t("home.power")}</span>
              <span className="arc-power__val">{num(totalPower)}</span>
            </div>
          </div>
        </section>

        {/* 右侧 38%：行动中控台 */}
        <aside className="arc-console" aria-label={t("home.console")}>
          {/* 1. 最上面：开包抽卡（长方形主按钮） */}
          <Link className="arc-banner-btn arc-banner-btn--main" to={FLAT_ROUTES.packs}>
            <div className="arc-banner-btn__copy">
              <span className="arc-banner-btn__sub">
                {packs === null
                  ? t("home.banner.packsLoading")
                  : packTotal > 0
                    ? t("home.banner.packsCount", { count: num(packTotal) })
                    : t("home.banner.packsEmpty")}
              </span>
              <h2 className="arc-banner-btn__title">{t("home.banner.packs")}</h2>
            </div>
            <div className="arc-banner-btn__badge" aria-hidden>
              {packTotal > 0 && <span className="arc-banner-btn__count">{num(packTotal)}</span>}
              <svg className="arc-banner-svg" viewBox="0 0 36 36" fill="none">
                <rect x="7" y="5" width="22" height="26" rx="4" stroke="currentColor" strokeWidth="2.2" />
                <path d="M11 10.5h14M18 14.5l3.2 4.5-3.2 4.5-3.2-4.5 3.2-4.5z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M12 26.5h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
              </svg>
            </div>
          </Link>

          {/* 2. 次最上面：远征出击（长方形副按钮） */}
          <Link className="arc-banner-btn arc-banner-btn--sub arc-glass-console" to={FLAT_ROUTES.expedition}>
            <div className="arc-banner-btn__copy">
              <span className="arc-banner-btn__sub">
                {currentExp
                  ? `${t("home.banner.inProgress", { name: currentExp.map.name })}${runHp ? t("home.banner.hp", { pct: runHp.pct }) : ""}`
                  : t("home.banner.lineup", { count: filledCount, total: DECK_SIZE })}
              </span>
              <h2 className="arc-banner-btn__title">
                {currentExp ? t("home.banner.continue") : t("home.banner.start")}
              </h2>
              {runHp && (
                <div className="arc-hp arc-hp--compact">
                  <div className="arc-hp__track">
                    <i style={{ width: `${runHp.pct}%` }} />
                  </div>
                </div>
              )}
            </div>
            <div className="arc-banner-btn__badge arc-banner-btn__badge--sub" aria-hidden>
              <svg className="arc-banner-svg" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="18" r="12" stroke="currentColor" strokeWidth="2.2" />
                <path d="M22.8 13.2l-2.6 7-7 2.6 2.6-7 7-2.6z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="18" cy="18" r="1.5" fill="currentColor" />
              </svg>
            </div>
          </Link>

          {/* 3. 次级入口：圆形徽章 + 标题（与远征同款玻璃圆角方块，无描述文字） */}
          <div className="arc-tile-grid">
            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-osu)" }} to={FLAT_ROUTES.deck}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiCardPlay />
              </span>
              <span className="arc-square-tile__title">{t("common.deck")}</span>
            </Link>

            {supply?.canClaim ? (
              <button
                type="button"
                className="arc-square-tile arc-square-tile--ready arc-glass-console"
                style={{ ["--tile-accent" as string]: "var(--arc-gold)" }}
                disabled={supplyClaiming}
                title={t("home.tile.supplyReady")}
                onClick={() => void onClaimSupply()}
              >
                <span className="arc-square-tile__dot" aria-hidden />
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiChest />
                </span>
                <span className="arc-square-tile__title">{supplyClaiming ? t("home.tile.claimingSupply") : t("common.supply")}</span>
              </button>
            ) : (
              <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-gold)" }} to={FLAT_ROUTES.supply}>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiChest />
                </span>
                <span className="arc-square-tile__title">{t("common.supply")}</span>
              </Link>
            )}

            {quests && quests.claimable > 0 ? (
              <button
                type="button"
                className="arc-square-tile arc-square-tile--ready arc-glass-console"
                style={{ ["--tile-accent" as string]: "var(--arc-osu)" }}
                disabled={questActions.busy !== null}
                title={t("home.tile.questsReady", { count: num(quests.claimable) })}
                onClick={() => void questActions.claimAll()}
              >
                <span className="arc-square-tile__badge">{num(quests.claimable)}</span>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiTrophyCup />
                </span>
                <span className="arc-square-tile__title">{questActions.busy === "claim-all" ? t("home.tile.claimingQuests") : t("home.tile.quests")}</span>
              </button>
            ) : (
              <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-osu)" }} to={FLAT_ROUTES.quests}>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiTrophyCup />
                </span>
                <span className="arc-square-tile__title">{t("home.tile.quests")}</span>
              </Link>
            )}

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-cyan)" }} to={FLAT_ROUTES.codex}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiBookCover />
              </span>
              <span className="arc-square-tile__title">{t("common.codex")}</span>
            </Link>

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-gold)" }} to={FLAT_ROUTES.shop}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiShop />
              </span>
              <span className="arc-square-tile__title">{t("common.shop")}</span>
            </Link>

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-good)" }} to={FLAT_ROUTES.market}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiSwapBag />
              </span>
              <span className="arc-square-tile__title">{t("common.market")}</span>
            </Link>
          </div>

          {/* 4. 今日打歌悬赏（轻量单条） */}
          {dailyBeatmap && daily && (
            <section className="arc-bounty-slim arc-glass-console">
              <span className="arc-bounty-slim__disc" aria-hidden>
                {dailyBeatmap.coverUrl && brokenCover !== dailyBeatmap.coverUrl ? (
                  <img
                    src={dailyBeatmap.coverUrl}
                    alt=""
                    onError={() => setBrokenCover(dailyBeatmap.coverUrl ?? null)}
                  />
                ) : (
                  <GiCompactDisc />
                )}
              </span>
              <div className="arc-bounty-slim__info">
                <div className="arc-bounty-slim__top">
                  <span className="arc-bounty__tag">{t("home.bounty.tag")}</span>
                  {(daily.view.passed ||
                    dailyBeatmap.minAccuracy !== undefined ||
                    dailyBeatmap.minRank !== undefined) && (
                    <span className="arc-bounty__status">
                      {daily.view.passed
                        ? daily.view.bestAccuracy !== undefined
                          ? `PASSED · ${daily.view.bestAccuracy.toFixed(2)}%`
                          : "PASSED"
                        : dailyBeatmap.minAccuracy !== undefined
                          ? t("home.bounty.minAcc", { value: dailyBeatmap.minAccuracy })
                          : t("home.bounty.minRank", { value: dailyBeatmap.minRank ?? "" })}
                    </span>
                  )}
                </div>
                <p className="arc-bounty-slim__title" title={dailyBeatmap.title}>{dailyBeatmap.title}</p>
                <div className="arc-bounty-slim__btns">
                  <a
                    className="arc-mini-btn arc-mini-btn--accent"
                    href={dailyBeatmap.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <GiPlayButton aria-hidden />
                    {t("home.bounty.play")}
                  </a>
                  {daily.view.passed && dailyQuest?.claimable ? (
                    <button
                      type="button"
                      className="arc-mini-btn arc-mini-btn--gold"
                      disabled={dailyBusy !== null}
                      onClick={() => void onClaimDaily(dailyQuest.id)}
                    >
                      {dailyBusy === "claim" ? "…" : t("home.bounty.claim")}
                    </button>
                  ) : (
                    <DailyCheck
                      key={daily.cooldownUntil}
                      until={daily.cooldownUntil}
                      linked={progress.linkedAccount}
                      passed={daily.view.passed}
                      busy={dailyBusy}
                      onCheck={onCheckDaily}
                    />
                  )}
                </div>
              </div>
            </section>
          )}
        </aside>
      </div>

      {supplyGains && <SupplyGainsDialog gains={supplyGains} onClose={() => setSupplyGains(null)} />}
    </div>
  )
}

/** 每秒只更新核验按钮。新冷却开始时按新的截止时间重新读钟。 */
function DailyCheck({ until, linked, passed, busy, onCheck }: {
  until: number
  linked: boolean
  passed: boolean
  busy: "check" | "claim" | null
  onCheck: () => void
}) {
  const t = useT()
  const now = useNow(1000, until)
  const seconds = Math.max(0, Math.floor((until - now) / 1000))
  return (
    <button
      type="button"
      className="arc-mini-btn"
      disabled={!linked || busy !== null || seconds > 0 || passed}
      onClick={onCheck}
    >
      {passed ? t("home.bounty.claimed")
        : !linked ? t("home.bounty.unlinked")
        : busy === "check" ? "…"
        : seconds > 0 ? `${seconds}s`
        : t("home.bounty.check")}
    </button>
  )
}
