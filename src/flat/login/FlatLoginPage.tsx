import { useState, type CSSProperties } from "react"
import { LuChevronLeft } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { DEMO_CARDS } from "@/card/data"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"
import { useT } from "@/i18n/messages"

import { Brand, ThemeToggle } from "../welcome/chrome"
import { EmailForm } from "./EmailForm"

import "@/desk/book.css"
import "@/desk/light.css"
import "../flat.css"
import "../theme.css"
import "../welcome/welcome.css"
import "./login.css"

/** 首屏右边的三张样卡：左、中、右，和欢迎页一致 */
const FAN_IDS = ["demo-epic", "demo-legendary", "demo-mythic"] as const
const FAN_CARDS = FAN_IDS.map((id) => DEMO_CARDS.find((card) => card.id === id)!)

type View = "choose" | "email"

/** 进场动效的错峰：第 i 个元素延迟 i * 70ms，样式在 login.css 里读 --i */
const stagger = (i: number) => ({ "--i": i }) as CSSProperties

/**
 * 扁平登录页（`/login`）：首屏两栏，左边入口、右边三张扇形卡；下面一排七张手牌、三条玩法。
 * 登录入口：osu! 是主入口（只有它带本体卡），邮箱和游客放在下面。
 * 规则：每一屏只有一个粉色主按钮；选了邮箱以后，主按钮换成表单的「登录 / 注册」。
 */
export function FlatLoginPage() {
  const t = useT()
  const [view, setView] = useState<View>("choose")

  return (
    <div className="flat-app welcome flat-login">
      <a className="fl-skip" href="#login-main">{t("welcome.skipMain")}</a>

      <header className="wl-top">
        <div className="wl-wrap wl-top__in">
          <a className="wl-top__brand" href="/" aria-label={t("welcome.homeAria")}>
            <Brand className="wl-logo" />
          </a>
          <span className="wl-top__spacer" />
          <ThemeToggle />
        </div>
      </header>

      <main id="login-main" className="lg-main" tabIndex={-1}>
        <div className="lg-col">
          <div className="lg-top">
            <div className="lg-top__text">
              <div className="lg-intro lg-rise" style={stagger(0)}>
                <h1>{t("login.title")}</h1>
                <p>{t("login.sub")}</p>
              </div>

              <section className="lg-panel lg-rise" style={stagger(1)} aria-live="polite">
                <div className="lg-panel__body" key={view}>
                  {view === "choose" ? (
                    <>
                      <a className="bk-btn bk-btn--main lg-big" href="/auth/osu" data-sfx="send">
                        {t("welcome.loginOsu")}
                      </a>
                      <p className="lg-hint">{t("login.osuHint")}</p>
                      <button type="button" className="bk-btn bk-btn--ghost lg-big" onClick={() => setView("email")}>
                        {t("login.emailChoose")}
                      </button>
                      <div className="lg-panel__foot">
                        <GuestLoginButton className="lg-guest" label={t("welcome.guest")} />
                        <p className="lg-hint">{t("login.guestHint")}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <button type="button" className="lg-back" onClick={() => setView("choose")}>
                        <LuChevronLeft aria-hidden />
                        {t("login.back")}
                      </button>
                      <EmailForm />
                    </>
                  )}
                </div>
              </section>
            </div>

            <div className="wl-fan lg-fan lg-rise" style={stagger(2)} aria-hidden>
              {FAN_CARDS.map((card, index) => (
                <div className="wl-fan__card lg-fan__card" data-slot={index} key={card.id}>
                  <GameCardFace card={card} eager />
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      <footer className="wl-foot">
        <div className="wl-wrap wl-foot__in">
          <Brand className="wl-logo wl-logo--foot" decorative />
          <p className="wl-foot__note">{t("welcome.footNote")}</p>
          <nav className="wl-foot__nav" aria-label={t("welcome.footAria")}>
            <a href="/">{t("login.welcomeLink")}</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
