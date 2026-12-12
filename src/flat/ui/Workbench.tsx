import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { Link } from "../Link"
import { prefersReducedMotion } from "./motion"

/* ---------- 斜杠区头：/ 标题 · 计数 …… 右侧扩展槽 ---------- */

interface WbHeadProps {
  title: ReactNode
  /** 标题右边的计数（灰字，里面的数字用 <b class="arc-num"> 或 <WbCount>） */
  count?: ReactNode
  /** 区头最右边的扩展槽（按钮、链接、胶囊） */
  children?: ReactNode
  /** 页级大斜杠（头舱、焦点栏标题）；默认是区级小斜杠 */
  large?: boolean
  id?: string
  className?: string
}

/** 不放 eyebrow 小标：斜杠和标题同一行，底下一道主题色 → 透明的渐隐线 */
export function WbHead({
  title,
  count,
  children,
  large = false,
  id,
  className,
}: WbHeadProps) {
  return (
    <div className={["wb-zone__head", className].filter(Boolean).join(" ")}>
      <span
        className={large ? "wb-slash wb-slash--lg" : "wb-slash"}
        aria-hidden
      />
      <h2 id={id}>{title}</h2>
      {count !== undefined && count !== null && (
        <span className="wb-count">{count}</span>
      )}
      {children && <div className="wb-zone__extra">{children}</div>}
    </div>
  )
}

/**
 * 把翻译文案里的 {n} 换成一段节点（加粗的数字、滚动数字）。
 * 用法：<WbCount text={t("packs.list.total", { n: "{n}" })} n={<AnimatedNumber value={total} />} />
 */
export function WbCount({ text, n }: { text: string; n: ReactNode }) {
  const at = text.indexOf("{n}")
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <b>{n}</b>
      {text.slice(at + 3)}
    </>
  )
}

/* ---------- 大字弹扩页签（远征同款 16 → 28px） ---------- */

export interface WbTabItem {
  id: string
  label: ReactNode
  /** 页签后的小计数 */
  count?: ReactNode
  /** as="link" 时必填：要去的地址 */
  to?: string
}

interface WbTabsProps {
  items: readonly WbTabItem[]
  current: string
  /** link：每个页签是一条路由（aria-current="page"）；tab：页内切换（role="tab"） */
  as?: "link" | "tab"
  /** 跨路由记忆用的组名（如任务 ⇄ 成就填同一个） */
  group?: string
  label: string
  onSelect?: (id: string) => void
  className?: string
}

/**
 * 跨路由页签的「上一次停在哪」：同组页签挂着时记着它停在哪一项；卸载时记下离开的时刻。
 * 新页挂载时如果配对页还挂着（壳层同一次提交里换页），或者刚离开不久（第一次进页要等 lazy 的一帧兜底），
 * 就算「从配对页过来」：页签先停在上一页的状态，下一帧再切过来，字号补间完整播放。
 * 中间隔着别的页（任务 → 商店 → 成就）就不算，页签直接停在当前项。
 */
interface TabMemo {
  id: string
  mounted: number
  leftAt: number
}
const lastTabs = new Map<string, TabMemo>()
/** 配对页卸载后多久内挂载仍算交接：盖住 lazy 页第一次加载时 Suspense 兜底的那一两帧 */
const TAB_HANDOFF_MS = 600

/** 这一组页签是不是刚从同组的另一项跳过来：是就返回那一项的 id，否则 null（页面据此决定头舱要不要原地不动） */
export function tabArrivalFrom(
  group: string | undefined,
  current: string
): string | null {
  if (!group) return null
  const memo = lastTabs.get(group)
  if (!memo || memo.id === current) return null
  const live =
    memo.mounted > 0 || performance.now() - memo.leftAt < TAB_HANDOFF_MS
  return live ? memo.id : null
}

export function WbTabs({
  items,
  current,
  as = "tab",
  group,
  label,
  onSelect,
  className,
}: WbTabsProps) {
  const memoKey = as === "link" ? group : undefined
  const [shown, setShown] = useState(() =>
    memoKey && !prefersReducedMotion()
      ? (tabArrivalFrom(memoKey, current) ?? current)
      : current
  )
  // 挂着期间登记自己停在哪；卸载（壳层换页）时记下离开的时刻，给配对页的新页签接棒
  useEffect(() => {
    if (!memoKey) return
    const memo = lastTabs.get(memoKey) ?? { id: current, mounted: 0, leftAt: 0 }
    memo.id = current
    memo.mounted += 1
    lastTabs.set(memoKey, memo)
    return () => {
      memo.mounted -= 1
      memo.leftAt = performance.now()
    }
  }, [memoKey, current])
  useEffect(() => {
    if (shown === current) return
    const frame = requestAnimationFrame(() => setShown(current))
    return () => cancelAnimationFrame(frame)
  }, [current, shown])

  const listRef = useRef<HTMLDivElement>(null)
  const classes = ["wb-tabs", className].filter(Boolean).join(" ")

  if (as === "link") {
    return (
      <nav className={classes} aria-label={label}>
        {items.map((item, index) => (
          <TabSep key={item.id} first={index === 0}>
            <Link
              to={item.to ?? "#"}
              className="wb-tabs__btn"
              data-active={item.id === shown ? "" : undefined}
              aria-current={item.id === current ? "page" : undefined}
              data-sfx="tab"
            >
              {item.label}
              {item.count !== undefined && <small>{item.count}</small>}
            </Link>
          </TabSep>
        ))}
      </nav>
    )
  }

  // 页内页签：左右方向键在页签间移动并切换（roving tabindex）
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    const index = items.findIndex((item) => item.id === current)
    const step = event.key === "ArrowRight" ? 1 : -1
    const next = items[(index + step + items.length) % items.length]
    if (!next) return
    event.preventDefault()
    onSelect?.(next.id)
    listRef.current
      ?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(next.id)}"]`)
      ?.focus()
  }
  return (
    <div
      ref={listRef}
      className={classes}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => (
        <TabSep key={item.id} first={index === 0}>
          <button
            type="button"
            role="tab"
            className="wb-tabs__btn"
            data-tab-id={item.id}
            data-active={item.id === current ? "" : undefined}
            aria-selected={item.id === current}
            tabIndex={item.id === current ? 0 : -1}
            onClick={() => onSelect?.(item.id)}
          >
            {item.label}
            {item.count !== undefined && <small>{item.count}</small>}
          </button>
        </TabSep>
      ))}
    </div>
  )
}

function TabSep({ first, children }: { first: boolean; children: ReactNode }) {
  return (
    <>
      {!first && <span className="wb-tabs__sep" aria-hidden />}
      {children}
    </>
  )
}

/* ---------- 巨幅水印 ---------- */

/** 低透明度的巨幅短码，纯装饰；换内容时由调用方换 key 重放入场 */
export function WbWatermark({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  return (
    <span
      className={["wb-wm", className].filter(Boolean).join(" ")}
      data-long={text.length >= 5 ? "" : undefined}
      aria-hidden
    >
      {text}
    </span>
  )
}

/* ---------- osu! 命中判定光环 ---------- */

interface HitBurstProps {
  /** 光环颜色（默认取 currentColor → 主题色） */
  color?: string
  /** 光环直径，px */
  size?: number
  /** 挂载后等多久才炸开（ms）：跟着落印、瀑布错峰时用；不传则继承宿主上的 --burst-delay */
  delay?: number
  className?: string
}

/** 兜底：动画事件没来（被样式关掉、标签页在后台）时也按时卸载（另加上 delay） */
const BURST_FALLBACK_MS = 900

/**
 * 「拿到了」的统一落点：宿主（position: relative）内绝对居中，一圈环 0.5 → 1.6 倍扩散淡出 + 实心闪。
 * 放完自己卸载；要再放一次，调用方换 key 重挂。
 */
export function HitBurst({ color, size, delay, className }: HitBurstProps) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDone(true),
      BURST_FALLBACK_MS + Math.max(0, delay ?? 0)
    )
    return () => window.clearTimeout(timer)
  }, [delay])
  if (done) return null
  const style = {
    ...(color ? { "--burst-color": color } : null),
    ...(size ? { "--burst": `${size}px` } : null),
    ...(delay !== undefined ? { "--burst-delay": `${delay}ms` } : null),
  } as CSSProperties
  return (
    <span
      className={["wb-burst", className].filter(Boolean).join(" ")}
      style={style}
      aria-hidden
      onAnimationEnd={(event) => {
        // 圆环比实心闪更晚放完；减弱动效时换成透明度脉冲
        if (
          event.animationName === "wb-burst-ring" ||
          event.animationName === "wb-burst-pulse"
        )
          setDone(true)
      }}
    />
  )
}
