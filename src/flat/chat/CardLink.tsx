import type { CSSProperties, MouseEvent } from "react"

import type { Job, Rarity } from "@choke/shared/types"

import { JOB_LABEL } from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { navigate } from "@/flat/router"
import { useLocale, type Locale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"

import { cardLinkPath } from "./card-link"

/** 卡片链接要显示的几项：消息里的快照、卡面详情接口的返回都能凑出来 */
export interface CardLinkData {
  uuid: string
  name: string
  rarity: Rarity
  /** 早期发出的消息没有职业，缺了就不显示这一项 */
  job?: Job | undefined
  level: number
}

/** 名称 · 稀有度（全称）· 职业 · 等级 */
export function cardLinkLabel(card: CardLinkData, locale: Locale): string {
  return [
    card.name,
    rarityName(card.rarity, locale),
    card.job ? (JOB_LABEL[card.job] ?? card.job) : null,
    `Lv.${card.level}`,
  ]
    .filter(Boolean)
    .join(" · ")
}

/**
 * 聊天里的卡片分享：一条带下划线、稀有度颜色的超链接，点开是这张卡的卡面详情页。
 * plain 用在输入框上方的预览，只是长得一样，不能点。
 */
export function CardLink({ card, plain = false }: { card: CardLinkData; plain?: boolean }) {
  const locale = useLocale()
  const style = { "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties
  const label = cardLinkLabel(card, locale)
  if (plain) {
    return (
      <span className="chat-card-link" data-rarity={card.rarity} style={style}>
        {label}
      </span>
    )
  }
  const path = cardLinkPath(card.uuid)
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    // 带修饰键或非左键时交给浏览器（新标签页打开等）
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(path)
  }
  return (
    <a className="chat-card-link" data-rarity={card.rarity} style={style} href={path} onClick={open}>
      {label}
    </a>
  )
}
