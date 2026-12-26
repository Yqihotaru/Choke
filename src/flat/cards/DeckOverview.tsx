import {
  useDeferredValue,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react"
import {
  LuCircleAlert,
  LuCircleCheck,
  LuCircleDashed,
  LuEraser,
  LuLoaderCircle,
  LuSwords,
  LuWandSparkles,
} from "react-icons/lu"

import type { Element, Job } from "@/card/types"
import type { CardFilter } from "@/desk/panels/cards/cardFilter"
import { toFace } from "@/desk/session/api"
import {
  BattleStats,
  ElementCoverage,
  JobMix,
  TeamChips,
  TeamPoster,
  TeamPower,
  TeamPowerSplit,
} from "@/flat/team/TeamParts"
import { summarizeTeam, type TeamSummary } from "@/flat/team/teamSummary"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"

import { DeckCheckup } from "./DeckCheckup"
import type { DeckCards } from "./deckSave"
import "./deck-overview.css"

/** 第 1–7 位是主力，后面 7 位是替补 */
export const MAIN_SIZE = 7

export function summarizeDeck(cards: DeckCards): TeamSummary {
  const facesOf = (list: DeckCards) =>
    list.filter((card) => card !== null).map(toFace)
  return summarizeTeam(
    facesOf(cards.slice(0, MAIN_SIZE)),
    facesOf(cards.slice(MAIN_SIZE))
  )
}

/** 每块板的标题：斜杠 + 名字，后面可以跟计数 */
export function ZoneTitle({
  id,
  label,
  children,
}: {
  id: string
  label: string
  children?: ReactNode
}) {
  return (
    <div className="deck-zone__title">
      <i className="deck-zone__bar" aria-hidden />
      <h2 id={id}>{label}</h2>
      {children}
    </div>
  )
}

export type SaveState = "saving" | "failed" | "saved" | "idle"

/** 保存状态小签：宽屏压在海报右上角，窄屏在操作条里 */
export function DeckSaveTag({
  state,
  savedAt,
}: {
  state: SaveState
  /** 服务端最近一次保存的时间（ISO） */
  savedAt: string | null
}) {
  const t = useT()
  const locale = useLocale()
  const time =
    state === "saved" && savedAt
      ? new Date(savedAt).toLocaleTimeString(
          locale === "en" ? "en-US" : "zh-CN",
          { hour: "2-digit", minute: "2-digit" }
        )
      : null
  return (
    <span className="deck-save" data-state={state} role="status">
      {state === "saved" ? (
        <LuCircleCheck aria-hidden />
      ) : state === "failed" ? (
        <LuCircleAlert aria-hidden />
      ) : state === "saving" ? (
        <LuLoaderCircle className="deck-spin" aria-hidden />
      ) : (
        <LuCircleDashed aria-hidden />
      )}
      {time && savedAt ? (
        <>
          {t("deck.saved")}
          <time className="arc-num" dateTime={savedAt}>
            {time}
          </time>
        </>
      ) : (
        t(
          state === "saving"
            ? "deck.saving"
            : state === "failed"
              ? "deck.unsaved"
              : "deck.notSaved"
        )
      )}
    </span>
  )
}

/** 自动填满、清空、进入练习战：宽屏在右栏底部，窄屏在主卡组下面的操作条里 */
export function DeckActions({
  empty,
  full,
  filling,
  leaving,
  onFill,
  onClear,
  onBattle,
}: {
  /** 队里一张卡都没有 */
  empty: boolean
  full: boolean
  filling: boolean
  /** 正在存完改动、准备跳去练习战 */
  leaving: boolean
  onFill: () => void
  onClear: () => void
  onBattle: (event: ReactMouseEvent<HTMLAnchorElement>) => void
}) {
  const t = useT()
  const battle = (
    <>
      {leaving ? (
        <LuLoaderCircle className="deck-spin" aria-hidden />
      ) : (
        <LuSwords aria-hidden />
      )}
      <span className="deck-wide">{t("deck.battle.enter")}</span>
      <span className="deck-phone">{t("deck.battle.short")}</span>
    </>
  )
  return (
    <div className="deck-actions">
      <button
        type="button"
        className="arc-btn"
        disabled={full}
        aria-busy={filling || undefined}
        onClick={onFill}
      >
        {filling ? (
          <LuLoaderCircle className="deck-spin" aria-hidden />
        ) : (
          <LuWandSparkles aria-hidden />
        )}
        {t(filling ? "deck.fill.busy" : full ? "deck.fill.full" : "deck.fill")}
      </button>
      <button
        type="button"
        className="arc-btn arc-btn--danger"
        disabled={empty || filling}
        onClick={onClear}
      >
        <LuEraser aria-hidden />
        {t("deck.clear")}
      </button>
      {empty ? (
        <button
          type="button"
          className="arc-btn arc-btn--primary deck-actions__go"
          disabled
        >
          {battle}
        </button>
      ) : (
        <a
          className="arc-btn arc-btn--primary deck-actions__go"
          href="/battle?from=deck"
          aria-busy={leaving || undefined}
          onClick={onBattle}
        >
          {battle}
        </a>
      )}
    </div>
  )
}

/**
 * 队伍总览：头像海报、总战力、属性覆盖、职业构成、战斗属性（零件在 flat/team，和远征准备页共用）、卡组体检。
 * 点属性或职业 = 按它筛卡册，选中态直接读卡册的筛选条件。
 * status / actions 只在宽屏给：窄屏的保存状态和按钮在主卡组下面的操作条里，这里也就不再写总战力
 */
export function DeckOverview({
  cards,
  team,
  filter,
  covered,
  status,
  actions,
  onElement,
  onJob,
}: {
  cards: DeckCards
  team: TeamSummary
  filter: CardFilter
  /** 卡牌详情正盖在上面：键盘和读屏都不进来 */
  covered: boolean
  status?: ReactNode
  actions?: ReactNode
  onElement: (element: Element) => void
  onJob: (job: Job) => void
}) {
  const t = useT()
  const deferredTeam = useDeferredValue(team)

  return (
    <section
      className="deck-zone deck-overview team-panel"
      aria-labelledby="deck-overview-title"
      inert={covered}
    >
      <div className="deck-overview__scroll">
        <TeamPoster cards={cards.slice(0, MAIN_SIZE)} />
        <div className="deck-overview__top">
          <div className="deck-overview__title">
            <ZoneTitle id="deck-overview-title" label={t("deck.overview")} />
            {status}
          </div>
          <div className="deck-overview__power">
            {actions && <TeamPower team={team} label={t("deck.power")} />}
            <TeamChips team={team} />
          </div>
          <TeamPowerSplit team={team} mainLabel={t("deck.slot.mainLabel")} />
        </div>
        <ElementCoverage
          team={team}
          selected={filter.element}
          onSelect={onElement}
        />
        <JobMix team={team} titled selected={filter.job} onSelect={onJob} />
        <BattleStats team={deferredTeam} titled />
        <DeckCheckup team={deferredTeam} />
      </div>
      {actions && <div className="deck-overview__foot">{actions}</div>}
    </section>
  )
}
