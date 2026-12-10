import { useEffect, useRef, useState, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type CardFaceData, type Rarity } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { defToFace, fetchCardStats, fetchCodexPage } from "@/desk/session/api"

const DEAL_COUNT = 4
/** 初次进场等主卡包从左侧飞入定位（~450ms）后再等 5s 才开始发牌 */
const ENTER_DELAY_MS = 5450
/** 切换卡包时快速收回旧牌后再发新牌 */
const SWITCH_DELAY_MS = 260
/** 主卡包左倾让位（350ms）快到位时抽出 4 张牌 */
const TILT_LEAD_MS = 220
/** 展开停留约 3.5s */
const SHOW_MS = 3500
/** 牌收回约 220ms 后主卡包平滑回正 */
const RETRACT_SETTLE_MS = 220
/** 每轮间隔约 4.5s */
const REST_MS = 4500
const FETCH_LIMIT = 24
/** 品质高于传说（即神话、棱彩）的卡片，背后带对应品质颜色的径向光晕背衬 */
const GLOW_FROM = RARITIES.indexOf("Mythic")

function safePlaySfx(name: Parameters<typeof playSfx>[0], options?: Parameters<typeof playSfx>[1]) {
  try {
    playSfx(name, options)
  } catch {
    // 浏览器未交互拦截或无音频设备时静默
  }
}

const pools = new Map<Rarity, Promise<CardFaceData[]>>()

/** 每档取一小批公共卡面缓存起来：发牌时只在缓存里抽，不再每轮请求 */
function facesOf(rarity: Rarity): Promise<CardFaceData[]> {
  let cached = pools.get(rarity)
  if (!cached) {
    cached = (async () => {
      const stats = await fetchCardStats().catch(() => null)
      const count = stats?.byRarity[rarity] ?? 0
      const offset = Math.floor(Math.random() * Math.max(1, count - FETCH_LIMIT + 1))
      const page = await fetchCodexPage({ rarity, limit: FETCH_LIMIT, offset })
      return page.rows.map((row) => defToFace(row))
    })().catch(() => {
      pools.delete(rarity)
      return []
    })
    pools.set(rarity, cached)
  }
  return cached
}

function rollRarity(weights: Record<string, number>): Rarity {
  const total = RARITIES.reduce((sum, rarity) => sum + Math.max(0, weights[rarity] ?? 0), 0)
  let point = Math.random() * total
  for (const rarity of RARITIES) {
    point -= Math.max(0, weights[rarity] ?? 0)
    if (point < 0) return rarity
  }
  return "C"
}

/** 按卡包的稀有度权重掷 4 张，再从该档的真实卡面里抽；抽不到的档直接跳过 */
async function dealFaces(weights: Record<string, number>): Promise<CardFaceData[]> {
  const rolls = Array.from({ length: DEAL_COUNT }, () => rollRarity(weights))
  const batches = await Promise.all([...new Set(rolls)].map(async (rarity) => [rarity, await facesOf(rarity)] as const))
  const byRarity = new Map(batches)
  const faces: CardFaceData[] = []
  for (const rarity of rolls) {
    const batch = byRarity.get(rarity) ?? []
    const face = batch[Math.floor(Math.random() * batch.length)]
    if (face) faces.push(face)
  }
  return faces
}

function useWindowActive() {
  const read = () => typeof document !== "undefined" && !document.hidden && document.hasFocus()
  const [active, setActive] = useState(read)
  useEffect(() => {
    const update = () => setActive(read())
    document.addEventListener("visibilitychange", update)
    window.addEventListener("focus", update)
    window.addEventListener("blur", update)
    return () => {
      document.removeEventListener("visibilitychange", update)
      window.removeEventListener("focus", update)
      window.removeEventListener("blur", update)
    }
  }, [])
  return active
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(query.matches)
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  return reduced
}

/**
 * 荷官发牌展示：
 * 1. 主卡包左倾让位（~0.35s，伴随轻柔摩擦音）
 * 2. 4 张符合当前卡包定位的随机卡从卡包背后向右扇形抽出
 * 3. 停留约 3.5s 后依次收回，主卡包回正，间隔约 4.5s 后进入下一轮
 * 窗口失焦、正在开包或打开弹窗时强制保持收回状态并暂停循环与音效。
 */
export function PackDealer({ pool, weights, paused, onTiltChange }: {
  pool: string
  weights: Record<string, number>
  paused: boolean
  onTiltChange?: (tilted: boolean) => void
}) {
  const windowActive = useWindowActive()
  const reduced = useReducedMotion()
  const active = windowActive && !paused && !reduced
  const [shown, setShown] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [round, setRound] = useState<{ key: number; faces: CardFaceData[] } | null>(null)
  const weightsRef = useRef(weights)
  const tiltCbRef = useRef(onTiltChange)
  useEffect(() => {
    weightsRef.current = weights
    tiltCbRef.current = onTiltChange
  })
  const first = useRef(true)
  const prevPool = useRef(pool)
  const seq = useRef(0)

  // 卡包切换或暂停/恢复时立刻收回旧牌：在渲染里比对上一次的值，比 effect 里 setState 少一次多余渲染
  const [synced, setSynced] = useState({ pool, active })
  if (synced.pool !== pool || synced.active !== active) {
    setSynced({ pool, active })
    setShown(false)
    setSwitching(synced.pool !== pool)
  }

  useEffect(() => {
    const isPoolSwitch = prevPool.current !== pool
    prevPool.current = pool
    tiltCbRef.current?.(false)
    if (!active) return

    let cancelled = false
    let timer = 0
    const wait = (ms: number) => new Promise<void>((resolve) => { timer = window.setTimeout(resolve, ms) })

    void (async () => {
      const initialDelay = first.current ? ENTER_DELAY_MS : isPoolSwitch ? SWITCH_DELAY_MS : 320
      first.current = false
      await wait(initialDelay)
      if (cancelled) return
      setSwitching(false)

      while (!cancelled) {
        // 预先抽好本轮 4 张牌，避免卡包左倾后卡在网络请求上
        const faces = await dealFaces(weightsRef.current).catch(() => [])
        if (cancelled) return
        if (faces.length > 0) {
          setRound({ key: ++seq.current, faces })
          // 第 1 步：卡包左倾让位
          tiltCbRef.current?.(true)
          safePlaySfx("paper", { volume: 0.42 })
          await wait(TILT_LEAD_MS)
          if (cancelled) return

          // 第 2 步：4 张卡向右侧扇形抽出
          setShown(true)
          safePlaySfx("deal", { volume: 0.55 })
          await wait(SHOW_MS)
          if (cancelled) return

          // 第 3 步：4 张卡按原路径依次收回，随后主卡包回正
          setShown(false)
          safePlaySfx("slide", { volume: 0.45 })
          await wait(RETRACT_SETTLE_MS)
          if (cancelled) return
          tiltCbRef.current?.(false)
        }
        await wait(REST_MS)
      }
    })()

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      tiltCbRef.current?.(false)
    }
  }, [pool, active])

  if (!round) return null
  return (
    <div className="fl-deal" data-shown={shown} data-switching={switching || undefined} aria-hidden>
      {round.faces.map((face, index) => {
        const glow = RARITIES.indexOf(face.rarity) >= GLOW_FROM
        return (
          <div
            key={`${round.key}-${index}`}
            className="fl-deal__card"
            data-glow={glow || undefined}
            style={{ "--i": index, "--glow": RARITY_COLOR[face.rarity] } as CSSProperties}
          >
            <GameCardFace card={face} thumbnail />
          </div>
        )
      })}
    </div>
  )
}
