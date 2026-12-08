import type { PlotSnapshot } from "@choke/shared/plantation"

export interface Live {
  remaining: number
  progress: number
  ready: boolean
}

/** 用本地时钟每秒推算倒计时，成熟与否以 plantedAt + boostMs 为准 */
export function liveOf(plot: PlotSnapshot, now: number): Live | null {
  if (!plot.cropId || plot.plantedAt === null) return null
  const elapsed = now - plot.plantedAt + plot.boostMs
  const remaining = Math.max(0, plot.effectiveDurationMs - elapsed)
  return {
    remaining,
    progress: Math.min(1, elapsed / plot.effectiveDurationMs),
    ready: remaining === 0,
  }
}

export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":")
}
