import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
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
import { computeRunHp } from "@/flat/expedition/metrics"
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
import { useLobbyBg } from "@/flat/ui/useLobbyBg"
import { refreshProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"
import { DECK_SIZE } from "@choke/shared/config"
import type { OsuDailyView } from "@choke/shared/osu-daily"

import "@/flat/supply/supply.css"
import "./arcade-lobby.css"

const num = (value: number) => value.toLocaleString("en-US")

type ShowcaseMode = "deck" | "collection" | "random"

const SHOWCASE_MODES: readonly { id: ShowcaseMode; label: string; desc: string }[] = [
  { id: "deck", label: "出战卡组", desc: "默认 · 展示当前上阵阵容" },
  { id: "collection", label: "我的收藏", desc: "自选 · 后续可在卡册中标记" },
  { id: "random", label: "随机轮播", desc: "随机 · 从卡册抽取 7 张展示" },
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

/** 街机卡牌风游戏大厅主界面（`/`）：左宽幅 3D 卡组舞台 + 右行动中控台 */
export function HomePage() {
  const { user, progress, packs, notify, refreshUser, refreshPacks } = useFlat()
  const expedition = useCurrentExpedition(user.id)
  const { data: supply } = useSupply()
  const { claiming: supplyClaiming, claim: claimSupply } = useSupplyActions()
  const { data: quests } = useQuests()
  const questActions = useQuestActions()
  const now = useNow(1000)

  const [deck, setDeck] = useState<ApiDeck | null>(null)
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseMode>(() => readShowcaseMode(user.id))
  const [randomCards, setRandomCards] = useState<ApiUserCard[] | null>(null)
  // 切换账号（页面没卸载）时，按新账号重读展示模式并清掉随机卡：在渲染里比对上一次的 id，比 effect 里 setState 少一次多余渲染
  const [showcaseOwner, setShowcaseOwner] = useState(user.id)
  if (showcaseOwner !== user.id) {
    setShowcaseOwner(user.id)
    setShowcaseMode(readShowcaseMode(user.id))
    setRandomCards(null)
  }
  const [popOpen, setPopOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  useDismiss(popRef, popOpen, () => setPopOpen(false))
  const [supplyGains, setSupplyGains] = useState<SupplyGain[] | null>(null)
  const [daily, setDaily] = useState<{ view: OsuDailyView; cooldownUntil: number } | null>(null)
  const [dailyBusy, setDailyBusy] = useState<"check" | "claim" | null>(null)
  const [brokenCover, setBrokenCover] = useState<string | null>(null)
  const [loadedCover, setLoadedCover] = useState<string | null>(null)
  const lobbyBg = useLobbyBg()
  const [bgHost] = useState<Element | null>(() =>
    typeof document !== "undefined" ? document.querySelector(".flat-app--arcade") : null,
  )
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
      .then((res) => setDeck(res))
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
        setDaily({
          view,
          cooldownUntil: view.cooldownSeconds > 0 ? Date.now() + view.cooldownSeconds * 1000 : 0,
        })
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
    if (showcaseMode !== "random") return
    const controller = new AbortController()
    fetchUserCards(user.id, { limit: 60, signal: controller.signal })
      .then((res) => {
        if (mounted.current) setRandomCards(pickRandomCards(res.rows, 7))
      })
      .catch(() => {
        /* 读取失败时保持空态提示 */
      })
    return () => controller.abort()
  }, [user.id, showcaseMode])

  const filledCards = deck
    ? deck.slots.map((slot) => slot.card).filter((card): card is NonNullable<typeof card> => card !== null)
    : []
  const showcaseCards =
    showcaseMode === "deck"
      ? filledCards.slice(0, 7)
      : showcaseMode === "random"
        ? (randomCards ?? [])
        : []
  const totalPower = (showcaseMode === "deck" ? filledCards : showcaseCards).reduce(
    (sum, card) => sum + battlePower(toFace(card)),
    0,
  )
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

  const currentExp = expedition.state.status === "ready" ? expedition.state.current : null
  const runHp = currentExp ? computeRunHp(currentExp) : null

  const packTotal = packs ? Object.values(packs).reduce((sum, count) => sum + count, 0) : 0

  const dailyBeatmap = daily?.view.beatmap
  const dailyQuest = quests?.quests.find((entry) => entry.event === "osu-daily-pass")
  const dailyCooldown = daily ? Math.max(0, Math.floor((daily.cooldownUntil - now) / 1000)) : 0

  const onCheckDaily = async () => {
    if (dailyBusy !== null) return
    setDailyBusy("check")
    try {
      const result = await checkOsuDaily(user.id)
      if (result.passed) {
        notify("通过了！奖励可以领了", "success")
        await refreshQuests()
      } else if (result.reason === "no-score") {
        notify("还没找到你今天在这张谱面上的成绩，打完后稍等一会儿再检查")
      } else {
        notify("找到了成绩，但没达到条件")
      }
      if (mounted.current) await loadDaily()
    } catch (error) {
      notify(error instanceof Error ? error.message : "检查失败，请稍后再试", "error")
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
      notify(rewards.length > 0 ? `获得：${rewardText(rewards)}` : "已领取", "success")
      refreshUser()
      refreshPacks()
      void refreshProgress()
      await refreshQuests()
    } catch (error) {
      notify(error instanceof Error ? error.message : "领取失败，请稍后再试", "error")
      await refreshQuests()
    } finally {
      if (mounted.current) setDailyBusy(null)
    }
  }

  const onClaimSupply = async () => {
    const res = await claimSupply()
    if (res && res.length > 0) setSupplyGains(res)
  }

  const lobbyBgNode =
    lobbyBg === "welcome" ? (
      <div className="arc-bg-welcome" aria-hidden>
        <div className="arc-bg-welcome__img" />
        <div className="arc-bg-beatmap__scrim" />
        <div className="arc-bg-beatmap__grain" />
      </div>
    ) : lobbyBg === "daily" && dailyBeatmap?.coverUrl && brokenCover !== dailyBeatmap.coverUrl ? (
      <div
        className={`arc-bg-beatmap ${loadedCover === dailyBeatmap.coverUrl ? "is-ready" : ""}`}
        aria-hidden
      >
        <div
          className="arc-bg-beatmap__img"
          style={{ backgroundImage: `url("${dailyBeatmap.coverUrl}")` }}
        />
        <img
          className="sr-only"
          src={dailyBeatmap.coverUrl}
          alt=""
          onLoad={() => setLoadedCover(dailyBeatmap.coverUrl ?? null)}
          onError={() => setBrokenCover(dailyBeatmap.coverUrl ?? null)}
        />
        <div className="arc-bg-beatmap__scrim" />
        <div className="arc-bg-beatmap__grain" />
      </div>
    ) : null

  return (
    <div className="arcade-lobby">
      {lobbyBgNode && (bgHost ? createPortal(lobbyBgNode, bgHost) : lobbyBgNode)}
      <h1 className="sr-only">Choke! 游戏大厅</h1>

      <div className="arc-stage">
        {/* 左侧 58%：3D 透视全息卡组展示 */}
        <section className="arc-deck-stage arc-stage-hero-fan" aria-label="出战阵容展示">
          <div className="arc-deck-stage__aura" aria-hidden />

          <div className="arc-deck-head" ref={popRef}>
            <span className="arc-deck-tag">{currentModeInfo.label}</span>
            <button
              type="button"
              className="arc-deck-edit"
              aria-expanded={popOpen}
              aria-haspopup="menu"
              aria-label="切换展示模式"
              title="切换展示内容"
              data-sfx="toggle"
              onClick={() => setPopOpen((v) => !v)}
            >
              <LuPencil aria-hidden />
            </button>
            <div className={`arc-showcase-drawer ${popOpen ? "is-open" : ""}`} aria-hidden={!popOpen}>
              <div className="arc-showcase-pop arc-glass-console" role="menu" aria-label="选择大厅展示内容">
                {SHOWCASE_MODES.map((item) => {
                  const active = item.id === showcaseMode
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      tabIndex={popOpen ? 0 : -1}
                      title={item.desc}
                      className={`arc-showcase-pop__item ${active ? "is-active" : ""}`}
                      data-sfx="tab"
                      onClick={() => selectShowcaseMode(item.id)}
                    >
                      <strong>{item.label}</strong>
                      {active && <LuCheck className="arc-showcase-pop__check" aria-hidden />}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="arc-showcase-fan7">
            {showcaseCards.length > 0 ? (
              showcaseCards.map((card, index, list) => {
                const mid = (list.length - 1) / 2
                const offset = index - mid
                const dist = Math.abs(offset)
                return (
                  <div
                    key={card.id}
                    className="arc-s7-card"
                    style={{ ["--offset" as string]: offset, ["--dist" as string]: dist, ["--idx" as string]: index }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${card.name}，点击前往编辑卡组`}
                    onClick={() => navigate(FLAT_ROUTES.deck)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault()
                        navigate(FLAT_ROUTES.deck)
                      }
                    }}
                  >
                    <GameCardFace card={toFace(card)} eager />
                    <div className="arc-holo-foil" aria-hidden />
                  </div>
                )
              })
            ) : (
              <div className="arc-deck-empty arc-glass-console">
                {showcaseMode === "collection" ? (
                  <>
                    <p className="arc-card__title">收藏展示敬请期待</p>
                    <p className="arc-card__sub">后续可在卡册中自由收藏任意卡牌并摆到这里，现在可以先去卡册看看。</p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.album}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        去卡册
                      </span>
                    </Link>
                  </>
                ) : showcaseMode === "random" ? (
                  <>
                    <p className="arc-card__title">{randomCards === null ? "正在抽取展示卡牌…" : "卡册里还没有卡牌"}</p>
                    <p className="arc-card__sub">去开几包拿新卡，就能在这里随机轮播展示啦。</p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.packs}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        去开包
                      </span>
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="arc-card__title">{deck ? "还没排好出战卡组" : "正在读取出战卡组…"}</p>
                    <p className="arc-card__sub">从卡册里挑最多 7 张卡组成战队，就能带队去远征。</p>
                    <Link className="arc-edit-btn arc-glass-capsule arc-slant" to={FLAT_ROUTES.deck}>
                      <span className="arc-unslant arc-edit-btn__in">
                        <GiCardPlay aria-hidden />
                        去编队
                      </span>
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="arc-deck-meta">
            <div className="arc-power">
              <span className="arc-power__label">总战力</span>
              <span className="arc-power__val">{num(totalPower)}</span>
            </div>
          </div>
        </section>

        {/* 右侧 38%：行动中控台 */}
        <aside className="arc-console" aria-label="行动中心">
          {/* 1. 最上面：开包抽卡（长方形主按钮） */}
          <Link className="arc-banner-btn arc-banner-btn--main" to={FLAT_ROUTES.packs}>
            <div className="arc-banner-btn__copy">
              <span className="arc-banner-btn__sub">
                {packs === null
                  ? "正在读取卡包库存…"
                  : packTotal > 0
                    ? `待开启 · 当前共有 ${num(packTotal)} 个卡包`
                    : "卡包仓库 · 前往抽卡或购包"}
              </span>
              <h2 className="arc-banner-btn__title">开包抽卡</h2>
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
                  ? `进行中 · ${currentExp.map.name}${runHp ? ` · HP ${runHp.pct}%` : ""}`
                  : `已编队 ${filledCards.length}/${DECK_SIZE} · 选图出击`}
              </span>
              <h2 className="arc-banner-btn__title">
                {currentExp ? "继续远征" : "远征出击"}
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
              <span className="arc-square-tile__title">卡组</span>
            </Link>

            {supply?.canClaim ? (
              <button
                type="button"
                className="arc-square-tile arc-square-tile--ready arc-glass-console"
                style={{ ["--tile-accent" as string]: "var(--arc-gold)" }}
                disabled={supplyClaiming}
                title="补给已就绪，点击领取"
                onClick={() => void onClaimSupply()}
              >
                <span className="arc-square-tile__dot" aria-hidden />
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiChest />
                </span>
                <span className="arc-square-tile__title">{supplyClaiming ? "领取中…" : "补给"}</span>
              </button>
            ) : (
              <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-gold)" }} to={FLAT_ROUTES.supply}>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiChest />
                </span>
                <span className="arc-square-tile__title">补给</span>
              </Link>
            )}

            {quests && quests.claimable > 0 ? (
              <button
                type="button"
                className="arc-square-tile arc-square-tile--ready arc-glass-console"
                style={{ ["--tile-accent" as string]: "var(--arc-osu)" }}
                disabled={questActions.busy !== null}
                title={`${num(quests.claimable)} 项奖励可领`}
                onClick={() => void questActions.claimAll()}
              >
                <span className="arc-square-tile__badge">{num(quests.claimable)}</span>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiTrophyCup />
                </span>
                <span className="arc-square-tile__title">{questActions.busy === "claim-all" ? "领取中…" : "今日任务"}</span>
              </button>
            ) : (
              <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-osu)" }} to={FLAT_ROUTES.quests}>
                <span className="arc-square-tile__circle" aria-hidden>
                  <GiTrophyCup />
                </span>
                <span className="arc-square-tile__title">今日任务</span>
              </Link>
            )}

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-cyan)" }} to={FLAT_ROUTES.codex}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiBookCover />
              </span>
              <span className="arc-square-tile__title">图鉴</span>
            </Link>

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-gold)" }} to={FLAT_ROUTES.shop}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiShop />
              </span>
              <span className="arc-square-tile__title">商店</span>
            </Link>

            <Link className="arc-square-tile arc-glass-console" style={{ ["--tile-accent" as string]: "var(--arc-good)" }} to={FLAT_ROUTES.market}>
              <span className="arc-square-tile__circle" aria-hidden>
                <GiSwapBag />
              </span>
              <span className="arc-square-tile__title">市场</span>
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
                  <span className="arc-bounty__tag">今日打歌悬赏</span>
                  {(daily.view.passed ||
                    dailyBeatmap.minAccuracy !== undefined ||
                    dailyBeatmap.minRank !== undefined) && (
                    <span className="arc-bounty__status">
                      {daily.view.passed
                        ? daily.view.bestAccuracy !== undefined
                          ? `PASSED · ${daily.view.bestAccuracy.toFixed(2)}%`
                          : "PASSED"
                        : dailyBeatmap.minAccuracy !== undefined
                          ? `准度 ≥ ${dailyBeatmap.minAccuracy}%`
                          : `评级 ≥ ${dailyBeatmap.minRank}`}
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
                    去打
                  </a>
                  {daily.view.passed && dailyQuest?.claimable ? (
                    <button
                      type="button"
                      className="arc-mini-btn arc-mini-btn--gold"
                      disabled={dailyBusy !== null}
                      onClick={() => void onClaimDaily(dailyQuest.id)}
                    >
                      {dailyBusy === "claim" ? "…" : "领奖"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="arc-mini-btn"
                      disabled={!progress.linkedAccount || dailyBusy !== null || dailyCooldown > 0 || daily.view.passed}
                      onClick={() => void onCheckDaily()}
                    >
                      {daily.view.passed
                        ? "已领"
                        : !progress.linkedAccount
                          ? "未绑"
                          : dailyBusy === "check"
                            ? "…"
                            : dailyCooldown > 0
                              ? `${dailyCooldown}s`
                              : "查成绩"}
                    </button>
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
