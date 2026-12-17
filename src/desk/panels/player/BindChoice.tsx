import { useState } from "react"

import { playSfx } from "@/audio/sfx"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import type { Rarity } from "@choke/shared/types"
import {
  ApiError,
  cancelBind,
  resolveBind,
  type AccountKind,
  type BindAccountSummary,
  type PendingBind,
} from "@/desk/session/api"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import { HudIcon } from "@/desk/hud/HudIcon"
import "@/desk/panels/player/account-panel.css"

type Choice = "keep-current" | "keep-osu"

/** 这页看的那次授权已经被别的标签页顶掉：不做任何操作，提示后让上层重新拉对比 */
const STALE_TEXT = "这次绑定已失效，请重新查看"

const isStale = (reason: unknown) =>
  reason instanceof ApiError && reason.code === "bind_attempt_stale"

const KIND_LABEL: Record<AccountKind, string> = {
  guest: "游客账号",
  email: "邮箱账号",
  osu: "osu! 账号",
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("zh-CN")

function SummaryBox({
  tag,
  account,
}: {
  tag: string
  account: BindAccountSummary
}) {
  const rarity = account.bestRarity
    ? rarityName(account.bestRarity as Rarity, getLocale())
    : "无"
  return (
    <>
      <span className="hud-chip">{tag}</span>
      <b className="bind-side__name">{account.username}</b>
      <span className="bind-side__kind">{KIND_LABEL[account.kind]}</span>
      <dl className="hud-facts">
        <div>
          <dt>玩家等级</dt>
          <dd>
            Lv.{account.level}
            {account.tutorialDone ? "" : "（引导未完成）"}
          </dd>
        </div>
        <div>
          <dt>卡牌数量</dt>
          <dd>{account.cardCount.toLocaleString("en-US")} 张</dd>
        </div>
        <div>
          <dt>最高品质</dt>
          <dd>{rarity}</dd>
        </div>
        <div>
          <dt>金币</dt>
          <dd>{account.coins.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>最后登录</dt>
          <dd>{formatDate(account.lastSeenAt)}</dd>
        </div>
        <div>
          <dt>创建时间</dt>
          <dd>{formatDate(account.createdAt)}</dd>
        </div>
      </dl>
    </>
  )
}

/**
 * 绑定的 osu! 号已经有进度：左边是现在登录的账号，右边是那个 osu! 号，两块玻璃并排二选一。
 * 不合并；落选的一边封存，登不上，所以每个选择都要二次确认。
 */
export function BindChoice({
  pending,
  onResolved,
  onClosed,
  onStale,
}: {
  pending: PendingBind
  /** 选定并执行成功；登录态已经换成留下来的账号 */
  onResolved: (kept: Choice) => void
  /** 取消了，或者待确认已经失效（过期 / 两边账号变了） */
  onClosed: (message?: string) => void
  /** 页面上这次授权已被新的授权覆盖：上层重新拉待确认，换成当前真实的对比 */
  onStale: (message: string) => void
}) {
  const [confirming, setConfirming] = useState<Choice | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { current, osu } = pending

  const stale = () => {
    playSfx("error")
    setConfirming(null)
    setError(STALE_TEXT)
    onStale(STALE_TEXT)
  }

  const run = async (choice: Choice) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await resolveBind(pending.attemptId, choice)
      playSfx("success")
      onResolved(choice)
    } catch (reason) {
      if (isStale(reason)) {
        stale()
        return
      }
      playSfx("error")
      const message = reason instanceof Error ? reason.message : "操作失败"
      if (
        reason instanceof ApiError &&
        (reason.code === "no_pending_bind" || reason.code === "bind_stale")
      ) {
        onClosed(message)
        return
      }
      setConfirming(null)
      setError(message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    if (busy) return
    setBusy(true)
    try {
      await cancelBind(pending.attemptId)
    } catch (reason) {
      // 别的标签页又授权了一次：这页的取消不能把新的也取消掉，换成新的对比给玩家看
      if (isStale(reason)) {
        setBusy(false)
        stale()
        return
      }
      // 其它失败也无所谓：待确认 10 分钟后自己过期
    }
    setBusy(false)
    onClosed()
  }

  const side = (
    choice: Choice,
    keep: BindAccountSummary,
    drop: BindAccountSummary
  ) => {
    const dropText =
      choice === "keep-current"
        ? `保留当前账号「${keep.username}」，并把 osu! 账号「${pending.osuUsername}」挂过来。原来的 osu! 账号「${drop.username}」（Lv.${drop.level}，${drop.cardCount} 张卡）会被封存，之后无法找回，进度不会合并。`
        : `保留 osu! 账号「${keep.username}」。当前账号「${drop.username}」（Lv.${drop.level}，${drop.cardCount} 张卡）会被封存，之后无法找回，进度不会合并。`
    return confirming === choice ? (
      <ConfirmBar
        danger
        busy={busy}
        confirmLabel="确认，另一边不要了"
        message={dropText}
        onCancel={() => setConfirming(null)}
        onConfirm={() => void run(choice)}
      />
    ) : (
      <button
        type="button"
        className="hud-btn hud-btn--primary hud-btn--block"
        disabled={busy || confirming !== null}
        onClick={() => {
          playSfx("click")
          setConfirming(choice)
        }}
      >
        保留这个账号
      </button>
    )
  }

  return (
    <section className="bind" data-hud-backdrop>
      <div className="bind-intro hud-plate">
        <HudIcon name="link" />
        <p>
          osu! 账号「{pending.osuUsername}」已经有进度了。两个账号
          <b>不能合并</b>，只能留一个，另一个会被封存。
        </p>
      </div>
      <div className="bind-sides">
        <div className="bind-side hud-plate">
          <SummaryBox tag="现在登录的账号" account={current} />
          {side("keep-current", current, osu)}
        </div>
        <span className="bind-sides__or" aria-hidden>
          二选一
        </span>
        <div className="bind-side hud-plate">
          <SummaryBox tag="已有的 osu! 账号" account={osu} />
          {side("keep-osu", osu, current)}
        </div>
      </div>
      <footer className="bind-foot hud-plate">
        {error && (
          <p className="bind-foot__error" role="alert">
            <HudIcon name="warn" />
            {error}
          </p>
        )}
        <p>
          封存：不会删除，只是登不上。邮箱和 osu!
          号会释放出来，在售的挂单自动下架并退押金，进行中的出征会放弃。这次确认
          10 分钟内有效（到{" "}
          {new Date(pending.expiresAt).toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          })}
          ）。
        </p>
        <button
          type="button"
          className="hud-btn hud-btn--ghost hud-btn--sm"
          disabled={busy}
          onClick={() => void cancel()}
        >
          先不绑定了
        </button>
      </footer>
    </section>
  )
}
