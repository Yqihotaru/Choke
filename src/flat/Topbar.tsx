import { useRef, useState, type CSSProperties } from "react"
import { GiCrystalShine, GiDesk, GiTwoCoins } from "react-icons/gi"
import { LuMoon, LuSettings, LuSun } from "react-icons/lu"

import { getSfxVolume, playSfx, setSfxVolume } from "@/audio/sfx"
import { useTheme } from "@/components/theme-provider"
import { MailBox } from "@/desk/panels/mail/MailBox"
import { LedgerBox } from "@/desk/panels/player/LedgerBox"
import { refreshProgress } from "@/tutorial/store"
import { expToNextPlayerLevel } from "@choke/shared/player"

import { useFlat } from "./context"
import { Link } from "./Link"
import { FLAT_ROUTES, type FlatRouteId } from "./router"
import { useDismiss } from "./ui/useDismiss"
import { LOBBY_BG_LABELS, nextLobbyBg, setLobbyBg, useLobbyBg } from "./ui/useLobbyBg"
import { Brand } from "./welcome/chrome"

const num = (value: number) => value.toLocaleString("en-US")

const PAGE_CRUMB: Record<FlatRouteId, { label: string; color: string }> = {
  home: { label: "首页", color: "var(--arc-osu)" },
  expedition: { label: "远征", color: "var(--arc-cyan)" },
  deck: { label: "卡组", color: "var(--arc-osu)" },
  packs: { label: "开包", color: "#f59e0b" },
  album: { label: "卡册", color: "#f43f5e" },
  codex: { label: "图鉴", color: "var(--arc-cyan)" },
  backpack: { label: "背包", color: "#a78bfa" },
  supply: { label: "补给", color: "var(--arc-gold)" },
  quests: { label: "任务", color: "#c084fc" },
  achievements: { label: "成就", color: "#f59e0b" },
  shop: { label: "商店", color: "#fb923c" },
  market: { label: "市场", color: "var(--arc-good)" },
  more: { label: "更多", color: "#94a3b8" },
}

export interface TopbarProps {
  activeRoute?: FlatRouteId
  routePhase?: "idle" | "exiting" | "entering"
}

/** 全站街机风浮动顶栏：品牌徽章、页面斜杠指示、等级经验条、金币、流水、邮箱、拟物桌面、头像菜单 */
export function Topbar({ activeRoute = "home", routePhase = "idle" }: TopbarProps) {
  const { user, progress, notify, refreshUser, refreshPacks } = useFlat()
  const { resolvedTheme, setTheme } = useTheme()
  const expNeed = Math.max(1, expToNextPlayerLevel(progress.level))
  const expPct = Math.min(100, Math.max(4, Math.round((progress.exp / expNeed) * 100)))
  const isLight = resolvedTheme === "light"
  const crumb = PAGE_CRUMB[activeRoute]

  return (
    <header className="arc-top">
      <div className="arc-top__left">
        <Link className="arc-brand" to={FLAT_ROUTES.home} aria-label="Choke! 首页">
          <Brand className="arc-brand-logo" />
        </Link>
        <span
          key={activeRoute}
          className="arc-page-crumb"
          data-phase={routePhase}
          style={{ "--crumb-color": crumb.color } as CSSProperties}
          aria-current="page"
        >
          <i className="arc-page-crumb__slash" aria-hidden />
          <span className="arc-page-crumb__label">{crumb.label}</span>
        </span>
      </div>

      <div className="arc-top__right">
        <Link
          to={FLAT_ROUTES.album}
          className="arc-hud-chip arc-hud-chip--cyan"
          title={`经验池：${num(user.expPool ?? 0)}（点击前往卡册分配经验）`}
        >
          <span className="arc-hud-chip__in">
            <GiCrystalShine className="arc-hud-chip__svg" aria-hidden />
            <span className="arc-hud-chip__label">经验池</span>
            <span className="arc-hud-chip__val">{num(user.expPool ?? 0)}</span>
          </span>
        </Link>

        <div className="arc-hud-chip arc-hud-chip--gold" title={`金币：${num(user.coins)}`}>
          <span className="arc-hud-chip__in">
            <GiTwoCoins className="arc-hud-chip__svg" aria-hidden />
            <span className="arc-hud-chip__label">金币</span>
            <span className="arc-hud-chip__val">{num(user.coins)}</span>
          </span>
        </div>

        <div className="arc-top__tools">
          <a className="arc-top__desk-btn" href="/home" title="切换到拟物桌面">
            <GiDesk aria-hidden />
            <span className="arc-top__desk-label">拟物桌面</span>
          </a>
          <MailBox
            userId={user.id}
            notify={notify}
            onGranted={() => {
              refreshUser()
              refreshPacks()
              void refreshProgress(user.id)
            }}
          />
          <LedgerBox userId={user.id} />
          <SettingsButton />
        </div>

        <div className="arc-hud-player" title={`${user.username} · Lv.${progress.level} (${progress.exp}/${expNeed})`}>
          <div className="arc-hud-player__in">
            <div className="arc-hud-player__info">
              <div className="arc-hud-player__top">
                <span className="arc-hud-player__name">{user.username}</span>
                <span className="arc-hud-player__lv">LV.{progress.level}</span>
              </div>
              <div className="arc-hud-player__exp-row">
                <div className="arc-hud-player__track">
                  <i style={{ width: `${expPct}%` }} />
                </div>
                <b>{num(progress.exp)}/{num(expNeed)}</b>
              </div>
            </div>
            <AvatarMenu />
          </div>
        </div>

        <button
          type="button"
          className="arc-theme-btn"
          data-sfx="toggle"
          title={isLight ? "切换到暗色主题" : "切换到亮色主题"}
          aria-label={isLight ? "切换到暗色主题" : "切换到亮色主题"}
          onClick={() => setTheme(isLight ? "dark" : "light")}
        >
          {isLight ? <LuMoon aria-hidden /> : <LuSun aria-hidden />}
        </button>
      </div>
    </header>
  )
}


function SettingsButton() {
  const { resolvedTheme, setTheme } = useTheme()
  const lobbyBg = useLobbyBg()
  const [open, setOpen] = useState(false)
  const [muted, setMuted] = useState(() => getSfxVolume() === 0)
  const unmutedVolume = useRef(getSfxVolume() || 0.8)
  const root = useRef<HTMLDivElement>(null)
  useDismiss(root, open, () => setOpen(false))

  const toggleMute = () => {
    const current = getSfxVolume()
    if (current > 0) {
      unmutedVolume.current = current
      setSfxVolume(0)
    } else {
      setSfxVolume(unmutedVolume.current)
      playSfx("tab")
    }
    setMuted(getSfxVolume() === 0)
  }

  return (
    <div className="fl-pop-anchor" ref={root}>
      <button
        type="button"
        className="arc-top__settings-btn"
        aria-expanded={open}
        aria-haspopup="menu"
        title="设置"
        data-sfx="toggle"
        onClick={() => setOpen((v) => !v)}
      >
        <LuSettings aria-hidden />
        <span className="arc-top__desk-label">设置</span>
      </button>
      {open && (
        <div className="fl-pop fl-pop--menu" role="menu">
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
          >
            配色 <small>{resolvedTheme === "light" ? "亮色" : "暗色"}</small>
          </button>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setLobbyBg(nextLobbyBg(lobbyBg))}
          >
            大厅背景 <small>{LOBBY_BG_LABELS[lobbyBg]}</small>
          </button>
          <button type="button" className="fl-menu__item" role="menuitem" data-sfx="none" onClick={toggleMute}>
            音效 <small>{muted ? "已静音" : "开着"}</small>
          </button>
          <a className="fl-menu__item" role="menuitem" href="/home?panel=account">
            账号与绑定
          </a>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.more} onClick={() => setOpen(false)}>
            更多入口
          </Link>
        </div>
      )}
    </div>
  )
}

export function AvatarMenu() {
  const { user, logout } = useFlat()
  const { resolvedTheme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [muted, setMuted] = useState(() => getSfxVolume() === 0)
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  /** 静音前的音量，恢复时用回去 */
  const unmutedVolume = useRef(getSfxVolume() || 0.8)
  const root = useRef<HTMLDivElement>(null)
  useDismiss(root, open, () => setOpen(false))

  const toggleMute = () => {
    const current = getSfxVolume()
    if (current > 0) {
      unmutedVolume.current = current
      setSfxVolume(0)
    } else {
      setSfxVolume(unmutedVolume.current)
      // 恢复声音时响一下，听得到「开了」
      playSfx("tab")
    }
    setMuted(getSfxVolume() === 0)
  }

  const avatar = user.avatarUrl && user.avatarUrl !== failedAvatar ? user.avatarUrl : null

  return (
    <div className="fl-pop-anchor" ref={root}>
      <button
        type="button"
        className="fl-avatar"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${user.username} 的菜单`}
        onClick={() => setOpen((value) => !value)}
      >
        {avatar ? (
          <img src={avatar} alt="" onError={() => setFailedAvatar(avatar)} />
        ) : (
          user.username.slice(0, 1).toUpperCase()
        )}
      </button>
      {open && (
        <div className="fl-pop fl-pop--menu" role="menu">
          <div className="fl-menu__who">
            {user.username}
            {user.publicId !== null && <small>#{user.publicId}</small>}
          </div>
          <a className="fl-menu__item" role="menuitem" href="/home?panel=account">
            账号
          </a>
          <span className="fl-menu__sep" aria-hidden />
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
          >
            配色 <small>{resolvedTheme === "light" ? "亮色" : "暗色"}</small>
          </button>
          <button type="button" className="fl-menu__item" role="menuitem" data-sfx="none" onClick={toggleMute}>
            音效 <small>{muted ? "已静音" : "开着"}</small>
          </button>
          <a className="fl-menu__item" role="menuitem" href="/home">
            拟物桌面
          </a>
          <span className="fl-menu__sep" aria-hidden />
          <button type="button" className="fl-menu__item" role="menuitem" onClick={logout}>
            退出登录
          </button>
        </div>
      )}
    </div>
  )
}
