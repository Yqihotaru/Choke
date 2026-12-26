import { cloneDragFace } from "@/desk/lib/drag"

export const DEFAULT_CARD_FACE = ".card-face"

/** 落位动画要在页面里找的元素。默认值是远征准备页的类名，配队页传自己的一套 */
export interface MotionSelectors {
  /** 可复制到拖影的卡面，配队页的手机槽位也允许用头像 */
  cardFace?: string
  /** 卡池里的卡：回库的落点；从卡池来的卡盖到有卡的槽上时，旧卡只在原位下沉 */
  poolTile: string
  /** 阵容区：落位后到这里找新卡，互换时找被换走的卡 */
  lineup: string
  /** 卡池的滚动裁切区：回库落点不在可见范围里就不飞过去 */
  poolScroll: string
  /** 有卡的槽位：落在这种槽上要先把旧卡换走 */
  filledSlot: string
  /** 被换走那张卡的浮层类名（不带点） */
  displacedClass: string
}

export const PREPARE_MOTION_SELECTORS: MotionSelectors = {
  poolTile: ".xp-pick__tile",
  lineup: ".xp-prep__lineup-zone",
  poolScroll: ".xp-prep__pool-scroll",
  filledSlot: "[data-drop-slot].is-filled, [data-drop-bench-slot].is-filled",
  displacedClass: "xp-prep__displaced",
}

const easeOut = "cubic-bezier(0.2, 0.8, 0.24, 1)"
const glide = "cubic-bezier(0.36, 0, 0.34, 1)"

/** 以两张卡的中心为起终点，沿弧线移动。中途收小卡面，给路过的槽位留出空间。 */
function arc(from: DOMRect, to: DOMRect, swap: boolean) {
  const dx = to.left + to.width / 2 - (from.left + from.width / 2)
  const dy = to.top + to.height / 2 - (from.top + from.height / 2)
  const distance = Math.hypot(dx, dy)
  const duration = Math.round(Math.min(330, 195 + distance * 0.16))
  const height = swap
    ? Math.min(distance * 0.14, Math.min(from.height, to.height) * 0.12 + 4, 44)
    : Math.min(distance * 0.12, 54)
  const bend = !swap && Math.abs(dx) < from.width ? -Math.sign(dy) * 12 : 0
  const turn = bend ? bend / 5 : Math.max(-5, Math.min(5, dx / 85))
  const keyframes = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8
    const lift = 4 * t * (1 - t)
    const x = from.left + dx * t + bend * lift
    const y = from.top + dy * t - height * lift
    const scale =
      (1 + (to.width / from.width - 1) * t) *
      (1 + (swap ? -0.16 : 0.045) * lift)
    return {
      transform: `translate3d(${x}px, ${y}px, 0) rotate(${turn * lift}deg) scale(${scale})`,
    }
  })
  return { duration, keyframes }
}

/** 独立于槽位的层叠顺序和替补滚动区，让被换走的卡在新卡下方完整经过。 */
function displace(
  old: HTMLElement,
  from: DOMRect,
  to: DOMRect | null,
  selectors: MotionSelectors
) {
  const face = old.querySelector<HTMLElement>(
    selectors.cardFace ?? DEFAULT_CARD_FACE
  )
  if (!face) return
  const controller = new AbortController()
  const layer = document.createElement("div")
  layer.className = selectors.displacedClass
  layer.setAttribute("aria-hidden", "true")
  layer.dataset.noLight = ""
  layer.style.width = `${from.width}px`
  layer.append(cloneDragFace(face, controller.signal))
  document.body.append(layer)
  old.dataset.arriving = "to"
  // 从卡册覆盖时旧卡只在原位下沉，避免两条长轨迹穿过卡册。
  const here = `translate3d(${from.left}px, ${from.top}px, 0)`
  const path = to
    ? arc(from, to, true)
    : {
        duration: 195,
        keyframes: [
          { transform: here, opacity: 1 },
          {
            transform: `${here} translate(-11%, 6%) rotate(-5deg) scale(0.96)`,
            opacity: 0.86,
            offset: 0.46,
          },
          {
            transform: `${here} translate(-12%, 11%) rotate(-6deg) scale(0.84)`,
            opacity: 0,
          },
        ],
      }
  const animation = layer.animate(path.keyframes, {
    duration: path.duration,
    easing: glide,
    fill: "forwards",
  })
  return {
    duration: path.duration,
    finish() {
      animation.cancel()
      controller.abort()
      layer.remove()
      old.removeAttribute("data-arriving")
    },
  }
}

/** 外层始终跟手，内层围绕抓取点倾斜。停稳后不再请求动画帧。 */
export function tiltCard(
  holder: HTMLElement,
  grabX: number,
  grabY: number,
  signal: AbortSignal
) {
  let x = 0
  let y = 0
  let lastX = 0
  let lastY = 0
  let roll = 0
  let pitch = 0
  let start = 0
  let last = 0
  let frame = 0
  holder.style.transformOrigin = `${grabX}px ${grabY}px`
  const tick = (now: number) => {
    const dt = Math.max(1, Math.min(now - last, 50))
    const blend = 1 - Math.exp(-dt / 48)
    const vx = (x - lastX) / dt
    const vy = (y - lastY) / dt
    roll += (Math.tanh(vx * 0.65) * 7 - roll) * blend
    pitch += (Math.tanh(vy * 0.65) * -9 - pitch) * blend
    last = now
    lastX = x
    lastY = y
    const t = Math.max(0, Math.min(1, (now - start) / 175))
    const lift = 1 + 0.055 * (1 - (1 - t) ** 2 * (1 - 4 * t))
    holder.style.transform = `perspective(850px) rotateX(${pitch}deg) rotateY(${-roll}deg) rotateZ(${roll}deg) scale(${lift})`
    frame =
      t < 1 || Math.abs(roll) + Math.abs(pitch) > 0.08
        ? requestAnimationFrame(tick)
        : 0
  }
  signal.addEventListener("abort", () => cancelAnimationFrame(frame))
  return (clientX: number, clientY: number) => {
    if (!start) {
      start = performance.now()
      lastX = clientX
      lastY = clientY
    }
    x = clientX
    y = clientY
    if (!frame) {
      last = performance.now() - 16
      frame = requestAnimationFrame(tick)
    }
  }
}

/** 复用手里的卡做落位动画。首发和原位可以直接飞，替补的网格位置等阵容提交后再读。 */
export function landCard(
  workspace: HTMLElement,
  ghost: HTMLElement,
  { holder, button }: { holder: HTMLElement; button: HTMLElement },
  target: HTMLElement | null,
  origin: DOMRect,
  clicked: boolean,
  clear: () => void,
  selectors: MotionSelectors = PREPARE_MOTION_SELECTORS
) {
  const bench = target?.hasAttribute("data-drop-bench")
  const pool = target?.hasAttribute("data-drop-pool")
  const cardSelector = `[data-card-id="${button.dataset.cardId}"]`
  const destination = pool
    ? workspace.querySelector<HTMLElement>(`${selectors.poolTile}${cardSelector}`)
    : (target ?? button)
  const old = bench
    ? target?.querySelector<HTMLElement>("[data-bench-replace]")
    : target?.matches(selectors.filledSlot)
      ? target
      : null
  const end = (old ?? destination)?.getBoundingClientRect()
  const clip =
    pool &&
    destination?.closest(selectors.poolScroll)?.getBoundingClientRect()
  const inView =
    end && (!clip || (end.top >= clip.top - 1 && end.bottom <= clip.bottom + 1))
  const swapping = old && !button.matches(selectors.poolTile)
  const outgoing =
    old && end
      ? displace(
          old,
          end,
          swapping ? button.getBoundingClientRect() : null,
          selectors
        )
      : null
  const animations: Animation[] = []
  const duration = outgoing?.duration ?? (target ? 175 : 185)
  let arriving: HTMLElement | null = null
  let exchanged: HTMLElement | null = null
  let done = false
  const finish = () => {
    if (done) return
    done = true
    for (const animation of animations) animation.cancel()
    outgoing?.finish()
    button.removeAttribute("data-arriving")
    arriving?.removeAttribute("data-arriving")
    exchanged?.removeAttribute("data-arriving")
    ghost.style.transformOrigin = ""
    window.removeEventListener("resize", finish)
    window.removeEventListener("scroll", finish, true)
    clear()
  }

  const fly = (rect?: DOMRect) => {
    const to = rect
      ? `translate3d(${rect.left}px, ${rect.top}px, 0) scale(${rect.width / origin.width})`
      : `${ghost.style.transform} translate(10%, 15%) scale(0.8)`
    const path = clicked && rect ? arc(origin, rect, false) : null
    if (path) ghost.style.transformOrigin = "center"
    const flight = ghost.animate(
      path?.keyframes ?? [
        { transform: ghost.style.transform, opacity: 1 },
        { transform: to, opacity: rect ? 1 : 0 },
      ],
      {
        duration: path?.duration ?? duration,
        easing: path ? glide : easeOut,
        fill: "forwards",
      }
    )
    animations.push(flight)
    flight.onfinish = finish
  }
  ghost.dataset.landing = ""
  button.dataset.arriving = "from"
  const settle = holder.animate(
    [
      { transform: holder.style.transform || "none", easing: easeOut },
      { transform: "scale(0.975)", offset: 0.72, easing: "ease-out" },
      { transform: "none" },
    ],
    { duration: clicked ? 240 : duration, fill: "forwards" }
  )
  animations.push(settle)
  if (bench && !old) settle.onfinish = finish
  else fly(inView ? end : undefined)
  window.addEventListener("resize", finish)
  window.addEventListener("scroll", finish, true)

  // 保留真实按钮的命中区，连拖时可以直接接管尚未落稳的卡。
  const onCommit = () => {
    if (done || !target || arriving) return
    arriving = pool
      ? destination
      : workspace.querySelector<HTMLElement>(
          `${selectors.lineup} ${cardSelector}`
        )
    button.removeAttribute("data-arriving")
    if (!arriving) return
    if (bench && !old) {
      settle.onfinish = null
      const rect = arriving.getBoundingClientRect()
      fly(
        end && rect.top < end.bottom && rect.bottom > end.top ? rect : undefined
      )
    }
    if (!pool || inView) arriving.dataset.arriving = "to"
    if (outgoing && swapping) {
      exchanged = workspace.querySelector<HTMLElement>(
        `${selectors.lineup} [data-card-id="${old?.dataset.cardId}"]`
      )
      if (exchanged) exchanged.dataset.arriving = "to"
    }
    return arriving
  }
  return { finish, onCommit, duration }
}
