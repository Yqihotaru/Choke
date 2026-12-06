import type { PackPool } from "@/desk/lib/types"

/**
 * 卡包名的英文版。中文名以 content/packs.json 为准，这里只管英文。
 * 类型是完整的 Record：新增卡包时漏写英文，编译会报错。
 */
/** 卡包封面上的大字（短名）英文版，对应 POOL_META.short */
export const POOL_SHORT_EN: Record<PackPool, string> = {
  normal: "Normal",
  bulk: "Supply",
  golden: "Golden",
  radiant: "Radiant",
  sky: "Sky",
  prism: "Prism",
  starter: "Starter",
}

export const POOL_NAME_EN: Record<PackPool | "mystery", string> = {
  normal: "Normal Pack",
  golden: "Golden Pack",
  radiant: "Radiant Pack",
  sky: "Sky Pack",
  prism: "Prism Pack",
  bulk: "Supply Pack",
  starter: "Starter Pack",
  mystery: "Mystery Pack",
}
