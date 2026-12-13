import { HOLO_EFFECTS, isHoloEffect, type HoloEffect } from "@choke/shared/holo"

export { HOLO_EFFECTS, isHoloEffect, type HoloEffect } from "@choke/shared/holo"

/** 每种特效对应 holo-effects.css 里的哪一组选择器（沿用原配方的 data-* 属性） */
interface HoloAttrs {
  rarity: string
  subtypes?: string
  supertype?: string
  number?: string
  set?: string
  gallery?: boolean
}

export const HOLO_ATTRS: Record<HoloEffect, HoloAttrs> = {
  regular: { rarity: "rare holo" },
  reverse: { rarity: "rare reverse holo" },
  cosmos: { rarity: "rare holo cosmos" },
  rainbow: { rarity: "rare rainbow" },
  "rainbow-alt": { rarity: "rare rainbow alt" },
  radiant: { rarity: "radiant rare" },
  amazing: { rarity: "amazing rare" },
  secret: { rarity: "rare secret" },
  "shiny-rare": { rarity: "rare shiny" },
  "shiny-v": { rarity: "rare shiny v" },
  "shiny-vmax": { rarity: "rare shiny vmax" },
  "v-star": { rarity: "rare holo vstar" },
  "v-regular": { rarity: "rare holo v" },
  "v-union": { rarity: "rare holo v", subtypes: "v-union" },
  "v-full-art": { rarity: "rare ultra", supertype: "pokemon", subtypes: "basic" },
  "v-max": { rarity: "rare holo vmax", supertype: "pokemon" },
  "trainer-gallery-holo": { rarity: "trainer gallery rare holo" },
  "trainer-gallery-secret": { rarity: "rare secret", gallery: true },
  "trainer-gallery-vmax": { rarity: "rare holo vmax", gallery: true },
  "trainer-gallery-v": { rarity: "rare holo v", gallery: true },
  "trainer-full-art": { rarity: "rare ultra", supertype: "trainer", subtypes: "supporter" },
  pikachu: { rarity: "rare secret", set: "swsh12pt5", number: "160" },
}

/** 参考页上的显示名 */
export const HOLO_LABEL: Record<HoloEffect, { label: string; note: string }> = {
  regular: { label: "Regular Holo", note: "标准全息" },
  reverse: { label: "Reverse Holo", note: "反闪 / 边框箔" },
  cosmos: { label: "Cosmos Holo", note: "宇宙星点" },
  rainbow: { label: "Rainbow Rare", note: "彩虹秘密稀有" },
  "rainbow-alt": { label: "Rainbow Alt", note: "彩虹 alt / 大图" },
  radiant: { label: "Radiant Rare", note: "光辉 / 斜纹" },
  amazing: { label: "Amazing Rare", note: "奇迹 / 彩色箔" },
  secret: { label: "Secret Rare", note: "金箔 / 秘密稀有" },
  "shiny-rare": { label: "Shiny Rare", note: "闪光稀有" },
  "shiny-v": { label: "Shiny V", note: "闪光 V" },
  "shiny-vmax": { label: "Shiny VMAX", note: "闪光 VMAX" },
  "v-star": { label: "V-Star", note: "V-STAR / 星耀" },
  "v-regular": { label: "V Regular", note: "V 普版" },
  "v-union": { label: "V-UNION", note: "V-UNION / 合体" },
  "v-full-art": { label: "V Full Art", note: "V 全图" },
  "v-max": { label: "VMAX", note: "VMAX / 极巨化" },
  "trainer-gallery-holo": { label: "Trainer Gallery Holo", note: "训练家画廊" },
  "trainer-gallery-secret": { label: "Trainer Gallery Secret", note: "训练家画廊·金" },
  "trainer-gallery-vmax": { label: "Trainer Gallery VMAX", note: "训练家画廊·VMAX" },
  "trainer-gallery-v": { label: "Trainer Gallery V", note: "训练家画廊·V" },
  "trainer-full-art": { label: "Trainer Full Art", note: "训练家全图" },
  pikachu: { label: "Pikachu Special", note: "皮卡丘特殊版" },
}

/** 给玩家看的特效名：「Regular Holo · 标准全息」；id 不认识时退回「闪卡」 */
export function holoEffectText(id: string | null | undefined): string {
  if (!id || !isHoloEffect(id)) return "闪卡"
  const { label, note } = HOLO_LABEL[id]
  return `${label} · ${note}`
}

/** 数据里没有特效 id 的闪卡（旧数据、图鉴预览）：按卡 id 稳定地挑一种 */
export function fallbackHolo(seed: string): HoloEffect {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return HOLO_EFFECTS[hash % HOLO_EFFECTS.length]
}
