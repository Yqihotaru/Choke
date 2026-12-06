import { ApiError } from "@/desk/session/api"
import { getLocale } from "@/i18n/locale"
import { translate, type MessageKey } from "@/i18n/messages"

/** 服务端按错误码返回；这里按码取译文，中文与服务端原文一致 */
const EXPEDITION_ERROR_KEYS: Record<string, MessageKey> = {
  no_deck: "expedition.err.noDeck",
  not_in_deck: "expedition.err.notInDeck",
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError && error.code && Object.hasOwn(EXPEDITION_ERROR_KEYS, error.code)) {
    return translate(getLocale(), EXPEDITION_ERROR_KEYS[error.code]!)
  }
  if (error instanceof ApiError || error instanceof Error) return error.message
  return translate(getLocale(), "util.error")
}

/** 离某个时刻还有多久，大白话：2 天 3 小时 / 5 小时 20 分 / 12 分钟 */
export function remainingText(iso: string, now = Date.now()): string {
  const locale = getLocale()
  const ms = new Date(iso).getTime() - now
  if (!Number.isFinite(ms) || ms <= 0) return translate(locale, "util.ended")
  const minutes = Math.floor(ms / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days > 0) return translate(locale, "util.days", { d: days, h: hours })
  if (hours > 0) return translate(locale, "util.hours", { h: hours, m: minutes % 60 })
  return translate(locale, "util.minutes", { m: Math.max(1, minutes) })
}

export const HOUR_MS = 3_600_000
export const endsWithinHour = (iso: string, now = Date.now()) => {
  const ms = new Date(iso).getTime() - now
  return ms > 0 && ms < HOUR_MS
}
