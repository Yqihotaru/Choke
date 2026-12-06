import type { CSSProperties } from "react"

import { useT, type MessageKey } from "@/i18n/messages"

/** 星星一排：got 颗亮、其余暗；超过 6 颗时自动折叠为「★ got / total」紧凑胶囊。--i 是第几颗，结算画面按它错开点亮的时间 */
export function Stars({ got, total }: { got: number; total: number }) {
  const t = useT()
  if (total > 6) {
    return (
      <span className="xp-stars xp-stars--compact" role="img" aria-label={t("exp.stars.aria", { got, total })}>
        <i className={got > 0 ? "is-on" : undefined} aria-hidden>
          ★
        </i>
        <b className="bk-num">
          {got}/{total}
        </b>
      </span>
    )
  }
  return (
    <span className="xp-stars" role="img" aria-label={t("exp.stars.aria", { got, total })}>
      {Array.from({ length: total }, (_, index) => (
        <i key={index} className={index < got ? "is-on" : undefined} style={{ "--i": index } as CSSProperties} aria-hidden>
          ★
        </i>
      ))}
    </span>
  )
}

const DIFFICULTY_TIER_TITLE: Record<0 | 1 | 2, MessageKey> = {
  0: "exp.stars.tier0",
  1: "exp.stars.tier1",
  2: "exp.stars.tier2",
}

/** 难度建议三档星标：0 = 没有星星，1 = 空心星星，2 = 实心星星 */
export function DifficultyTip({ tier, tip }: { tier: 0 | 1 | 2; tip: string }) {
  const t = useT()
  return (
    <span className="xp-diff-tip" data-tier={tier} title={t(DIFFICULTY_TIER_TITLE[tier])}>

      {tier > 0 && (
        <svg className="xp-diff-tip__star" viewBox="0 0 24 24" aria-hidden="true">
          <polygon
            points="12,2.6 14.9,8.5 21.4,9.4 16.7,14 17.8,20.5 12,17.4 6.2,20.5 7.3,14 2.6,9.4 9.1,8.5"
            fill={tier === 2 ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span>{tip}</span>
    </span>
  )
}
