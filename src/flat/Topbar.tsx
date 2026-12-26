import { useRef, useState, type CSSProperties } from "react"
import { GiCrystalShine, GiDesk, GiTwoCoins } from "react-icons/gi"
import { LuMoon, LuSettings, LuSun } from "react-icons/lu"

import { getSfxVolume, playSfx, setSfxVolume } from "@/audio/sfx"
import { HoverTip } from "@/components/HoverTip"
import { useTheme } from "@/components/theme-provider"
import { LOCALE_LABELS, setLocale, useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { formatPublicId } from "@/lib/publicId"
import { NoticeHost } from "@/notice/NoticeDialog"
import { NoticeButton } from "@/notice/NoticeButton"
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
import { useTelemetryOptOut } from "@/telemetry"
import { expToNextPlayerLevel } from "@choke/shared/player"

import { useFlat } from "./context"
import { Link } from "./Link"
import { PrivacyDialog } from "./ui/PrivacyDialog"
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
  daily: { labelKey: "nav.daily", color: WB_THEMES.daily.accent },
  achievements: { labelKey: "nav.achievements", color: WB_THEMES.achievements.accent },
  shop: { labelKey: "nav.shop", color: WB_THEMES.shop.accent },
  market: { labelKey: "nav.market", color: WB_THEMES.market.accent },
  modChips: { labelKey: "backpack.chips", color: "var(--arc-cyan)" },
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
        >
          <HoverTip
            tip={
              (user.expPool ?? 0) > 0
                ? t("topbar.expPoolTitle", { count: num(user.expPool ?? 0) })
                : t("topbar.expPoolEmptyTitle")
            }
            side="bottom"
          >
            <span className="arc-hud-chip__in">
              <GiCrystalShine className="arc-hud-chip__svg" aria-hidden />
              <span className="arc-hud-chip__label">{t("topbar.expPool")}</span>
              <span className="arc-hud-chip__val">{num(user.expPool ?? 0)}</span>
            </span>
          </HoverTip>
        </Link>

        <div className="arc-hud-chip arc-hud-chip--gold">
          <HoverTip tip={t("topbar.goldTitle", { count: num(user.coins) })} side="bottom">
            <span className="arc-hud-chip__in">
              <GiTwoCoins className="arc-hud-chip__svg" aria-hidden />
              <span className="arc-hud-chip__label">{t("topbar.gold")}</span>
              <span className="arc-hud-chip__val">{num(user.coins)}</span>
            </span>
          </HoverTip>
        </div>

        <div className="arc-top__tools">
          <HoverTip tip={t("topbar.toDesk")} side="bottom">
            <a className="arc-top__desk-btn" href="/home" data-tutorial-id="flat-to-desk">
              <GiDesk aria-hidden />
              <span className="arc-top__desk-label">{t("nav.desk")}</span>
            </a>
          </HoverTip>
          <MailBox
            userId={user.id}
            notify={notify}
            onGranted={() => {
              refreshUser()
              refreshPacks()
              void refreshProgress(user.id)
            }}
          />
          <NoticeButton ownerId={user.id} />
          <LedgerBox userId={user.id} />
          <SettingsButton />
        </div>

        <div className="arc-hud-player">
          <div className="arc-hud-player__in">
            <div className="arc-hud-player__info">
              <HoverTip
                tip={`${user.username} · Lv.${progress.level} (${progress.exp}/${expNeed})`}
                side="bottom"
                block
              >
                <div className="arc-hud-player__top">
                  <span className="arc-hud-player__name">{user.username}</span>
                  <span className="arc-hud-player__lv">LV.{progress.level}</span>
                </div>
              </HoverTip>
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

        <HoverTip tip={isLight ? t("menu.themeSwitchToDark") : t("menu.themeSwitchToLight")} side="bottom" align="end">
          <button
            type="button"
            className="arc-theme-btn"
            data-sfx="toggle"
            aria-label={isLight ? t("menu.themeSwitchToDark") : t("menu.themeSwitchToLight")}
            onClick={() => setTheme(isLight ? "dark" : "light")}
          >
            {isLight ? <LuMoon aria-hidden /> : <LuSun aria-hidden />}
          </button>
        </HoverTip>
      </div>
      {/* 公告弹窗：顶栏的「公告」键和首页的自动速览都归它管；新手引导没走完不弹 */}
      <NoticeHost ownerId={user.id} autoPopup={activeRoute === "home" && progress.tutorialDone} />
    </header>
  )
}


/** 设置菜单里的百分比滑条：左边名字，右边当前值，下面是拉条；双击名字恢复默认 */
function PercentSlider({ label, setting, tip }: { label: string; setting: PercentSetting; tip?: string }) {
  const value = usePercent(setting)
  const body = (
    <div className="fl-menu__slider fl-menu__slider--labeled">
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
  return tip ? (
    <HoverTip tip={tip} side="bottom" block>
      {body}
    </HoverTip>
  ) : (
    body
  )
}

/** 菜单项右边的 ›：点了会跳页或弹窗的项都带 */
function Chev() {
  return (
    <span className="fl-menu__chev" aria-hidden>
      ›
    </span>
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
  const [privacyOpen, setPrivacyOpen] = useState(false)
  /** 背景装饰的几条滑块默认收起，免得菜单一展开就是一长串 */
  const [tuneOpen, setTuneOpen] = useState(false)
  const [telemetryOptOut, setTelemetryOptOut] = useTelemetryOptOut()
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
      <HoverTip tip={t("menu.settings")} side="bottom">
        <button
          type="button"
          className="arc-top__settings-btn"
          aria-label={t("menu.settings")}
          aria-expanded={open}
          aria-haspopup="menu"
          data-sfx="toggle"
          onClick={() => setOpen((v) => !v)}
        >
          <LuSettings aria-hidden />
          <span className="arc-top__desk-label">{t("menu.settings")}</span>
        </button>
      </HoverTip>
      {open && (
        <div className="fl-pop fl-pop--menu" role="menu">
          <span className="fl-menu__heading" aria-hidden>外观与语言</span>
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
            className={`fl-menu__item fl-menu__group-toggle${tuneOpen ? " is-open" : ""}`}
            role="menuitem"
            aria-expanded={tuneOpen}
            aria-controls="fl-menu-bg-tune"
            data-sfx="toggle"
            onClick={() => setTuneOpen((v) => !v)}
          >
            {t("menu.bgTune")}
            <Chev />
          </button>
          <div id="fl-menu-bg-tune" className={`fl-menu__group${tuneOpen ? " is-open" : ""}`}>
            <div className="fl-menu__group-in" inert={!tuneOpen}>
              <HoverTip tip={t("menu.trianglesAutoTitle")} side="bottom" block>
                <button
                  type="button"
                  className="fl-menu__item"
                  role="menuitem"
                  data-sfx="toggle"
                  onClick={() => setTriangleSetting("auto")}
                >
                  {t("menu.triangles")}{" "}
                  <small>
                    {triangleSetting === "auto"
                      ? t("menu.trianglesAuto", { count: triangleCount })
                      : t("menu.trianglesCount", { count: triangleCount })}
                  </small>
                </button>
              </HoverTip>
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
              <PercentSlider label={t("menu.triAmbient")} setting={TRIANGLE_AMBIENT} tip={t("menu.triAmbientTitle")} />
            </div>
          </div>
          <span className="fl-menu__sep" aria-hidden />
          <span className="fl-menu__heading" aria-hidden>性能与体验</span>
          <HoverTip tip={t("menu.qualityTitle")} side="bottom" block>
            <button
              type="button"
              className="fl-menu__item"
              role="menuitem"
              data-sfx="toggle"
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
          </HoverTip>
          <HoverTip tip={t("menu.fastDockTitle")} side="bottom" block>
            <button
              type="button"
              className="fl-menu__item"
              role="menuitem"
              data-sfx="toggle"
              onClick={() => setFastDock(!fastDock)}
            >
              {t("menu.fastDock")} <small>{fastDock ? t("menu.on") : t("menu.off")}</small>
            </button>
          </HoverTip>
          <button type="button" className="fl-menu__item" role="menuitem" data-sfx="none" onClick={toggleMute}>
            {t("menu.sound")} <small>{muted ? t("menu.muted") : t("menu.soundOn")}</small>
          </button>
          <span className="fl-menu__sep" aria-hidden />
          <span className="fl-menu__heading" aria-hidden>隐私与账号</span>
          <HoverTip tip={t("menu.telemetryTitle")} side="bottom" block>
            <button
              type="button"
              className="fl-menu__item"
              role="menuitem"
              data-sfx="toggle"
              onClick={() => setTelemetryOptOut(!telemetryOptOut)}
            >
              {t("menu.telemetry")} <small>{telemetryOptOut ? t("menu.off") : t("menu.on")}</small>
            </button>
          </HoverTip>
          <button
            type="button"
            className="fl-menu__item"
            role="menuitem"
            data-sfx="tab"
            onClick={() => {
              setOpen(false)
              setPrivacyOpen(true)
            }}
          >
            {t("menu.privacy")}
            <Chev />
          </button>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.account} onClick={() => setOpen(false)}>
            {t("menu.account")}
            <Chev />
          </Link>
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.more} onClick={() => setOpen(false)}>
            {t("menu.more")}
            <Chev />
          </Link>
        </div>
      )}
      {privacyOpen && <PrivacyDialog onClose={() => setPrivacyOpen(false)} />}
    </div>
  )
}

/** 头像菜单只留三样：我是谁（名字 + 编号 + 等级进度）、账号与绑定、退出登录；配色、音效都在设置里 */
export function AvatarMenu() {
  const { user, progress, logout } = useFlat()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useDismiss(root, open, () => setOpen(false))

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
            <span className="fl-menu__name">
              <b>{user.username}</b>
              {user.publicId !== null && <small>#{formatPublicId(user.publicId)}</small>}
            </span>
            <small>
              Lv.{progress.level} · {progress.exp.toLocaleString("en-US")} /{" "}
              {Math.max(1, expToNextPlayerLevel(progress.level)).toLocaleString("en-US")}
            </small>
          </div>
          <span className="fl-menu__sep" aria-hidden />
          <Link className="fl-menu__item" role="menuitem" to={FLAT_ROUTES.account} onClick={() => setOpen(false)}>
            {t("menu.account")}
            <Chev />
          </Link>
          <span className="fl-menu__sep" aria-hidden />
          <button type="button" className="fl-menu__item" role="menuitem" onClick={logout}>
            {t("menu.logout")}
          </button>
        </div>
      )}
    </div>
  )
}
