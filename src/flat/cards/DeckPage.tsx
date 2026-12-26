import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import {
  LuCheck,
  LuCircleAlert,
  LuExternalLink,
  LuFilterX,
  LuInfo,
  LuLink2,
  LuLock,
  LuLockOpen,
  LuPackageOpen,
  LuStar,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { JobGlyph } from "@/card/CardFace"
import { GameCardFace } from "@/card/GameCardFace"
import type { Element, Job } from "@/card/types"
import { DECK_SIZE } from "@choke/shared/config"
import {
  constellationCap,
  isHeroCardId,
  levelCap,
} from "@choke/shared/progression"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { NO_FILTER, type CardFilter } from "@/desk/panels/cards/cardFilter"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES, matchFlatRoute, useRoute } from "@/flat/router"
import {
  ApiError,
  CARD_PAGE_SIZE,
  MAX_CARD_PAGES,
  fetchUserCards,
  markUserCards,
  toFace,
  type ApiUserCard,
} from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { useFlat } from "../context"
import {
  usePrepareDrag,
  type DragSelectors,
  type DragSource,
} from "../expedition/prepareDrag"
import { TeamPower } from "../team/TeamParts"
import { toggleOnly } from "../team/teamSummary"
import { FlatDialog } from "../ui/FlatDialog"
import { useResource } from "../ui/useResource"
import { CardDetailDrawer } from "./CardDetailDrawer"
import { CardDetailTool, cardArchiveRows } from "./CardDetailView"
import { CardFullPageLink } from "./CardFullPageLink"
import { CardPageTabs, CardPager, useCardPageSize } from "./CardPages"
import {
  DeckActions,
  DeckOverview,
  DeckSaveTag,
  MAIN_SIZE,
  ZoneTitle,
  summarizeDeck,
} from "./DeckOverview"
import {
  OwnedCardToolbar,
  useOwnedCardLibrary,
  type LibraryView,
  type OwnedCardLibrary,
} from "./OwnedCardLibrary"
import {
  createDeckSaver,
  fetchDeckAfterLeftSave,
  idsOf,
  leaveDeckSaver,
  type DeckCards,
  type DeckSaveError,
  type DeckSaver,
  type SlotIds,
} from "./deckSave"
import { readReturnView, saveReturnView } from "./returnView"
import { dealStyle, useCardDeal } from "./useCardDeal"
import "./deck.css"

type SaveFailure = { cards: DeckCards; message: string; conflict: boolean }
type Block = "listed" | "locked"
/** 已经在槽里、但正在市场挂单或出征中的卡 */
type StuckSlot = { index: number; card: ApiUserCard; block: Block }
type Marks = Pick<ApiUserCard, "isProtected" | "isFavorite">

/** 卡册此刻的查询条件和位置；offset 是第几张，每页张数变了也能翻回同一处 */
interface LibrarySnapshot {
  search: string
  view: LibraryView
  offset: number
  offTeam: boolean
  /** 宽屏记卡册框，窄屏记主区 */
  scroll: { top: number; wide: boolean }
}
/** 去完整详情页之前记下的样子，返回时照着恢复 */
interface DeckReturnView {
  library: LibrarySnapshot
  detail: { cardId: number } | null
}

const BENCH_SIZE = DECK_SIZE - MAIN_SIZE

/** 触屏按住这么久才抬卡，和远征准备页一样；之前手指一动就是在滑页面 */
const TOUCH_HOLD_MS = 300

/** 配队页给拖拽和落位动画的一套选择器（远征准备页用默认值） */
const DECK_DRAG: DragSelectors = {
  dragButton: ".deck-tile__card:not([data-blocked]), .deck-slot__card",
  dragCard: ".deck-drag-card",
  cardFace: ".card-face, .deck-avatar",
  poolTile: ".deck-tile__card",
  lineup: ".deck-team",
  poolScroll: ".deck-results",
  filledSlot: ".deck-slot__card[data-drop-slot]",
  displacedClass: "deck-displaced",
}

const WIDE_DECK = "(min-width: 1200px)"
const wideDeck = () => window.matchMedia(WIDE_DECK).matches
function subscribeWideDeck(notify: () => void) {
  const media = window.matchMedia(WIDE_DECK)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

// 卡册每页张数：≥1200px 在框里滚，48 张（8 × 6）；900–1199px 整页滚动，12 张（6 × 2）
const WIDE_PAGE = 48
const DESKTOP_PAGE = 12
const DESKTOP = "(min-width: 900px)"
const desktopWidth = () => window.matchMedia(DESKTOP).matches
function subscribeDesktop(notify: () => void) {
  const media = window.matchMedia(DESKTOP)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

function libraryScrollContainer(results: HTMLElement, wide: boolean) {
  return wide ? results : results.closest<HTMLElement>(".flat-main")
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback
}

/** 主力 7 格原样，替补去掉空隙往前靠：页面上读队伍都先过它，下标处处一致 */
function tidyBench(cards: DeckCards): DeckCards {
  const bench = cards.slice(MAIN_SIZE).filter((card) => card !== null)
  return Array.from({ length: DECK_SIZE }, (_, index) =>
    index < MAIN_SIZE
      ? (cards[index] ?? null)
      : (bench[index - MAIN_SIZE] ?? null)
  )
}

/** 服务端存卡组时拒收在售 / 出征中的卡；卡册里提前标出来并拦住 */
function blockOf(card: ApiUserCard): Block | null {
  return card.listed ? "listed" : card.locked ? "locked" : null
}

/**
 * 第 1–7 位主力、第 8–14 位替补。远征「套用主卡组」仍按顺序取前几张，首页展示主力，练习战 14 张全上场
 */
function slotName(t: ReturnType<typeof useT>, index: number) {
  return index < MAIN_SIZE
    ? t("deck.slot.main", { n: index + 1 })
    : t("deck.slot.bench", { n: index + 1 - MAIN_SIZE })
}

const blockHint = (block: Block) =>
  block === "listed" ? "deck.block.listedHint" : "deck.block.lockedHint"

/** 触屏长按会冒出 contextmenu：长按留给拖拽，不当成「看详情」 */
function fromTouch(event: ReactMouseEvent, last: string) {
  const native = event.nativeEvent as Partial<PointerEvent>
  return (native.pointerType || last) === "touch"
}

const DeckCardFace = memo(function DeckCardFace({
  card,
  eager,
}: {
  card: ApiUserCard
  eager?: boolean
}) {
  return <GameCardFace card={toFace(card)} eager={eager} />
})

/** 左上角的号码：主力粉色、替补蓝色。卡册里的主力写成「主1」，队伍里只写数字 */
function DeckMark({ index, pool }: { index: number; pool?: boolean }) {
  const t = useT()
  const bench = index >= MAIN_SIZE
  return (
    <span
      className={`deck-mark arc-num${pool ? " deck-mark--pool" : ""}`}
      data-bench={bench || undefined}
      aria-hidden
    >
      {bench
        ? t("prep.role.bench", { n: index + 1 - MAIN_SIZE })
        : pool
          ? t("prep.role.main", { n: index + 1 })
          : index + 1}
    </span>
  )
}

/** 手机上替补七个一排，整张卡面看不清：换成头像 + 稀有度色边 */
function DeckSlotAvatar({ card }: { card: ApiUserCard }) {
  const [broken, setBroken] = useState<string | null>(null)
  const art = card.art && card.art !== broken ? card.art : null
  return (
    <span
      className="deck-avatar"
      data-rarity={card.rarity}
      style={{ "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties}
    >
      {art ? (
        <img
          src={art}
          alt=""
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(art)}
        />
      ) : (
        <JobGlyph job={card.job} />
      )}
    </span>
  )
}

/** 卡角的「详情」小键：鼠标设备悬停 / 键盘聚焦时出现，触屏常显 */
function DetailButton({
  card,
  onOpen,
}: {
  card: ApiUserCard
  onOpen: (card: ApiUserCard) => void
}) {
  const t = useT()
  const label = t("deck.detailAria", { name: card.name })
  return (
    <button
      type="button"
      className="deck-info"
      aria-label={label}
      title={label}
      onClick={() => onOpen(card)}
    >
      <LuInfo aria-hidden />
    </button>
  )
}

/** 配队页的详情：≥1200px 从右边滑进来，正好盖住右栏；更窄时是弹窗 */
function DeckDetail({
  open,
  ids,
  marking,
  onToggle,
  onMark,
  onLeave,
  onClose,
}: {
  open: ApiUserCard | null
  ids: SlotIds
  marking: boolean
  onToggle: (card: ApiUserCard) => void
  onMark: (card: ApiUserCard, patch: Marks) => void
  onLeave: () => void
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  // 关上以后内容留着：收起动画期间按钮和档案不闪空
  const [card, setCard] = useState(open)
  if (open && open !== card) setCard(open)
  const [copied, setCopied] = useState<number | null>(null)
  const face = useMemo(() => (card ? toFace(card) : null), [card])
  if (!card || !face) return null

  const { userCardId: id, uuid } = card
  const hero = isHeroCardId(card.id)
  const slot = ids.indexOf(id)
  const inTeam = slot >= 0
  const block = inTeam ? null : blockOf(card)
  const copyLink = () =>
    void navigator.clipboard
      ?.writeText(`${window.location.origin}/cards/${uuid}`)
      .then(() => {
        setCopied(id)
        window.setTimeout(
          () => setCopied((prev) => (prev === id ? null : prev)),
          1600
        )
      })

  return (
    <CardDetailDrawer
      face={open ? face : null}
      side="right"
      width="100%"
      tall
      dialogBelow={1200}
      className="deck-detail"
      ariaLabel={t("deck.detailAria", { name: card.name })}
      stageKey={id}
      levelCap={levelCap(hero)}
      constellationCap={constellationCap(hero)}
      archive={cardArchiveRows(face, {
        t,
        locale,
        obtainedAt: card.obtainedAt ?? null,
      })}
      tags={
        inTeam && (
          <span
            className="cdv-tag deck-detail-slot"
            data-bench={slot >= MAIN_SIZE || undefined}
          >
            {slotName(t, slot)}
          </span>
        )
      }
      tools={
        <>
          <CardDetailTool
            icon={
              card.isProtected ? <LuLock aria-hidden /> : <LuLockOpen aria-hidden />
            }
            label={t("cardDetail.tool.lock")}
            pressed={Boolean(card.isProtected)}
            accent="var(--arc-amber-text)"
            disabled={marking || card.isProtected === undefined}
            onClick={() => onMark(card, { isProtected: !card.isProtected })}
          />
          <CardDetailTool
            icon={
              <LuStar
                aria-hidden
                fill={card.isFavorite ? "currentColor" : "none"}
              />
            }
            label={t("cardDetail.tool.favorite")}
            pressed={Boolean(card.isFavorite)}
            disabled={marking || card.isFavorite === undefined}
            onClick={() => onMark(card, { isFavorite: !card.isFavorite })}
          />
          <CardDetailTool
            icon={
              copied === id ? <LuCheck aria-hidden /> : <LuLink2 aria-hidden />
            }
            label={t(
              copied === id ? "cardDetail.tool.copied" : "cardDetail.tool.share"
            )}
            disabled={!uuid}
            onClick={copyLink}
          />
          {card.profileUrl && (
            <CardDetailTool
              icon={<LuExternalLink aria-hidden />}
              label={t("cardDetail.tool.osu")}
              text="osu!"
              href={card.profileUrl}
            />
          )}
        </>
      }
      extra={
        block && (
          <p className="deck-detail-why" id="deck-detail-why">
            {t(blockHint(block))}
          </p>
        )
      }
      actions={
        <div className="cdv-actions">
          <div className="cdv-actions__main">
            <button
              type="button"
              className="arc-btn arc-btn--primary"
              disabled={block !== null}
              aria-describedby={block ? "deck-detail-why" : undefined}
              onClick={() => onToggle(card)}
            >
              {t(inTeam ? "deck.do.remove" : "deck.do.deploy")}
            </button>
            {uuid && (
              <CardFullPageLink uuid={uuid} className="arc-btn" onLeave={onLeave}>
                {t("cardDetail.fullPage")}
              </CardFullPageLink>
            )}
          </div>
        </div>
      }
      onClose={onClose}
    />
  )
}

export function DeckPage() {
  const t = useT()
  const {
    user: { id: userId },
  } = useFlat()
  const [saver, setSaver] = useState<DeckSaver | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  /** 从完整详情页回来：离开前的卡册条件和面板；重新加载卡组后不再恢复 */
  const [back, setBack] = useState(() =>
    readReturnView<DeckReturnView>("deck", userId)
  )

  useEffect(() => {
    const controller = new AbortController()
    // 刚离开这页时还没存完的那次先存完，再读卡组
    void fetchDeckAfterLeftSave(userId, controller.signal)
      .then((deck) => {
        if (!controller.signal.aborted) setSaver(createDeckSaver(userId, deck))
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setLoadError(messageOf(reason, ""))
      })
    return () => controller.abort()
  }, [userId, loadAttempt])

  const reload = () => {
    setSaver(null)
    setBack(null)
    setLoadError(null)
    setLoadAttempt((attempt) => attempt + 1)
  }

  // 页面根常驻：读取中 / 读取失败和编辑器只换里面的内容，入场动画不重放。
  // 编辑器等卡组到了才挂载，配队区和拖拽监听同一次挂上；换一份卡组就换 key 重新挂载
  return (
    <section className="arc-page deck-page" aria-label={t("nav.deck")}>
      <h1 className="arc-sr-only">{t("nav.deck")}</h1>
      {saver ? (
        <DeckEditor
          key={loadAttempt}
          saver={saver}
          userId={userId}
          back={back}
          onReload={reload}
        />
      ) : (
        <DeckLoading loadError={loadError} onReload={reload} />
      )}
    </section>
  )
}

/** 卡组还没读到：切换条留在原位，下面是读取中 / 读取失败 */
function DeckLoading({
  loadError,
  onReload,
}: {
  loadError: string | null
  onReload: () => void
}) {
  const t = useT()
  return (
    <>
      <div className="deck-bar">
        <CardPageTabs />
      </div>
      {loadError !== null ? (
        <div className="arc-empty lib-error" role="alert">
          <span className="arc-empty__icon" aria-hidden>
            <LuTriangleAlert />
          </span>
          <p className="arc-empty__title">{t("deck.loadFail")}</p>
          {loadError && <p className="arc-empty__text">{loadError}</p>}
          <div className="arc-empty__actions">
            <button type="button" className="arc-btn" onClick={onReload}>
              {t("deck.reload")}
            </button>
          </div>
        </div>
      ) : (
        <p className="lib-state" role="status">
          {t("deck.loading")}
        </p>
      )}
    </>
  )
}

/** 卡册的查询、每页张数和「未上阵」开关。放在编辑器这一层：右栏点属性 / 职业也要改筛选 */
function useDeckLibrary(userId: string, saved: LibrarySnapshot | undefined) {
  const wide = useSyncExternalStore(subscribeWideDeck, wideDeck)
  const desktop = useSyncExternalStore(subscribeDesktop, desktopWidth)
  const small = useCardPageSize(24, 9)
  const limit = wide ? WIDE_PAGE : desktop ? DESKTOP_PAGE : small
  const library = useOwnedCardLibrary(userId, limit, "bp", true)
  // 窄屏默认关：每页只有 9–24 张，又按战力从高到低排，藏掉在队的卡后第一页可能整页是空的。
  // 只看进页面时的宽度，之后由玩家自己切
  const [offTeam, setOffTeam] = useState(saved?.offTeam ?? wide)

  // 从完整详情页回来：第一次渲染就换上离开前的搜索、筛选、排序和页码
  const [restored, setRestored] = useState(!saved)
  if (saved && !restored) {
    setRestored(true)
    library.changeSearch(saved.search)
    library.changeView(saved.view)
    library.changePage(Math.floor(saved.offset / limit))
  }
  return { wide, limit, library, offTeam, setOffTeam }
}

function DeckEditor({
  saver,
  userId,
  back,
  onReload,
}: {
  saver: DeckSaver
  userId: string
  back: DeckReturnView | null
  onReload: () => void
}) {
  const t = useT()
  const { notify } = useFlat()
  const state = useSyncExternalStore(saver.subscribe, saver.snapshot)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [stuck, setStuck] = useState<StuckSlot[]>([])
  const [filling, setFilling] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const route = useRoute()
  const battleJump = useRef<symbol | null>(null)
  if (leaving && route !== "deck") setLeaving(false)
  /** 先点过的空槽：下一张上阵的卡放进这一格 */
  const [pick, setPick] = useState<number | null>(null)
  /** 满员时点的新卡：等玩家点一格换下 */
  const [swap, setSwap] = useState<ApiUserCard | null>(null)
  const [detail, setDetail] = useState<ApiUserCard | null>(null)
  /** 在这里改过的锁定 / 收藏，盖在接口返回的卡上 */
  const [marks, setMarks] = useState<Record<number, Marks>>({})
  const [marking, setMarking] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  /** 自动填满的挑卡、保存失败后查是哪张卡出了问题；离开页面时中止 */
  const pending = useRef<AbortController | null>(null)
  const explaining = useRef<{ controller: AbortController; error: DeckSaveError } | null>(null)
  /** 卡册里见过的卡：拖拽只带卡号，放进槽位要拿整张卡 */
  const known = useRef(new Map<number, ApiUserCard>())
  const lastPointer = useRef("mouse")
  const phone = useCardPageSize(false, true)
  const { wide, limit, library, offTeam, setOffTeam } = useDeckLibrary(
    userId,
    back?.library
  )

  // 卡册进页面发一次牌；翻页、筛选、搜索、排序不放
  const { deal, dealIndexOf, finishDeal } = useCardDeal({
    skip: Boolean(back),
    rows: library.rows,
    visible: library.rows?.length ?? 0,
    conditions: [library.search, library.view, library.page, offTeam],
  })

  // 旧存档的替补可能有空隙：显示时收紧，等玩家改了什么再一起存
  const cards = useMemo(() => tidyBench(state.cards), [state.cards])
  const ids: SlotIds = useMemo(() => idsOf(cards), [cards])
  const onTeam = useMemo(() => ids.filter((id) => id !== null), [ids])
  const occupied = onTeam.length
  const team = useMemo(() => summarizeDeck(cards), [cards])
  const firstEmpty = ids.indexOf(null)
  const bench = cards.slice(MAIN_SIZE).filter((card) => card !== null)
  const benchFull = bench.length === BENCH_SIZE
  // 选过的空槽被拖进了卡、或者队伍不再满员，就不再算数
  const target = pick !== null && ids[pick] === null ? pick : null
  const swapping =
    swap && firstEmpty < 0 && !ids.includes(swap.userCardId) ? swap : null

  /** 队伍此刻的样子：异步回来（挑卡、保存失败）时读它，不读渲染时的旧值 */
  function now() {
    const current = tidyBench(saver.snapshot().cards)
    return { cards: current, ids: idsOf(current) }
  }

  /** 拖拽落到第 index 位：队里的卡互换或移过去，卡册里的放进来（有卡就换下） */
  function drop({ source, cardId }: DragSource, index: number) {
    const card =
      known.current.get(cardId) ??
      now().cards.find((item) => item?.userCardId === cardId)
    if (!card) return
    const block = source === "pool" ? blockOf(card) : null
    if (block) return notifyBlock(block)
    place(card, index)
  }

  // 替补没满：整个替补格是一个落点，排到最后。满了：落点换成里面的每张卡（data-drop-slot 7–13），
  // 和主力走同一条「放进第几位」；待换时点某张替补，飞行动画也认这个编号
  const dropHandlers = {
    toStarter: (slot: number, source: DragSource) => drop(source, slot),
    toBench(source: DragSource) {
      const free = now().ids.indexOf(null, MAIN_SIZE)
      if (free >= 0) drop(source, free)
    },
    toPool({ cardId }: DragSource) {
      const index = now().ids.indexOf(cardId)
      if (index >= 0) removeAt(index)
    },
  }
  const { workspaceRef, ghostRef, beginPendingDrag, animateToggle } =
    usePrepareDrag(dropHandlers, onTeam, {
      touchHoldMs: TOUCH_HOLD_MS,
      selectors: DECK_DRAG,
    })

  // 失败说明：页面在时走失败条 / 问题卡条；离开后只能弹一条提示
  const explain = useRef<(error: DeckSaveError) => void>(() => {})
  const explainAway = useRef<(error: DeckSaveError) => void>(() => {})
  useLayoutEffect(() => {
    saver.handleErrors((error) => explain.current(error))
    const hide = () => {
      if (document.visibilityState === "hidden") saver.flush()
    }
    // 关标签页、刷新：没发的改动立刻发出去（请求带 keepalive）
    const unload = () => saver.unload()
    document.addEventListener("visibilitychange", hide)
    window.addEventListener("pagehide", unload)
    return () => {
      document.removeEventListener("visibilitychange", hide)
      window.removeEventListener("pagehide", unload)
      // 页面卸载：剩下的改动马上发出去
      leaveDeckSaver(userId, saver, (error) => explainAway.current(error))
      const check = explaining.current
      explaining.current = null
      if (check) {
        check.controller.abort()
        explainAway.current(check.error)
      }
    }
  }, [saver, userId])

  useEffect(
    () => () => {
      pending.current?.abort()
    },
    []
  )

  // 路由退场或整页离开后，保存继续，原来的练习战跳转作废
  useLayoutEffect(() => {
    const cancelJump = () => {
      battleJump.current = null
    }
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(false)
    }
    window.addEventListener("pagehide", cancelJump)
    window.addEventListener("pageshow", reset)
    return () => {
      cancelJump()
      window.removeEventListener("pagehide", cancelJump)
      window.removeEventListener("pageshow", reset)
    }
  }, [route])

  // Esc：先退出待换 / 取消选中的空槽，再按一下才关侧边面板；弹窗开着时交给弹窗。
  // 在捕获阶段先处理，面板看到 preventDefault 就不关
  useEffect(() => {
    if (!swapping && target === null) return
    if (confirmClear || (detail && !wide)) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (detail) event.preventDefault()
      setSwap(null)
      setPick(null)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [swapping, target, detail, confirmClear, wide])

  // 详情开着时开始拖卡：收起详情
  useEffect(() => {
    const board = workspaceRef.current
    if (!detail || !board) return
    const observer = new MutationObserver(() => {
      if (board.dataset.dragging) setDetail(null)
    })
    observer.observe(board, { attributeFilter: ["data-dragging"] })
    return () => observer.disconnect()
  }, [detail, workspaceRef])

  // 从完整详情页回来：重新取那张卡再打开面板，已经不在手里就不打开
  useEffect(() => {
    const saved = back?.detail
    if (!saved) return
    const controller = new AbortController()
    fetchUserCards(userId, {
      ids: [saved.cardId],
      limit: 1,
      signal: controller.signal,
    }).then(
      ({ rows: [card] }) => {
        if (card && !controller.signal.aborted)
          setDetail((open) => open ?? card)
      },
      () => {}
    )
    return () => controller.abort()
  }, [back, userId])

  // 卡组接口不带锁定、收藏、在售、出征：看队伍里的卡时按 id 从卡牌列表补一次
  const lookup =
    detail && detail.isProtected === undefined ? detail.userCardId : null
  const loadCard = useCallback(
    (signal: AbortSignal) =>
      fetchUserCards(userId, {
        ids: lookup === null ? [] : [lookup],
        limit: 1,
        signal,
      }).then(({ rows }) => rows[0] ?? null),
    [userId, lookup]
  )
  const { data: fullCard } = useResource(lookup === null ? null : loadCard)
  const shownDetail = useMemo(
    () =>
      detail && { ...detail, ...fullCard, ...marks[detail.userCardId] },
    [detail, fullCard, marks]
  )

  /**
   * 现查这些卡哪些在售 / 出征中。卡组接口不带这两个字段，卡牌列表按 id 查才有。
   * 查不到就当没有
   */
  async function fetchBlocks(
    check: SlotIds,
    signal: AbortSignal
  ): Promise<Map<number, Block>> {
    const blocks = new Map<number, Block>()
    const wanted = [...new Set([...now().ids, ...check])].filter(
      (id) => id !== null
    )
    if (!wanted.length) return blocks
    try {
      const { rows } = await fetchUserCards(userId, {
        ids: wanted,
        limit: CARD_PAGE_SIZE,
        signal,
      })
      for (const card of rows) {
        const block = blockOf(card)
        if (block) blocks.set(card.userCardId, block)
      }
    } catch {
      // 说不清是哪张，就用通用的失败条
    }
    return blocks
  }

  /** 服务端按整组检查：队里还留着一张在售 / 出征中的卡，整次保存都会被拒。能说清原因就说明并返回 true */
  function refuse(blocks: Map<number, Block>, next: SlotIds): boolean {
    const inDeck = now().cards.flatMap((card, index): StuckSlot[] => {
      const block = card && blocks.get(card.userCardId)
      return card && block ? [{ index, card, block }] : []
    })
    if (inDeck.some(({ card }) => next.includes(card.userCardId))) {
      setStuck(inDeck)
      return true
    }
    // 队里没有问题，那就是正要放进来的这张刚被挂单或带去出征
    for (const id of next) {
      const block = id === null ? undefined : blocks.get(id)
      if (!block) continue
      notifyBlock(block)
      return true
    }
    return false
  }

  function notifyBlock(block: Block) {
    notify(t(blockHint(block)), "info")
  }

  /** 保存失败（卡组已经退回服务端确认的那份）：在售 / 出征中尽量说清是哪张，其余用失败条 */
  async function explainFailure(error: DeckSaveError) {
    const { reason, cards: attempted } = error
    setSwap(null)
    setPick(null)
    const code = reason instanceof ApiError ? reason.code : undefined
    const blocked = code === "card_listed" || code === "in_expedition"
    if (blocked) {
      const controller = new AbortController()
      explaining.current = { controller, error }
      const next = idsOf(attempted)
      const blocks = await fetchBlocks(next, controller.signal)
      if (controller.signal.aborted) return
      explaining.current = null
      if (refuse(blocks, next)) return
    }
    setFailure({
      cards: attempted,
      message: blocked
        ? t("deck.failure.blocked")
        : messageOf(reason, t("deck.failure.fallback")),
      conflict: code === "deck_conflict",
    })
  }

  useLayoutEffect(() => {
    explain.current = (error) => void explainFailure(error)
    explainAway.current = ({ reason }) =>
      notify(
        t("deck.failure.away", {
          msg: messageOf(reason, t("deck.failure.fallback")),
        }),
        "error"
      )
  })

  /** 所有改动都走这里：立刻生效，后台合并保存 */
  function commit(next: DeckCards) {
    explaining.current?.controller.abort()
    explaining.current = null
    setFailure(null)
    setStuck([])
    setPick(null)
    setSwap(null)
    saver.change(tidyBench(next))
  }

  /** 把卡放进这一格：格里有卡就换下；这张卡本来在别的格，就和这格互换 */
  function place(card: ApiUserCard, index: number) {
    const team = now()
    const source = team.ids.indexOf(card.userCardId)
    if (source === index) return
    const next = [...team.cards]
    if (source >= 0) next[source] = team.cards[index] ?? null
    next[index] = card
    commit(next)
  }

  function removeAt(index: number) {
    const next = [...now().cards]
    next[index] = null
    commit(next)
  }

  /** 点卡册里的卡：不在队就上阵（先主力后替补，满员进入待换），在队就下阵 */
  function chooseCard(card: ApiUserCard) {
    finishDeal()
    const block = blockOf(card)
    const source = ids.indexOf(card.userCardId)
    if (source >= 0) {
      animateToggle(card.userCardId, "pool")
      return removeAt(source)
    }
    if (block) return notifyBlock(block)
    if (swapping?.userCardId === card.userCardId) return setSwap(null)
    const index = target ?? (firstEmpty >= 0 ? firstEmpty : null)
    if (index === null) {
      // 要点队伍里的格子了：收起详情，窄屏的弹窗会挡住它们
      setDetail(null)
      return setSwap(card)
    }
    animateToggle(card.userCardId, index < MAIN_SIZE ? index : "bench")
    place(card, index)
  }

  /** 点槽位：待换时换下这一格；有卡就下阵；主力的空槽选为下一张的位置 */
  function chooseSlot(index: number) {
    const card = cards[index]
    if (swapping) {
      animateToggle(swapping.userCardId, index)
      return place(swapping, index)
    }
    if (card) {
      animateToggle(card.userCardId, "pool")
      return removeAt(index)
    }
    setPick(target === index ? null : index)
  }

  /** 自动填满：只补空槽，按战力从高到低挑，跳过在售、出征中和已经在队里的卡 */
  async function fillEmpty() {
    if (filling || firstEmpty < 0) return
    const controller = new AbortController()
    pending.current?.abort()
    pending.current = controller
    setFilling(true)
    setStuck([])
    const need = ids.filter((id) => id === null).length
    const used = new Set(ids)
    const picks: ApiUserCard[] = []
    try {
      // 填满会留着队里所有的卡：先看它们能不能存，不能就直接说明，不去挑卡
      const blocks = await fetchBlocks(ids, controller.signal)
      if (controller.signal.aborted || refuse(blocks, ids)) return
      for (let page = 0; page < MAX_CARD_PAGES && picks.length < need; page++) {
        const { rows, total } = await fetchUserCards(userId, {
          sort: "bp",
          order: "desc",
          limit: CARD_PAGE_SIZE,
          page,
          signal: controller.signal,
        })
        for (const card of rows) {
          if (picks.length === need) break
          if (blockOf(card) || used.has(card.userCardId)) continue
          used.add(card.userCardId)
          picks.push(card)
        }
        if (!rows.length || (page + 1) * CARD_PAGE_SIZE >= total) break
      }
    } catch (reason) {
      if (!controller.signal.aborted)
        notify(
          t("deck.fill.fail", { e: messageOf(reason, t("common.loadFail")) }),
          "error"
        )
      return
    } finally {
      if (!controller.signal.aborted) setFilling(false)
    }
    if (controller.signal.aborted) return
    // 挑卡期间玩家可能又动过队伍：按现在的队伍补空格，已经上阵的跳过
    const team = now()
    const queue = picks.filter((card) => !team.ids.includes(card.userCardId))
    let added = 0
    const next = team.cards.map((card) => {
      if (card) return card
      const pickCard = queue[added]
      if (!pickCard) return null
      added++
      return pickCard
    })
    const missing = next.filter((card) => !card).length
    if (!added) return notify(t("deck.fill.none", { m: missing }), "info")
    commit(next)
    notify(
      missing > 0
        ? t("deck.fill.short", { n: added, m: missing })
        : t("deck.fill.done", { n: added }),
      missing > 0 ? "info" : "success"
    )
  }

  /** 在售 / 出征中的卡只能一次全移出：留下任何一张，服务端都会拒收 */
  function removeStuck() {
    const out = new Set(stuck.map(({ card }) => card.userCardId))
    commit(
      cards.map((card) => (card && out.has(card.userCardId) ? null : card))
    )
  }

  function discard() {
    if (failure?.conflict) return onReload()
    setFailure(null)
  }

  /** 练习战是整页跳转：先把没存完的改动存好再走，存失败就留在这里 */
  function enterBattle(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      saver.flush()
      return
    }
    event.preventDefault()
    if (battleJump.current) return
    const href = event.currentTarget.href
    const jump = Symbol()
    battleJump.current = jump
    setLeaving(true)
    void saver.whenSaved().then((ok) => {
      if (battleJump.current !== jump) return
      battleJump.current = null
      // 地址先换，壳里的退场动画结束后才卸载
      if (matchFlatRoute(window.location.pathname) !== "deck") {
        setLeaving(false)
        return
      }
      if (ok) window.location.assign(href)
      else setLeaving(false)
    })
  }

  function openDetail(card: ApiUserCard) {
    finishDeal()
    // 队伍里的卡少几个字段，在卡册里见过就先补上
    setDetail({ ...known.current.get(card.userCardId), ...card })
  }
  function onCardMenu(
    event: ReactMouseEvent<HTMLElement>,
    card: ApiUserCard
  ) {
    event.preventDefault()
    if (fromTouch(event, lastPointer.current)) finishDeal()
    else openDetail(card)
  }

  /** 面板里的上阵 / 下阵：和点卡一样；它自己正等着换时，让开面板去选格子 */
  function toggleFromDetail(card: ApiUserCard) {
    if (swapping?.userCardId === card.userCardId) return setDetail(null)
    chooseCard(card)
  }

  async function markCard({ userCardId }: ApiUserCard, patch: Marks) {
    if (marking) return
    setMarking(true)
    try {
      await markUserCards(userId, [userCardId], patch)
      setMarks((prev) => ({
        ...prev,
        [userCardId]: { ...prev[userCardId], ...patch },
      }))
      playSfx("click")
    } catch (reason) {
      playSfx("error")
      notify(messageOf(reason, t("album.err.fallback")), "error")
    }
    setMarking(false)
  }

  function rememberView() {
    const results = workspaceRef.current?.querySelector<HTMLElement>(
      DECK_DRAG.poolScroll
    )
    const area = results && libraryScrollContainer(results, wide)
    saveReturnView<DeckReturnView>("deck", userId, {
      library: {
        search: library.search,
        view: library.view,
        offset: library.page * limit,
        offTeam,
        scroll: { top: area?.scrollTop ?? 0, wide },
      },
      detail: detail && { cardId: detail.userCardId },
    })
  }

  const { filter } = library.view
  const patchFilter = (next: Partial<CardFilter>) =>
    library.changeView({ ...library.view, filter: { ...filter, ...next } })

  const { updatedAt } = state.deck
  const savedAt =
    updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : null
  const saveTag = (
    <DeckSaveTag
      state={
        state.saving ? "saving" : failure ? "failed" : savedAt ? "saved" : "idle"
      }
      savedAt={savedAt}
    />
  )
  const actions = (
    <DeckActions
      empty={!occupied}
      full={firstEmpty < 0}
      filling={filling}
      leaving={leaving}
      onFill={() => void fillEmpty()}
      onClear={() => setConfirmClear(true)}
      onBattle={enterBattle}
    />
  )
  const stuckNames = (block: Block) =>
    stuck
      .filter((item) => item.block === block)
      .map(({ index, card }) =>
        t("deck.stuck.card", { slot: slotName(t, index), name: card.name })
      )
      .join(t("deck.stuck.sep"))
  const stuckLocked = stuckNames("locked")
  const stuckListed = stuckNames("listed")

  function renderEmpty(index: number) {
    const selected = target === index
    return (
      <div className="deck-slot" key={`empty-${index}`}>
        <button
          type="button"
          className="deck-slot__empty"
          data-drop-slot={index}
          aria-pressed={selected}
          aria-label={t("deck.slotEmptyAria", {
            label: slotName(t, index),
            action: t(selected ? "deck.do.unpick" : "deck.do.pick"),
          })}
          onClick={() => chooseSlot(index)}
        >
          <b className="arc-num" aria-hidden>
            {index + 1}
          </b>
          <small aria-hidden>
            <span className="deck-idle-label">{t("deck.slot.mainLabel")}</span>
            <span className="deck-drop-label">{t("prep.slot.dropHere")}</span>
          </small>
        </button>
      </div>
    )
  }

  function renderCard(card: ApiUserCard, index: number) {
    const cardId = card.userCardId
    // 手机：主力 4 + 3 放得下完整卡面和详情键，替补只放头像
    const avatar = phone && index >= MAIN_SIZE
    return (
      <div className="deck-slot" key={`card-${cardId}`}>
        <button
          type="button"
          className="deck-slot__card"
          data-drop-slot={index < MAIN_SIZE || benchFull ? index : undefined}
          data-card-id={cardId}
          aria-label={t("deck.slotCardAria", {
            label: slotName(t, index),
            name: card.name,
            action: swapping
              ? t("deck.do.swapInto", { name: swapping.name })
              : t("deck.do.remove"),
          })}
          onPointerDown={(event) =>
            beginPendingDrag(
              event,
              index < MAIN_SIZE
                ? { source: "starter", slotIdx: index, cardId }
                : { source: "bench", benchIdx: index - MAIN_SIZE, cardId }
            )
          }
          onClick={() => chooseSlot(index)}
          onContextMenu={(event) => onCardMenu(event, card)}
        >
          {avatar ? (
            <DeckSlotAvatar card={card} />
          ) : (
            <DeckCardFace card={card} eager />
          )}
          <DeckMark index={index} />
        </button>
        {!avatar && <DetailButton card={card} onOpen={openDetail} />}
      </div>
    )
  }

  return (
    <>
      <div
        className="deck-board"
        ref={workspaceRef}
        data-swapping={swapping ? "" : undefined}
        onPointerDownCapture={(event: ReactPointerEvent) => {
          lastPointer.current = event.pointerType
          // 点卡、翻页、筛选、开始拖卡都从这里经过：发牌立刻结束
          finishDeal()
        }}
      >
        <div className="deck-main">
          <div className="deck-bar">
            <CardPageTabs />
          </div>
          {failure && (
            <div className="deck-failure" role="alert">
              <LuCircleAlert aria-hidden />
              <span>{t("deck.failure", { msg: failure.message })}</span>
              {!failure.conflict && (
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  onClick={() => commit(failure.cards)}
                >
                  {t("deck.retrySave")}
                </button>
              )}
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={discard}
              >
                {t(failure.conflict ? "deck.reload" : "deck.discard")}
              </button>
            </div>
          )}
          {stuck.length > 0 && (
            <div className="deck-failure" role="alert">
              <LuCircleAlert aria-hidden />
              <div className="deck-stuck">
                <p>{t("deck.stuck")}</p>
                {stuckLocked && (
                  <p>{t("deck.stuck.locked", { cards: stuckLocked })}</p>
                )}
                {stuckListed && (
                  <p>{t("deck.stuck.listed", { cards: stuckListed })}</p>
                )}
              </div>
              <button
                type="button"
                className="arc-btn arc-btn--sm"
                onClick={removeStuck}
              >
                {t("deck.stuck.remove", { n: stuck.length })}
              </button>
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={() => setStuck([])}
              >
                {t("deck.stuck.dismiss")}
              </button>
            </div>
          )}
          <section
            className="deck-zone deck-team"
            aria-labelledby="deck-team-title"
          >
            <div className="deck-zone__head">
              <ZoneTitle id="deck-team-title" label={t("deck.team")}>
                <span className="deck-zone__count" aria-live="polite">
                  {t("prep.lineup.picked")}{" "}
                  <b className="arc-num">
                    {occupied} / {DECK_SIZE}
                  </b>
                </span>
              </ZoneTitle>
              {/* 平时空着；待换时右端出现提示和「取消」，行高不变 */}
              <p className="deck-swap" role="status">
                {swapping && t("deck.swap.status", { name: swapping.name })}
              </p>
              {swapping && (
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  onClick={() => setSwap(null)}
                >
                  <LuX aria-hidden />
                  {t("deck.cancel")}
                </button>
              )}
            </div>
            <div className="deck-lineup" data-no-light>
              <div
                className="deck-slots"
                role="group"
                aria-label={t("deck.slot.mainLabel")}
              >
                {cards
                  .slice(0, MAIN_SIZE)
                  .map((card, index) =>
                    card ? renderCard(card, index) : renderEmpty(index)
                  )}
              </div>
              <DeckBench count={bench.length}>
                {bench.map((card, index) => renderCard(card, MAIN_SIZE + index))}
              </DeckBench>
            </div>
          </section>
          {!wide && (
            <div className="deck-zone deck-quickbar">
              <TeamPower team={team} label={t("deck.power")} />
              {saveTag}
              {actions}
            </div>
          )}
          <DeckLibrary
            deal={deal}
            dealIndexOf={dealIndexOf}
            onScrollIntent={finishDeal}
            library={library}
            limit={limit}
            wide={wide}
            ids={ids}
            target={target}
            full={firstEmpty < 0}
            swapping={swapping}
            known={known}
            offTeam={offTeam}
            savedScroll={back?.library.scroll}
            beginDrag={beginPendingDrag}
            onOffTeam={setOffTeam}
            onChoose={chooseCard}
            onMenu={onCardMenu}
            onDetail={openDetail}
          />
        </div>
        <div className="deck-side">
          <DeckOverview
            cards={cards}
            team={team}
            filter={filter}
            covered={wide && detail !== null}
            status={wide ? saveTag : undefined}
            actions={wide ? actions : undefined}
            onElement={(element: Element) =>
              patchFilter({ element: toggleOnly(filter.element, element) })
            }
            onJob={(job: Job) =>
              patchFilter({ job: toggleOnly(filter.job, job) })
            }
          />
          <DeckDetail
            open={shownDetail}
            ids={ids}
            marking={marking}
            onToggle={toggleFromDetail}
            onMark={(card, patch) => void markCard(card, patch)}
            onLeave={rememberView}
            onClose={() => setDetail(null)}
          />
        </div>
      </div>
      {createPortal(
        <div
          ref={ghostRef}
          className="deck-drag-ghost"
          hidden
          aria-hidden="true"
          data-no-light
        >
          <div className="deck-drag-card" />
        </div>,
        document.body
      )}
      {confirmClear && (
        <FlatDialog
          title={t("deck.clearTitle")}
          onClose={() => setConfirmClear(false)}
        >
          <p>{t("deck.clearText", { n: occupied })}</p>
          <div className="deck-dialog-actions">
            <button
              type="button"
              className="arc-btn arc-btn--ghost"
              onClick={() => setConfirmClear(false)}
            >
              {t("deck.cancel")}
            </button>
            <button
              type="button"
              className="arc-btn arc-btn--danger"
              onClick={() => {
                setConfirmClear(false)
                setDetail(null)
                commit(cards.map(() => null))
              }}
            >
              {t("deck.clearConfirm")}
            </button>
          </div>
        </FlatDialog>
      )}
    </>
  )
}

/**
 * 替补格：没满时整个格子是一个「排到最后」的落点；满了落点在里面的每张卡上（由页面给）。
 * 宽屏只占一列，卡两两排、在格子里滚；下面还有就给列表挂 data-more，底边渐隐
 */
function DeckBench({
  count,
  children,
}: {
  count: number
  children: ReactNode
}) {
  const t = useT()
  const listRef = useRef<HTMLDivElement>(null)
  const lastCount = useRef(count)
  const lastTop = useRef(0)
  /** 接下来这次滚动是增减卡带来的（滚到底、内容变矮被夹回来），不是玩家滚的 */
  const autoScroll = useRef(false)

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const mark = () => markMore(list)
    const observer = new ResizeObserver(mark)
    observer.observe(list)
    // 落位动画在 window 上听滚动，一滚就提前收场。增减卡带来的滚动不该打断它：
    // 挂载时先挂上捕获监听，排在动画的监听前面，把这一次拦下
    const onScroll = (event: Event) => {
      if (event.target !== list) return
      lastTop.current = list.scrollTop
      mark()
      if (autoScroll.current) event.stopImmediatePropagation()
      autoScroll.current = false
    }
    window.addEventListener("scroll", onScroll, true)
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [])

  // 新来的排在最后：先滚到底让它露出来，落位动画（父组件的 layout effect）再去量它的位置
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    if (count > lastCount.current) list.scrollTop = list.scrollHeight
    lastCount.current = count
    autoScroll.current = list.scrollTop !== lastTop.current
    lastTop.current = list.scrollTop
    markMore(list)
  }, [count])

  return (
    <div
      className="deck-bench"
      role="group"
      aria-label={`${t("prep.bench.title")} ${count} / ${BENCH_SIZE}`}
      data-drop-bench={count < BENCH_SIZE ? "true" : undefined}
    >
      <div className="deck-bench__head" aria-hidden>
        <span>{t("prep.bench.title")}</span>
        <b className="arc-num">
          {count} / {BENCH_SIZE}
        </b>
      </div>
      <div className="deck-bench__list" ref={listRef}>
        {children}
      </div>
      {count === 0 && (
        <p className="deck-bench__hint">
          <span className="deck-idle-label">{t("prep.bench.dragHere")}</span>
          <span className="deck-drop-label" aria-hidden>
            {t("prep.bench.dropHere")}
          </span>
        </p>
      )}
    </div>
  )
}

function markMore(list: HTMLElement) {
  list.toggleAttribute(
    "data-more",
    list.scrollHeight - list.scrollTop - list.clientHeight > 4
  )
}

interface LibraryProps {
  /** 发牌阶段和每张卡的序号（useCardDeal） */
  deal: ReturnType<typeof useCardDeal>["deal"]
  dealIndexOf: ReturnType<typeof useCardDeal>["dealIndexOf"]
  onScrollIntent: () => void
  library: OwnedCardLibrary
  /** 每页张数 */
  limit: number
  wide: boolean
  ids: SlotIds
  /** 先点过的空槽 */
  target: number | null
  full: boolean
  /** 待换的那张 */
  swapping: ApiUserCard | null
  known: { current: Map<number, ApiUserCard> }
  /** 只看不在队里的卡 */
  offTeam: boolean
  /** 从完整详情页回来时滚到原来的位置 */
  savedScroll: LibrarySnapshot["scroll"] | undefined
  beginDrag: ReturnType<typeof usePrepareDrag>["beginPendingDrag"]
  onOffTeam: (next: boolean) => void
  onChoose: (card: ApiUserCard) => void
  onMenu: (event: ReactMouseEvent<HTMLElement>, card: ApiUserCard) => void
  onDetail: (card: ApiUserCard) => void
}

function DeckLibrary({
  deal,
  dealIndexOf,
  onScrollIntent,
  library,
  limit,
  wide,
  ids,
  target,
  full,
  swapping,
  known,
  offTeam,
  savedScroll,
  beginDrag,
  onOffTeam,
  onChoose,
  onMenu,
  onDetail,
}: LibraryProps) {
  const t = useT()
  const locale = useLocale()
  const results = useRef<HTMLDivElement>(null)
  /** 生效的筛选条件放进底条：不占卡的高度 */
  const [tagsHost, setTagsHost] = useState<HTMLDivElement | null>(null)
  const { rows, error, shownPage, pageCount, retainingPage } = library
  const pending = retainingPage && !error

  // 「未上阵」只藏这一页读到时就在队里、一直没下阵的卡：刚点上阵的留在原位，后面的卡不跳位；
  // 下过阵的立刻回到原位。换一批数据或重新打开「未上阵」时，按那时的队伍重新算
  const [seated, setSeated] = useState<{
    rows: ApiUserCard[] | undefined
    team: SlotIds
    offTeam: boolean
  }>({ rows: undefined, team: [], offTeam })
  if ((rows && seated.rows !== rows) || (offTeam && !seated.offTeam))
    setSeated({ rows, team: ids, offTeam })
  else if (seated.offTeam !== offTeam) setSeated({ ...seated, offTeam })
  else if (seated.team.some((id) => id !== null && !ids.includes(id)))
    setSeated({
      ...seated,
      team: seated.team.filter((id) => ids.includes(id)),
    })
  const shown = offTeam
    ? rows?.filter(({ userCardId }) => !seated.team.includes(userCardId))
    : rows

  // 翻页、改条件后回到顶部；从完整详情页回来的第一批卡滚回原来的位置
  const pendingScroll = useRef(savedScroll)
  const loaded = rows !== undefined
  useLayoutEffect(() => {
    const area = results.current
    if (!area || !loaded) return
    const saved = pendingScroll.current
    pendingScroll.current = undefined
    const restore = saved?.wide === wide ? saved : undefined
    const scroller = restore ? libraryScrollContainer(area, wide) : area
    if (scroller) scroller.scrollTop = restore?.top ?? 0
  }, [loaded, shownPage, wide])

  useEffect(() => {
    for (const card of rows ?? []) known.current.set(card.userCardId, card)
  }, [rows, known])

  /** 读屏文案里这一下会做什么 */
  function actionOf(card: ApiUserCard, source: number) {
    if (source >= 0)
      return t("deck.do.removeFrom", { slot: slotName(t, source) })
    const block = blockOf(card)
    if (block)
      return t(block === "listed" ? "deck.block.listed" : "deck.block.locked")
    if (swapping?.userCardId === card.userCardId) return t("deck.do.swapCancel")
    if (target !== null)
      return t("deck.do.deployTo", { slot: slotName(t, target) })
    return t(full ? "deck.do.swapPick" : "deck.do.deploy")
  }

  return (
    <section
      className="deck-zone deck-library"
      aria-labelledby="deck-library-title"
      data-drop-pool="true"
    >
      <div className="deck-library__head">
        <ZoneTitle id="deck-library-title" label={t("prep.pool.title")} />
        <OwnedCardToolbar
          library={library}
          showCount={false}
          floating={wide}
          tagsHost={wide ? tagsHost : undefined}
          quick={
            <button
              type="button"
              className="arc-btn arc-btn--sm deck-off-team"
              aria-pressed={offTeam}
              onClick={() => onOffTeam(!offTeam)}
            >
              {t("deck.offTeam")}
            </button>
          }
        />
      </div>
      <div className="deck-library__body">
        <div className="deck-drop-box" aria-hidden>
          <b>{t("prep.pool.dropTitle")}</b>
        </div>
        <div
          className="lib-results deck-results"
          ref={results}
          onWheel={onScrollIntent}
        >
          {!rows || !shown ? (
            error ? (
              <div className="arc-empty lib-error" role="alert">
                <span className="arc-empty__icon" aria-hidden>
                  <LuTriangleAlert />
                </span>
                <p className="arc-empty__text">
                  {t("deck.candidates.loadFail", { e: error })}
                </p>
                <div className="arc-empty__actions">
                  <button
                    className="arc-btn"
                    type="button"
                    onClick={library.reload}
                  >
                    {t("deck.reload")}
                  </button>
                </div>
              </div>
            ) : (
              <p className="lib-state" role="status">
                {t("deck.candidates.loading")}
              </p>
            )
          ) : rows.length === 0 ? (
            library.filtered || library.search.trim() ? (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuFilterX />
                </span>
                <p className="arc-empty__title">{t("cards.noMatchHint")}</p>
                <div className="arc-empty__actions">
                  <button
                    type="button"
                    className="arc-btn"
                    onClick={() => {
                      library.changeView({ ...library.view, filter: NO_FILTER })
                      library.changeSearch("")
                    }}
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
          ) : shown.length === 0 ? (
            <div className="arc-empty" role="status">
              <span className="arc-empty__icon" aria-hidden>
                <LuCheck />
              </span>
              <p className="arc-empty__title">{t("deck.offTeam.empty")}</p>
              <div className="arc-empty__actions">
                <button
                  type="button"
                  className="arc-btn"
                  onClick={() => onOffTeam(false)}
                >
                  {t("deck.offTeam.show")}
                </button>
              </div>
            </div>
          ) : (
            <div
              className="lib-grid deck-grid"
              aria-busy={pending}
              data-deal={deal}
              data-no-light
            >
              {shown.map((card, index) => {
                const source = ids.indexOf(card.userCardId)
                const block = blockOf(card)
                const waiting = swapping?.userCardId === card.userCardId
                return (
                  <div
                    className="lib-tile deck-tile"
                    key={card.userCardId}
                    style={dealStyle(dealIndexOf(index))}
                    data-in-team={source >= 0 || undefined}
                    data-waiting={waiting || undefined}
                  >
                    <button
                      className="fl-library-tile deck-tile__card"
                      type="button"
                      data-card-id={card.userCardId}
                      data-blocked={block ?? undefined}
                      aria-label={t("deck.cardAria", {
                        name: card.name,
                        rarity: rarityName(card.rarity, locale),
                        level: card.level,
                        action: actionOf(card, source),
                      })}
                      aria-disabled={block && source < 0 ? true : undefined}
                      disabled={retainingPage}
                      onPointerDown={(event) => {
                        if (!block)
                          beginDrag(event, {
                            source: "pool",
                            cardId: card.userCardId,
                          })
                      }}
                      onClick={() => onChoose(card)}
                      onContextMenu={(event) => onMenu(event, card)}
                    >
                      <DeckCardFace card={card} />
                      {source >= 0 ? (
                        <DeckMark index={source} pool />
                      ) : (
                        waiting && (
                          <span className="deck-mark deck-mark--pool" aria-hidden>
                            {t("deck.swap.tag")}
                          </span>
                        )
                      )}
                      {(block || source >= 0) && (
                        <span
                          className="deck-strip"
                          data-kind={
                            block ?? (source < MAIN_SIZE ? "main" : "bench")
                          }
                        >
                          {t(
                            block === "listed"
                              ? "deck.block.listed"
                              : block === "locked"
                                ? "deck.block.locked"
                                : "prep.inLineup"
                          )}
                        </span>
                      )}
                    </button>
                    <DetailButton card={card} onOpen={onDetail} />
                  </div>
                )
              })}
              {/* 整页滚动的布局补足末页空位，翻页器不跳；≥1200px 底条本来就钉在底部 */}
              {!wide &&
                pageCount > 1 &&
                Array.from({ length: limit - shown.length }, (_, i) => (
                  <span
                    className="deck-grid-space"
                    key={`space-${i}`}
                    aria-hidden="true"
                  />
                ))}
            </div>
          )}
        </div>
        {rows && error && (
          <div className="deck-failure" role="alert">
            <LuCircleAlert aria-hidden />
            <span>{t("deck.candidates.loadFail", { e: error })}</span>
            <button
              className="arc-btn arc-btn--sm"
              type="button"
              onClick={library.reload}
            >
              {t("deck.reload")}
            </button>
          </div>
        )}
      </div>
      <div className="deck-pager">
        <div className="deck-pager__left">
          <span className="lib-count" role="status">
            {rows && library.total !== undefined
              ? t("cards.results", {
                  n: library.total.toLocaleString("en-US"),
                })
              : ""}
          </span>
          <div className="deck-pager__tags" ref={setTagsHost} />
        </div>
        {!!library.total && rows && (
          <CardPager
            page={shownPage}
            pageCount={pageCount}
            onChange={library.changePage}
            pending={pending}
          />
        )}
      </div>
    </section>
  )
}
