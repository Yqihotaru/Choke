import { useState, type CSSProperties, type MouseEvent } from "react"

import { LuArrowUpRight, LuSparkles } from "react-icons/lu"
import type { ChatCardSnapshot } from "@choke/shared/chat"

import { JOB_LABEL, starStates } from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { useLocale, type Locale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"

import { cardLinkPath } from "./card-link"

/** 卡片链接要显示的几项：消息里的快照、卡面详情接口的返回都能凑出来 */
export type CardLinkData = Omit<
  ChatCardSnapshot,
  "skillRefs" | "foilEffect" | "serial"
> & {
  serial?: number | undefined
}

/** 名称 · 稀有度（全称）· 职业 · 等级 */
export function cardLinkLabel(card: CardLinkData, locale: Locale): string {
  return card.name + " · " + cardDetails(card, locale)
}

function cardDetails(card: CardLinkData, locale: Locale) {
  return [
    rarityName(card.rarity, locale),
    card.job ? (JOB_LABEL[card.job] ?? card.job) : null,
    `Lv.${card.level}`,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** 分享只用发送时快照。核对链接时用详情里的同一组字段。 */
export function CardLink({
  card,
  plain = false,
  onInspect,
}: {
  card: CardLinkData
  plain?: boolean
  onInspect?: (card: CardLinkData) => void
}) {
  const locale = useLocale()
  const [broken, setBroken] = useState<string | null>(null)
  const art = card.art && card.art !== broken ? card.art : null
  const stars = starStates({
    constellation: card.constellation,
    isHero: card.cardId.startsWith("hero-"),
  })
  const bp = card.bp?.toLocaleString("en-US")
  const label = [
    cardLinkLabel(card, locale),
    `命座 ${card.constellation}`,
    bp && `战力 ${bp}`,
    card.foil && "闪卡",
    card.serial && `#${card.serial}`,
  ]
    .filter(Boolean)
    .join(" · ")
  const props = {
    className: "chat-card-link",
    "data-rarity": card.rarity,
    "data-foil": card.foil || undefined,
    style: { "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties,
    title: label,
  }
  const summary = (
    <>
      <span className="chat-card-art" aria-hidden>
        {art ? (
          <img
            src={art}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBroken(art)}
          />
        ) : (
          <b>{Array.from(card.name)[0]?.toUpperCase()}</b>
        )}
        {card.foil && (
          <em>
            <LuSparkles />
            闪卡
          </em>
        )}
        {!!card.serial && <small>#{card.serial}</small>}
      </span>
      <span className="chat-card-summary">
        <b>{card.name}</b>
        <small>{cardDetails(card, locale)}</small>
        <span
          className="chat-card-stars"
          aria-label={`命座 ${card.constellation}`}
        >
          {stars.map((state, i) => (
            <i key={i} data-state={state}>
              ★
            </i>
          ))}
        </span>
        {bp && (
          <span className="chat-card-power">
            战力 <strong>{bp}</strong>
          </span>
        )}
      </span>
      {!plain && <LuArrowUpRight aria-hidden />}
    </>
  )
  if (plain)
    return (
      <span {...props} role="img" aria-label={label}>
        {summary}
      </span>
    )
  const path = cardLinkPath(card.uuid)
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    // 带修饰键或非左键时交给浏览器（新标签页打开等）
    if (
      !onInspect ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    onInspect(card)
  }
  return (
    <a
      {...props}
      href={path}
      onClick={open}
      aria-haspopup="dialog"
      aria-label={`${label}，查看卡牌详情`}
    >
      {summary}
    </a>
  )
}
