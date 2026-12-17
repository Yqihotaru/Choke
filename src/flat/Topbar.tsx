import { useRef, useState, type CSSProperties } from "react"
import { GiCrystalShine, GiDesk, GiTwoCoins } from "react-icons/gi"
import { LuMoon, LuSettings, LuSun } from "react-icons/lu"

import { getSfxVolume, playSfx, setSfxVolume } from "@/audio/sfx"
import { useTheme } from "@/components/theme-provider"
import { LOCALE_LABELS, setLocale, useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { MailBox } from "@/desk/panels/mail/MailBox"
import { LedgerBox } from "@/desk/panels/player/LedgerBox"
import {
  MAX_TRIANGLES,
  setPercent,
  TRIANGLE_AMBIENT,
  TRIANGLE_OPACITY,
  TRIANGLE_SIZE,
  usePercent,
  type PercentSetting,
  nextOf,
  QUALITY_ORDER,
  resolveQuality,
  setQualityMode,
  setTriangleSetting,
  setFastDock,
  useFastDock,
  useQualityMode,
  useTriangleCount,
  useTriangleSetting,
} from "@/quality"
import { refreshProgress } from "@/tutorial/store"
import { expToNextPlayerLevel } from "@choke/shared/player"

import { useFlat } from "./context"
import { Link } from "./Link"
import { FLAT_ROUTES, type FlatRouteId } from "./router"
import { useDismiss } from "./ui/useDismiss"
import { WB_THEMES } from "./ui/workbenchThemes"
import { LOBBY_BG_LABELS, nextLobbyBg, setLobbyBg, useLobbyBg } from "./ui/useLobbyBg"
import { Brand } from "./welcome/chrome"

const num = (value: number) => value.toLocaleString("en-US")

// 工作台各页的颜色统一读 WB_THEMES（和页面、氛围光晕同一张表）；其余页不在这张表里，照旧写字面量
const PAGE_CRUMB: Record<FlatRouteId, { labelKey: MessageKey; color: string }> = {
  home: { labelKey: "nav.home", color: "var(--arc-osu)" },
  expedition: { labelKey: "nav.expedition", color: "var(--arc-cyan)" },
  deck: { labelKey: "nav.deck", color: "var(--arc-osu)" },
  packs: { labelKey: "nav.packs", color: "#f59e0b" },
  album: { labelKey: "nav.album", color: "#f43f5e" },
  codex: { labelKey: "nav.codex", color: "var(--arc-cyan)" },
  backpack: { labelKey: "nav.backpack", color: "var(--arc-purple)" },
  supply: { labelKey: "nav.supply", color: WB_THEMES.supply.accent },
  quests: { labelKey: "nav.quests", color: WB_THEMES.quests.accent },
  achievements: { labelKey: "nav.achievements", color: WB_THEMES.achievements.accent },
  shop: { labelKey: "nav.shop", color: WB_THEMES.shop.accent },
  market: { labelKey: "nav.market", color: WB_THEMES.market.accent },
  more: { labelKey: "nav.more", color: WB_THEMES.more.accent },
  chat: { labelKey: "nav.chat", color: "var(--arc-cyan)" },
  account: { labelKey: "nav.account", color: "var(--arc-osu)" },
}

export interface TopbarProps {
  activeRoute?: FlatRouteId
  routePhase?: "idle" | "exiting" | "entering"
}

/** 全站街机风浮动顶栏：品牌徽章、页面斜杠指示、等级经验条、金币、流水、邮箱、拟物桌面、头像菜单 */
export function Topbar({ activeRoute = "home", routePhase = "idle" }: TopbarProps) {
  const { user, progress, notify, refreshUser, refreshPacks } = useFlat()
  const { resolvedTheme, setTheme } = useTheme()
  const t = useT()
  const expNeed = Math.max(1, expToNextPlayerLevel(progress.level))
  const expPct = Math.min(100, Math.max(4, Math.round((progress.exp / expNeed) * 100)))
  const isLight = resolvedTheme === "light"
  const crumb = PAGE_CRUMB[activeRoute]

  return (
    <header className="arc-top">
      <div className="arc-top__left">
        <Link className="arc-brand" to={FLAT_ROUTES.home} aria-label={t("topbar.homeAria")}>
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
          <span className="arc-page-crumb__label">{t(crumb.labelKey)}</span>
        </span>
      </div>

      <div className="arc-top__right">
        {/* 经验池空了就没得分配：直接带去补给箱领取 */}
        <Link
          to={(user.expPool ?? 0) > 0 ? FLAT_ROUTES.album : FLAT_ROUTES.supply}
          className="arc-hud-chip arc-hud-chip--cyan"
          title={
            (user.expPool ?? 0) > 0
              ? t("topbar.expPoolTitle", { count: num(user.expPool ?? 0) })
              : t("topbar.expPoolEmptyTitle")
          }
        >
          <span className="arc-hud-chip__in">
            <GiCrystalShine className="arc-hud-chip__svg" aria-hidden />
            <span className="arc-hud-chip__label">{t("topbar.expPool")}</span>
            <span className="arc-hud-chip__val">{num(user.expPool ?? 0)}</span>
          </span>
        </Link>

        <div className="arc-hud-chip arc-hud-chip--gold" title={t("topbar.goldTitle", { count: num(user.coins) })}>
          <span className="arc-hud-chip__in">
            <GiTwoCoins className="arc-hud-chip__svg" aria-hidden />
            <span className="arc-hud-chip__label">{t("topbar.gold")}</span>
            <span className="arc-hud-chip__val">{num(user.coins)}</span>
          </span>
        </div>

        <div className="arc-top__tools">
          <a className="arc-top__desk-btn" href="/home" title={t("topbar.toDesk")}>
            <GiDesk aria-hidden />
            <span className="arc-top__desk-label">{t("nav.desk")}</span>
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
          title={isLight ? t("menu.themeSwitchToDark") : t("menu.themeSwitchToLight")}
          aria-label={isLight ? t("menu.themeSwitchToDark") : t("menu.themeSwitchToLight")}
          onClick={() => setTheme(isLight ? "dark" : "light")}
        >
          {isLight ? <LuMoon aria-hidden /> : <LuSun aria-hidden />}
        </button>
      </div>
    </header>
  )
}


/** 设置菜单里的百分比滑条：左边名字，右边当前值，下面是拉条；双击名字恢复默认 */
function PercentSlider({ label, setting, title }: { label: string; setting: PercentSetting; title?: string }) {
  const value = usePercent(setting)
  return (
    <div className="fl-menu__slider fl-menu__slider--labeled" title={title}>
      <label>
        <span onDoubleClick={() => setPercent(setting, setting.fallback)}>{label}</span>
        <small>{value}%</small>
        <input
          type="range"
          min={setting.min}
          max={setting.max}
          step={setting.step}
          value={value}
          aria-label={label}
          onChange={(event) => setPercent(setting, Number(event.target.value))}
        />
      </label>
    </div>
  )
}

/** 画质档位的菜单文字（自动档另外拼） */
const QUALITY_KEYS: Record<"high" | "low", MessageKey> = { high: "menu.qualityHigh", low: "menu.qualityLow" }

function SettingsButton() {
  const { resolvedTheme, setTheme } = useTheme()
  const locale = useLocale()
  const t = useT()
  const lobbyBg = useLobbyBg()
  const qualityMode = useQualityMode()
  const triangleSetting = useTriangleSetting()
  const triangleCount = useTriangleCount()
  const fastDock = useFastDock()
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
        title={t("menu.settings")}
        data-sfx="toggle"
        onClick={() => setOpen((v) => !v)}
      >
        <LuSettings aria-hidden />
        <span className="arc-top__desk-label">{t("menu.settings")}</span>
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
            {t("menu.theme")} <small>{resolvedTheme === "light" ? t("menu.themeLight") : t("menu.themeDark")}</small>
          </button>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
          >
            {t("menu.language")} <small>{LOCALE_LABELS[locale]}</small>
          </button>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setLobbyBg(nextLobbyBg(lobbyBg))}
          >
            {t("menu.lobbyBg")} <small>{LOBBY_BG_LABELS[lobbyBg]}</small>
          </button>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            title={t("menu.qualityTitle")}
            onClick={() => setQualityMode(nextOf(QUALITY_ORDER, qualityMode))}
          >
            {t("menu.quality")}{" "}
            <small>
              {qualityMode === "auto"
                ? resolveQuality(qualityMode) === "low"
                  ? t("menu.qualityAutoLow")
                  : t("menu.qualityAutoHigh")
                : t(QUALITY_KEYS[qualityMode])}
            </small>
          </button>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            title={t("menu.trianglesAutoTitle")}
            onClick={() => setTriangleSetting("auto")}
          >
            {t("menu.triangles")}{" "}
            <small>
              {triangleSetting === "auto"
                ? t("menu.trianglesAuto", { count: triangleCount })
                : t("menu.trianglesCount", { count: triangleCount })}
            </small>
          </button>
          <div className="fl-menu__slider">
            <input
              type="range"
              min={0}
              max={MAX_TRIANGLES}
              step={1}
              value={triangleCount}
              aria-label={t("menu.trianglesCountLabel")}
              onChange={(event) => setTriangleSetting(Number(event.target.value))}
            />
          </div>
          <PercentSlider label={t("menu.triSize")} setting={TRIANGLE_SIZE} />
          <PercentSlider label={t("menu.triOpacity")} setting={TRIANGLE_OPACITY} />
          <PercentSlider label={t("menu.triAmbient")} setting={TRIANGLE_AMBIENT} title={t("menu.triAmbientTitle")} />
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            title={t("menu.fastDockTitle")}
            onClick={() => setFastDock(!fastDock)}
          >
            {t("menu.fastDock")} <small>{fastDock ? t("menu.on") : t("menu.off")}</small>
          </button>
          <button type="button" className="fl-menu__item" role="menuitem" data-sfx="none" onClick={toggleMute}>
            {t("menu.sound")} <small>{muted ? t("menu.muted") : t("menu.soundOn")}</small>
          </button>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.account} onClick={() => setOpen(false)}>
            {t("menu.account")}
          </Link>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.more} onClick={() => setOpen(false)}>
            {t("menu.more")}
          </Link>
        </div>
      )}
    </div>
  )
}

export function AvatarMenu() {
  const { user, progress, logout } = useFlat()
  const { resolvedTheme, setTheme } = useTheme()
  const t = useT()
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
        aria-label={t("menu.avatarLabel", { name: user.username })}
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
            <small>
              Lv.{progress.level} · {progress.exp.toLocaleString("en-US")} /{" "}
              {Math.max(1, expToNextPlayerLevel(progress.level)).toLocaleString("en-US")}
            </small>
          </div>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.account} onClick={() => setOpen(false)}>
            {t("menu.accountShort")}
          </Link>
          <span className="fl-menu__sep" aria-hidden />
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="toggle"
            onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
          >
            {t("menu.theme")} <small>{resolvedTheme === "light" ? t("menu.themeLight") : t("menu.themeDark")}</small>
          </button>
          <button type="button" className="fl-menu__item" role="menuitem" data-sfx="none" onClick={toggleMute}>
            {t("menu.sound")} <small>{muted ? t("menu.muted") : t("menu.soundOn")}</small>
          </button>
          <a className="fl-menu__item fl-desk-link" role="menuitem" href="/home">
            {t("menu.desk")}
          </a>
          <span className="fl-menu__sep" aria-hidden />
          <button type="button" className="fl-menu__item" role="menuitem" onClick={logout}>
            {t("menu.logout")}
          </button>
        </div>
      )}
    </div>
  )
}
