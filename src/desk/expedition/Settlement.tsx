import { useEffect } from "react"

import { playSfx } from "@/audio/sfx"
import { HudIcon } from "@/desk/hud/HudIcon"
import { RewardChips, rewardLines } from "@/desk/ui/Rewards"
import { mapStarTier } from "@choke/shared/expedition/loot"
import type {
  ExpeditionPoolCard,
  ExpeditionSettlement,
} from "@choke/shared/expedition/view"

import { CardExpStrip } from "./CardExpStrip"
import { Stars } from "./Stars"

const END_TEXT: Record<ExpeditionSettlement["end"], string> = {
  cleared: "通关结算",
  early: "中途结算",
  abandoned: "已放弃",
  expired: "到期结算",
}

/** 没拿到奖励时说清楚为什么，不只写「没有奖励」 */
const EMPTY_TEXT: Record<ExpeditionSettlement["end"], string> = {
  cleared: "这张地图没有通关奖励。",
  early: "出发后还没攒下战利品。",
  abandoned: "放弃不发奖励，出征的卡已经解锁。",
  expired: "到期时还没攒下战利品。",
}

/**
 * 远征结算：地图收起后，远征面板中间浮起一块玻璃结算单。
 * 左边成绩（星数、威胁档位、通关目标），右边奖励和卡牌经验；内容和扁平页面的 Settlement 一致。
 * 点「收下」回到地图台。
 */
export function Settlement({
  result,
  mapName,
  pool,
  onDone,
}: {
  result: ExpeditionSettlement
  mapName: string
  pool: readonly ExpeditionPoolCard[]
  onDone: () => void
}) {
  const rewards = rewardLines(result.rewards)
  const cardExp = result.rewards.cardExp ?? 0
  useEffect(() => {
    playSfx(result.end === "cleared" ? "success" : "tick")
  }, [result.end])

  return (
    <div className="xd-settle" data-hud-backdrop>
      <section
        className="xd-settle__card hud-plate"
        data-end={result.end}
        aria-label="远征结算"
      >
        <div className="xd-settle__score">
          <span className="hud-chip hud-chip--pink">远征结束</span>
          <h2 className="xd-settle__title">{END_TEXT[result.end]}</h2>
          <p className="xd-settle__map">{mapName}</p>
          {result.maxStars > 0 && (
            <div className="xd-settle__stars">
              <Stars
                got={mapStarTier(result.stars, result.maxStars)}
                total={3}
              />
              <p className="xd-settle__meta hud-num">
                {result.stars} / {result.maxStars} 星 · 威胁{" "}
                {result.tier > 0 ? `${result.tier} 档` : "未达档位"}
              </p>
            </div>
          )}
          {result.objectives.length > 0 && (
            <section className="xd-settle__block" aria-label="通关目标">
              <h3>通关目标</h3>
              <ul className="xd-settle__objectives">
                {result.objectives.map((objective) => (
                  <li
                    key={objective.text}
                    data-met={objective.met || undefined}
                  >
                    <HudIcon name={objective.met ? "check" : "minus"} />
                    <span>{objective.text}</span>
                    <b>{objective.met ? "达成" : "未达成"}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="xd-settle__loot">
          <section className="xd-settle__block" aria-label="获得奖励">
            <h3>获得奖励</h3>
            {rewards.length > 0 ? (
              <RewardChips lines={rewards} />
            ) : (
              <p className="xd-settle__empty">{EMPTY_TEXT[result.end]}</p>
            )}
            {result.viaMail && (
              <p className="xd-settle__mail">
                <HudIcon name="mail" />
                奖励已经寄到邮箱，在账号面板的邮箱里领取。
              </p>
            )}
          </section>
          {pool.length > 0 && cardExp > 0 && (
            <section className="xd-settle__block" aria-label="出征卡牌经验成长">
              <CardExpStrip cards={pool} gainedExp={cardExp} />
            </section>
          )}
          <button
            type="button"
            className="hud-btn hud-btn--primary hud-btn--lg hud-btn--block xd-settle__done"
            data-sfx="none"
            onClick={onDone}
          >
            {rewards.length > 0 || cardExp > 0
              ? "收下，回到地图台"
              : "回到地图台"}
          </button>
        </div>
      </section>
    </div>
  )
}
