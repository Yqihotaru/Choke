import type { CSSProperties } from "react"

/** 结算亮起第一颗星的时刻，和相邻两颗的间隔（毫秒）。音效随每颗星的动画启动。 */
export const RESULT_STAR_DELAY = 620
export const RESULT_STAR_GAP = 260

/** 出场延迟，配合 settle.css 里的 st-up / st-slide / st-pop / st-grow */
export const at = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties
