import { useState } from "react"

import { CardFaceB2 } from "@/card/CardFaceB2"
import { DEMO_CARDS } from "@/card/data"
import { HOLO_EFFECTS, HOLO_LABEL } from "@/card/holo/effects"
import { useTheme } from "@/components/theme-provider"
import "./holo-lab.css"

/**
 * 全息参考：用游戏里真正的卡面逐个看 22 种闪卡特效。
 * 默认和游戏里一样：移到卡上才出现；勾上“全部常亮”可以一次看全。
 */
export function HoloLab() {
  const { resolvedTheme } = useTheme()
  const [live, setLive] = useState(false)
  const base = DEMO_CARDS[4]

  return (
    <main className="holo-lab" data-light={live || undefined}>
      <header className="holo-lab__head">
        <div>
          <div className="holo-lab__brand">
            Choke! <b>/ HOLO LAB</b>
          </div>
          <p className="holo-lab__sub">
            抽到闪卡时，从下面 {HOLO_EFFECTS.length} 种全息特效里随机一种，固定在那张卡上；用闪卡精华可以重抽。
            鼠标移到卡上看光影。配方来自{" "}
            <a href="https://github.com/simeydotme/pokemon-cards-css" target="_blank" rel="noreferrer">
              simeydotme/pokemon-cards-css
            </a>
            （MIT）。
          </p>
        </div>
        <label className="holo-lab__live">
          <input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />
          全部常亮
        </label>
      </header>

      <section className="holo-lab__grid" aria-label="全息特效">
        {HOLO_EFFECTS.map((id) => (
          <article className="holo-lab__slot" key={id} data-effect={id}>
            <div className="holo-lab__card">
              <CardFaceB2
                card={{ ...base, foil: true, foilEffect: id }}
                tone={resolvedTheme}
                mods="name"
                eager
              />
            </div>
            <div className="holo-lab__name">
              {HOLO_LABEL[id].label}
              <small>{HOLO_LABEL[id].note}</small>
            </div>
          </article>
        ))}
      </section>
    </main>
  )
}
