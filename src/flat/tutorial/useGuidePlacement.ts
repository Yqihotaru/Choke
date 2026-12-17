import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"

/**
 * 引导卡停靠位。
 *
 * 窄屏（手机）：引导卡固定是贴底抽屉，不避让、不自动收起；页面底部由 useDrawerInset 留出同样的高度，
 * 要点的目标由 useSpotlight 滚到抽屉上方。
 *
 * 宽屏：在引导要玩家动手的那几页（开包、卡册、远征）或这一步有聚光目标时，挑一个停靠位：
 * 先试紧挨目标右、左、下、上四个空位（near）：只要有不压目标的就停在目标旁边，压到普通控件也认（挑压得最少的）；
 * 目标旁边一个空位都没有，才去右下、左下、右上、左上四个角。
 * - 聚光目标是硬约束：哪儿都会压到目标时才自动收成胶囊（「继续」这类要点按钮的步骤不收）；
 * - 普通控件（按钮、链接、输入框）只用来比较好坏：压得最少的位置照样展开，不收起；
 * - 玩家手动展开一定展开（压到目标也认，挑压得最少的位置）。
 * 位置是黏的：同一步、同一页挑定之后，滚动、页面内容变化都不再挪，
 * 只有窗口尺寸变了、卡片尺寸变了、或者目标挪到了卡片底下才重新挑。换页退场期间不挑（旧页面还在）。
 */

/** 位置：b/t 上下，r/l 左右；near 是紧挨聚光目标的空位（只在宽屏），坐标在 x / y */
export type GuidePos = "br" | "bl" | "tr" | "tl" | "near"

export interface GuidePlacement {
  pos: GuidePos
  /** 每个位置都会压到聚光目标，自动收成胶囊 */
  autoCollapsed: boolean
  /** 顶部位置用：顶栏下沿往下留 12px */
  top: number
  /** near 时卡片左上角（视口坐标） */
  x: number
  y: number
}

/** 玩家手动收起 / 展开（只管当前这一步） */
export type GuideManual = "open" | "closed" | null

/** 视口坐标的矩形 */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * 要比较的控件，只在主区 #flat-main 里找（卡册检视抽屉也在主区里）。
 * 顶栏、导航球、聊天球是固定的，引导卡的几个停靠位本来就让开了它们。
 * 卡册网格里的卡格不算：网格能滚，压住几张卡还有别的可点
 */
const CONTROL =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"]'
const IGNORE = '.ftg, [aria-hidden="true"], [inert], .album-tile'

/** 宽屏：右侧让开聊天悬浮球那一列，其余边距 24 */
const WIDE_RIGHT = 84
const WIDE_EDGE = 24
/** 和 flat-tutorial-guide.css 的窄屏断点一致 */
export const NARROW_QUERY = "(max-width: 899px)"
/** 和控件之间至少隔开这么多，免得贴边误触 */
const GAP = 6
/** 引导卡离聚光目标的距离：让出描边（外扩 6px + 外扩动画）再留点空 */
const NEAR_GAP = 20
/** 进场动画、列表加载期间控件还在挪：挑定后再补挑两次 */
const SETTLE_MS = [300, 900]

const DEFAULT: GuidePlacement = {
  pos: "br",
  autoCollapsed: false,
  top: 86,
  x: 0,
  y: 0,
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

/** 当前视口里看得见的可操作控件 */
function collectObstacles(vw: number, vh: number): Rect[] {
  const out: Rect[] = []
  const main = document.getElementById("flat-main")
  if (!main) return out
  for (const el of main.querySelectorAll<HTMLElement>(CONTROL)) {
    if (el.closest(IGNORE)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue
    if (getComputedStyle(el).visibility === "hidden") continue
    out.push({
      x: r.left - GAP,
      y: r.top - GAP,
      w: r.width + GAP * 2,
      h: r.height + GAP * 2,
    })
  }
  return out
}

function isNarrow(): boolean {
  return window.matchMedia(NARROW_QUERY).matches
}

/** 目标外扩 NEAR_GAP 后的矩形：卡片要离它这么远才算没压到 */
function padTarget(el: HTMLElement | null): Rect | null {
  const r = el?.getBoundingClientRect()
  if (!r || r.width < 1 || r.height < 1) return null
  return {
    x: r.left - NEAR_GAP,
    y: r.top - NEAR_GAP,
    w: r.width + NEAR_GAP * 2,
    h: r.height + NEAR_GAP * 2,
  }
}

function topOfGuide(): number {
  const topbar = document.querySelector(".arc-top")?.getBoundingClientRect()
  return Math.round((topbar?.bottom ?? 74) + 12)
}

/** 某个停靠位在视口里的矩形（宽屏） */
function rectOf(
  pos: Exclude<GuidePos, "near">,
  size: { w: number; h: number },
  vw: number,
  vh: number,
  top: number
): Rect {
  const x = pos[1] === "r" ? vw - WIDE_RIGHT - size.w : WIDE_EDGE
  const y = pos[0] === "b" ? vh - WIDE_EDGE - size.h : top
  return { x, y, w: size.w, h: size.h }
}

export function useGuidePlacement({
  active,
  manual,
  keepOpen,
  frozen,
  signature,
  asideRef,
  targetRef,
  targetRect,
}: {
  /** 要挑停靠位（在要动手的页面上，或者有聚光目标） */
  active: boolean
  manual: GuideManual
  /** 这一步要点卡片上的按钮才能往下走：不自动收起 */
  keepOpen: boolean
  /** 换页退场中：旧页面还在，先不挑 */
  frozen: boolean
  /** 变了就重新挑位置（步骤、已渲染的页面、聚光目标 id 拼成的字符串） */
  signature: string
  asideRef: RefObject<HTMLElement | null>
  /** 聚光目标（没有就是 null） */
  targetRef: RefObject<HTMLElement | null>
  /** 聚光目标的位置（useSpotlight 给的，滚动和布局变化时会变）：只用来判断目标有没有挪到卡片底下 */
  targetRect: Rect | null
}): GuidePlacement {
  const [placement, setPlacement] = useState<GuidePlacement>(DEFAULT)
  // 记下完整卡片和胶囊各自的尺寸：收起时也要知道展开后多大，才能判断放不放得下
  const cardSize = useRef<{ w: number; h: number } | null>(null)
  const pillSize = useRef<{ w: number; h: number } | null>(null)
  const pickRef = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    const measure = () => {
      const aside = asideRef.current
      if (!aside) return
      const box = aside.getBoundingClientRect()
      if (box.width > 0 && box.height > 0) {
        const size = { w: box.width, h: box.height }
        if (aside.classList.contains("is-collapsed")) pillSize.current = size
        else cardSize.current = size
      }
    }

    const commit = (next: GuidePlacement) =>
      setPlacement((prev) =>
        prev.pos === next.pos &&
        prev.autoCollapsed === next.autoCollapsed &&
        prev.top === next.top &&
        prev.x === next.x &&
        prev.y === next.y
          ? prev
          : next
      )

    const pick = () => {
      if (frozen) return
      measure()
      const target = padTarget(targetRef.current)
      // 窄屏是固定的贴底抽屉；宽屏不在要动手的页面、也没有目标时停右下角
      if (isNarrow() || (!active && !target)) {
        commit(DEFAULT)
        return
      }
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      const top = topOfGuide()
      const card = cardSize.current ?? { w: 360, h: 190 }
      const pill = pillSize.current ?? { w: 180, h: 44 }
      const obstacles = collectObstacles(vw, vh)
      const costOf = (rect: Rect) => {
        let area = 0
        for (const o of obstacles) area += overlap(rect, o)
        return { hit: target ? overlap(rect, target) : 0, area }
      }
      type Option = { pos: GuidePos; x: number; y: number; hit: number; area: number }
      const better = (a: Option, b: Option) =>
        a.hit !== b.hit ? a.hit < b.hit : a.area < b.area

      const corners: Exclude<GuidePos, "near">[] = ["br", "bl", "tr", "tl"]
      const cornerOptions = (size: { w: number; h: number }): Option[] =>
        corners.map((pos) => ({
          pos,
          x: 0,
          y: 0,
          ...costOf(rectOf(pos, size, vw, vh, top)),
        }))
      /** 紧挨目标右、左、下、上的空位，出了可用区域就不算 */
      const nearOptions = (): Option[] => {
        if (!target) return []
        const minX = WIDE_EDGE
        const maxX = vw - WIDE_RIGHT - card.w
        const minY = top
        const maxY = vh - WIDE_EDGE - card.h
        const clamp = (v: number, lo: number, hi: number) =>
          Math.min(Math.max(v, lo), Math.max(lo, hi))
        const midY = clamp(target.y + target.h / 2 - card.h / 2, minY, maxY)
        const midX = clamp(target.x + target.w / 2 - card.w / 2, minX, maxX)
        return [
          { x: target.x + target.w, y: midY },
          { x: target.x - card.w, y: midY },
          { x: midX, y: target.y + target.h },
          { x: midX, y: target.y - card.h },
        ]
          .filter((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)
          .map((p) => ({
            pos: "near" as const,
            x: Math.round(p.x),
            y: Math.round(p.y),
            ...costOf({ ...p, w: card.w, h: card.h }),
          }))
      }
      const bestOf = (options: Option[]): Option => {
        // 一点都不压的位置按顺序取第一个；没有就取压得最少的（先比目标，再比普通控件）
        const clean = options.find((o) => o.hit === 0 && o.area === 0)
        if (clean) return clean
        return options.reduce((a, b) => (better(b, a) ? b : a))
      }

      const pillAt = (autoCollapsed: boolean): GuidePlacement => ({
        ...DEFAULT,
        pos: bestOf(cornerOptions(pill)).pos,
        autoCollapsed,
        top,
      })
      if (manual === "closed") {
        commit(pillAt(false))
        return
      }
      // 目标旁边有不压目标的空位就停在旁边（压到普通控件也认，挑压得最少的）；一个都没有才去四个角
      const near = nearOptions().filter((o) => o.hit === 0)
      const best = near.length
        ? near.reduce((a, b) => (better(b, a) ? b : a))
        : bestOf(cornerOptions(card))
      if (best.hit > 0 && manual !== "open" && !keepOpen) {
        commit(pillAt(true))
        return
      }
      commit({ ...DEFAULT, pos: best.pos, top, x: best.x, y: best.y })
    }
    pickRef.current = pick

    pick()
    const settles = SETTLE_MS.map((ms) => window.setTimeout(pick, ms))
    // 节流：拖动窗口时不用每一帧都挑。用定时器而不是 requestAnimationFrame：后台标签页里 rAF 会停
    let timer = 0
    const schedule = () => {
      if (timer) return
      timer = window.setTimeout(() => {
        timer = 0
        pick()
      }, 120)
    }
    window.addEventListener("resize", schedule)
    // 卡片自己变高变矮（换句、打勾、跳过确认）也要重新看放不放得下
    const aside = asideRef.current
    let lastSize = ""
    const observer =
      aside && typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            const size = `${aside.offsetWidth}x${aside.offsetHeight}|${aside.classList.contains("is-collapsed")}`
            if (size === lastSize) return
            const first = lastSize === ""
            lastSize = size
            if (!first) schedule()
          })
        : null
    if (aside) observer?.observe(aside)
    return () => {
      window.clearTimeout(timer)
      for (const id of settles) window.clearTimeout(id)
      window.removeEventListener("resize", schedule)
      observer?.disconnect()
    }
  }, [active, manual, keepOpen, frozen, signature, asideRef, targetRef])

  // 目标挪动（滚动、抽屉开合）：卡片位置不跟着动，只有目标挪到了卡片底下才重新挑
  const tx = targetRect?.x
  const ty = targetRect?.y
  const tw = targetRect?.w
  const th = targetRect?.h
  useEffect(() => {
    if (tx === undefined || ty === undefined || tw === undefined || th === undefined)
      return
    if (isNarrow()) return
    const aside = asideRef.current?.getBoundingClientRect()
    if (!aside || aside.width === 0) return
    const target = {
      x: tx - NEAR_GAP,
      y: ty - NEAR_GAP,
      w: tw + NEAR_GAP * 2,
      h: th + NEAR_GAP * 2,
    }
    const box = { x: aside.left, y: aside.top, w: aside.width, h: aside.height }
    if (overlap(box, target) > 0) pickRef.current()
  }, [tx, ty, tw, th, asideRef])

  return placement
}

/**
 * 窄屏贴底抽屉：把抽屉高度写到外壳的 --ftg-h，主区底部留出同样的空白（flat-tutorial-guide.css），
 * 页面能滚到抽屉上面，最后一排按钮不会被它压住；收成胶囊时按胶囊的高度留。宽屏、卸下时清掉。
 */
export function useDrawerInset(
  asideRef: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  useLayoutEffect(() => {
    const aside = asideRef.current
    const host = aside?.closest<HTMLElement>(".flat-app")
    if (!aside || !host) return
    const media = window.matchMedia(NARROW_QUERY)
    const sync = () => {
      if (enabled && media.matches)
        host.style.setProperty("--ftg-h", `${Math.ceil(aside.offsetHeight) + 8}px`)
      else host.style.removeProperty("--ftg-h")
    }
    sync()
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(sync) : null
    observer?.observe(aside)
    media.addEventListener("change", sync)
    return () => {
      observer?.disconnect()
      media.removeEventListener("change", sync)
      host.style.removeProperty("--ftg-h")
    }
  }, [asideRef, enabled])
}
