import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { GiArrowScope, GiCardPickup, GiTrophyCup } from "react-icons/gi"

import { GameCardFace } from "@/card/GameCardFace"
import { DEMO_CARDS } from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"

import { Brand, ThemeToggle } from "./chrome"
import { pickWelcomeQuote } from "./introQuotes"

import "@/ui/book.css"
import "@/ui/light.css"
import "../flat.css"
import "../theme.css"
import "./welcome.css"

/** 摆在首屏的三张样卡：左、中、右 */
const HERO_IDS = ["demo-epic", "demo-legendary", "demo-mythic"] as const
const HERO_CARDS = HERO_IDS.map((id) => DEMO_CARDS.find((card) => card.id === id)!)

type IntroPhase = "idle" | "quote" | "leaving" | "done"

function shouldShowIntro(): boolean {
  if (typeof window === "undefined") return false
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

type LoginFailure = "denied" | "failed"

/** osu! 登录失败时服务端回跳 `/?login=error&reason=…`：access_denied 对应 denied，其余都算登录失败 */
function readLoginFailure(): LoginFailure | null {
  if (typeof window === "undefined") return null
  const params = new URL(window.location.href).searchParams
  if (params.get("login") !== "error") return null
  return params.get("reason") === "denied" ? "denied" : "failed"
}

/** 提示读完后把 login、reason 从地址栏抹掉，刷新不再重复提示 */
function clearLoginFailureParams() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has("login") && !url.searchParams.has("reason")) return
  url.searchParams.delete("login")
  url.searchParams.delete("reason")
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`)
}

/**
 * 欢迎页：没登录的人访问 `/` 先看到这一页。
 * osu! 登录失败被带回来时，首屏按钮上方多一句提示，原来的 osu! 登录按钮就在旁边，可以直接重试。
 * 每次打开都会先展示全屏主视觉帷幕，点击后闪现一句对白再渐入渐出进入主界面。
 * 登录入口都沿用现成的：osu! 走 /auth/osu，游客直接建号，邮箱去 /login。
 * 每一屏只有一个粉色主按钮：首屏是 osu! 登录，页底再给一次。
 */
export function WelcomePage() {
  const t = useT()
  const locale: Locale = useLocale()
  const [loginFailure] = useState<LoginFailure | null>(readLoginFailure)
  // 登录失败回来的人直接看到提示，不盖帷幕
  const [intro, setIntro] = useState<IntroPhase>(() => (loginFailure === null && shouldShowIntro() ? "idle" : "done"))
  const [quote] = useState<string>(() => pickWelcomeQuote(locale))
  const timers = useRef<number[]>([])

  useEffect(clearLoginFailureParams, [])

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const finishIntro = useCallback(() => {
    clearTimers()
    setIntro("leaving")
    timers.current.push(window.setTimeout(() => setIntro("done"), 850))
  }, [clearTimers])

  const advanceIntro = useCallback(() => {
    if (intro === "idle") {
      setIntro("quote")
      const charDelayMs = quote.length * 55 + 1500
      timers.current.push(window.setTimeout(() => setIntro("leaving"), charDelayMs))
      timers.current.push(window.setTimeout(() => setIntro("done"), charDelayMs + 850))
    } else if (intro === "quote") {
      finishIntro()
    }
  }, [finishIntro, intro, quote.length])

  return (
    <div className="flat-app welcome">
      {intro !== "done" && (
        <div
          className="wl-curtain"
          data-phase={intro}
          role="dialog"
          aria-modal="true"
          aria-label={t("welcome.curtainAria")}
          onClick={advanceIntro}
        >
          <button
            type="button"
            className="bk-btn bk-btn--sm bk-btn--ghost wl-curtain__skip"
            onClick={(event) => {
              event.stopPropagation()
              finishIntro()
            }}
          >
            {t("welcome.skip")}
          </button>
          <div className="wl-curtain__center">
            <div className="wl-curtain__title" aria-hidden={intro !== "idle"}>
              <Brand className="wl-curtain__logo" />
              <p className="wl-curtain__prompt">{t("welcome.prompt")}</p>
            </div>
            <blockquote className="wl-curtain__quote" aria-hidden={intro === "idle"} aria-label={quote}>
              {intro !== "idle" && (
                <p>
                  {Array.from(quote).map((char, index) => (
                    <span
                      key={index}
                      className="wl-curtain__char"
                      style={{ "--i": index } as CSSProperties}
                    >
                      {char === " " ? "\u00A0" : char}
                    </span>
                  ))}
                </p>
              )}
            </blockquote>
          </div>
        </div>
      )}
      <a className="fl-skip" href="#welcome-main">{t("welcome.skipMain")}</a>

      <header className="wl-top">
        <div className="wl-wrap wl-top__in">
          <a className="wl-top__brand" href="/" aria-label={t("welcome.homeAria")}>
            <Brand className="wl-logo" />
          </a>
          <nav className="wl-top__nav" aria-label={t("welcome.navAria")}>
            <a href="#loop">{t("welcome.navLoop")}</a>
            <a href="#rarity">{t("welcome.navRarity")}</a>
          </nav>
          <span className="wl-top__spacer" />
          <ThemeToggle />
          <a className="bk-btn bk-btn--sm bk-btn--ghost wl-top__login" href="/login">{t("welcome.login")}</a>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1}>
        <section className="wl-hero">
          <div className="wl-wrap wl-hero__in">
            <div className="wl-hero__text">
              <h1>{t("welcome.h1a")}<em>osu!</em>{t("welcome.h1b")}</h1>
              <p className="wl-lead">
                {t("welcome.lead")}
              </p>
              {loginFailure && (
                <p className="wl-notice" role="alert">
                  {t(loginFailure === "denied" ? "welcome.loginDenied" : "welcome.loginFailed")}
                </p>
              )}
              <div className="wl-actions">
                <a className="bk-btn bk-btn--main wl-big" href="/auth/osu" data-sfx="send">{t("welcome.loginOsu")}</a>
                <GuestLoginButton className="bk-btn bk-btn--ghost wl-big" label={t("welcome.guest")} />
                <a className="bk-btn bk-btn--ghost wl-big" href="/login">{t("welcome.loginEmail")}</a>
              </div>
              <p className="wl-hint">
                {t("welcome.heroHint")}
              </p>
            </div>

            <div className="wl-fan" aria-hidden>
              {HERO_CARDS.map((card, index) => (
                <div className="wl-fan__card" data-slot={index} key={card.id}>
                  <GameCardFace card={card} eager />
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="wl-section wl-section--loop" id="loop" aria-labelledby="loop-title">
          <div className="wl-wrap">
            <div className="wl-section__head">
              <span className="wl-eyebrow">CORE GAMEPLAY</span>
              <h2 id="loop-title" className="wl-h2">{t("welcome.loopTitle")}</h2>
              <p className="wl-sub">{t("welcome.loopSub")}</p>
            </div>
            <div className="wl-loop">
              <article className="wl-step wl-step--pink">
                <div className="wl-step__top">
                  <span className="wl-step__num">01</span>
                  <span className="wl-step__icon" aria-hidden><GiCardPickup /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-1.webp" alt={t("welcome.step1Alt")} loading="lazy" />
                </div>
                <h3>{t("welcome.step1Title")}</h3>
                <p>{t("welcome.step1Body")}</p>
              </article>

              <article className="wl-step wl-step--blue">
                <div className="wl-step__top">
                  <span className="wl-step__num">02</span>
                  <span className="wl-step__icon" aria-hidden><GiArrowScope /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-2.webp" alt={t("welcome.step2Alt")} loading="lazy" />
                </div>
                <h3>{t("welcome.step2Title")}</h3>
                <p>{t("welcome.step2Body")}</p>
              </article>

              <article className="wl-step wl-step--neutral">
                <div className="wl-step__top">
                  <span className="wl-step__num">03</span>
                  <span className="wl-step__icon" aria-hidden><GiTrophyCup /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-3.webp" alt={t("welcome.step3Alt")} loading="lazy" />
                </div>
                <h3>{t("welcome.step3Title")}</h3>
                <p>{t("welcome.step3Body")}</p>
              </article>
            </div>
          </div>
        </section>

        <section className="wl-section wl-section--rarity" id="rarity" aria-labelledby="rarity-title">
          <div className="wl-wrap">
            <div className="wl-section__head">
              <span className="wl-eyebrow">RARITY MATRIX</span>
              <h2 id="rarity-title" className="wl-h2">{t("welcome.rarityTitle")}</h2>
              <p className="wl-sub">{t("welcome.raritySub")}</p>
            </div>
            <ul className="wl-rarity">
              {DEMO_CARDS.map((card) => (
                <li className="wl-rarity__item" key={card.id}>
                  <GameCardFace card={card} />
                  <p className="wl-rarity__name">
                    <i
                      className="wl-dot"
                      data-rarity={card.rarity}
                      style={{ "--dot": RARITY_COLOR[card.rarity] } as CSSProperties}
                      aria-hidden
                    />
                    {rarityName(card.rarity, locale)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="wl-section wl-section--last" aria-labelledby="free-title">
          <div className="wl-wrap">
            <div className="wl-panel">
              <div className="wl-panel__text">
                <h2 id="free-title" className="wl-h2">{t("welcome.freeTitle")}</h2>
                <p>{t("welcome.freeBody")}</p>
              </div>
              <div className="wl-actions">
                <a className="bk-btn bk-btn--main wl-big" href="/auth/osu" data-sfx="send">{t("welcome.loginOsu")}</a>
                <GuestLoginButton className="bk-btn bk-btn--ghost wl-big" label={t("welcome.guest")} />
              </div>
            </div>

            <div className="wl-beta" aria-labelledby="beta-title">
              <div className="wl-beta__body">
                <div className="wl-beta__head">
                  <span className="wl-beta__badge">{t("welcome.betaBadge")}</span>
                  <h3 id="beta-title" className="wl-beta__title">{t("welcome.betaTitle")}</h3>
                </div>
                <p className="wl-beta__text">
                  {t("welcome.betaText")}
                </p>
                <div className="wl-beta__meta">
                  <span><i className="wl-beta__dot wl-beta__dot--pink" aria-hidden />{t("welcome.betaMeta1")}</span>
                  <span><i className="wl-beta__dot wl-beta__dot--cyan" aria-hidden />{t("welcome.betaMeta2")}</span>
                  <span>{t("welcome.betaMeta3")}</span>
                </div>
              </div>
              <div className="wl-beta__actions">
                <a className="bk-btn bk-btn--ghost wl-big" href="/login">{t("welcome.betaEmail")}</a>
                <a className="bk-btn bk-btn--ghost wl-big" href="#loop">{t("welcome.betaReplay")}</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="wl-foot">
        <div className="wl-wrap wl-foot__in">
          <Brand className="wl-logo wl-logo--foot" decorative />
          <p className="wl-foot__note">{t("welcome.footNote")}</p>
          <nav className="wl-foot__nav" aria-label={t("welcome.footAria")}>
            <a href="#loop">{t("welcome.navLoop")}</a>
            <a href="#rarity">{t("welcome.navRarity")}</a>
            <a href="/login">{t("welcome.login")}</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
