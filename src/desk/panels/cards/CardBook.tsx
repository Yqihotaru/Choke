import {
  createContext,
  use,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react"
import { flushSync } from "react-dom"

import { playSfx } from "@/audio/sfx"
import { OBJECT_META } from "@/desk/lib/objects"
import { usePanel } from "@/desk/hud/HudPanel"
import { isInHudSelectList } from "@/desk/hud/HudSelect"
import {
  isModuleUnlocked,
  lockHintOf,
  type UnlockProgress,
} from "@/tutorial/unlocks"
import "@/desk/panels/cards/card-book.css"

/** 卡册书边的内外两枚书签，点击切换同一本书的章节。 */
export const BOOK_SHELVES = ["album", "codex"] as const
export type BookShelf = (typeof BOOK_SHELVES)[number]

export function isBookShelf(id: string): id is BookShelf {
  return (BOOK_SHELVES as readonly string[]).includes(id)
}

/** 书提供给卡册 / 图鉴的东西：标题、合上、翻页动画 */
interface BookApi {
  eyebrow: string
  title: string
  close: () => void
  /** 翻页：拍下当前两页，执行 update 换内容，等新页就绪后把旧页绕书脊翻过去。1 往后翻，-1 往前翻 */
  turn: (dir: 1 | -1, update: () => void) => void
  /** 当前跨页是否就绪（数据没到、图没解码为 false）；翻页动画等它变 true */
  setReady: (ready: boolean) => void
}

const BookContext = createContext<BookApi | null>(null)

function useCardBook(): BookApi {
  const book = use(BookContext)
  if (!book) throw new Error("useCardBook 只能用在 CardBook 里面")
  return book
}

/**
 * 卡册和图鉴共用的那本书（改版前的书原样搬回来，只留这两章）：
 * 书皮包着左右两页，书边插着「卡册」「图鉴」两个书签，点书签翻到另一章。
 * 翻页用 View Transitions：浏览器先把两页拍成快照，换好内容（等数据到了）再让旧页绕书脊翻过去，
 * 翻的过程只动快照，不在动画里布局。面板外壳（压暗、展开、Esc）还是 HudPanel。
 */
export function CardBook({
  shelf,
  progress,
  children,
}: {
  shelf: BookShelf
  progress: UnlockProgress
  children: ReactNode
}) {
  const panel = usePanel()
  const bookRef = useRef<HTMLElement>(null)
  const activeTransition = useRef<ViewTransition | null>(null)
  const contentReady = useRef({ ready: true, waiters: [] as (() => void)[] })

  const turn = useCallback((dir: 1 | -1, update: () => void) => {
    playSfx("flip")
    const el = bookRef.current
    if (
      !el ||
      !document.startViewTransition ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      update()
      return
    }
    el.dataset.turn = dir > 0 ? "fwd" : "back"
    document.documentElement.dataset.bookTurn = el.dataset.turn
    const transition = document.startViewTransition(async () => {
      flushSync(update)
      const state = contentReady.current
      if (state.ready) return
      // 数据慢时最多等 1.5 秒，之后照常翻，新页先显示空卡位
      await new Promise<void>((resolve) => {
        state.waiters.push(resolve)
        window.setTimeout(resolve, 1500)
      })
    })
    activeTransition.current = transition
    const finish = () => {
      if (activeTransition.current !== transition) return
      activeTransition.current = null
      delete el.dataset.turn
      delete document.documentElement.dataset.bookTurn
    }
    void transition.finished.then(finish, finish)
  }, [])

  const setReady = useCallback((ready: boolean) => {
    const state = contentReady.current
    state.ready = ready
    if (!ready) return
    for (const resolve of state.waiters.splice(0)) resolve()
  }, [])

  useEffect(
    () => () => {
      const transition = activeTransition.current
      activeTransition.current = null
      transition?.skipTransition()
      delete document.documentElement.dataset.bookTurn
    },
    []
  )

  const meta = OBJECT_META[shelf]
  const current = BOOK_SHELVES.indexOf(shelf)
  const api = useMemo<BookApi>(
    () => ({
      eyebrow: meta.sub,
      title: meta.label,
      close: panel.close,
      turn,
      setReady,
    }),
    [meta.sub, meta.label, panel.close, turn, setReady]
  )

  const select = (id: BookShelf) => {
    if (id === shelf) return
    // 没解锁：桌面那边会弹一句怎么解锁，这里不翻页
    if (!isModuleUnlocked(id, progress)) {
      playSfx("deny")
      panel.open(id)
      return
    }
    playSfx("tick")
    turn(BOOK_SHELVES.indexOf(id) > current ? 1 : -1, () => panel.open(id))
  }

  return (
    <aside
      ref={bookRef}
      className="card-book"
      data-window-grip
      data-shelf={shelf}
      aria-label={meta.label}
    >
      <nav className="card-book__tabs" aria-label="切换">
        {BOOK_SHELVES.map((id, index) => {
          const locked = !isModuleUnlocked(id, progress)
          return (
            <button
              key={id}
              type="button"
              className="card-book__tab"
              data-shelf={id}
              data-side={index < current ? "left" : "right"}
              data-locked={locked || undefined}
              style={{ "--i": index } as CSSProperties}
              aria-current={id === shelf ? "page" : undefined}
              aria-disabled={locked || undefined}
              title={locked ? lockHintOf(id, progress) : undefined}
              onClick={() => select(id)}
            >
              {OBJECT_META[id].label}
            </button>
          )
        })}
      </nav>
      <BookContext value={api}>{children}</BookContext>
    </aside>
  )
}

export interface BookPager {
  /** 从 0 开始 */
  page: number
  pages: number
  onPage: (next: number) => void
}

interface SpreadProps {
  /** 加在跨页根元素上（如 album-panel：桌面拖卡靠它认出卡册） */
  className?: string
  rootRef?: Ref<HTMLDivElement>
  left: ReactNode
  right: ReactNode
  /** 左页标题行右侧的一小块（卡册放张数） */
  aside?: ReactNode
  /** 有分页时传：左页左下角「上一页」，右页右下角「下一页」，中间页码；← → 也能翻 */
  pager?: BookPager
  /** 内容还在加载时传 false：翻页动画等它变 true 才翻，翻过去的是加载好的页面 */
  ready?: boolean
  /** 邻页：已挂载并完成布局，但不显示、不接收输入 */
  preload?: boolean
  /** 换了筛选 / 搜索 / 排序、新数据还没到：继续显示上一份内容，叠一层轻微的「加载中」 */
  busy?: boolean
  /** 新手教程定位标识；只给当前页，避免预加载页抢到目标 */
  tutorialId?: string
}

/**
 * 书里的一个跨页：左页顶上是眉题和标题，右页顶上是合上按钮；两页各自滚动，内容尽量排成不用滚。
 */
export function BookSpread({
  className,
  rootRef,
  left,
  right,
  aside,
  pager,
  ready = true,
  preload = false,
  busy = false,
  tutorialId,
}: SpreadProps) {
  const book = useCardBook()
  const element = useRef<HTMLDivElement>(null)
  const prepared = useRef(false)
  useImperativeHandle(rootRef, () => element.current!, [])

  const go = (dir: 1 | -1) => {
    // 旧页占位（busy）时页数还是旧查询的，不能拿它翻页
    if (!pager || busy) return
    const next = pager.page + dir
    if (next < 0 || next >= pager.pages) return
    book.turn(dir, () => pager.onPage(next))
  }

  // ← → / PageUp PageDown 翻页（焦点在输入框里、或详情弹窗开着时不抢按键）
  const pagerPage = pager?.page
  const pagerPages = pager?.pages ?? 0
  const onPage = pager?.onPage
  useEffect(() => {
    if (preload || busy || pagerPage == null || !onPage) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (document.querySelector(".card-detail")) return
      const target = event.target as HTMLElement | null
      if (target?.closest("input, select, textarea")) return
      // 焦点在下拉（技能 / 国家 / 排序）里：← → 留给下拉，不翻页
      if (
        target?.closest(
          '[role="listbox"], [role="option"], [role="combobox"], .hud-dd-pop, .hud-select'
        ) ||
        isInHudSelectList(target)
      )
        return
      const dir =
        event.key === "ArrowRight" || event.key === "PageDown"
          ? 1
          : event.key === "ArrowLeft" || event.key === "PageUp"
            ? -1
            : 0
      const next = pagerPage + dir
      if (!dir || next < 0 || next >= pagerPages) return
      event.preventDefault()
      book.turn(dir, () => onPage(next))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [preload, busy, pagerPage, pagerPages, onPage, book])

  // 邻页预布局并解码插画；只有当前页报告就绪，图片失败仍保留正常的空图外观。
  // 翻页只等已经下载好的图解码；还在从 osu! 下载的头像 / 横幅不挡翻页（否则网慢时点了要干等 1.5 秒），下好后自己显示。
  useLayoutEffect(() => {
    const root = element.current
    if (!root) return
    if (!preload) book.setReady(false)
    if (!ready) {
      prepared.current = false
      return
    }
    let cancelled = false
    if (!prepared.current) {
      if (preload)
        void root.querySelector<HTMLElement>(".card-face")?.offsetWidth
      prepared.current = true
    }
    void Promise.all(
      Array.from(root.querySelectorAll("img"))
        .filter(
          (image) =>
            image.complete &&
            (image.loading !== "lazy" || image.offsetWidth > 0)
        )
        .map((image) => image.decode().catch(() => {}))
    ).then(() => {
      if (!cancelled && !preload) book.setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [ready, preload, book])

  // 条件类名放在 JSX 外面拼：prettier 的 tailwind 排序会吃掉 className 字符串里的前导空格
  const loading = busy ? " is-loading" : ""
  return (
    <div
      ref={element}
      className={`card-book__spread ${className ?? ""}${loading}`}
      data-no-light
      data-preload={preload ? "" : undefined}
      aria-busy={busy || undefined}
      data-tutorial-id={tutorialId}
      inert={preload}
      aria-hidden={preload || undefined}
    >
      <section className="card-book__page card-book__page--left">
        <header className="card-book__head">
          <span className="card-book__eyebrow">{book.eyebrow}</span>
          <h2 className="card-book__title">{book.title}</h2>
          {aside && <div className="card-book__aside">{aside}</div>}
        </header>
        <div className="card-book__body">{left}</div>
        {pager && (
          <footer className="card-book__foot">
            <button
              type="button"
              className="card-book__turn"
              disabled={busy || pager.page <= 0}
              onClick={() => go(-1)}
            >
              ‹ 上一页
            </button>
          </footer>
        )}
      </section>
      <section className="card-book__page card-book__page--right">
        <header className="card-book__head card-book__head--right">
          <button
            type="button"
            className="card-book__close"
            aria-label="合上"
            data-tutorial-id={preload ? undefined : "hud-close"}
            onClick={book.close}
          >
            ×
          </button>
        </header>
        <div className="card-book__body">{right}</div>
        {pager && (
          <footer className="card-book__foot card-book__foot--end">
            <button
              type="button"
              className="card-book__turn"
              disabled={busy || pager.page >= pager.pages - 1}
              onClick={() => go(1)}
            >
              下一页 ›
            </button>
          </footer>
        )}
      </section>
      {pager && (
        <span className="card-book__folio">
          {pager.page + 1} <em>/ {Math.max(1, pager.pages)}</em>
        </span>
      )}
    </div>
  )
}
