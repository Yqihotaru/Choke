import "./fly-rewards.css"
import { rewardText } from "@/desk/ui/Rewards"
import type { MailAttachmentLine } from "@choke/shared/mail"

/**
 * 领到的奖励从撕下的告示那里飞进桌上的背包：一张小纸条写着拿到了什么。
 * 背包收起来时飞向抽屉；目标在屏幕外就原地淡出。系统开了「减少动态效果」时不飞。
 */
export function flyRewards(
  from: DOMRect,
  lines: readonly MailAttachmentLine[]
) {
  if (lines.length === 0) return
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return

  const chip = document.createElement("div")
  chip.className = "hud qb-fly"
  chip.setAttribute("aria-hidden", "true")
  chip.textContent = `+ ${rewardText(lines)}`
  document.body.append(chip)

  const width = chip.offsetWidth
  const height = chip.offsetHeight
  const x0 = from.left + from.width / 2 - width / 2
  const y0 = from.top + from.height / 2 - height / 2
  const target =
    document.querySelector(
      '.desk-item [data-object="backpack"], .desk-drawer.is-open [data-stowed="backpack"]'
    ) ??
    document
      .querySelector('.desk-drawer:has([data-stowed="backpack"])')
      ?.querySelector(".desk-drawer__front")
  const box = target?.getBoundingClientRect()
  const visible =
    box &&
    box.width > 0 &&
    box.height > 0 &&
    box.right > 0 &&
    box.bottom > 0 &&
    box.left < window.innerWidth &&
    box.top < window.innerHeight
  const x1 = visible ? box.left + box.width / 2 - width / 2 : x0
  const y1 = visible ? box.top + box.height / 2 - height / 2 : y0 - 90

  chip.style.left = `${x0}px`
  chip.style.top = `${y0}px`
  const flight = chip.animate(
    [
      { translate: "0 0", scale: "0.6", opacity: 0 },
      { translate: "0 -36px", scale: "1", opacity: 1, offset: 0.25 },
      { translate: "0 -36px", scale: "1", opacity: 1, offset: 0.5 },
      {
        translate: `${x1 - x0}px ${y1 - y0}px`,
        scale: visible ? "0.35" : "0.9",
        opacity: visible ? 0.9 : 0,
      },
    ],
    { duration: 1300, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" }
  )
  flight.onfinish = () => chip.remove()
  flight.oncancel = () => chip.remove()
}
