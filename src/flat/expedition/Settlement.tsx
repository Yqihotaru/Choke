import type { ExpeditionPoolCard, ExpeditionSettlement } from "@choke/shared/expedition/view"
import { mapStarTier } from "@choke/shared/expedition/loot"

import { RewardChips, rewardLines } from "@/flat/ui/Rewards"
import { useT, type MessageKey } from "@/i18n/messages"

import { CardExpStrip } from "./CardExpStrip"
import { Stars } from "./Stars"

const END_KEY: Record<ExpeditionSettlement["end"], MessageKey> = {
  cleared: "settle.end.cleared",
  early: "settle.end.early",
  abandoned: "settle.end.abandoned",
  expired: "settle.end.expired",
}

export function Settlement({
  result,
  mapName,
  pool,
  onDone,
}: {
  result: ExpeditionSettlement
  mapName: string | null
  pool: readonly ExpeditionPoolCard[]
  onDone: () => void
}) {
  const t = useT()
  const rewards = rewardLines(result.rewards)
  const gainedCardExp = result.rewards.cardExp ?? 0

  return (
    <div className="fl-page xp-settlement">
      <section className="fl-card xp-settlement__card" aria-labelledby="xp-settlement-title">
        <div className="xp-settlement__eyebrow">{t("settle.eyebrow")}</div>
        <h1 id="xp-settlement-title" className="xp-settlement__title">
          {t(END_KEY[result.end])}
        </h1>
        {mapName && <p className="xp-settlement__map">{mapName}</p>}

        <div className="xp-settlement__score">
          {result.maxStars > 0 && <Stars got={mapStarTier(result.stars, result.maxStars)} total={3} />}
          <div className="xp-settlement__meta">
            <span>{t("settle.stars", { got: result.stars, max: result.maxStars })}</span>
            <span>{result.tier > 0 ? t("settle.threat", { tier: result.tier }) : t("settle.noTier")}</span>
          </div>
        </div>

        {result.objectives.length > 0 && (
          <section className="xp-settlement__section" aria-labelledby="xp-settlement-objectives">
            <h2 id="xp-settlement-objectives">{t("settle.objectives")}</h2>
            <ul className="xp-settlement__objectives">
              {result.objectives.map((objective) => (
                <li key={objective.text} data-met={objective.met || undefined}>
                  <span aria-hidden>{objective.met ? "✓" : "—"}</span>
                  <span>{objective.text}</span>
                  <b>{objective.met ? t("settle.met") : t("settle.unmet")}</b>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="xp-settlement__section" aria-labelledby="xp-settlement-rewards">
          <h2 id="xp-settlement-rewards">{t("settle.rewards")}</h2>
          {rewards.length > 0 ? (
            <RewardChips lines={rewards} className="xp-settlement__rewards" />
          ) : (
            <p className="xp-settlement__empty">{t("settle.noReward")}</p>
          )}
          {result.viaMail && <p className="xp-settlement__mail">{t("settle.viaMail")}</p>}
        </section>

        {pool.length > 0 && gainedCardExp > 0 && (
          <section className="xp-settlement__section" aria-label={t("settle.cardExp")}>
            <CardExpStrip cards={pool} gainedExp={gainedCardExp} />
          </section>
        )}

        <button type="button" className="bk-btn bk-btn--main xp-settlement__done" onClick={onDone}>
          {t("settle.back")}
        </button>
      </section>
    </div>
  )
}
