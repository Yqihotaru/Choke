import { useState, type CSSProperties } from "react"
import { LuX } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { useT } from "@/i18n/messages"
import { expToNextPlayerLevel } from "@choke/shared/player"
import { FEATURE_IDS, featureName, lockReason, unlockLevelOf } from "@choke/shared/unlocks"

/**
 * 首页的「下一个解锁」：离现在最近的那一级会开什么功能、还差多少经验。
 * 全部按 content/unlocks.json 现算；没有更高的解锁等级时不显示。
 */
export function NextUnlockCard() {
  const t = useT()
  const { progress } = useFlat()
  const upcoming = FEATURE_IDS.filter((id) => unlockLevelOf(id) > progress.level)
  if (upcoming.length === 0) return null

  const level = Math.min(...upcoming.map(unlockLevelOf))
  const names = upcoming.filter((id) => unlockLevelOf(id) === level).map(featureName)
  // 可能隔着好几级：把中间每一级要的经验都加起来
  let need = 0
  for (let at = progress.level; at < level; at += 1) need += expToNextPlayerLevel(at)
  const left = Math.max(0, need - progress.exp)

  return (
    <section className="fl-card home-unlock">
      <div className="home-unlock__text">
        <span className="home-head__eyebrow">{t("home.unlock.level", { level })}</span>
        <b className="home-unlock__name">{names.join("、")}</b>
      </div>
      <div className="home-unlock__prog">
        <span className="bk-note">{t("home.unlock.need", { count: left.toLocaleString("en-US") })}</span>
        <div
          className="bk-bar"
          style={
            {
              "--p": need > 0 ? Math.min(100, (progress.exp / need) * 100) : 0,
              "--c": "var(--fl-info)",
            } as CSSProperties
          }
        >
          <i />
        </div>
      </div>
    </section>
  )
}

const bindDismissKey = (userId: string) => `choke:flat:bind-notice-hidden:${userId}`

/**
 * 没绑定 osu! 时的一句提醒（市场、神秘卡包都要绑定）。放在首页最底下，可以关掉；
 * 关掉只对这台设备的这个账号生效，具体功能里仍会写为什么不能用。
 */
export function BindNotice() {
  const t = useT()
  const { user, progress } = useFlat()
  const [hidden, setHidden] = useState(() => localStorage.getItem(bindDismissKey(user.id)) === "1")
  const needsAccount =
    lockReason("market", {
      level: progress.level,
      tutorialDone: progress.tutorialDone,
      linkedAccount: progress.linkedAccount,
    })?.kind === "account"
  if (!needsAccount || hidden) return null

  return (
    <aside className="home-bind" aria-label={t("home.bind.label")}>
      <p className="bk-note">
        {t("home.bind.text")}{" "}
        <a className="fl-link" href="/home?panel=account">
          {t("home.bind.link")}
        </a>
      </p>
      <button
        type="button"
        className="home-bind__close"
        aria-label={t("home.bind.dismiss")}
        title={t("home.bind.dismiss")}
        onClick={() => {
          localStorage.setItem(bindDismissKey(user.id), "1")
          setHidden(true)
        }}
      >
        <LuX aria-hidden />
      </button>
    </aside>
  )
}
