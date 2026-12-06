/**
 * 生成 src/flat/ui/bgTriangles.ts 里的 LAYOUT 表：逐个往屏幕上放三角形，每个都挑「和已放的重叠最少」的横向位置和飘升相位。
 * 重叠是按 1366x768 下三种倍率（1 / 1.7 / 2.6，对应个数 <16 / 16–27 / ≥28）、210 秒内每 3.5 秒一帧累加的外框重叠面积算的。
 * 用法：pnpm --filter @choke/api exec tsx scripts/gen-bg-triangles.ts
 */
const W = 1366
const H = 768
const N = 50
const AMP = 3 // 速度随横向位置变化的幅度：dur = 22 ± AMP 秒
const PHASES = 24
const XS = 19 // 每个三角形的横向位置只在序列给的基准点左右 ±WINDOW 内微调，保证任何个数下都铺得匀
const WINDOW = 9 // 单位：屏幕宽度的百分比
const GOLDEN = 0.6180339887498949
const SCALES = [1, 1.7, 2.6]
const TIMES = Array.from({ length: 60 }, (_, i) => i * 3.5)
const R3 = 0.8191725133961645

type P = { x: number; size: number; dur: number; delay: number }
const frac = (n: number) => n - Math.floor(n)
const sizeOf = (k: number) => Math.round(42 + frac(0.5 + k * R3) * 126)
const durOf = (x: number) => Math.round(22 + AMP * Math.sin(((x - 6) / 88) * Math.PI * 2))

function rect(p: P, scale: number, t: number) {
  const px = p.size * scale
  const ph = ((((t - p.delay) / p.dur) % 1) + 1) % 1
  const top = H * 1.08 + ph * (-H * 1.08 - px)
  const left = (p.x / 100) * W - px / 2
  return [Math.max(0, left), Math.max(0, top), Math.min(W, left + px), Math.min(H, top + px)] as const
}

function pairCost(a: P, b: P, scales: number[]) {
  let c = 0
  for (const s of scales)
    for (const t of TIMES) {
      const ra = rect(a, s, t)
      const rb = rect(b, s, t)
      const w = Math.min(ra[2], rb[2]) - Math.max(ra[0], rb[0])
      const h = Math.min(ra[3], rb[3]) - Math.max(ra[1], rb[1])
      if (w > 0 && h > 0) c += w * h
    }
  return c
}

const placed: P[] = []
for (let k = 1; k <= N; k++) {
  const scales = k <= 15 ? SCALES : k <= 27 ? SCALES.slice(1) : SCALES.slice(2)
  const size = sizeOf(k)
  let best: P | null = null
  let bestCost = Infinity
  for (let i = 0; i < XS; i++) {
    const base = 6 + frac(0.5 + k * GOLDEN) * 88
    const x = Math.min(94, Math.max(6, base + ((i + 0.5) / XS - 0.5) * 2 * WINDOW))
    const dur = durOf(x)
    for (let j = 0; j < PHASES; j++) {
      const cand: P = { x: Math.round(x * 10) / 10, size, dur, delay: -Math.round(((j + 0.5) / PHASES) * dur * 10) / 10 }
      let cost = 0
      for (const o of placed) cost += pairCost(cand, o, scales)
      if (cost < bestCost) {
        bestCost = cost
        best = cand
      }
    }
  }
  placed.push(best!)
}

console.log(placed.map((p) => `  [${p.x}, ${p.size}, ${p.dur}, ${p.delay}],`).join("\n"))
