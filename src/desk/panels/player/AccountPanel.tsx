import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useEffect, useState } from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"

import {
  bindEmail,
  fetchMe,
  fetchPendingBind,
  toFace,
  type AccountKind,
  type AccountMe,
  type ApiUserCard,
  type PendingBind,
} from "@/desk/session/api"
import { emitDeskData } from "@/desk/session/events"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { DeskStage } from "@/desk/hud/DeskStage"
import { HudReason, HudSection, HudTabs } from "@/desk/hud/HudParts"
import { AccountSettings } from "@/desk/panels/player/AccountSettings"
import { BindChoice } from "@/desk/panels/player/BindChoice"
import {
  bindErrorText,
  markBindReturnConsumed,
  peekBindReturn,
} from "@/desk/panels/player/bind-return"
import { AboutPanel } from "@/desk/panels/player/AboutPanel"
import "@/desk/panels/player/account-panel.css"

const KIND_TEXT: Record<AccountKind, string> = {
  osu: "已连接 osu!",
  email: "邮箱账号（未绑定 osu!）",
  guest: "游客账户（未绑定 osu!）",
}

/** 工作证上的短签 */
const KIND_SHORT: Record<AccountKind, string> = {
  osu: "osu!",
  email: "邮箱号",
  guest: "游客",
}

function kindOf(me: AccountMe): AccountKind {
  if (me.kind) return me.kind
  if (me.osuId != null) return "osu"
  return me.email ? "email" : "guest"
}

type Message = { text: string; error?: boolean }

type AcctTab = "account" | "about"

const TABS = [
  { id: "account", label: "账号", icon: "account" },
  { id: "about", label: "关于", icon: "info" },
] as const

/**
 * 账号：嵌在浮桌实体板里（DeskStage）；顶栏右边是「账号 / 关于」两页签胶囊。
 * 账号页左边在下凹的展示龛里挂一张工作证（头像、名字、CHOKE ID、等级）、立一座本体卡展台，
 * 右边一块实底控制台：登录与绑定、设置，退出钉在底下；
 * 关于页整页放项目说明、参与者和协议。
 * 金币和精华在背包的钱包页，邮件在顶栏，签到、成就和 osu! 每日谱面在任务公告板。
 */
export function AccountPanel({
  initialTab = "account",
  userId,
  username,
  publicId,
  avatarUrl,
  level,
  hero,
  onLogout,
  onOpenBackpack,
  onBindResolved,
}: {
  initialTab?: AcctTab
  userId: string | null
  username: string | null
  publicId?: number | null
  avatarUrl?: string | null
  level?: number
  hero?: ApiUserCard | null
  onLogout?: () => void
  onOpenBackpack?: () => void
  /**
   * 可选：绑定二选一确认成功后调用（扁平账号页用它刷新教程进度里的绑定状态）。
   * 传了它时，选「保留当前账号」后面板也会重读自己的账号资料（账号 ID 不变，不会自动重读）。
   * 桌面不传，行为不变。
   */
  onBindResolved?: (kept: "keep-current" | "keep-osu") => void
}) {
  /** 记下加载失败的那个地址：换了头像地址就自然不算失败 */
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [tab, setTab] = useState<AcctTab>(initialTab)
  const avatarError = failedAvatar === avatarUrl
  /** 账号类型以服务端为准（绑定之后邮箱号的 id 前缀不会变），没取回来前是 null */
  const [meState, setMe] = useState<AccountMe | null>(null)
  const [pendingState, setPending] = useState<PendingBind | null>(null)
  const [meLoadFailed, setMeLoadFailed] = useState(false)
  const [pendingLoadFailed, setPendingLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const me = userId ? meState : null
  const pending = userId ? pendingState : null
  const kind = me ? kindOf(me) : null
  const loadFailedText = [
    meLoadFailed && "账号资料",
    pendingLoadFailed && "待确认绑定",
  ]
    .filter(Boolean)
    .join("、")
  const isGuest = kind === "guest"
  /** 从 osu! 授权回来的结果：只在面板第一次打开时显示一次 */
  const [bindReturn] = useState(peekBindReturn)
  const [bindMessage, setBindMessage] = useState<Message | null>(() =>
    bindReturn?.result === "linked"
      ? { text: "已绑定 osu! 账号。去背包开神秘卡包，领取你的本体卡。" }
      : bindReturn?.result === "error"
        ? { text: bindErrorText(bindReturn.reason), error: true }
        : null
  )
  const [emailForm, setEmailForm] = useState({ email: "", password: "" })
  const [emailBusy, setEmailBusy] = useState(false)
  /** 绑定邮箱的表单默认收起，点了「绑定」才展开 */
  const [emailOpen, setEmailOpen] = useState(false)

  useEffect(() => {
    markBindReturnConsumed()
    if (bindReturn?.result === "linked") {
      emitDeskData("user")
      emitDeskData("packs")
    }
  }, [bindReturn])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    fetchMe(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setMeLoadFailed(false)
        setMe(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setMeLoadFailed(true)
      })
    fetchPendingBind(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setPendingLoadFailed(false)
        setPending(data.pending)
        if (bindReturn?.result === "choose" && !data.pending) {
          setBindMessage({
            text: "这次绑定的确认已经过期，请重新点一次绑定 osu!",
            error: true,
          })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPendingLoadFailed(true)
      })
    return () => controller.abort()
  }, [userId, bindReturn, reloadKey])

  const handleBindEmail = async () => {
    if (emailBusy) return
    setEmailBusy(true)
    setBindMessage(null)
    try {
      const res = await bindEmail(emailForm.email.trim(), emailForm.password)
      setEmailForm({ email: "", password: "" })
      setEmailOpen(false)
      setMe(await fetchMe())
      emitDeskData("user")
      playSfx("success")
      setBindMessage({
        text: `已绑定邮箱 ${res.email}，之后可以用它登录这个账号。`,
      })
    } catch (reason) {
      playSfx("error")
      setBindMessage({
        text: reason instanceof Error ? reason.message : "绑定邮箱失败",
        error: true,
      })
    } finally {
      setEmailBusy(false)
    }
  }

  const tabsChip = (
    <div className="ac-tabs">
      <HudTabs
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          if (next !== tab) playSfx("tab")
          setTab(next)
        }}
        label="账号页签"
        idPrefix="acct"
      />
    </div>
  )

  if (pending) {
    return (
      <DeskStage tag="账号" en="ACCOUNT" subtitle="确认绑定 osu! 账号">
        <div className="ac-bind">
          <BindChoice
            pending={pending}
            onResolved={(kept) => {
              setPending(null)
              setBindMessage({
                text:
                  kept === "keep-current"
                    ? "已绑定 osu! 账号，原来的 osu! 账号已封存。去背包开神秘卡包，领取你的本体卡。"
                    : "已切换到 osu! 账号，刚才的账号已封存。",
              })
              emitDeskData("user")
              emitDeskData("packs")
              emitDeskData("items")
              if (onBindResolved) {
                if (kept === "keep-current")
                  fetchMe()
                    .then(setMe)
                    .catch(() => undefined)
                onBindResolved(kept)
              }
            }}
            onClosed={(message) => {
              setPending(null)
              setBindMessage(message ? { text: message, error: true } : null)
            }}
            onStale={(message) => {
              // 先留着旧的对比（上面已标出失效），重新拉到的是当前真实的那次；拉回来没有了就在账号页提示
              setBindMessage({ text: message, error: true })
              setReloadKey((key) => key + 1)
            }}
          />
        </div>
      </DeskStage>
    )
  }

  const idText =
    publicId != null ? `#${String(publicId).padStart(6, "0")}` : userId
  const subtitle = !username
    ? "未登录"
    : kind
      ? KIND_TEXT[kind]
      : meLoadFailed
        ? "账号资料没读出来"
        : "正在读取……"

  return (
    <DeskStage tag="账号" en="ACCOUNT" subtitle={subtitle} actions={tabsChip}>
      {tab === "about" ? (
        <div
          id="acct-about"
          role="tabpanel"
          aria-labelledby="acct-tab-about"
          className="ac-about"
        >
          <AboutPanel />
        </div>
      ) : !username ? (
        <div
          id="acct-account"
          role="tabpanel"
          aria-labelledby="acct-tab-account"
          className="ac-about ac-login"
        >
          <HudLogin
            icon="account"
            title="还没登录"
            text="用 osu! 或邮箱登录后，抽到的卡都会绑定到你的账号。"
          >
            <a className="hud-btn" href="/login">
              用邮箱登录 / 注册
            </a>
          </HudLogin>
        </div>
      ) : (
        <section
          id="acct-account"
          role="tabpanel"
          aria-labelledby="acct-tab-account"
          className="ac"
          data-window-grip
        >
          {/* 左边：工作证和本体卡陈列在下凹的展示龛里；龛的空白处可以拖动整块板 */}
          <div className="ac-show" data-window-grip>
            {/* 挂绳工作证 */}
            <figure className="acct-badge" aria-label="我的工作证">
              <span className="acct-badge__strap" aria-hidden />
              <span className="acct-badge__clip" aria-hidden />
              <div className="acct-badge__card">
                <header className="acct-badge__band">
                  <b>CHOKE!</b>
                  <span>PLAYER</span>
                </header>
                <div className="acct-badge__avatar">
                  {avatarUrl && !avatarError ? (
                    <img
                      src={avatarUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => setFailedAvatar(avatarUrl)}
                    />
                  ) : (
                    username.slice(0, 1).toUpperCase()
                  )}
                </div>
                <b className="acct-badge__name" title={username}>
                  {username}
                </b>
                <span className="acct-badge__id">
                  CHOKE ID <b className="hud-num">{idText}</b>
                </span>
                <dl className="acct-badge__facts">
                  <div>
                    <dt>等级</dt>
                    <dd className="hud-num">
                      {level != null ? `Lv.${level}` : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>账号</dt>
                    <dd>
                      {kind ? KIND_SHORT[kind] : meLoadFailed ? "?" : "…"}
                    </dd>
                  </div>
                </dl>
                {(me?.osuId != null || me?.hasEmail) && (
                  <footer className="acct-badge__foot">
                    {me?.osuId != null && (
                      <a
                        href={`https://osu.ppy.sh/users/${me.osuId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        osu! 主页
                        <HudIcon name="external" />
                      </a>
                    )}
                    {me?.hasEmail && <span>已绑定邮箱</span>}
                  </footer>
                )}
              </div>
            </figure>

            {/* 本体卡：立在展台上，说明落在一张实底小卡上（压在龛里也读得清） */}
            <figure className="acct-hero">
              <figcaption className="acct-hero__label">我的本体卡</figcaption>
              <div className="acct-hero__stand">
                {hero ? (
                  <div className="acct-hero__face">
                    <GameCardFace card={toFace(hero)} />
                  </div>
                ) : (
                  <div className="acct-hero__face acct-hero__face--empty">
                    <HudIcon name="user" />
                  </div>
                )}
              </div>
              <div className="acct-hero__info">
                {hero ? (
                  <>
                    <b className="acct-hero__name" title={hero.name}>
                      {hero.name}
                    </b>
                    <span className="acct-hero__meta">
                      {rarityName(hero.rarity, getLocale())} · Lv.{hero.level}
                    </span>
                    <p className="acct-hero__note">
                      本体卡已绑定，抽到自己的镜像卡会单独记进卡册。
                    </p>
                  </>
                ) : (
                  <>
                    <b className="acct-hero__name">
                      {kind && kind !== "osu" ? "还没有本体卡" : "还没有获得"}
                    </b>
                    <p className="acct-hero__note">
                      {kind && kind !== "osu"
                        ? "本体卡来自 osu! 账号数据。在右边绑定 osu! 后会补发神秘卡包，开启就能领到。"
                        : "本体卡在背包的「神秘卡包」里。开启后才会进入卡册和桌面。"}
                    </p>
                    {kind === "osu" && (
                      <button
                        type="button"
                        className="hud-btn hud-btn--primary hud-btn--sm"
                        onClick={onOpenBackpack}
                      >
                        去背包开神秘卡包
                      </button>
                    )}
                  </>
                )}
              </div>
            </figure>
          </div>

          <aside className="acct-aside ac-side" aria-label="账号详情">
            <div className="ac-side__scroll">
              {loadFailedText && (
                <p className="acct-msg is-error" role="alert">
                  <HudIcon name="warn" />
                  <span>
                    读取失败：{loadFailedText}。部分信息可能显示为空。
                  </span>
                  <button
                    type="button"
                    className="hud-btn hud-btn--sm"
                    onClick={() => setReloadKey((key) => key + 1)}
                  >
                    重试
                  </button>
                </p>
              )}

              <section className="acct-sec">
                <HudSection icon="link" title="登录与绑定" />
                {isGuest && (
                  <HudReason tone="bad">
                    游客进度只存在这台设备上，绑定后换设备也能找回，进度保留。
                  </HudReason>
                )}
                <ul className="acct-binds">
                  <li className="acct-bind">
                    <span
                      className="acct-bind__icon acct-bind__icon--osu"
                      aria-hidden
                    >
                      osu!
                    </span>
                    <span className="acct-bind__text">
                      <b>osu! 账号</b>
                      <small>
                        {kind === "osu"
                          ? "已连接，市场可以买卖"
                          : "绑定后可用市场，并领取本体卡"}
                      </small>
                    </span>
                    {kind === "osu" ? (
                      <span className="acct-bind__ok">
                        <HudIcon name="check" /> 已连接
                      </span>
                    ) : (
                      kind && (
                        <a
                          className="hud-btn hud-btn--primary hud-btn--sm"
                          href="/auth/osu/bind"
                        >
                          绑定
                        </a>
                      )
                    )}
                  </li>
                  <li className="acct-bind">
                    <span className="acct-bind__icon" aria-hidden>
                      <HudIcon name="mail" />
                    </span>
                    <span className="acct-bind__text">
                      <b>邮箱登录</b>
                      <small>
                        {me?.hasEmail
                          ? "已绑定：换设备也能用邮箱和密码登录"
                          : "绑定后换设备也能用邮箱和密码登录"}
                      </small>
                    </span>
                    {me?.hasEmail ? (
                      <span className="acct-bind__ok">
                        <HudIcon name="check" /> 已绑定
                      </span>
                    ) : (
                      me && (
                        <button
                          type="button"
                          className="hud-btn hud-btn--sm"
                          aria-expanded={emailOpen}
                          onClick={() => setEmailOpen((open) => !open)}
                        >
                          {emailOpen ? "收起" : "绑定"}
                        </button>
                      )
                    )}
                  </li>
                </ul>
                {me && !me.hasEmail && emailOpen && (
                  <form
                    className="acct-email"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void handleBindEmail()
                    }}
                  >
                    <input
                      className="hud-input"
                      type="email"
                      autoComplete="email"
                      autoFocus
                      placeholder="邮箱"
                      aria-label="邮箱"
                      value={emailForm.email}
                      onChange={(event) =>
                        setEmailForm((f) => ({
                          ...f,
                          email: event.target.value,
                        }))
                      }
                    />
                    <input
                      className="hud-input"
                      type="password"
                      autoComplete="new-password"
                      placeholder="密码（至少 8 位）"
                      aria-label="密码"
                      value={emailForm.password}
                      onChange={(event) =>
                        setEmailForm((f) => ({
                          ...f,
                          password: event.target.value,
                        }))
                      }
                    />
                    <button
                      type="submit"
                      className="hud-btn hud-btn--sm hud-btn--primary"
                      disabled={
                        emailBusy ||
                        !emailForm.email.trim() ||
                        emailForm.password.length < 8
                      }
                    >
                      {emailBusy ? "绑定中…" : "绑定邮箱"}
                    </button>
                  </form>
                )}
                {bindMessage && (
                  <p
                    className={`acct-msg ${bindMessage.error ? "is-error" : "is-ok"}`}
                    role={bindMessage.error ? "alert" : "status"}
                  >
                    <HudIcon name={bindMessage.error ? "warn" : "check"} />
                    <span>{bindMessage.text}</span>
                  </p>
                )}
              </section>

              <AccountSettings />
            </div>

            <div className="acct-logout">
              {confirmLogout ? (
                <ConfirmBar
                  danger
                  confirmLabel="确认退出"
                  message={
                    isGuest
                      ? "退出登录？游客账号没有绑定 osu! 或邮箱，退出后可能找回不了这里的卡册和进度。"
                      : "退出登录？卡册和进度都保存在账号里，下次登录就能回来。"
                  }
                  onCancel={() => setConfirmLogout(false)}
                  onConfirm={() => {
                    playSfx("click")
                    setConfirmLogout(false)
                    onLogout?.()
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="hud-btn hud-btn--sm hud-btn--ghost acct-logout__btn"
                  onClick={() => setConfirmLogout(true)}
                >
                  <HudIcon name="logout" />
                  退出登录
                </button>
              )}
            </div>
          </aside>
        </section>
      )}
    </DeskStage>
  )
}
