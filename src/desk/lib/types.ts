import type { CardFaceData, Rarity } from "@/card/types"

import type { DeskObjectId } from "@/desk/lib/objects"

export type { Rarity }

export type ItemKind = "pack" | "card" | "object"

export type PackPool = "normal" | "golden" | "radiant" | "sky" | "prism" | "bulk" | "starter"

export interface CardData {
  /** 服务端卡牌 id；桌面本地原型卡没有 */
  cardId?: string
  /** user_cards 实例 id */
  userCardId?: number
  uuid?: string
  /** 服务端完整卡面；仅旧存档与本地原型卡缺省 */
  face?: CardFaceData
  name: string
  mapper: string
  rarity: Rarity
  /** 立绘地址；缺省时使用占位图 */
  art?: string
  /** 个人主页 banner */
  banner?: string
  foil?: boolean
  isHero?: boolean
  /** 额外第 6 张镜像卡 */
  isBonus?: boolean
}

export interface DeskItem {
  id: string
  kind: ItemKind
  /** 左上角位置，相对桌面宽高的比例（0–1），窗口缩放后位置不变 */
  x: number
  y: number
  z: number
  /** 单个卡包所属卡池；卡包不再叠加数量 */
  pool?: PackPool
  /** 从背包拿到桌面时的一次性 token；旧存档可能没有 */
  token?: string
  card?: CardData
  /** kind === "object" 时是哪件物件 */
  object?: DeskObjectId
  /** 物件收进了桌沿的抽屉：桌面上不画它，x/y 留着收起前的位置。旧存档没有这个字段 = 在桌上 */
  stowed?: boolean
}

export interface DeskState {
  items: DeskItem[]
  version: 2
}
