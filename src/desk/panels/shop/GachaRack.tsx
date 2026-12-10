import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react"

import { playSfx } from "@/audio/sfx"
import { RARITIES } from "@/card/types"
import { HudIcon } from "@/desk/hud/HudIcon"
import { usePanel } from "@/desk/hud/HudPanel"
import { POOL_META, RARITY_COLOR } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import {
  GACHA_NOTE,
  percent,
  type GachaPoolItem,
} from "@/desk/panels/shop/GachaStage"
import { useLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import "@/desk/hud/hud.css"
import "@/desk/panels/shop/gacha-panel.css"
import "@/desk/panels/shop/gacha-rack.css"

/** 点在这些"空白"上就收起抽卡台；卡包、按钮、胶囊、纸签、开出的卡都不算 */
const BLANK =
  ".gr, .gr-top, .gr-stage, .gr-lift, .gr-fan, .gr-fan__row, .gacha-results, .gacha-results__row"

/** 鼠标点过之后不留焦点环（.gr[data-pointer]）；一按键盘就恢复 */
const pointerFocus = {
  onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.dataset.pointer = ""
  },
  onKeyDownCapture: (event: ReactKeyboardEvent<HTMLElement>) => {
    delete event.currentTarget.dataset.pointer
  },
}

/** 这次按下已经用来收起概率纸签了：同一下不再收起整个抽卡台 */
const swallowed = new WeakSet<Event>()

const isBlank = (target: EventTarget | null) =>
  target instanceof Element && target.matches(BLANK)

/**
 * 点桌垫空白处收起抽卡台。按下和松开都要落在同一块空白上才算：
 * 从卡上拖出去、在别处松手时，click 会落到公共祖先上，不能误关。
 */
function useBlankClose(close: () => void) {
  const down = useRef<EventTarget | null>(null)
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      down.current =
        event.button === 0 &&
        !swallowed.has(event.nativeEvent) &&
        isBlank(event.target)
          ? event.target
          : null
    },
    onClick: (event: ReactMouseEvent<HTMLElement>) => {
      const hit = down.current === event.target && isBlank(event.target)
      down.current = null
      if (hit) close()
    },
  }
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="hud-window__close"
      aria-label="关闭"
      data-sfx="none"
      data-tutorial-id="hud-close"
      onClick={onClick}
    >
      <HudIcon name="close" />
    </button>
  )
}

/** 没登录：压暗的桌垫中间一张紧凑的小卡，右上角带关闭键 */
export function GachaRackLogin({ children }: { children: ReactNode }) {
  const panel = usePanel()
  const blank = useBlankClose(panel.close)
  return (
    <div className="gr gr--login" {...blank} {...pointerFocus}>
      <div className="gr-login">
        <CloseButton onClick={panel.close} />
        {children}
      </div>
    </div>
  )
}

/**
 * 桌面抽卡台：没有窗框，桌面压暗，东西直接浮在桌垫上。
 * 左上一枚卡池胶囊，右上出卡概率和关闭；正中抬起选中的卡包，底下一条操作胶囊；
 * 最下面各卡池的迷你卡包摊成一道微弧，整只露出来。点空白处收起。
 * 抬起的卡包宽 240px（矮窗口按舞台高度等比缩小），和开包层的大包衔接。
 * 开包怎么开、结果怎么摆由 GachaPanel 决定；扁平开包页仍用 GachaStage。
 */
export function GachaRack({
  pools,
  pool,
  onSelect,
  selectDisabled,
  canOpen,
  hint,
  onOpen,
  artRef,
  results,
  packSize,
  weights,
  foilRate,
  skip,
  onSkip,
  skipDisabled,
  notices,
  actions,
}: {
  pools: readonly GachaPoolItem[]
  pool: PackPool
  onSelect: (id: PackPool) => void
  selectDisabled?: boolean
  canOpen: boolean
  /** 抬起的卡包下面那句提示 */
  hint: string
  onOpen: () => void
  /** 抬起的卡包：开包层从这里放大出来 */
  artRef?: Ref<HTMLButtonElement>
  /** 有值时替换掉抬起的卡包（「跳过动画」时摆开出的卡） */
  results?: ReactNode
  packSize: number
  weights: Record<string, number> | undefined
  foilRate: number | undefined
  skip: boolean
  onSkip: (next: boolean) => void
  skipDisabled?: boolean
  /** 错误、提醒；没有就传 null，操作胶囊不给它留位置 */
  notices?: ReactNode
  /** 操作胶囊上的按钮 */
  actions?: ReactNode
}) {
  const panel = usePanel()
  const blank = useBlankClose(panel.close)
  const current = pools.find((item) => item.id === pool)
  const name = current?.name ?? ""
  const count = current?.count ?? null
  const tiltRef = useRef<HTMLSpanElement>(null)
  const tilt = useTilt(tiltRef)

  return (
    <div className="gr" {...blank} {...pointerFocus}>
      <header className="gr-top">
        {/* 卡池胶囊：只是字，不接鼠标 */}
        <div className="gr-badge">
          <span className="gr-badge__tag">
            <b>抽卡</b>
            <em>GACHA</em>
          </span>
          <b className="gr-badge__name">{`${name}卡包`}</b>
          <span className="gr-badge__note">{GACHA_NOTE[pool]}</span>
          <span className="gr-badge__stock">
            库存 <b>{count ?? "?"}</b> 包 · 每包 {packSize} 张
          </span>
        </div>
        <div className="gr-tools">
          <RackOdds weights={weights} foilRate={foilRate} />
          <CloseButton onClick={panel.close} />
        </div>
      </header>
      <section
        className="gr-stage"
        style={{ "--pool": POOL_META[pool].color } as CSSProperties}
      >
        {results ?? (
          <div
            className={`gr-lift ${canOpen ? "" : "is-empty"} ${notices ? "has-notice" : ""}`}
          >
            <button
              type="button"
              className="gr-lift__pack"
              ref={artRef}
              aria-label={`拆开${name}卡包`}
              disabled={!canOpen}
              data-sfx="none"
              onClick={onOpen}
              onPointerMove={tilt.move}
              onPointerLeave={tilt.reset}
            >
              {/* 倾斜只转里面这层：按钮的位置留给开包层量尺寸 */}
              <span className="gr-lift__tilt" ref={tiltRef}>
                <PackArt pool={pool} />
              </span>
            </button>
            <div className="gr-band">
              <p className="gr-band__hint">{hint}</p>
              <div className="gr-band__row">
                {actions}
                <label className="gacha-skip">
                  <input
                    type="checkbox"
                    checked={skip}
                    disabled={skipDisabled}
                    onChange={() => onSkip(!skip)}
                  />
                  <span className="gacha-skip__track" aria-hidden />
                  <span>跳过开包动画</span>
                </label>
              </div>
              {notices && <div className="gr-band__notices">{notices}</div>}
            </div>
          </div>
        )}
      </section>
      <PackFan
        pools={pools}
        pool={pool}
        onSelect={onSelect}
        disabled={selectDisabled}
      />
    </div>
  )
}

/** 抬起的卡包跟着鼠标微微倾斜（最多 ±5°），移开平滑复位；减少动态时不动 */
function useTilt(ref: RefObject<HTMLSpanElement | null>) {
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const el = ref.current
    if (!el || event.pointerType !== "mouse") return
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width - 0.5
    const y = (event.clientY - box.top) / box.height - 0.5
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--tilt-x", `${(-y * 10).toFixed(2)}deg`)
      el.style.setProperty("--tilt-y", `${(x * 10).toFixed(2)}deg`)
    })
  }
  const reset = () => {
    cancelAnimationFrame(frame.current)
    ref.current?.style.removeProperty("--tilt-x")
    ref.current?.style.removeProperty("--tilt-y")
  }
  return { move, reset }
}

/**
 * 「出卡概率」：点开是一张纸签，点外面或按 Esc 收起。
 * Esc 在捕获阶段先拦下并 preventDefault，抽卡台本身不会跟着关。
 */
function RackOdds({
  weights,
  foilRate,
}: {
  weights: Record<string, number> | undefined
  foilRate: number | undefined
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const noteId = useId()
  const total = RARITIES.reduce(
    (sum, rarity) => sum + Math.max(0, weights?.[rarity] ?? 0),
    0
  )
  const odds =
    total > 0
      ? RARITIES.filter((rarity) => (weights?.[rarity] ?? 0) > 0).map(
          (rarity) => [rarity, (weights?.[rarity] ?? 0) / total] as const
        )
      : []

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current?.contains(event.target as Node)) return
      swallowed.add(event)
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      setOpen(false)
      buttonRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener("pointerdown", onPointer, true)
    window.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("pointerdown", onPointer, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [open])

  return (
    <div className="gr-odds" ref={wrapRef}>
      <button
        type="button"
        ref={buttonRef}
        className="gr-odds__btn"
        aria-expanded={open}
        aria-controls={open ? noteId : undefined}
        title="出卡概率"
        data-sfx="none"
        onClick={() => {
          playSfx(open ? "close" : "pick")
          setOpen(!open)
        }}
      >
        <HudIcon name="info" />
        <span>出卡概率</span>
      </button>
      {open && (
        <div className="gr-odds__note" id={noteId}>
          <h3>出卡概率</h3>
          {odds.length ? (
            <dl aria-label="出卡概率">
              {odds.map(([rarity, chance]) => (
                <div
                  key={rarity}
                  style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}
                >
                  <dt>
                    <i aria-hidden />
                    {rarityName(rarity, locale)}
                  </dt>
                  <dd>{percent(chance * 100)}</dd>
                </div>
              ))}
              {!!foilRate && foilRate > 0 && (
                <div className="gr-odds__foil">
                  <dt>
                    <HudIcon name="sparkle" />
                    闪卡
                  </dt>
                  <dd>{percent(foilRate * 100)}</dd>
                </div>
              )}
            </dl>
          ) : (
            <p>概率还没读出来。</p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * 底部摊开的迷你卡包：一道微弧，整只露在外面，名字和库存是卡包正下方的小胶囊。
 * 选中的抬起、摆正。排不下就横滑，上下留够抬升和投影的余量，不会被裁掉。
 */
function PackFan({
  pools,
  pool,
  onSelect,
  disabled,
}: {
  pools: readonly GachaPoolItem[]
  pool: PackPool
  onSelect: (id: PackPool) => void
  disabled?: boolean
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const mid = (pools.length - 1) / 2

  // 排不下改成横滑：选中的卡包不在视野里时滚到中间
  useEffect(() => {
    const row = rowRef.current
    const picked = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!row || !picked || row.scrollWidth <= row.clientWidth) return
    const box = row.getBoundingClientRect()
    const item = picked.getBoundingClientRect()
    row.scrollLeft += item.left - box.left - (box.width - item.width) / 2
  }, [pool, pools.length])

  return (
    <nav className="gr-fan" aria-label="卡池">
      <div
        className="gr-fan__row"
        ref={rowRef}
        role="group"
        aria-label="卡池"
        // 滚轮竖着滚也能横滑（只在排不下时有效果）
        onWheel={(event) => {
          if (event.deltaY && !event.deltaX)
            event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {pools.map((item, index) => {
          // 微弧：最外侧转 6°、下沉 12px，卡包多了也不会越排越歪
          const t = mid > 0 ? (index - mid) / mid : 0
          return (
            <button
              key={item.id}
              type="button"
              className={`gr-slot ${item.count === 0 ? "is-zero" : ""}`}
              aria-pressed={pool === item.id}
              aria-label={`${item.name}卡包，库存 ${item.count ?? "未知"}`}
              disabled={disabled}
              data-sfx="none"
              style={
                {
                  "--r": `${(t * 6).toFixed(2)}deg`,
                  "--y": `${(t * t * 12).toFixed(2)}px`,
                } as CSSProperties
              }
              onClick={() => onSelect(item.id)}
            >
              <span className="gr-slot__art" aria-hidden>
                <PackArt pool={item.id} />
              </span>
              <span className="gr-slot__tag">
                <b>{item.name}</b>
                <span className="gr-slot__count">{item.count ?? "?"}</span>
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
