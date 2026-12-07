import type { CSSProperties } from "react"

import "./stars.css"

/** 星星一排：got 颗亮、其余暗；超过 6 颗时自动折叠为「★ got / total」紧凑胶囊。--i 是第几颗，结算画面按它错开点亮的时间 */
export function Stars({ got, total }: { got: number; total: number }) {
  if (total > 6) {
    return (
      <span className="xp-stars xp-stars--compact" role="img" aria-label={`${got} / ${total} 星`}>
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
    <span className="xp-stars" role="img" aria-label={`${got} / ${total} 星`}>
      {Array.from({ length: total }, (_, index) => (
        <i key={index} className={index < got ? "is-on" : undefined} style={{ "--i": index } as CSSProperties} aria-hidden>
          ★
        </i>
      ))}
    </span>
  )
}
