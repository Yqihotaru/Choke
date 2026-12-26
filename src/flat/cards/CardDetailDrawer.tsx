import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react"
import { LuX } from "react-icons/lu"

import type { CardFaceData } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { useT } from "@/i18n/messages"

import {
  CardDetailDialog,
  CardDetailView,
  type CardDetailViewProps,
} from "./CardDetailView"
import "./card-detail-drawer.css"

export type DrawerSide = "left" | "right"

/** 滑出动画 220ms，多等一拍再卸载内容 */
const LEAVE_MS = 240

export type CardDetailDrawerProps = Omit<
  CardDetailViewProps,
  "face" | "fit" | "tall" | "corner" | "hideName"
> & {
  /** null = 关闭。关闭动画期间组件自己记住上一张的内容，不闪空 */
  face: CardFaceData | null
  side: DrawerSide
  onClose: () => void
  /** 面板宽度，任意 CSS 长度；缺省 50%，最小 480px */
  width?: string
  /** 视口窄于这个宽度时改用居中弹窗 CardDetailDialog；缺省 900，不能更小（面板样式从 900 起） */
  dialogBelow?: number
  /** 面板又窄又高（配队页的右栏）：内容改竖排，宽度不设下限、可以占满宿主。弹窗不受影响 */
  tall?: boolean
  ariaLabel?: string
  className?: string
}

/** 视口是否窄于 px：面板和弹窗二选一用它，宿主的 aria-haspopup 也跟着它写 */
export function useNarrowerThan(px: number): boolean {
  const query = `(max-width: ${px - 0.02}px)`
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener("change", listener)
      return () => media.removeEventListener("change", listener)
    },
    [query]
  )
  const read = () => window.matchMedia(query).matches
  return useSyncExternalStore(subscribe, read, read)
}

/** 面板右上角的关闭键 */
export function DrawerClose({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      className="arc-btn arc-btn--icon cdv-close"
      aria-label={t("common.close")}
      data-sfx="close"
      onClick={onClose}
    >
      <LuX aria-hidden />
    </button>
  )
}

/** 面板外壳：贴边、滑入滑出。换边靠 key 重新挂载，从新的一侧滑进来，不横穿屏幕 */
export function DrawerShell({
  open,
  side,
  width,
  ariaLabel,
  className,
  tall,
  accent,
  inert,
  ref,
  children,
}: {
  open: boolean
  side: DrawerSide
  width?: string
  ariaLabel?: string
  className?: string
  tall?: boolean
  /** 竖排面板的描边和顶部柔光颜色 */
  accent?: string
  inert?: boolean
  ref?: Ref<HTMLDivElement>
  children: ReactNode
}) {
  return (
    <div
      key={side}
      ref={ref}
      className={["cdv-drawer-slot", className].filter(Boolean).join(" ")}
      style={
        width || accent
          ? ({
              "--cdv-drawer-w": width,
              "--cdv-drawer-accent": accent,
            } as CSSProperties)
          : undefined
      }
      data-side={side}
      data-tall={tall || undefined}
      data-open={open || undefined}
      aria-hidden={!open}
      inert={inert}
    >
      <aside className="cdv-drawer" aria-label={ariaLabel}>
        {children}
      </aside>
    </div>
  )
}

type ViewProps = Omit<
  CardDetailViewProps,
  "face" | "fit" | "tall" | "corner" | "className"
>

/** 焦点在这些地方时，Esc 归它们自己用 */
const EDITABLE = "input, textarea, select, [contenteditable]"

/**
 * 侧边滑出的卡牌详情。非模态：旁边的内容照样能点，开着时换 face 直接切换。
 * 绝对定位在宿主容器里（宿主 position: relative、overflow 可见）；窄屏自动换成居中弹窗。
 */
export function CardDetailDrawer({
  face,
  side,
  onClose,
  width,
  dialogBelow = 900,
  tall = false,
  ariaLabel,
  className,
  ...view
}: CardDetailDrawerProps): ReactNode {
  const narrow = useNarrowerThan(Math.max(900, dialogBelow))
  if (narrow)
    return face ? (
      <NarrowDetail
        {...view}
        face={face}
        onClose={onClose}
        dialogClassName={className}
      />
    ) : null
  return (
    <SideDetail
      face={face}
      side={side}
      onClose={onClose}
      width={width}
      tall={tall}
      ariaLabel={ariaLabel}
      className={className}
      view={view}
    />
  )
}

/** 窄屏的居中弹窗。原生 dialog 随 React 卸载时，浏览器可能已把焦点丢给 body，自己还给打开它的地方 */
export function NarrowDetail(props: ComponentProps<typeof CardDetailDialog>) {
  const [trigger] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true })
    },
    [trigger]
  )
  return <CardDetailDialog {...props} />
}

/** 面板里的内容。frozen 时不再重渲染：滑出去的那一小段时间里停在最后一次的样子，不闪空 */
const DrawerContent = memo(
  function DrawerContent({
    face,
    tall,
    view,
    onClose,
  }: {
    frozen: boolean
    face: CardFaceData | null
    tall: boolean
    view: ViewProps
    onClose: () => void
  }) {
    if (!face) return null
    return (
      <CardDetailView
        {...view}
        fit
        tall={tall}
        face={face}
        corner={<DrawerClose onClose={onClose} />}
      />
    )
  },
  (_prev, next) => next.frozen
)

function SideDetail({
  face,
  side,
  onClose,
  width,
  tall,
  ariaLabel,
  className,
  view,
}: {
  face: CardFaceData | null
  side: DrawerSide
  onClose: () => void
  width?: string
  tall: boolean
  ariaLabel?: string
  className?: string
  view: ViewProps
}) {
  const open = face !== null
  const cardKey = face ? (view.stageKey ?? face.id) : null
  const slotRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)

  // 关上后等滑出动画放完再卸载
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  // 收起的途中描边颜色也留着
  const [rarity, setRarity] = useState(face?.rarity)
  if (face && face.rarity !== rarity) setRarity(face.rarity)
  useEffect(() => {
    if (open || !mounted) return
    const timer = window.setTimeout(() => setMounted(false), LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [open, mounted])

  // 打开和换卡时记下焦点在哪（点的那张卡）；关上时焦点若在面板里，还给它
  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!slot) return
    const active = document.activeElement
    const inside = slot.contains(active)
    if (cardKey !== null) {
      slot.inert = false
      if (!inside && active instanceof HTMLElement && active !== document.body)
        opener.current = active
      return
    }
    if ((inside || active === document.body) && opener.current?.isConnected)
      opener.current.focus({ preventScroll: true })
    slot.inert = true
    opener.current = null
  }, [cardKey, side])

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) return
    if (event.target instanceof Element && event.target.closest(EDITABLE))
      return
    if (document.querySelector("dialog[open], [aria-modal='true']")) return
    // 宿主自己的监听可能排在后面：等这次按键派发完，再看有没有被它 preventDefault
    window.setTimeout(() => {
      if (!event.defaultPrevented) onClose()
    }, 0)
  })
  useEffect(() => {
    if (!open) return
    const listener = (event: KeyboardEvent) => onEscape(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [open])

  if (!open && !mounted) return null
  return (
    <DrawerShell
      ref={slotRef}
      open={open}
      side={side}
      width={width}
      tall={tall}
      // 棱彩在 RARITY_COLOR 里近白，换成柔和的紫
      accent={
        tall && rarity
          ? rarity === "Prismatic"
            ? "#c9a8ff"
            : RARITY_COLOR[rarity]
          : undefined
      }
      ariaLabel={ariaLabel}
      className={className}
    >
      <div className="cdv-drawer__body">
        <DrawerContent
          frozen={!open}
          face={face}
          tall={tall}
          view={view}
          onClose={onClose}
        />
      </div>
    </DrawerShell>
  )
}
