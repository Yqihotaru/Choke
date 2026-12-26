import { useCallback, useRef, useState, type CSSProperties } from "react"
import { LuArrowLeft, LuCheck, LuChevronDown } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { DEMO_CARDS } from "@/card/data"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"
import { useT } from "@/i18n/messages"

import { pickTriangles, triangleTiming } from "../ui/bgTriangles"
import { Brand, ThemeToggle } from "../welcome/chrome"
import { EmailForm } from "./EmailForm"
import { LEGAL_DOCS, type LegalDocId } from "./legalDocs"
import { LegalModal } from "./LegalModal"

import "@/ui/book.css"
import "@/ui/light.css"
import "../flat.css"
import "../theme.css"
import "../pages/arcade-lobby.css"
import "../welcome/welcome.css"
import "./login.css"

/**
 * 右侧 7 张代表卡（与扁平首页「出战卡组」同款 7 卡扇形排列）：
 * 按稀有度从两侧向中心递进，中心第 4 张主卡微抬突出。
 */
const FAN_ORDER = [
  "demo-common",
  "demo-uncommon",
  "demo-rare",
  "demo-legendary",
  "demo-epic",
  "demo-mythic",
  "demo-prismatic",
] as const
const FAN_CARDS = FAN_ORDER.map((id) => DEMO_CARDS.find((card) => card.id === id)!)
const BG_TRIANGLES = pickTriangles(16)

const stagger = (i: number) => ({ "--i": i }) as CSSProperties

/**
 * 独立 `/login` 登录页：
 * - 复用欢迎页与扁平首页同一套 osu! 浮游三角空间画布与顶栏语言（深/浅双主题自适应）
 * - 通透平铺 + 细线分割 + py 留白，移除旧版方格网格、棕灰大盒子与冗余页脚
 * - 明确三大入口视觉主次：osu! 粉实心主按钮 / 邮箱细线展开表单 / 游客清晰轮廓按钮
 * - 明面展示 osu! 公开数据与界面体验遥测说明，并要求默认未勾选的强制知情勾选框
 */
export function FlatLoginPage() {
  const t = useT()
  const [emailOpen, setEmailOpen] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [consentWarn, setConsentWarn] = useState(false)
  const [warnSeq, setWarnSeq] = useState(0)
  const [activeDoc, setActiveDoc] = useState<LegalDocId | null>(null)
  const consentRef = useRef<HTMLDivElement>(null)

  const requireConsent = useCallback(() => {
    if (agreed) return true
    setConsentWarn(true)
    setWarnSeq((n) => n + 1)
    consentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    return false
  }, [agreed])

  const onToggleAgreed = (checked: boolean) => {
    setAgreed(checked)
    if (checked) setConsentWarn(false)
  }

  return (
    <div className="flat-app welcome flat-login">
      <a className="fl-skip" href="#login-main">
        {t("welcome.skipMain")}
      </a>

      {/* 直接复用欢迎页主视觉背景图 + 遮罩 + 浮游三角纹理 + 右侧静态微光晕 */}
      <div className="lg-backdrop" aria-hidden>
        <div className="lg-backdrop__img" />
        <div className="lg-backdrop__scrim" />
        <div className="lg-backdrop__aura" />
        <div className="arcade-lobby__bg-tris" style={{ "--tri-scale": 1 } as CSSProperties}>
          {BG_TRIANGLES.map((tri) => (
            <svg
              key={tri.id}
              className={`arcade-bg-tri${tri.pink ? " is-pink" : ""}`}
              viewBox="0 0 100 100"
              fill="none"
              style={
                {
                  "--tri-x": `${tri.x}%`,
                  "--tri-size": `${tri.size}px`,
                  ...triangleTiming(tri),
                } as CSSProperties
              }
            >
              <polygon points="50,6 94,88 6,88" />
            </svg>
          ))}
        </div>
      </div>

      <header className="arc-top lg-top-bar">
        <div className="arc-top__left">
          <a className="arc-brand" href="/" aria-label={t("welcome.homeAria")}>
            <Brand className="arc-brand-logo" />
          </a>
          <span
            className="arc-page-crumb"
            style={{ "--crumb-color": "var(--arc-osu)" } as CSSProperties}
            aria-current="page"
          >
            <i className="arc-page-crumb__slash" aria-hidden />
            <span className="arc-page-crumb__label">登录</span>
          </span>
        </div>

        <div className="arc-top__right">
          <a className="lg-nav-back" href="/">
            <LuArrowLeft aria-hidden />
            <span>返回欢迎页</span>
          </a>
          <ThemeToggle />
        </div>
      </header>

      <main id="login-main" className="lg-main" tabIndex={-1}>
        <div className="wl-wrap lg-grid">
          {/* 左侧：无外层圆角大框包裹的通透登录操作区 */}
          <section className="lg-auth" aria-labelledby="lg-title">
            <div className="lg-intro lg-rise" style={stagger(0)}>
              <h1 id="lg-title">登录 Choke!</h1>
              <p>收集以 osu! 玩家为原型的卡牌，配队出征，用实力打出你的 Full Combo。</p>
            </div>

            <div className="lg-actions lg-rise" style={stagger(1)}>
              {/* 主操作：osu! 粉实心主按钮 */}
              <div className="lg-action-group">
                <a
                  className="lg-btn-primary lg-big"
                  href="/auth/osu"
                  data-sfx="send"
                  onClick={(event) => {
                    if (!requireConsent()) event.preventDefault()
                  }}
                >
                  {t("welcome.loginOsu")}
                </a>
                <p className="lg-hint">
                  首次登录自动建号。通关序章并开启神秘卡包即可领取本体卡。
                </p>
              </div>

              {/* 次操作：细线边框次级按钮，点击原地平滑展开/收起邮箱表单（不拦截） */}
              <div className="lg-action-group lg-action-group--divider">
                <button
                  type="button"
                  className="lg-btn-secondary lg-big lg-email-toggle"
                  aria-expanded={emailOpen}
                  aria-controls="lg-email-region"
                  onClick={() => setEmailOpen((open) => !open)}
                >
                  <span>用邮箱登录或注册</span>
                  <LuChevronDown
                    className={`lg-email-chevron${emailOpen ? " is-open" : ""}`}
                    aria-hidden
                  />
                </button>

                <div
                  id="lg-email-region"
                  className={`lg-expand${emailOpen ? " is-open" : ""}`}
                  aria-hidden={!emailOpen}
                >
                  <div className="lg-expand__inner">
                    <EmailForm onBeforeSubmit={requireConsent} />
                  </div>
                </div>
              </div>

              {/* 试玩入口：轮廓清晰可识别的轻量按钮 */}
              <div className="lg-action-group lg-action-group--divider">
                <GuestLoginButton
                  className="lg-btn-guest lg-big"
                  label="先以游客试玩"
                  onBeforeStart={requireConsent}
                  hideTitle
                />
              </div>
            </div>

            {/* 保留细分割线 + 强制知情勾选框 */}
            <div className="lg-disclosure lg-rise" style={stagger(2)}>
              <div
                ref={consentRef}
                key={warnSeq}
                className={`lg-consent${consentWarn ? " is-warn" : ""}`}
              >
                <label className="lg-consent__label">
                  <input
                    type="checkbox"
                    className="lg-consent__input"
                    checked={agreed}
                    onChange={(event) => onToggleAgreed(event.target.checked)}
                    aria-invalid={consentWarn || undefined}
                  />
                  <span className="lg-consent__box" aria-hidden>
                    {agreed && <LuCheck />}
                  </span>
                  <span className="lg-consent__text">
                    我已阅读并同意
                    <button
                      type="button"
                      className="lg-legal-link"
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        setActiveDoc("terms")
                      }}
                    >
                      《服务协议》
                    </button>
                    与
                    <button
                      type="button"
                      className="lg-legal-link"
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        setActiveDoc("privacy")
                      }}
                    >
                      《隐私政策》
                    </button>
                  </span>
                </label>

                {consentWarn && (
                  <p className="lg-consent__warn" role="alert">
                    请先勾选同意《服务协议》与《隐私政策》
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* 右侧：复用扁平首页「出战卡组」同款 7 张卡牌扇形展示 */}
          <div className="lg-showcase lg-rise" style={stagger(3)} aria-hidden>
            <div className="arc-showcase-fan7 lg-fan7">
              {FAN_CARDS.map((card, index, list) => {
                const mid = (list.length - 1) / 2
                const offset = index - mid
                const dist = Math.abs(offset)
                return (
                  <div
                    key={card.id}
                    className="arc-s7-card lg-s7-card"
                    style={
                      {
                        "--offset": offset,
                        "--dist": dist,
                        "--idx": index,
                      } as CSSProperties
                    }
                  >
                    <GameCardFace card={card} eager />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </main>

      <LegalModal
        doc={activeDoc ? LEGAL_DOCS[activeDoc] : null}
        onClose={() => setActiveDoc(null)}
      />
    </div>
  )
}
