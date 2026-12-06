import { useSyncExternalStore } from "react"

/**
 * 界面语言。存在本机，默认中文。
 * 切换时写 <html lang>，并通知所有订阅的组件重新渲染。
 */
export type Locale = "zh" | "en"

export const LOCALES: readonly Locale[] = ["zh", "en"]
export const LOCALE_LABELS: Record<Locale, string> = { zh: "中文", en: "English" }

const KEY = "choke:locale"
const EVENT = "choke:locale-change"

function readLocale(): Locale {
  try {
    const raw = localStorage.getItem(KEY)
    return raw === "en" ? "en" : "zh"
  } catch {
    return "zh" /* 隐私模式等读不到时按默认 */
  }
}

export function getLocale(): Locale {
  return readLocale()
}

export function applyLocale() {
  document.documentElement.lang = readLocale() === "en" ? "en" : "zh-CN"
}

export function setLocale(next: Locale) {
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* ignore */
  }
  applyLocale()
  window.dispatchEvent(new CustomEvent(EVENT))
}

function subscribe(notify: () => void) {
  window.addEventListener(EVENT, notify)
  window.addEventListener("storage", notify)
  return () => {
    window.removeEventListener(EVENT, notify)
    window.removeEventListener("storage", notify)
  }
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, readLocale, () => "zh")
}
