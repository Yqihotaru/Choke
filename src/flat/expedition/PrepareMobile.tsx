import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react"
import { LuSlidersHorizontal, LuX } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import type { CardFaceData } from "@/card/types"
import { CardSearch } from "@/flat/cards/CardPages"
import { useT } from "@/i18n/messages"

import type { DragSource } from "./prepareDrag"

/* =========================================================
   出征准备页的手机布局（≤899px）：配队区点槽位弹出选卡面板，卡册不在页面里常驻。
   电脑版（≥900px）不走这里。
   ========================================================= */

const NARROW = "(max-width: 899px)"
function subscribeNarrow(notify: () => void) {
  const media = window.matchMedia(NARROW)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}
/** 当下是不是手机布局（不订阅变化，给一次性的动画量尺寸用） */
export const isNarrowPrep = () => window.matchMedia(NARROW).matches

/** 和 prepare.css 的手机断点一致：≤899px 走手机布局 */
export function useNarrowPrep() {
  return useSyncExternalStore(subscribeNarrow, isNarrowPrep, () => false)
}

/** 配队里的一个位置：首发第 i 格，或替补第 i 格（都从 0 开始） */
export interface SlotRef {
  bench: boolean
  i: number
}

export const sameSlot = (a: SlotRef | null, b: SlotRef | null) =>
  !!a && !!b && a.bench === b.bench && a.i === b.i

/**
 * 底部弹出的面板：原生 <dialog> 模态打开，点遮罩、点关闭、按返回键（Esc）都能关；
 * 打开时页面不滚（样式里按 :has(.xp-sheet[open]) 锁住）。
 */
function PrepSheet({
  title,
  actions,
  onClose,
  className,
  children,
}: {
  title: ReactNode
  actions?: ReactNode
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const scrimPress = useRef(false)
  const titleId = useId()
  const t = useT()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={["xp-sheet", className].filter(Boolean).join(" ")}
      aria-labelledby={titleId}
      data-no-light
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      // 面板内容铺满 dialog，点到 dialog 本身只可能是点在遮罩上
      onPointerDown={(event) => {
        scrimPress.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (scrimPress.current && event.target === event.currentTarget) onClose()
        scrimPress.current = false
      }}
    >
      <div className="xp-sheet__body">
        <header className="xp-sheet__head">
          <h2 id={titleId}>{title}</h2>
          {actions}
          <button
            type="button"
            className="xp-sheet__close"
            aria-label={t("common.close")}
            data-sfx="close"
            onClick={onClose}
          >
            <LuX aria-hidden />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/**
 * 选卡面板：标题写正在选哪个位置；顶上一行搜索 + 「筛选」，下面卡格一排 3 张。
 * 卡格由页面传进来（children），滚到底附近时 onMore 再多渲染一批。
 */
export function PickerSheet({
  title,
  canRemove,
  onRemove,
  onClose,
  query,
  onQuery,
  filterCount,
  onOpenFilter,
  shownCount,
  hasMore,
  onMore,
  children,
}: {
  title: string
  canRemove: boolean
  onRemove: () => void
  onClose: () => void
  query: string
  onQuery: (value: string) => void
  filterCount: number
  onOpenFilter: () => void
  shownCount: number
  hasMore: boolean
  onMore: () => void
  children: ReactNode
}) {
  const t = useT()
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const onMoreRef = useRef(onMore)
  useEffect(() => {
    onMoreRef.current = onMore
  })

  // 每渲染完一批重新观察一次：哨兵还在视口附近就接着加
  useEffect(() => {
    const root = scrollRef.current
    const sentinel = sentinelRef.current
    if (!root || !sentinel || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMoreRef.current()
      },
      { root, rootMargin: "0px 0px 600px 0px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, shownCount])

  return (
    <PrepSheet
      title={title}
      className="xp-picker"
      onClose={onClose}
      actions={
        canRemove && (
          <button type="button" className="bk-btn bk-btn--sm xp-sheet__remove" onClick={onRemove}>
            {t("prep.pick.remove")}
          </button>
        )
      }
    >
      <div className="xp-picker__tools">
        <CardSearch value={query} onChange={onQuery} placeholder={t("prep.pick.search")} />
        <button
          type="button"
          className="xp-picker__filter-btn"
          aria-haspopup="dialog"
          data-on={filterCount > 0 || undefined}
          onClick={onOpenFilter}
        >
          <LuSlidersHorizontal aria-hidden />
          {t("cards.filter.open")}
          {filterCount > 0 && <small className="bk-num">{filterCount}</small>}
        </button>
      </div>
      <div ref={scrollRef} className="xp-picker__scroll">
        {children}
        {hasMore && <div ref={sentinelRef} className="xp-picker__sentinel" aria-hidden />}
      </div>
    </PrepSheet>
  )
}

/** 筛选面板：叠在选卡面板上面，右上角「清除条件」，底部一颗按钮看结果 */
export function FilterSheet({
  active,
  resultCount,
  onClear,
  onClose,
  children,
}: {
  active: boolean
  resultCount: number
  onClear: () => void
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  return (
    <PrepSheet
      title={t("cards.filter.open")}
      className="xp-filter-sheet"
      onClose={onClose}
      actions={
        <button
          type="button"
          className="bk-btn bk-btn--sm bk-btn--ghost xp-sheet__clear"
          disabled={!active}
          onClick={onClear}
        >
          <LuX aria-hidden />
          {t("cards.filter.clear")}
        </button>
      }
    >
      <div className="xp-filter-sheet__scroll">{children}</div>
      <footer className="xp-filter-sheet__foot">
        <button type="button" className="bk-btn bk-btn--main bk-btn--block" onClick={onClose}>
          {t("prep.filter.done", { n: resultCount.toLocaleString("en-US") })}
        </button>
      </footer>
    </PrepSheet>
  )
}

/** 筛选面板里的一组：标题在上，内容在下 */
export function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="xp-filter-group">
      <h3>{label}</h3>
      {children}
    </section>
  )
}

/**
 * 手机的「出战配队」：首发一排 4 格，替补标题在上、同样一排 4 格（加槽在页面顶上的点数分配里）。
 * 点任何一格弹选卡面板；长按已上场的卡可以拖到别的格子换位。
 */
export function MobileLineup({
  slots,
  benchCount,
  starters,
  bench,
  faceOf,
  deckSize,
  picking,
  onOpen,
  onDragStart,
}: {
  slots: number
  benchCount: number
  starters: readonly (number | null)[]
  bench: readonly number[]
  faceOf: (id: number) => CardFaceData | undefined
  deckSize: number
  /** 选卡面板正在选的格子，描边标出来 */
  picking: SlotRef | null
  onOpen: (ref: SlotRef) => void
  onDragStart: (e: React.PointerEvent<HTMLButtonElement>, source: DragSource) => void
}) {
  const t = useT()
  const filled = starters.filter((id) => id !== null).length + bench.length

  const cell = (ref: SlotRef, id: number | null) => {
    const name = t(ref.bench ? "prep.pick.bench" : "prep.pick.starter", { n: ref.i + 1 })
    const drop = ref.bench ? { "data-drop-bench-slot": ref.i } : { "data-drop-slot": ref.i }
    const face = id !== null ? faceOf(id) : undefined
    const active = sameSlot(picking, ref) || undefined
    if (id === null || !face)
      return (
        <button
          key={`${ref.bench ? "b" : "s"}-empty-${ref.i}`}
          type="button"
          className={`xp-prep__slot is-empty${ref.bench ? " is-bench" : ""}`}
          data-picking={active}
          aria-label={t("prep.slot.pickAria", { slot: name })}
          onClick={() => onOpen(ref)}
          {...drop}
        >
          <b className="bk-num">{ref.i + 1}</b>
          <small>
            <span className="xp-prep__idle-label">{t(ref.bench ? "prep.slot.bench" : "prep.slot.starter")}</span>
            <span className="xp-prep__drop-label">{t("prep.slot.dropHere")}</span>
          </small>
        </button>
      )
    const source: DragSource = ref.bench
      ? { source: "bench", benchIdx: ref.i, cardId: id }
      : { source: "starter", slotIdx: ref.i, cardId: id }
    return (
      <button
        key={`${ref.bench ? "b" : "s"}-${id}`}
        type="button"
        className={`xp-prep__slot is-filled${ref.bench ? " is-bench" : ""}`}
        data-card-id={id}
        data-picking={active}
        aria-label={t("prep.slot.swapAria", { slot: name, name: face.name })}
        onPointerDown={(e) => onDragStart(e, source)}
        onClick={() => onOpen(ref)}
        {...drop}
      >
        <GameCardFace card={face} eager />
      </button>
    )
  }

  return (
    <section
      className="xp-prep__lineup-zone xp-prep__lineup-zone--m"
      data-tutorial-id="prep-lineup"
      aria-label={t("prep.aria.lineupZone")}
    >
      <div className="xp-prep__zone-head">
        <div className="xp-prep__zone-title">
          <i className="xp-prep__zone-bar" aria-hidden />
          <h2>{t("prep.lineup.title")}</h2>
          <span className="xp-prep__count" aria-live="polite">
            {t("prep.lineup.picked")} <b className="bk-num">{filled} / {deckSize}</b>
          </span>
        </div>
      </div>

      <div className="xp-prep__m-grid" role="group" aria-label={t("prep.aria.mainSlots", { n: slots })} data-no-light>
        {Array.from({ length: slots }, (_, i) => cell({ bench: false, i }, starters[i] ?? null))}
      </div>

      {benchCount > 0 && (
        <>
          <div className="xp-prep__m-bench-head">
            <span>{t("prep.bench.title")}</span>
            <b className="bk-num">
              {bench.length}/{benchCount}
            </b>
          </div>
          <div
            className="xp-prep__m-grid is-bench"
            role="group"
            aria-label={t("prep.bench.aria", { n: bench.length, cap: benchCount })}
            data-no-light
          >
            {Array.from({ length: benchCount }, (_, i) => cell({ bench: true, i }, bench[i] ?? null))}
          </div>
        </>
      )}
    </section>
  )
}
