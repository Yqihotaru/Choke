import type { ReactNode } from "react"

import "./home-head.css"

interface HomeHeadProps {
  /** 小标签：这张卡现在的状态，一句话 */
  eyebrow?: ReactNode
  /** 状态的颜色：good 是有东西可以领，info 是进行中 */
  tone?: "good" | "info"
  title: ReactNode
  sub?: ReactNode
  /** 右上角：链接、按钮 */
  aside?: ReactNode
  /** 主行的卡标题大一档 */
  major?: boolean
}

/** 首页每张卡的头：小标签、标题、一句副标题三层，右上角放链接和按钮 */
export function HomeHead({ eyebrow, tone, title, sub, aside, major }: HomeHeadProps) {
  return (
    <header className={`home-head ${major ? "home-head--major" : ""}`}>
      <div className="home-head__text">
        {eyebrow && (
          <span className="home-head__eyebrow" data-tone={tone}>
            {eyebrow}
          </span>
        )}
        <h2 className="home-head__title">{title}</h2>
        {sub && <p className="home-head__sub">{sub}</p>}
      </div>
      {aside && <div className="home-head__aside">{aside}</div>}
    </header>
  )
}
