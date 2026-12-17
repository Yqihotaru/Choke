import { useEffect, useState } from "react"
import { GiCardPickup, GiCrossedSwords, GiUpgrade } from "react-icons/gi"
import { LuGift } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { onboard } from "@/desk/session/api"
import { startTutorial } from "@/tutorial/store"

import { Brand } from "../welcome/chrome"
import "./flat-onboard.css"

const STEPS = [
  { icon: GiCardPickup, text: "开新手卡包，收下第一批卡" },
  { icon: GiUpgrade, text: "在卡册里看看一张卡怎么养成" },
  { icon: GiCrossedSwords, text: "带着队伍去远征，打完序章" },
] as const

/** 领到礼包后等账号刷新（组件被换掉）这么久还没动静，就给「重新进入」 */
const ENTER_TIMEOUT_MS = 6000

/**
 * 新玩家的第一站（已登录、还没领新手礼包）：欢迎 + 领取新手礼包。
 * 领到后刷新账号并开始扁平新手引导；不分设备，手机上也在这里完成，不再送去拟物桌面。
 */
export function FlatOnboard({
  username,
  refreshError,
  onDone,
}: {
  username: string
  /** 账号刷新（/auth/me）失败的原因；领到礼包后用它判断是不是卡在刷新上 */
  refreshError: string | null
  /** 领取成功：刷新账号和卡包库存（账号刷新成功后这个页面会被换掉） */
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 礼包已经到账，只差账号刷新；不能再点「领取」（会重复领），只能重新进入 */
  const [claimed, setClaimed] = useState(false)
  const [enterTimedOut, setEnterTimedOut] = useState(false)
  const stuck = claimed && (enterTimedOut || refreshError !== null)

  // 领到后等账号刷新：超时或刷新报错都给出重试入口，不一直停在「正在领取」
  useEffect(() => {
    if (!claimed || enterTimedOut) return
    const timer = window.setTimeout(
      () => setEnterTimedOut(true),
      ENTER_TIMEOUT_MS
    )
    return () => window.clearTimeout(timer)
  }, [claimed, enterTimedOut])

  const reenter = () => {
    setEnterTimedOut(false)
    onDone()
  }

  const claim = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onboard()
      playSfx("success")
      setClaimed(true)
      startTutorial()
      onDone()
    } catch (reason) {
      playSfx("error")
      setError(
        reason instanceof Error && reason.message
          ? `领取失败：${reason.message}`
          : "领取失败，请检查网络后重试"
      )
      setBusy(false)
    }
  }

  return (
    <main className="fob" id="flat-main">
      <section className="fob-card" aria-labelledby="fob-title">
        <Brand className="fob-brand" />
        <h1 id="fob-title" className="fob-title">
          欢迎，{username}
        </h1>
        <p className="fob-lead">
          Choke! 把 osu! 玩家做成卡牌：开包收卡、养成，再组队去远征。
          先领新手礼包，发牌员阿圈会带你走一遍，随时可以跳过。
        </p>
        <ol className="fob-steps">
          {STEPS.map(({ icon: Icon, text }) => (
            <li key={text}>
              <span className="fob-steps__icon" aria-hidden>
                <Icon />
              </span>
              {text}
            </li>
          ))}
        </ol>
        {error && (
          <p className="fob-error" role="alert">
            {error}
          </p>
        )}
        {stuck && (
          <p className="fob-error" role="alert">
            新手礼包已经到账，但账号信息没刷新出来
            {refreshError ? `（${refreshError}）` : ""}
            。点「重新进入」再试一次。
          </p>
        )}
        <div className="fob-actions">
          {claimed ? (
            <button
              type="button"
              className="arc-btn arc-btn--lg arc-btn--primary fob-claim"
              disabled={!stuck}
              data-sfx="none"
              onClick={reenter}
            >
              <LuGift aria-hidden />
              {stuck ? "重新进入" : "正在进入…"}
            </button>
          ) : (
            <button
              type="button"
              className="arc-btn arc-btn--lg arc-btn--primary fob-claim"
              disabled={busy}
              data-sfx="none"
              onClick={() => void claim()}
            >
              <LuGift aria-hidden />
              {busy ? "正在领取…" : error ? "重新领取" : "领取新手礼包"}
            </button>
          )}
          <a className="arc-btn arc-btn--ghost fl-desk-link" href="/home">
            改用拟物桌面
          </a>
        </div>
      </section>
    </main>
  )
}
