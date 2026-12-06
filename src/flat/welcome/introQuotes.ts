import type { Locale } from "@/i18n/locale"

/**
 * 欢迎页开场帷幕对白配置。
 * 每次打开 `/` 点击进入时，会从这里随机挑一条（只有一条时固定显示那一条），
 * 并按字符逐字上升渐入。直接增删这里的字符串即可更换文案。
 */
export const WELCOME_INTRO_QUOTES: readonly string[] = [
  "「这一次，不在最后十秒 Choke。」",
  "「谱面还没结束，只是换了支队伍继续。」",
  "「七张牌已经就位，准备出发。」",
]

/** 英文版对白，和中文一一对应（顺序一致） */
export const WELCOME_INTRO_QUOTES_EN: readonly string[] = [
  "“This time, we don't Choke in the last ten seconds.”",
  "“The chart isn't over. We're just carrying on with a new squad.”",
  "“Seven cards are in place. Ready to head out.”",
]

export function pickWelcomeQuote(locale: Locale = "zh"): string {
  const list = locale === "en" ? WELCOME_INTRO_QUOTES_EN : WELCOME_INTRO_QUOTES
  if (list.length === 0) return "「这一次，不在最后十秒 Choke。」"
  return list[Math.floor(Math.random() * list.length)]!
}
