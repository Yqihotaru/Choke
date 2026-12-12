import type { ButtonHTMLAttributes } from "react"
import { useTheme } from "@/components/theme-provider"
import { resolveQuality, useQualityMode } from "@/quality"
import { CardFaceB2 } from "./CardFaceB2"
import type { CardFaceData } from "./types"

interface Props {
  card: CardFaceData
  className?: string
  /** 书里的邻页提前加载，避免翻过去时才开始请求插画 */
  eager?: boolean
  skillActions?: readonly ButtonHTMLAttributes<HTMLButtonElement>[]
}

/**
 * 游戏里所有显示卡面的地方（卡册、图鉴、卡组、桌面、开包、背包、详情、市场、战斗、账号）都用这一张：
 * 当前是 B v3 · Paper & Prism 修版（本体徽章 / 断图回退 / 100px 容器查询），卡纸跟随亮 / 暗主题，MOD 摆在名字后面。
 * 画质高时 banner、头像、闪卡膜都是完整的动态效果；只有低画质才换成精简渲染（不画 banner、头像和闪卡静态化）。
 * 换游戏卡面改这里，同时把 faces/ 里对应版本的 faceMeta.inGame 挪过去（实验室靠它排第一）。
 */
export function GameCardFace(props: Props) {
  const { resolvedTheme } = useTheme()
  const lowQuality = resolveQuality(useQualityMode()) === "low"
  return <CardFaceB2 {...props} thumbnail={lowQuality} tone={resolvedTheme} mods="name" version="v2" />
}
