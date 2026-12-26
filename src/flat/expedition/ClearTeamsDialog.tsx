import { memo, useCallback, useId, useMemo, useState, type CSSProperties } from "react"
import { LuChevronDown } from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import type { PoolRow as Row } from "@/desk/expedition/poolRows"
import { fetchClearTeams, type MapListing } from "@/expedition/api"
import { Stars } from "@/expedition/Stars"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { formatAgo, useNow } from "@/flat/ui/time"
import { useResource } from "@/flat/ui/useResource"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import {
  BASE_AP_MAX,
  MAX_SLOTS,
  UPGRADED_AP_MAX,
  cardAllowed,
  type ExpeditionAllocation,
} from "@choke/shared/expedition-points"
import { mapStarTier } from "@choke/shared/expedition/loot"
import type { ClearTeam, ClearTeamCard } from "@choke/shared/expedition/view"

import "./clear-teams.css"

type Tab = "mine" | "others"
type RowsById = ReadonlyMap<number, Row>
type Translate = ReturnType<typeof useT>

/** 一张卡套用不了的原因；同一支队伍里按这个顺序汇总 */
const CARD_ISSUES = ["missing", "absent", "listed", "busy", "rarity"] as const
type CardIssue = (typeof CARD_ISSUES)[number]

/** 压在卡面上的短标 */
const ISSUE_BADGE: Record<CardIssue, MessageKey> = {
  missing: "clearTeams.badge.missing",
  absent: "clearTeams.badge.unusable",
  listed: "prep.badge.listed",
  busy: "prep.badge.busy",
  rarity: "clearTeams.badge.unusable",
}

/** 「套用」旁边的原因 */
const ISSUE_REASON: Record<CardIssue, MessageKey> = {
  missing: "clearTeams.reason.missing",
  absent: "clearTeams.reason.absent",
  listed: "clearTeams.reason.listed",
  busy: "clearTeams.reason.busy",
  rarity: "prep.reason.rarity",
}

/** 按查看者自己的实例检查；没有可用实例时，按卡种检查是否有挂单或交易中的同款 */
function cardIssue(card: ClearTeamCard, allocation: ExpeditionAllocation, byId: RowsById, listedCardIds: ReadonlySet<string>): CardIssue | null {
  if (card.ownedUserCardId === null) return listedCardIds.has(card.face.id) ? "listed" : "missing"
  const own = byId.get(card.ownedUserCardId)
  if (!own) return "absent"
  if (own.row.listed === true) return "listed"
  if (own.row.locked === true) return "busy"
  return cardAllowed(allocation, { rarity: own.row.rarity, isHero: own.isHero }) ? null : "rarity"
}

/** 服务端的点数原因是中文，认得出的句子换成当前语言，别的原样给 */
function allocationReason(problem: string, t: Translate): string {
  const match = /^点数不够：需要 (\d+)，当前 (\d+)$/.exec(problem)
  return match ? t("clearTeams.reason.points", { cost: match[1], points: match[2] }) : problem
}

/** 这支队伍现在套用不了的全部原因；能套用是空数组 */
function teamProblems(team: ClearTeam, byId: RowsById, listedCardIds: ReadonlySet<string>, maxSlots: number, t: Translate): string[] {
  const issues = team.cards.map((card) => cardIssue(card, team.allocation, byId, listedCardIds))
  const problems = CARD_ISSUES.flatMap((kind) => {
    const n = issues.filter((issue) => issue === kind).length
    return n > 0 ? [t(ISSUE_REASON[kind], { n })] : []
  })
  if (team.allocationProblem) problems.push(allocationReason(team.allocationProblem, t))
  if (team.allocation.slots > maxSlots) problems.push(t("prep.slot.capTitle", { n: maxSlots }))
  return problems
}

/** 卡位列数：首发几列、替补几列，中间由样式隔开 */
const lineupVars = (slots: number, total: number) =>
  ({ "--slots": slots, "--bench": Math.max(1, total - slots) }) as CSSProperties

function ClearedAgo({ iso }: { iso: string }) {
  const now = useNow(60_000)
  const locale = useLocale()
  const at = new Date(iso)
  return (
    <time dateTime={iso} title={at.toLocaleString(locale === "en" ? "en-US" : "zh-CN")}>
      {formatAgo(now - at.getTime())}
    </time>
  )
}

/** 整队卡面。卡面重，展开或弹确认时不跟着重画 */
const TeamCards = memo(function TeamCards({ team, byId, listedCardIds }: { team: ClearTeam; byId: RowsById; listedCardIds: ReadonlySet<string> }) {
  const t = useT()
  const { slots } = team.allocation
  return (
    <ol className="xp-clear__cards" style={lineupVars(slots, team.cards.length)}>
      {team.cards.map((card, i) => {
        const bench = i >= slots
        const issue = cardIssue(card, team.allocation, byId, listedCardIds)
        return (
          <li
            key={card.userCardId}
            className={bench ? "is-bench" : undefined}
            data-bench-start={i === slots || undefined}
            data-issue={issue ?? undefined}
          >
            <GameCardFace card={card.face} />
            <span className="xp-clear__role">
              {bench ? t("prep.role.bench", { n: i - slots + 1 }) : t("prep.role.main", { n: i + 1 })}
            </span>
            {issue && <span className="xp-clear__issue">{t(ISSUE_BADGE[issue])}</span>}
          </li>
        )
      })}
    </ol>
  )
})

function TeamFights({ id, team }: { id: string; team: ClearTeam }) {
  const nameOf = new Map(team.cards.map((card) => [card.userCardId, card.face.name]))
  return (
    <ol id={id} className="xp-clear__fights">
      {team.fights.map((fight) => (
        <li key={fight.nodeId}>
          <b>{fight.enemyName}</b>
          <ol>
            {fight.lineup.map((cardId, i) => (
              <li key={cardId}>
                <span className="xp-clear__num">{i + 1}</span>
                {nameOf.get(cardId) ?? "?"}
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  )
}

function TeamRow({
  team,
  maxStars,
  maxSlots,
  byId,
  listedCardIds,
  onApply,
}: {
  team: ClearTeam
  maxStars: number
  maxSlots: number
  byId: RowsById
  listedCardIds: ReadonlySet<string>
  onApply: (team: ClearTeam) => void
}) {
  const t = useT()
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const nameId = useId()
  const fightsId = useId()
  const reasonId = useId()
  const problems = teamProblems(team, byId, listedCardIds, maxSlots, t)
  const blocked = problems.length > 0
  const { slots, apUpgrade, maxRarity } = team.allocation
  return (
    <li className="xp-clear__team" aria-labelledby={nameId}>
      <div className="xp-clear__info">
        <div className="xp-clear__who">
          <h3 id={nameId}>{team.username}</h3>
          {maxStars > 0 && <Stars got={mapStarTier(team.stars, maxStars)} total={3} />}
          <ClearedAgo iso={team.clearedAt} />
          {team.outdated && <span className="xp-clear__old">{t("clearTeams.outdated")}</span>}
        </div>
        <dl className="xp-clear__alloc">
          <div>
            <dt>{t("prep.slider.slots")}</dt>
            <dd>{slots}</dd>
          </div>
          <div>
            <dt>{t("prep.slider.ap")}</dt>
            <dd>{apUpgrade ? UPGRADED_AP_MAX : BASE_AP_MAX}</dd>
          </div>
          <div>
            <dt>{t("prep.slider.rarity")}</dt>
            <dd>{rarityName(maxRarity, locale)}</dd>
          </div>
        </dl>
      </div>

      <TeamCards team={team} byId={byId} listedCardIds={listedCardIds} />

      <div className="xp-clear__actions">
        {blocked && (
          <p id={reasonId} className="xp-clear__reason">
            {problems.join(t("prep.clauseSep"))}
          </p>
        )}
        {team.fights.length > 0 && (
          <button
            type="button"
            className="arc-btn arc-btn--ghost arc-btn--sm xp-clear__toggle"
            aria-expanded={open}
            aria-controls={open ? fightsId : undefined}
            onClick={() => setOpen((value) => !value)}
          >
            {t("clearTeams.order")}
            <LuChevronDown aria-hidden />
          </button>
        )}
        <button
          type="button"
          className="arc-btn arc-btn--primary arc-btn--sm"
          disabled={blocked}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => onApply(team)}
        >
          {t("clearTeams.apply")}
        </button>
      </div>

      {open && <TeamFights id={fightsId} team={team} />}
    </li>
  )
}

/** 占位和真实的一行同高同列，读完不跳 */
function LoadingTeams({ slots, total }: { slots: number; total: number }) {
  const t = useT()
  return (
    <div className="xp-clear__list" role="status" aria-label={t("clearTeams.loading")}>
      {[0, 1, 2].map((row) => (
        <div key={row} className="xp-clear__team is-ghost" aria-hidden>
          <div className="xp-clear__info">
            <i />
            <i />
          </div>
          <div className="xp-clear__cards" style={lineupVars(slots, total)}>
            {Array.from({ length: total }, (_, i) => (
              <i key={i} data-bench-start={i === slots || undefined} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export interface ClearTeamsDialogProps {
  userId: string
  map: Pick<MapListing, "id" | "deckSize" | "maxSlots" | "maxStars">
  /** 查看者当前卡池，要已经读完：套用前按它查出征中、挂单和稀有度权限 */
  rows: readonly Row[]
  /** 准备页已经编了卡：套用前先确认会被替换 */
  hasLineup: boolean
  /** userCardIds 都是查看者自己的卡，先首发后替补 */
  onApply: (allocation: ExpeditionAllocation, userCardIds: number[]) => void
  onClose: () => void
}

/** 通关配队：看自己和别人打过这张图的队伍，一键套用。挂载时才请求，卸载或换图时取消 */
export function ClearTeamsDialog({ userId, map, rows, hasLineup, onApply, onClose }: ClearTeamsDialogProps) {
  const t = useT()
  const { notify } = useFlat()
  const load = useCallback((signal: AbortSignal) => fetchClearTeams(userId, map.id, signal), [userId, map.id])
  const { data, error, reload } = useResource(load)
  /** null = 玩家还没点过分段，读完再按有没有自己的记录决定 */
  const [picked, setPicked] = useState<Tab | null>(null)
  const [pending, setPending] = useState<ClearTeam | null>(null)
  const byId = useMemo(() => new Map(rows.map((r) => [r.row.userCardId, r])), [rows])
  const listedCardIds = useMemo(() => new Set(rows.flatMap(({ row, face }) => row.listed ? [face.id] : [])), [rows])
  const maxSlots = Math.min(MAX_SLOTS, map.maxSlots, map.deckSize)
  const tab = picked ?? (data ? (data.mine.length > 0 ? "mine" : "others") : null)
  const teams = data && tab ? data[tab] : null

  const commit = (team: ClearTeam) => {
    setPending(null)
    // 确认期间卡池可能变了，落手前再查一遍；不能套用时原因已经写在那一行的按钮旁边
    if (teamProblems(team, byId, listedCardIds, maxSlots, t).length > 0) return
    onApply(
      { ...team.allocation },
      team.cards.flatMap((card) => (card.ownedUserCardId === null ? [] : [card.ownedUserCardId])),
    )
    onClose()
    notify(t("clearTeams.applied", { name: team.username }), "success")
  }

  return (
    <>
      <FlatDialog title={t("clearTeams.title")} onClose={onClose} className="xp-clear">
        <div className="arc-seg arc-seg--block xp-clear__tabs" role="group" aria-label={t("clearTeams.title")}>
          {(["mine", "others"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="arc-seg__item"
              aria-pressed={tab === key}
              onClick={() => setPicked(key)}
            >
              {t(key === "mine" ? "clearTeams.tab.mine" : "clearTeams.tab.others")}
            </button>
          ))}
        </div>

        {/* 换分段时重新挂载，滚动位置回到顶上 */}
        <div key={tab ?? "loading"} className="xp-clear__scroll">
          {error !== null ? (
            <div className="xp-clear__state" role="alert">
              <p>{error}</p>
              <button type="button" className="arc-btn arc-btn--sm" onClick={reload}>
                {t("common.retry")}
              </button>
            </div>
          ) : !teams ? (
            <LoadingTeams slots={maxSlots} total={map.deckSize} />
          ) : teams.length === 0 ? (
            <p className="xp-clear__state">
              {t(tab === "mine" ? "clearTeams.empty.mine" : "clearTeams.empty.others")}
            </p>
          ) : (
            <ul className="xp-clear__list">
              {teams.map((team) => (
                <TeamRow
                  key={team.expeditionId}
                  team={team}
                  maxStars={map.maxStars}
                  maxSlots={maxSlots}
                  byId={byId}
                  listedCardIds={listedCardIds}
                  onApply={hasLineup ? setPending : commit}
                />
              ))}
            </ul>
          )}
        </div>
      </FlatDialog>

      {pending && (
        <FlatDialog title={t("clearTeams.replace.title")} onClose={() => setPending(null)}>
          <p className="xp-clear__replace">{t("clearTeams.replace.body", { name: pending.username })}</p>
          <div className="xp-clear__replace-actions">
            <button type="button" className="arc-btn" onClick={() => setPending(null)}>
              {t("clearTeams.replace.cancel")}
            </button>
            <button type="button" className="arc-btn arc-btn--primary" onClick={() => commit(pending)}>
              {t("clearTeams.replace.ok")}
            </button>
          </div>
        </FlatDialog>
      )}
    </>
  )
}
