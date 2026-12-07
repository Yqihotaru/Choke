import { useCallback, useRef, useState } from "react"

import type { MailKind, MailView } from "@choke/shared/mail"

import { playSfx } from "@/audio/sfx"
import {
  claimAllMails,
  claimMail,
  deleteMail,
  fetchMails,
  pinMail,
  readMail,
  type MailBoxData,
} from "@/desk/session/api"
import { rewardText } from "@/desk/ui/Rewards"

import { adjustMailSummary, setMailSummary, useMailSummary } from "./mailStore"

/**
 * 邮件列表和对邮件的操作：扁平顶栏的邮箱弹层和桌面的邮件窗口共用。
 * 两边只是长相不同；读信、领附件、置顶、删除的规矩都在这里。
 */

const DAY_MS = 24 * 60 * 60 * 1000
const NO_MAILS: MailView[] = []

export const KIND_LABEL: Readonly<Record<MailKind, string>> = {
  system: "系统",
  expedition: "出征",
  reward: "奖励",
}

export function formatMailTime(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 离过期还有几天；置顶的不过期，返回 null */
export function daysLeft(mail: MailView, now: number): number | null {
  if (!mail.expiresAt) return null
  return Math.max(
    0,
    Math.ceil((new Date(mail.expiresAt).getTime() - now) / DAY_MS)
  )
}

/** 删不掉的原因；能删返回 null */
export function deleteBlocker(mail: MailView): string | null {
  if (mail.claimable) return "先收下附件才能删除"
  if (mail.pinned) return "先取消置顶才能删除"
  return null
}

type Notify = (text: string, kind?: "info" | "success" | "error") => void

export interface MailEnv {
  userId: string
  notify: Notify
  /** 领到金币、卡包、卡牌、经验后让外面刷新钱包和库存 */
  onGranted: () => void
}

export function useMail({ userId, notify, onGranted }: MailEnv) {
  const [data, setData] = useState<MailBoxData | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const seq = useRef(0)
  const summary = useMailSummary(userId)

  const fail = useCallback(
    (reason: unknown) => {
      playSfx("error")
      notify(reason instanceof Error ? reason.message : "操作失败", "error")
    },
    [notify]
  )

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const next = await fetchMails(userId)
      if (mine !== seq.current) return
      setData(next)
      setMailSummary(userId, next.summary)
      setNow(Date.now())
      setLoadError(null)
      setSelectedId((current) =>
        current !== null && next.mails.some((m) => m.id === current)
          ? current
          : null
      )
    } catch (reason) {
      if (mine !== seq.current) return
      setLoadError(reason instanceof Error ? reason.message : "邮件加载失败")
    }
  }, [userId])

  const mails = data?.mails ?? NO_MAILS
  const selected = mails.find((m) => m.id === selectedId) ?? null

  const markRead = (mailId: number, read: boolean) =>
    setData((prev) =>
      prev
        ? {
            ...prev,
            mails: prev.mails.map((m) =>
              m.id === mailId ? { ...m, read } : m
            ),
          }
        : prev
    )

  const select = (mail: MailView) => {
    if (mail.id !== selectedId) playSfx("paper")
    setSelectedId(mail.id)
    if (mail.read) return
    markRead(mail.id, true)
    adjustMailSummary(userId, (prev) => ({
      ...prev,
      unread: Math.max(0, prev.unread - 1),
    }))
    readMail(userId, mail.id).catch((reason: unknown) => {
      // 标记已读失败时退回未读并提示
      markRead(mail.id, false)
      adjustMailSummary(userId, (prev) => ({
        ...prev,
        unread: prev.unread + 1,
      }))
      fail(reason)
    })
  }

  /** 同一时间只做一件事；做成返回 true，失败已经提示过并重新取了列表 */
  const run = async (task: () => Promise<void>): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    try {
      await task()
      return true
    } catch (reason) {
      fail(reason)
      await load()
      return false
    } finally {
      setBusy(false)
    }
  }

  /** claimed：服务端收下了就马上调（不等重新取列表），桌面的邮件窗口拿它放飞奖励 */
  const claimOne = (mail: MailView, claimed?: () => void) =>
    run(async () => {
      await claimMail(userId, mail.id)
      playSfx("claim")
      claimed?.()
      notify(
        mail.lines.length > 0
          ? `收下了：${rewardText(mail.lines)}`
          : "附件已领取",
        "success"
      )
      onGranted()
      await load()
    })

  const claimAll = () =>
    run(async () => {
      const { claimed, failed } = await claimAllMails(userId)
      playSfx(claimed > 0 ? "claim" : "deny")
      const failNote =
        failed && failed.length > 0 ? `（${failed.length} 封跳过）` : ""
      notify(
        claimed > 0
          ? `已领取 ${claimed} 封邮件的附件${failNote}`
          : `没有可领取的附件${failNote}`,
        claimed > 0 ? "success" : "info"
      )
      if (claimed > 0) onGranted()
      await load()
    })

  const togglePin = (mail: MailView) =>
    run(async () => {
      await pinMail(userId, mail.id, !mail.pinned)
      playSfx(mail.pinned ? "unequip" : "stamp")
      await load()
    })

  const remove = (mail: MailView) =>
    run(async () => {
      await deleteMail(userId, mail.id)
      playSfx("tear")
      setSelectedId(null)
      await load()
    })

  return {
    data,
    mails,
    selected,
    summary,
    busy,
    loadError,
    now,
    pinLimit: data?.pinLimit ?? 20,
    load,
    select,
    claimOne,
    claimAll,
    togglePin,
    remove,
  }
}
