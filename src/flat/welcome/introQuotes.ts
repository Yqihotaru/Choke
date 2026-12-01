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

export function pickWelcomeQuote(): string {
  const list = WELCOME_INTRO_QUOTES
  if (list.length === 0) return "「这一次，不在最后十秒 Choke。」"
  return list[Math.floor(Math.random() * list.length)]!
}
