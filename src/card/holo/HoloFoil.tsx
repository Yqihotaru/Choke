import { HOLO_ATTRS, fallbackHolo, isHoloEffect } from "./effects"
import "./holo-base.css"
import "./holo-effects.css"

/**
 * 闪卡的全息层：放在卡面根节点（需带 card-face 类）的最后一个子元素。
 * 一直显示，静止时定格在默认光位；反光位置跟着 light.ts 写入的 --mx / --my 走。
 */
export function HoloFoil({ effect, seed }: { effect?: string | null; seed: string }) {
  const id = isHoloEffect(effect) ? effect : fallbackHolo(seed)
  const attrs = HOLO_ATTRS[id]
  return (
    <div
      className="holo"
      data-effect={id}
      data-rarity={attrs.rarity}
      data-subtypes={attrs.subtypes ?? "basic"}
      data-supertype={attrs.supertype ?? "pokemon"}
      data-number={attrs.number ?? "1"}
      data-trainer-gallery={attrs.gallery ? "true" : "false"}
      data-set={attrs.set}
      aria-hidden
    >
      <div className="holo__shine" />
      <div className="holo__glare" />
    </div>
  )
}
