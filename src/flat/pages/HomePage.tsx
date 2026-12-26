import { useEffect, useMemo, useRef, useState } from "react"
import {
  GiBookCover,
  GiCardPlay,
  GiChest,
  GiCompactDisc,
  GiPlayButton,
  GiShop,
  GiTrophyCup,
} from "react-icons/gi"

import { LuBackpack, LuCheck, LuPencil } from "react-icons/lu"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { fetchUserCards, toFace, type ApiDeck, type ApiUserCard } from "@/desk/session/api"
import { fetchDeckAfterLeftSave } from "@/flat/cards/deckSave"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { computeRunHp } from "@/expedition/metrics"
import { CompassIcon, PackIcon } from "@/flat/home/bannerIcons"
import { useCurrentExpedition } from "@/flat/home/ExpeditionCard"
import { NextStepBanner } from "@/flat/home/NextStepBanner"
import { useQuestActions } from "@/flat/quests/actions"
import { refreshQuestsUnlessPending, useQuests } from "@/flat/quests/store"
import { useOsuDaily, useOsuMilestones } from "@/flat/quests/useOsuDaily"
import { DAILY_FROM_HOME_PATH, FLAT_ROUTES, navigate } from "@/flat/router"
import type { SupplyGain } from "@/flat/supply/api"
import { refreshSupplyUnlessPending, useSupply } from "@/flat/supply/store"
import { SupplyGainsDialog, useSupplyActions } from "@/flat/supply/supplyUi"
import { useNarrow } from "@/flat/ui/narrow"
import { useNow } from "@/flat/ui/time"
import { useDismiss } from "@/flat/ui/useDismiss"
import { mapName } from "@/i18n/maps"
import { useT, type MessageKey } from "@/i18n/messages"
import { featureLockHint } from "@/tutorial/unlocks"
import { DECK_SIZE } from "@choke/shared/config"
import { MYSTERY_PACK_ID } from "@choke/shared/content"

import "@/flat/supply/supply.css"
import "./arcade-lobby.css"

const num = (value: number) => value.toLocaleString("en-US")

type ShowcaseMode = "deck" | "collection" | "random"

const SHOWCASE_MODES: readonly { id: ShowcaseMode; labelKey: MessageKey }[] = [
  { id: "deck", labelKey: "home.showcase.deck" },
  { id: "collection", labelKey: "home.showcase.collection" },
  { id: "random", labelKey: "home.showcase.random" },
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
}
const homeCache = new Map<string, HomeCache>()

function getHomeCache(userId: string): HomeCache {
  let entry = homeCache.get(userId)
  if (!entry) {
    entry = { deck: null, randomCards: null, favorites: null }
    homeCache.set(userId, entry)
  }
  return entry
}

/** 街机卡牌风游戏大厅主界面（`/`）：左宽幅 3D 卡组舞台 + 右行动中控台 */
export function HomePage() {
  const { user, progress, packs } = useFlat()
  const t = useT()
  /** 手机上引导圈底栏的「远征」，首页这颗不带引导 ID */
  const narrow = useNarrow()
  const cached = getHomeCache(user.id)
  const expedition = useCurrentExpedition(user.id)
  const { data: supply } = useSupply()
  const { claiming: supplyClaiming, claim: claimSupply } = useSupplyActions()
  const { data: quests } = useQuests()
  const questActions = useQuestActions()

  const [deck, setDeck] = useState<ApiDeck | null>(() => cached.deck)
  const [deckStatus, setDeckStatus] = useState<"loading" | "ready" | "failed">("loading")
  const deckFailed = deckStatus === "failed"
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseMode>(() => readShowcaseMode(user.id))
  const [randomCards, setRandomCards] = useState<ApiUserCard[] | null>(() => cached.randomCards)
  const [randomFailed, setRandomFailed] = useState(false)
  const [favoriteCards, setFavoriteCards] = useState<ApiUserCard[] | null>(() => cached.favorites)
  const [favoritesFailed, setFavoritesFailed] = useState(false)
  const [retrySeq, setRetrySeq] = useState(0)
  // 切换账号（页面没卸载）时，按新账号重读展示模式并清掉随机卡：在渲染里比对上一次的 id，比 effect 里 setState 少一次多余渲染
  const [showcaseOwner, setShowcaseOwner] = useState(user.id)
  if (showcaseOwner !== user.id) {
    setShowcaseOwner(user.id)
    setShowcaseMode(readShowcaseMode(user.id))
    setDeck(cached.deck)
    setDeckStatus("loading")
    setRandomCards(cached.randomCards)
    setRandomFailed(false)
    setFavoriteCards(cached.favorites)
    setFavoritesFailed(false)
  }
  const [popOpen, setPopOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  useDismiss(popRef, popOpen, () => setPopOpen(false))
  const [supplyGains, setSupplyGains] = useState<SupplyGain[] | null>(null)
  // 暂无推荐谱面或读取失败时 view 里没有谱面，下面的打歌小条整条不出现
  const daily = useOsuDaily()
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
    fetchDeckAfterLeftSave(user.id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        getHomeCache(user.id).deck = res
        setDeck(res)
        setDeckStatus("ready")
      })
      .catch(() => {
        if (controller.signal.aborted) return
        // 刚离开配队页时缓存可能是改动前的阵容：读不到就不再摆它，换成重试
        getHomeCache(user.id).deck = null
        setDeck(null)
        setDeckStatus("failed")
      })
    return () => controller.abort()
  }, [user.id, retrySeq])

  useEffect(() => {
    void refreshSupplyUnlessPending()
    void refreshQuestsUnlessPending()
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshSupplyUnlessPending()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  useEffect(() => {
    if (showcaseMode !== "random" || getHomeCache(user.id).randomCards) return
    const controller = new AbortController()
    fetchUserCards(user.id, { limit: 60, signal: controller.signal })
      .then((res) => {
        if (!mounted.current) return
        const picked = pickRandomCards(res.rows, 7)
        getHomeCache(user.id).randomCards = picked
        setRandomCards(picked)
        setRandomFailed(false)
      })
      .catch(() => {
        if (controller.signal.aborted || !mounted.current) return
        setRandomFailed(true)
      })
    return () => controller.abort()
  }, [user.id, showcaseMode, retrySeq])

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
  }, [user.id, showcaseMode, retrySeq])

  const retryShowcase = () => {
    setDeckStatus("loading")
    setRandomFailed(false)
    setFavoritesFailed(false)
    setRetrySeq((n) => n + 1)
  }

  // 战力按整队计算；出战模式的扇面只展示主力（第 1–7 位），空着的不拿替补补。菜单和任务状态变化时复用已转换的卡面。
  const { showcaseCards, totalPower, filledCount } = useMemo(() => {
    const filled = deck?.slots.flatMap(({ card }) => card ? [card] : []) ?? []
    const source = showcaseMode === "deck" ? filled : showcaseMode === "random" ? randomCards ?? [] : favoriteCards ?? []
    const faces = source.map((row) => ({ uid: row.userCardId, uuid: row.uuid, face: toFace(row) }))
    const main = new Set(deck?.slots.slice(0, 7).map(({ card }) => card?.userCardId))
    return {
      showcaseCards: (showcaseMode === "deck" ? faces.filter(({ uid }) => main.has(uid)) : faces).slice(0, 7),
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

  // 神秘卡包在背包里答完问卷才能开，不算进开包页能开的数
  const packTotal = Object.entries(packs ?? {}).reduce(
    (sum, [pool, count]) => (pool === MYSTERY_PACK_ID ? sum : sum + count),
    0,
  )

  const questsLocked = featureLockHint("quests", progress) !== null
  const claimableQuests = questsLocked ? 0 : (quests?.claimable ?? 0)

  const dailyBeatmap = daily.view?.beatmap
  const { miles: dailyMiles, next: dailyMile } = useOsuMilestones()

  const onClaimSupply = async () => {
    const gains = await claimSupply()
    if (gains && gains.length > 0) setSupplyGains(gains)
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
                // 点卡优先进对应的卡面详情；拿不到 uuid 时退回编队
                const toDetail = Boolean(uuid)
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
                    {favoriteCards === null && favoritesFailed ? (
                      <button type="button" className="arc-edit-btn arc-glass-capsule arc-slant" onClick={retryShowcase}>
                        <span className="arc-unslant arc-edit-btn__in">{t("common.retry")}</span>
                      </button>
                    ) : (
                      <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.album}>
                        <span className="arc-unslant arc-edit-btn__in">
                          <GiCardPlay aria-hidden />
                          {t("home.showcase.goAlbum")}
                        </span>
                      </Link>
                    )}
                  </>
                ) : showcaseMode === "random" ? (
                  <>
                    <p className="arc-card__title">
                      {randomCards === null
                        ? randomFailed
                          ? t("home.showcase.randomFailed")
                          : t("home.showcase.randomLoading")
                        : t("home.showcase.randomEmpty")}
                    </p>
                    {randomCards === null && randomFailed ? (
                      <button type="button" className="arc-edit-btn arc-glass-capsule arc-slant" onClick={retryShowcase}>
                        <span className="arc-unslant arc-edit-btn__in">{t("common.retry")}</span>
                      </button>
                    ) : (
                      <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.packs}>
                        <span className="arc-unslant arc-edit-btn__in">
                          <GiCardPlay aria-hidden />
                          {t("home.showcase.goPacks")}
                        </span>
                      </Link>
                    )}
                  </>
                ) : (
                  <>
                    <p className="arc-card__title">
                      {deck
                        ? t("home.showcase.deckEmpty")
                        : deckFailed
                          ? t("home.showcase.deckFailed")
                          : t("home.showcase.deckLoading")}
                    </p>
                    {!deck && deckFailed ? (
                      <button type="button" className="arc-edit-btn arc-glass-capsule arc-slant" onClick={retryShowcase}>
                        <span className="arc-unslant arc-edit-btn__in">{t("common.retry")}</span>
                      </button>
                    ) : (
                      <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.deck}>
                        <span className="arc-unslant arc-edit-btn__in">
                          <GiCardPlay aria-hidden />
                          {t("home.showcase.goDeck")}
                        </span>
                      </Link>
                    )}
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
          {progress.tutorialDone ? (
            <>
              {/* 1. 最上面：下一步，这一屏唯一的主按钮 */}
              <NextStepBanner expedition={expedition} deck={deck} deckReady={deckStatus !== "loading"} packTotal={packTotal} />

              {/* 2. 开包和远征：固定位置的两个常用入口，并排收小，不和「下一步」抢 */}
              <div className="arc-banner-pair">
                <Link className="arc-banner-btn arc-banner-btn--sub arc-glass-console" to={FLAT_ROUTES.packs}>
                  <div className="arc-banner-btn__copy">
                    <h2 className="arc-banner-btn__title">{t("nav.packs")}</h2>
                    <span className="arc-banner-btn__sub">
                      {packs === null
                        ? t("home.entry.packsOpen")
                        : packTotal > 0
                          ? t("home.entry.packsCount", { count: num(packTotal) })
                          : t("home.entry.packsNone")}
                    </span>
                  </div>
                  <div className="arc-banner-btn__badge arc-banner-btn__badge--sub" aria-hidden>
                    <PackIcon />
                  </div>
                </Link>
                <Link className="arc-banner-btn arc-banner-btn--sub arc-glass-console" to={FLAT_ROUTES.expedition} data-tutorial-id={narrow ? undefined : "flat-expedition-entry"}>
                  <div className="arc-banner-btn__copy">
                    <h2 className="arc-banner-btn__title">{t("nav.expedition")}</h2>
                    <span className="arc-banner-btn__sub">
                      {currentExp ? t("home.entry.running") : t("home.entry.pickMap")}
                    </span>
                  </div>
                  <div className="arc-banner-btn__badge arc-banner-btn__badge--sub" aria-hidden>
                    <CompassIcon />
                  </div>
                </Link>
              </div>
            </>
          ) : (
            <>
              {/* 新手引导期间：开包（主）+ 远征（副），下一步由引导卡来讲 */}
              <Link className="arc-banner-btn arc-banner-btn--main" to={FLAT_ROUTES.packs}>
                <div className="arc-banner-btn__copy">
                  {(packs === null || packTotal > 0) && (
                    <span className="arc-banner-btn__sub">
                      {packs === null
                        ? t("home.banner.packsLoading")
                        : t("home.banner.packsCount", { count: num(packTotal) })}
                    </span>
                  )}
                  <h2 className="arc-banner-btn__title">{t("home.banner.packs")}</h2>
                </div>
                <div className="arc-banner-btn__badge" aria-hidden>
                  {packTotal > 0 && <span className="arc-banner-btn__count">{num(packTotal)}</span>}
                  <PackIcon />
                </div>
              </Link>

              <Link className="arc-banner-btn arc-banner-btn--sub arc-glass-console" to={FLAT_ROUTES.expedition} data-tutorial-id={narrow ? undefined : "flat-expedition-entry"}>
                <div className="arc-banner-btn__copy">
                  <span className="arc-banner-btn__sub">
                    {currentExp
                      ? `${t("home.banner.inProgress", { name: mapName(currentExp.mapId, currentExp.map.name) })}${runHp ? t("home.banner.hp", { pct: runHp.pct }) : ""}`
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
                  <CompassIcon />
                </div>
              </Link>
            </>
          )}

          {/* 3. 次级入口：补给、任务、图鉴、背包、商店。聊天走悬浮球，不占格 */}
          <div className="arc-tile-grid">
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

            {claimableQuests > 0 ? (
              <button
                type="button"
                className="arc-square-tile arc-square-tile--ready arc-glass-console"
                style={{ ["--tile-accent" as string]: "var(--arc-osu)" }}
                disabled={questActions.busy !== null}
                title={t("home.tile.questsReady", { count: num(claimableQuests) })}
                onClick={() => void questActions.claimAll()}
              >
                <span className="arc-square-tile__badge">{num(claimableQuests)}</span>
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

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-purple)" }} to={FLAT_ROUTES.backpack}>
              <span className="arc-square-tile__circle" aria-hidden>
                <LuBackpack />
              </span>
              <span className="arc-square-tile__title">{t("nav.backpack")}</span>
            </Link>

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-gold)" }} to={FLAT_ROUTES.shop}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiShop />
              </span>
              <span className="arc-square-tile__title">{t("common.shop")}</span>
            </Link>
          </div>

          {/* 4. 今日打歌悬赏（轻量单条） */}
          {dailyBeatmap && daily.view && (
            <section className="arc-bounty-slim arc-glass-console">
              {/* 封面和歌名都进推歌页；读屏和键盘只留歌名那一个链接 */}
              <Link className="arc-bounty-slim__disc" to={DAILY_FROM_HOME_PATH} aria-hidden tabIndex={-1}>
                {dailyBeatmap.coverUrl && brokenCover !== dailyBeatmap.coverUrl ? (
                  <img
                    src={dailyBeatmap.coverUrl}
                    alt=""
                    onError={() => setBrokenCover(dailyBeatmap.coverUrl ?? null)}
                  />
                ) : (
                  <GiCompactDisc />
                )}
              </Link>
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
                <Link className="arc-bounty-slim__title" to={DAILY_FROM_HOME_PATH} title={dailyBeatmap.title}>
                  {dailyBeatmap.title}
                </Link>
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
                  {/* 和任务页推歌卡同一口径：有可领的那档先领；今天没通过就检查；通过了写下一档的进度 */}
                  {dailyMile?.claimable ? (
                    <button
                      type="button"
                      className="arc-mini-btn arc-mini-btn--gold"
                      disabled={daily.busy !== null}
                      onClick={() => void daily.claim(dailyMile.id)}
                    >
                      {daily.busy === "claim" ? "…" : t("home.bounty.claim")}
                    </button>
                  ) : daily.view.passed ? (
                    <button type="button" className="arc-mini-btn" disabled>
                      {dailyMile
                        ? t("home.bounty.nextMile", {
                            n: Math.min(dailyMile.progress, dailyMile.target),
                            target: dailyMile.target,
                          })
                        : // 里程碑还没取回来时不能说「领完了」
                          t(dailyMiles.length > 0 ? "home.bounty.allClaimed" : "osu.passedToday")}
                    </button>
                  ) : (
                    <DailyCheck
                      key={daily.cooldownUntil}
                      until={daily.cooldownUntil}
                      linked={progress.linkedAccount}
                      busy={daily.busy}
                      onCheck={() => void daily.check()}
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
function DailyCheck({ until, linked, busy, onCheck }: {
  until: number
  linked: boolean
  busy: "check" | "claim" | null
  onCheck: () => void
}) {
  const t = useT()
  const now = useNow(1000, until)
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  return (
    <button
      type="button"
      className="arc-mini-btn"
      disabled={!linked || busy !== null || seconds > 0}
      onClick={onCheck}
    >
      {!linked ? t("home.bounty.unlinked")
        : busy === "check" ? "…"
        : seconds > 0 ? `${seconds}s`
        : t("home.bounty.check")}
    </button>
  )
}
