import { useEffect, useState } from "react"

import { battlePower } from "@/card/data"
import { fetchUserCards, toFace, type ApiDeck, type ApiUserCard } from "@/desk/session/api"
import { fetchExpeditionMaps, type MapListing } from "@/expedition/api"
import { computeRunHp } from "@/expedition/metrics"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { mapName } from "@/i18n/maps"
import { useT } from "@/i18n/messages"
import { BASE_SLOTS } from "@choke/shared/expedition-points"
import type { ExpeditionView } from "@choke/shared/expedition/view"
import { breakthroughCoinCost, expToNext, isHeroCardId, levelCap } from "@choke/shared/progression"

import { CompassIcon, PackIcon, UpgradeIcon } from "./bannerIcons"
import type { useCurrentExpedition } from "./ExpeditionCard"

const num = (value: number) => value.toLocaleString("en-US")

type NextStep =
  | { kind: "expedition"; view: ExpeditionView }
  | { kind: "upgrade"; card: ApiUserCard }
  | { kind: "packs" }
  /** map 是主线里能打、还没通关的第一章；都通关了或者没读出来是 null */
  | { kind: "chapter"; map: MapListing | null }

/** 经验池（加上卡里攒的）够升一级，突破要的金币也够；和服务端升级接口同一个口径 */
function canLevelUp(row: ApiUserCard, expPool: number, coins: number): boolean {
  const hero = isHeroCardId(row.id)
  if (row.level >= levelCap(hero)) return false
  return coins >= breakthroughCoinCost(row.level) && row.exp + expPool >= expToNext(row.level, row.rarity, hero)
}

/**
 * 主力只看战力最高的几张（不加槽时的上场张数）：取里面第一张能升级的。
 * 在售、锁在私下交易里的卡服务端不让注入经验，也带不出征，算不上主力，所以先排除再取前几名；
 * 满级和经验不够的仍是主力，不拿更弱的卡顶上来。远征中的卡服务端允许升级，不用排除。
 */
function pickUpgrade(cards: readonly ApiUserCard[], expPool: number, coins: number): ApiUserCard | null {
  return (
    cards
      .filter((row) => !row.listed)
      .map((row) => ({ row, power: battlePower(toFace(row)) }))
      .sort((a, b) => b.power - a.power)
      .slice(0, BASE_SLOTS)
      .find(({ row }) => canLevelUp(row, expPool, coins))?.row ?? null
  )
}

/**
 * 现在最该做的一件事，按顺序取第一个：继续远征 > 升级主力 > 开包 > 打下一章。
 * 主力取出战卡组（服务端保证里面没有在售的卡），没排卡组就取战力最高的几张。后面才用得到的数据，等前面几样都不成立了再读。
 * 还没读完是 null；某一样读失败就跳过它往后看。
 */
function useNextStep({ expedition, deck, deckReady, packTotal }: Props): NextStep | null {
  const { user, packs, packError } = useFlat()
  const userId = user.id
  const expPool = user.expPool ?? 0
  const [strongest, setStrongest] = useState<{ userId: string; rows: ApiUserCard[] } | null>(null)
  const [chapters, setChapters] = useState<{ userId: string; maps: MapListing[] } | null>(null)

  const current = expedition.status === "ready" ? expedition.current : null
  const free = expedition.status !== "loading" && current === null

  const deckCards = deck?.slots.flatMap(({ card }) => (card ? [card] : [])) ?? []
  const mains = deckCards.length > 0 ? deckCards : strongest?.userId === userId ? strongest.rows : null
  const mainsReady = expPool <= 0 || (deckReady && mains !== null)
  const upgrade = free && mainsReady && expPool > 0 ? pickUpgrade(mains ?? [], expPool, user.coins) : null

  const packsReady = packs !== null || packError !== null
  const maps = chapters?.userId === userId ? chapters.maps : null

  const needStrongest = free && expPool > 0 && deckReady && deckCards.length === 0
  useEffect(() => {
    if (!needStrongest) return
    const controller = new AbortController()
    // 多取一些：排在前面的可能正在售，排除之后还要够挑
    fetchUserCards(userId, { sort: "bp", order: "desc", limit: 24, signal: controller.signal })
      .then((page) => page.rows)
      .catch(() => [])
      .then((rows) => {
        if (!controller.signal.aborted) setStrongest({ userId, rows })
      })
    return () => controller.abort()
  }, [needStrongest, userId])

  const needChapters = free && mainsReady && upgrade === null && packsReady && packTotal === 0
  useEffect(() => {
    if (!needChapters) return
    const controller = new AbortController()
    fetchExpeditionMaps(userId, controller.signal)
      .catch(() => [])
      .then((list) => {
        if (!controller.signal.aborted) setChapters({ userId, maps: list })
      })
    return () => controller.abort()
  }, [needChapters, userId])

  if (current) return { kind: "expedition", view: current }
  if (!free || !mainsReady) return null
  if (upgrade) return { kind: "upgrade", card: upgrade }
  if (!packsReady) return null
  if (packTotal > 0) return { kind: "packs" }
  if (maps === null) return null
  // 和远征大厅默认选中的那一章同一个规则，点过去看到的就是它
  return { kind: "chapter", map: maps.find((m) => m.kind === "main" && m.startable && m.clears === 0) ?? null }
}

interface Props {
  expedition: ReturnType<typeof useCurrentExpedition>
  deck: ApiDeck | null
  /** 这次进首页的卡组读取已有结果（成功或失败） */
  deckReady: boolean
  /** 能在开包页开的卡包总数 */
  packTotal: number
}

/** 大厅唯一的粉色主按钮：告诉玩家接下来做什么，点了直接去。只在新手引导走完后显示 */
export function NextStepBanner(props: Props) {
  const { user } = useFlat()
  const t = useT()
  const step = useNextStep(props)

  // 始终是同一个链接元素，读完数据只换文字，不重播入场动画；读取中点了去远征页
  let to: string = FLAT_ROUTES.expedition
  let title = t("home.next.loading")
  let reason = ""
  let icon = <CompassIcon />
  if (step?.kind === "expedition") {
    const { view } = step
    const name = mapName(view.mapId, view.map.name)
    title = t("home.banner.continue")
    reason = view.atEnd
      ? t("home.next.atEnd", { name })
      : `${t("home.banner.inProgress", { name })}${t("home.banner.hp", { pct: computeRunHp(view).pct })}`
  } else if (step?.kind === "upgrade") {
    const { card } = step
    to = card.uuid ? `/cards/${card.uuid}` : FLAT_ROUTES.album
    title = t("home.next.upgrade")
    reason = t("home.next.upgradeWhy", { pool: num(user.expPool ?? 0), name: card.name, level: card.level })
    icon = <UpgradeIcon />
  } else if (step?.kind === "packs") {
    to = FLAT_ROUTES.packs
    title = t("home.showcase.goPacks")
    reason = t("home.next.packsWhy", { count: num(props.packTotal) })
    icon = <PackIcon />
  } else if (step?.kind === "chapter") {
    title = step.map ? t("home.next.chapter") : t("home.banner.start")
    reason = step.map ? mapName(step.map.id, step.map.name) : t("home.next.anyMap")
  }

  return (
    <Link className="arc-banner-btn arc-banner-btn--main" to={to} aria-busy={step === null || undefined}>
      <div className="arc-banner-btn__copy">
        <span className="arc-banner-btn__sub arc-next-why" title={reason || undefined}>
          <b className="arc-next-tag">{t("home.next.tag")}</b>
          {reason}
        </span>
        <h2 className="arc-banner-btn__title">{title}</h2>
      </div>
      <div className="arc-banner-btn__badge" aria-hidden>
        {icon}
      </div>
    </Link>
  )
}
