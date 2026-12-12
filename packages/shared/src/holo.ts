/**
 * 闪卡的全息特效。抽到闪卡时在这 22 种里随机一种，固定在这张卡的实例上；
 * 用精华可以重抽。样式在前端（src/card/holo），后端只认 id。
 */
export const HOLO_EFFECTS = [
  "regular",
  "reverse",
  "cosmos",
  "rainbow",
  "rainbow-alt",
  "radiant",
  "amazing",
  "secret",
  "shiny-rare",
  "shiny-v",
  "shiny-vmax",
  "v-star",
  "v-regular",
  "v-union",
  "v-full-art",
  "v-max",
  "trainer-gallery-holo",
  "trainer-gallery-secret",
  "trainer-gallery-vmax",
  "trainer-gallery-v",
  "trainer-full-art",
  "pikachu",
] as const

export type HoloEffect = (typeof HOLO_EFFECTS)[number]

export function isHoloEffect(value: unknown): value is HoloEffect {
  return typeof value === "string" && (HOLO_EFFECTS as readonly string[]).includes(value)
}

/** 随机一种；重抽时传 exclude，保证换成另一种 */
export function rollHoloEffect(random: () => number, exclude?: string | null): HoloEffect {
  const pool = exclude ? HOLO_EFFECTS.filter((id) => id !== exclude) : HOLO_EFFECTS
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
}
