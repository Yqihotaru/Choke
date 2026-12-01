import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { GiArrowScope, GiCardPickup, GiTrophyCup } from "react-icons/gi"

import { GameCardFace } from "@/card/GameCardFace"
import { DEMO_CARDS, RARITY_LABEL } from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"

import { Brand, ThemeToggle } from "./chrome"
import { pickWelcomeQuote } from "./introQuotes"

import "@/desk/book.css"
import "@/desk/light.css"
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

/**
 * 欢迎页：没登录的人访问 `/` 先看到这一页。
 * 每次打开都会先展示全屏主视觉帷幕，点击后闪现一句对白再渐入渐出进入主界面。
 * 登录入口都沿用现成的：osu! 走 /auth/osu，游客直接建号，邮箱去 /login。
 * 每一屏只有一个粉色主按钮：首屏是 osu! 登录，页底再给一次。
 */
export function WelcomePage() {
  const [intro, setIntro] = useState<IntroPhase>(() => (shouldShowIntro() ? "idle" : "done"))
  const [quote] = useState<string>(() => pickWelcomeQuote())
  const timers = useRef<number[]>([])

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
          aria-label="Choke! 开场"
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
            跳过
          </button>
          <div className="wl-curtain__center">
            <div className="wl-curtain__title" aria-hidden={intro !== "idle"}>
              <Brand className="wl-curtain__logo" />
              <p className="wl-curtain__prompt">点击任意处进入</p>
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
      <a className="fl-skip" href="#welcome-main">跳到主内容</a>

      <header className="wl-top">
        <div className="wl-wrap wl-top__in">
          <a className="wl-top__brand" href="/" aria-label="Choke! 首页">
            <Brand className="wl-logo" />
          </a>
          <nav className="wl-top__nav" aria-label="页内导航">
            <a href="#loop">玩法</a>
            <a href="#rarity">稀有度</a>
          </nav>
          <span className="wl-top__spacer" />
          <ThemeToggle />
          <a className="bk-btn bk-btn--sm bk-btn--ghost wl-top__login" href="/login">登录</a>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1}>
        <section className="wl-hero">
          <div className="wl-wrap wl-hero__in">
            <div className="wl-hero__text">
              <h1>收集 <em>osu!</em> 玩家卡牌，组一支自己的战队。</h1>
              <p className="wl-lead">
                开包收卡，排出七张卡组，带队走远征：选路线、遇事件、打回合制战斗。每张卡的原型都是真实的 osu! 玩家。
              </p>
              <div className="wl-actions">
                <a className="bk-btn bk-btn--main wl-big" href="/auth/osu" data-sfx="send">用 osu! 登录</a>
                <GuestLoginButton className="bk-btn bk-btn--ghost wl-big" label="先以游客试玩" />
                <a className="bk-btn bk-btn--ghost wl-big" href="/login">用邮箱登录</a>
              </div>
              <p className="wl-hint">
                首次用 osu! 登录会自动建号，并拿到你自己的本体卡。游客可以开包和战斗，但不能用市场。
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
              <h2 id="loop-title" className="wl-h2">玩法循环，上手只需三步</h2>
              <p className="wl-sub">收集、构筑、对抗、变强，感受纯粹的打歌圈卡牌乐趣。告别死记硬背复杂规程，老少皆宜即点即开。</p>
            </div>
            <div className="wl-loop">
              <article className="wl-step wl-step--pink">
                <div className="wl-step__top">
                  <span className="wl-step__num">01</span>
                  <span className="wl-step__icon" aria-hidden><GiCardPickup /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-1.jpg" alt="开包收集示意图" loading="lazy" />
                </div>
                <h3>开包收集</h3>
                <p>撕开数据卡包，邂逅全球 top 榜打手和同好。每张卡牌真实映射玩家最新战力与绝活，从百大巨星到你身边的群友都有可能抽中！</p>
              </article>

              <article className="wl-step wl-step--blue">
                <div className="wl-step__top">
                  <span className="wl-step__num">02</span>
                  <span className="wl-step__icon" aria-hidden><GiArrowScope /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-2.jpg" alt="组队出征示意图" loading="lazy" />
                </div>
                <h3>组队出征</h3>
                <p>挑选 5 张卡牌组建阵容，搭配准确率羁绊与手速连携，迎战天梯或好友切磋。合理调配先锋与终结位，关键回合发动绝活技能逆风翻盘。</p>
              </article>

              <article className="wl-step wl-step--neutral">
                <div className="wl-step__top">
                  <span className="wl-step__num">03</span>
                  <span className="wl-step__icon" aria-hidden><GiTrophyCup /></span>
                </div>
                <div className="wl-step__art">
                  <img src="/welcome-step-3.jpg" alt="拿奖励变强示意图" loading="lazy" />
                </div>
                <h3>拿奖励变强</h3>
                <p>对局结算获取 BP 积分与卡包兑换券，升级卡面镀层，冲击天梯排名再开包。每日日常任务轻松达成，白嫖也能集齐全图鉴！</p>
              </article>
            </div>
          </div>
        </section>

        <section className="wl-section wl-section--rarity" id="rarity" aria-labelledby="rarity-title">
          <div className="wl-wrap">
            <div className="wl-section__head">
              <span className="wl-eyebrow">RARITY MATRIX</span>
              <h2 id="rarity-title" className="wl-h2">七档稀有度，七种卡框</h2>
              <p className="wl-sub">从 COMMON 到 PRISMATIC，卡框颜色一眼能认；越往后越难抽到。</p>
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
                    {RARITY_LABEL[card.rarity]}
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
                <h2 id="free-title" className="wl-h2">不用每天上线</h2>
                <p>没有体力，没有日常任务。补给箱会在你离线时攒东西，最多攒 3 天，回来一键领。</p>
              </div>
              <div className="wl-actions">
                <a className="bk-btn bk-btn--main wl-big" href="/auth/osu" data-sfx="send">用 osu! 登录</a>
                <GuestLoginButton className="bk-btn bk-btn--ghost wl-big" label="先以游客试玩" />
              </div>
            </div>

            <div className="wl-beta" aria-labelledby="beta-title">
              <div className="wl-beta__body">
                <div className="wl-beta__head">
                  <span className="wl-beta__badge">内测中</span>
                  <h3 id="beta-title" className="wl-beta__title">非盈利同人项目，持续打磨中</h3>
                </div>
                <p className="wl-beta__text">
                  Choke! 是由 osu! 玩家制作的战队养成与轻 JRPG 远征网页游戏，与 osu! 官方无关。如果你在体验中遇到问题，或者对卡牌、技能与远征节奏有想法，欢迎随时告诉我们。
                </p>
                <div className="wl-beta__meta">
                  <span><i className="wl-beta__dot wl-beta__dot--pink" aria-hidden />非盈利同人</span>
                  <span><i className="wl-beta__dot wl-beta__dot--cyan" aria-hidden />与 osu! 官方无关</span>
                  <span>亮暗双主题 · 电脑与手机均可游玩</span>
                </div>
              </div>
              <div className="wl-beta__actions">
                <a className="bk-btn bk-btn--ghost wl-big" href="/login">用邮箱登录 / 注册</a>
                <a className="bk-btn bk-btn--ghost wl-big" href="#loop">再看一遍玩法</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="wl-foot">
        <div className="wl-wrap wl-foot__in">
          <Brand className="wl-logo wl-logo--foot" decorative />
          <p className="wl-foot__note">Choke! 是非盈利的同人项目，与 osu! 官方无关。</p>
          <nav className="wl-foot__nav" aria-label="页脚">
            <a href="#loop">玩法</a>
            <a href="#rarity">稀有度</a>
            <a href="/login">登录</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
