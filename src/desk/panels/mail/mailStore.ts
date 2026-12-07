import { useEffect, useSyncExternalStore } from "react"

import { playSfx } from "@/audio/sfx"
import { fetchMailSummary, type MailSummary } from "@/desk/session/api"

/**
 * 邮箱角标的共用统计：桌面顶栏的邮件按钮、扁平顶栏的邮箱按钮、邮件窗口读的是同一份。
 * 有人在看就每分钟问一次服务端；取回邮件列表、读信、领附件时直接写进来，不必再问。
 * 问回来的数比上次多了（来新邮件）响一声铃；第一次取到的只是现状，不响。
 */

const POLL_MS = 60_000

export const NO_SUMMARY: MailSummary = { unread: 0, claimable: 0, pinned: 0 }

/** 角标上的数：未读和待领取里多的那个 */
export const badgeOf = (summary: MailSummary) =>
  Math.max(summary.unread, summary.claimable)

interface State {
  owner: string | null
  summary: MailSummary
}

let state: State = { owner: null, summary: NO_SUMMARY }
/** 上一次问到的角标数；null = 还没问过，这次只记下现状 */
let known: number | null = null
/** 只采纳最后发出的那次询问 */
let seq = 0
/** 有几处在看：第一处开始轮询，最后一处离开时停 */
let watchers = 0
let timer: number | undefined
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => state

/** 写入最新统计；ring = 这是轮询问回来的，变多了要响铃 */
export function setMailSummary(
  owner: string,
  summary: MailSummary,
  ring = false
) {
  if (owner !== state.owner) return
  const count = badgeOf(summary)
  if (ring && known !== null && count > known) playSfx("notify")
  known = count
  state = { owner, summary }
  emit()
}

/** 在本地改一下统计（读了一封、读信失败退回去），不响铃 */
export function adjustMailSummary(
  owner: string,
  change: (summary: MailSummary) => MailSummary
) {
  if (owner !== state.owner) return
  setMailSummary(owner, change(state.summary))
}

/** 马上问一次服务端（远征结算这类会寄信的事之后调） */
export function refreshMailSummary() {
  const owner = state.owner
  if (!owner) return
  const mine = ++seq
  fetchMailSummary(owner)
    .then((next) => {
      if (mine === seq) setMailSummary(owner, next, true)
    })
    .catch(() => {})
}

const onVisible = () => {
  if (document.visibilityState === "visible") refreshMailSummary()
}

function watch(): () => void {
  watchers += 1
  if (watchers === 1) {
    refreshMailSummary()
    timer = window.setInterval(refreshMailSummary, POLL_MS)
    document.addEventListener("visibilitychange", onVisible)
  }
  return () => {
    watchers -= 1
    if (watchers > 0) return
    window.clearInterval(timer)
    document.removeEventListener("visibilitychange", onVisible)
  }
}

/** 邮箱统计；owner = null 表示不取（没登录、没解锁） */
export function useMailSummary(owner: string | null): MailSummary {
  useEffect(() => {
    if (!owner) return
    if (state.owner !== owner) {
      seq += 1
      known = null
      state = { owner, summary: NO_SUMMARY }
      emit()
      // 换了人：已经在轮询的话先替新的人问一次
      if (watchers > 0) refreshMailSummary()
    }
    return watch()
  }, [owner])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return snapshot.owner === owner ? snapshot.summary : NO_SUMMARY
}
