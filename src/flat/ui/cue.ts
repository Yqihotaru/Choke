/* 工作台页的音效编排：一律用毫秒写，内部换算成 playSfx 要的秒。
   playSfx 的 delay 单位是秒（sfx.ts：due = now + delay * 1000），直接传毫秒会在几十秒后才响 */

import { playSfx, type SfxId } from "@/audio/sfx"
import type { Rarity } from "@/card/types"

export interface CueOptions {
  volume?: number
  rate?: number
}

/** 在 ms 毫秒后排一声（排在音频时钟上，不占 JS 定时器）；同名音之间留 ≥40ms，避开 30ms 节流 */
export function cue(name: SfxId, ms = 0, options: CueOptions = {}) {
  playSfx(name, { ...options, delay: Math.max(0, ms) / 1000 })
}

/** 稀有度 → 揭示音（sfx.ts 里的 reveal-* 六个音名） */
export function revealSfx(rarity: Rarity): SfxId {
  switch (rarity) {
    case "Prismatic":
      return "reveal-prismatic"
    case "Mythic":
      return "reveal-radiant"
    case "L":
      return "reveal-l"
    case "E":
      return "reveal-e"
    case "R":
      return "reveal-r"
    default:
      return "reveal-c"
  }
}
