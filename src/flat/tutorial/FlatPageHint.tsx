import { useState } from "react"

import { isHintSeen, type HintId } from "@/tutorial/hints"
import { PanelHint } from "@/tutorial/PanelHint"
import { featureLockHint } from "@/tutorial/unlocks"
import type { FeatureId } from "@choke/shared/unlocks"

import { useFlat } from "../context"
import type { FlatRouteId } from "../router"

/** 每页按顺序讲哪几条；带 feature 的要等功能解锁了才讲 */
const PAGE_HINTS: Partial<
  Record<FlatRouteId, readonly { hint: HintId; feature?: FeatureId }[]>
> = {
  supply: [{ hint: "flat-supply" }],
  market: [{ hint: "flat-market" }],
  chat: [{ hint: "flat-chat" }],
  album: [{ hint: "flat-dismantle", feature: "dismantle" }],
  expedition: [{ hint: "flat-expedition", feature: "difficulty" }],
  deck: [{ hint: "flat-deck" }],
  codex: [{ hint: "flat-codex", feature: "codex" }],
  backpack: [{ hint: "flat-backpack", feature: "backpack" }],
  quests: [{ hint: "flat-quests", feature: "quests" }],
  achievements: [{ hint: "flat-achievements", feature: "quests" }],
  shop: [{ hint: "flat-shop" }],
}
/** 卡牌详情页：职业和洗技能、命座、镀闪各讲一次，一次只讲一条 */
const INSPECT_HINTS: readonly { hint: HintId; feature?: FeatureId }[] = [
  // 新手引导第 6 步只讲经验池，职业和洗技能挪到这里
  { hint: "flat-card-basics" },
  { hint: "flat-fuse", feature: "fuse" },
  { hint: "flat-foil", feature: "foil" },
]

/**
 * 扁平页面的首次使用提示：走完新手引导后，第一次打开补给箱、市场、聊天、卡册（分解）、远征（威胁档位、赛季）、
 * 卡组、图鉴、背包、任务、成就、商店，第一次看卡牌详情（职业和洗技能、命座、镀闪）时，阿圈在顶栏下方说一两句。看过的按账号记在本机（hints.ts）。
 * 外壳按页面给 key，换页时重新挑一条。
 */
export function FlatPageHint({
  route,
  inspecting,
}: {
  route: FlatRouteId
  /** 卡册路由下正在看某张卡的详情 */
  inspecting: boolean
}) {
  const { user, progress } = useFlat()
  const candidates = inspecting ? INSPECT_HINTS : (PAGE_HINTS[route] ?? [])
  // 进页面那一刻挑定一条，讲的过程中不换
  const [hint] = useState<HintId | null>(
    () =>
      candidates.find(
        (item) =>
          (!item.feature || featureLockHint(item.feature, progress) === null) &&
          !isHintSeen(user.id, item.hint)
      )?.hint ?? null
  )
  if (!hint || !progress.tutorialDone) return null
  return <PanelHint userId={user.id} hint={hint} variant="flat" />
}
