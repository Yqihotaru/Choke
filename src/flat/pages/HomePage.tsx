import { useFlat } from "@/flat/context"
import { DeckCard } from "@/flat/home/DeckCard"
import { ExpeditionCard, useCurrentExpedition } from "@/flat/home/ExpeditionCard"
import { NextUnlockCard } from "@/flat/home/NextUnlockCard"
import { PacksCard } from "@/flat/home/PacksCard"
import { SupplyCard } from "@/flat/home/SupplyCard"
import { TodayCard } from "@/flat/home/TodayCard"

import "./home.css"

/** 首页：主行动（远征）领衔，资源与补给在旁，下接出战卡组与今日进度。 */
export function HomePage() {
  const { user, packs } = useFlat()
  const expedition = useCurrentExpedition(user.id)

  // 这一页唯一的粉色主按钮给谁：有没结束的远征 → 继续远征；否则手上有卡包 → 开包；否则 → 去远征。
  // 远征和卡包都有了着落再定，免得粉色按钮先亮在一处、又跳到另一处
  const current = expedition.state.status === "ready" ? expedition.state.current : null
  const hasPacks = packs !== null && Object.values(packs).some((count) => count > 0)
  const primary =
    expedition.state.status === "loading" || packs === null
      ? null
      : current
        ? "expedition"
        : hasPacks
          ? "packs"
          : // 远征取不回来时那张卡上没有按钮，粉色就不给谁了
            expedition.state.status === "ready"
            ? "expedition"
            : null

  return (
    <div className="fl-page home-page">
      <h1 className="sr-only">首页</h1>
      <div className="home-grid" data-primary={primary ?? undefined}>
        <ExpeditionCard {...expedition} primary={primary === "expedition"} />
        <div className="home-col">
          <PacksCard primary={primary === "packs"} />
          <SupplyCard />
        </div>
        <DeckCard />
        <TodayCard />
        <NextUnlockCard />
      </div>
    </div>
  )
}
