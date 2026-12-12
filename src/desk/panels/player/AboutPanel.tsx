import { useRef, useState } from "react"
import { createPortal } from "react-dom"

import { playSfx } from "@/audio/sfx"
import { useModal } from "@/ui/useModal"
import { usePresence } from "@/ui/usePresence"

import { HudIcon } from "@/desk/hud/HudIcon"
import { HudSection } from "@/desk/hud/HudParts"
import "@/desk/panels/player/about-panel.css"

/** vite.config.ts 从 package.json 注入 */
const VERSION = String(import.meta.env.VITE_APP_VERSION ?? "0.0.0")

const TOOLS = [
  {
    href: "/card-lab",
    label: "卡面实验室",
    note: "自动加载 src/lab/faces/ 下所有卡面版本，并排对比材质、尺寸、战斗态和本体卡命座。",
  },
  {
    href: "/card-editor",
    label: "卡牌编辑器",
    note: "手动拼一张卡，检查字段、卡面和技能排布。",
  },
  {
    href: "/pool-lab",
    label: "卡池实验室",
    note: "导入排行榜数据，构建卡池并导出卡定义。",
  },
  {
    href: "/holo-lab",
    label: "全息参考",
    note: "22 种闪卡全息特效，用游戏里的卡面逐个预览。",
    external: false,
  },
  // 音效实验室和战斗预览只在开发模式存在，正式版不带
  ...(import.meta.env.DEV
    ? [
        {
          href: "/battle-lab",
          label: "战斗预览",
          note: "直接进入战斗，遭遇全部可选（含没上架的），不发奖励、不记弱点发现。",
          external: false,
        },
        {
          href: "/sfx-lab",
          label: "音效实验室",
          note: "按游戏内的播放链路试听全部音效，对比合成与录音，挑选素材并导出清单。",
          external: false,
        },
      ]
    : []),
]

const CONTRIBUTORS = [
  { name: "Glimmer_Miku", role: "策划 / 后端 / 战斗规则" },
  { name: "Yqihotaru", role: "桌面亮色主题 / 分辨率适配" },
  { name: "Claude", role: "战斗界面与表现" },
]

const POLICIES = {
  privacy: {
    title: "隐私政策",
    body: [
      "我们只保存运行游戏所必需的数据：osu! 公开资料（用户名、头像、pp、排名）、你主动填写的邮箱，以及你的卡册、卡组、金币与进度。",
      "邮箱只用于登录与找回账号，不会用于营销，也不会出售或提供给第三方。",
      "卡面头像与封面来自 osu! 公开 CDN，由你的浏览器直接加载。",
      "你可以随时要求删除账号及全部数据；删除后卡册、卡组与市场挂单都会一并清除。",
    ],
  },
  terms: {
    title: "游玩协议",
    body: [
      "Choke! 是非盈利同人项目，与 osu! 官方无关。",
      "禁止利用漏洞、脚本或市场对倒获取不当利益；违规账号可被限制市场功能或封禁。",
      "市场交易以服务端记录为准；因误操作导致的交易不会回滚。",
      "游戏内所有玩家卡面素材版权归原作者与 osu! 所有，仅用于展示。",
    ],
  },
} as const

type PolicyKey = keyof typeof POLICIES

/** 和 about-panel.css 里弹层离场动画的时长一致 */
const POLICY_EXIT_MS = 170

/**
 * 关于：左边一块标识牌（Choke! 标志 + 版本铭牌），
 * 右边是项目说明、参与者、两份协议；开发模式下多一组实验页入口。
 */
export function AboutPanel() {
  /** 正在看的是哪一份；关掉之后先留着，离场动画播完前内容不能空 */
  const [policy, setPolicy] = useState<PolicyKey>("privacy")
  const [open, setOpen] = useState(false)
  const policyRef = useRef<HTMLDivElement>(null)
  const { mounted, leaving } = usePresence(open, POLICY_EXIT_MS)

  const show = (key: PolicyKey) => {
    playSfx("paper")
    setPolicy(key)
    setOpen(true)
  }
  const close = () => {
    playSfx("close")
    setOpen(false)
  }

  useModal(policyRef, { active: open, onClose: close })

  return (
    <>
      <section className="about" data-hud-backdrop>
        <div className="about-stage" data-hud-backdrop>
          <figure className="about-sign" aria-label="Choke! 标识牌">
            <div className="about-sign__slab">
              {/* 暗色用浅色稿，亮色用深色稿（同登录页） */}
              <img
                className="about-sign__logo about-sign__logo--dark"
                src="/brand/choke-lockup-horizontal-light.svg"
                alt="Choke!"
              />
              <img
                className="about-sign__logo about-sign__logo--light"
                src="/brand/choke-lockup-horizontal.svg"
                alt=""
                aria-hidden
              />
              <p className="about-sign__motto">
                把 osu! 玩家做成卡牌
                <br />
                开包 · 收藏 · 组队 · 远征
              </p>
            </div>
            <div className="about-sign__base">
              <span className="about-sign__plate hud-num">
                v{VERSION}
                {import.meta.env.DEV ? " DEV" : ""}
              </span>
            </div>
          </figure>
          <div className="about-policies">
            <button
              type="button"
              className="hud-btn hud-btn--sm hud-btn--ghost"
              onClick={() => show("privacy")}
            >
              隐私政策
            </button>
            <button
              type="button"
              className="hud-btn hud-btn--sm hud-btn--ghost"
              onClick={() => show("terms")}
            >
              游玩协议
            </button>
          </div>
        </div>

        <aside className="about-aside" aria-label="关于 Choke!">
          <section className="about-block">
            <HudSection icon="info" title="项目说明" />
            <p className="about-text">
              把 osu! 玩家数据做成卡牌：开包、收藏、组卡、战斗。
            </p>
            <p className="about-note">
              非官方粉丝作品；玩家数据来自 osu! 公开 API 与公开排行榜。
            </p>
          </section>

          <section className="about-block">
            <HudSection icon="user" title="参与者" />
            <ul className="about-people">
              {CONTRIBUTORS.map((person) => (
                <li key={person.name}>
                  <b>{person.name}</b>
                  <span>{person.role}</span>
                </li>
              ))}
            </ul>
          </section>

          {TOOLS.length > 0 && (
            <section className="about-block">
              <HudSection icon="flask" title="实验室工具" aside="开发模式" />
              <ul className="about-tools">
                {TOOLS.map((tool) => (
                  <li key={tool.href}>
                    <a
                      className="about-tool"
                      href={tool.href}
                      target={tool.external ? "_blank" : undefined}
                      rel={tool.external ? "noreferrer" : undefined}
                    >
                      <span className="about-tool__text">
                        <b>{tool.label}</b>
                        <small>{tool.note}</small>
                      </span>
                      <HudIcon name={tool.external ? "external" : "play"} />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </section>

      {/* 挂到 body：面板有自己的定位上下文，遮罩要盖住整个桌面 */}
      {mounted &&
        createPortal(
          <div
            className={`about-policy-layer hud ${leaving ? "is-leaving" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={POLICIES[policy].title}
            ref={policyRef}
            onClick={close}
          >
            <div
              className="about-policy-card hud-plate"
              onClick={(event) => event.stopPropagation()}
            >
              <span className="hud-chip hud-chip--pink">
                {policy === "privacy" ? "PRIVACY" : "TERMS"}
              </span>
              <b>{POLICIES[policy].title}</b>
              {POLICIES[policy].body.map((line) => (
                <p key={line}>{line}</p>
              ))}
              <button
                type="button"
                className="hud-btn hud-btn--primary"
                onClick={close}
              >
                我知道了
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
