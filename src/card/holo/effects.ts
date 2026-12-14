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

/** 展示名（中文 note / 英文 label）：只改显示，内部 id 和 CSS 选择器保持不变，数据库里已有的 foilEffect 照常生效 */
export const HOLO_LABEL: Record<HoloEffect, { label: string; note: string }> = {
  regular: { label: "Classic Holo", note: "标准全息" },
  reverse: { label: "Reverse Foil", note: "逆向箔纹" },
  cosmos: { label: "Cosmos Foil", note: "宇宙星尘" },
  rainbow: { label: "Prism Secret", note: "虹彩秘纹" },
  "rainbow-alt": { label: "Chroma Alt", note: "霓虹异彩" },
  radiant: { label: "Radiant Slash", note: "光辉斜纹" },
  amazing: { label: "Mosaic Prism", note: "斑斓碎箔" },
  secret: { label: "Gilded Foil", note: "鎏金秘纹" },
  "shiny-rare": { label: "Crystal Glitter", note: "晶耀碎闪" },
  "shiny-v": { label: "Silver Streak", note: "银辉棱线" },
  "shiny-vmax": { label: "Solar Flare", note: "极昼炫光" },
  "v-star": { label: "Starburst Holo", note: "星芒涌动" },
  "v-regular": { label: "Diagonal Sheen", note: "斜影流光" },
  "v-union": { label: "Matrix Prism", note: "矩阵拼接" },
  "v-full-art": { label: "Full Gloss", note: "全幅绸光" },
  "v-max": { label: "Pulse Aurora", note: "脉冲极光" },
  "trainer-gallery-holo": { label: "Gallery Holo", note: "典藏画廊" },
  "trainer-gallery-secret": { label: "Gallery Gold", note: "典藏画廊·鎏金" },
  "trainer-gallery-vmax": { label: "Gallery Aurora", note: "典藏画廊·极光" },
  "trainer-gallery-v": { label: "Gallery Sheen", note: "典藏画廊·流光" },
  "trainer-full-art": { label: "Gallery Full", note: "全幅典藏" },
  pikachu: { label: "Voltage Foil", note: "电鸣金纹" },
}

/** 给玩家看的特效名：「Classic Holo · 标准全息」；id 不认识时退回「闪卡」 */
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
