import type { ReactNode } from "react"

import { GuestLoginButton } from "@/desk/login/GuestLoginButton"

import { HudIcon, type HudIconName } from "./HudIcon"

/** 没登录时面板中间的玻璃卡：一句说明 + osu! 登录 / 游客登录；children 是额外的登录方式 */
export function HudLogin({
  icon,
  title,
  text,
  children,
}: {
  icon: HudIconName
  title: string
  text: string
  children?: ReactNode
}) {
  return (
    <div className="hud-login hud-plate">
      <HudIcon name={icon} />
      <b>{title}</b>
      <p>{text}</p>
      <div className="hud-login__actions">
        <a className="hud-btn hud-btn--primary" href="/auth/osu">
          用 osu! 登录
        </a>
        {children}
        <GuestLoginButton className="hud-btn hud-btn--ghost" />
      </div>
    </div>
  )
}
