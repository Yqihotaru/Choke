import { memo, useId, useMemo, useState } from "react"
import { FiAlertTriangle, FiCheck } from "react-icons/fi"
import { LuChevronDown } from "react-icons/lu"

import { evaluateTeamCheckup } from "@/battle/teamCheckup"
import { HoverTip } from "@/components/HoverTip"
import type { PoolRow as Row } from "@/desk/expedition/poolRows"
import { DeckCheckup } from "@/flat/cards/DeckCheckup"
import type { TeamSummary } from "@/flat/team/teamSummary"
import { useT } from "@/i18n/messages"
import { lineupGaps, suggestLineupFix, type AutoCard, type LineupFix } from "@choke/shared/auto-lineup"

// 展开的职能和属性就是配队页那块，样式也用它的
import "@/flat/cards/deck-overview.css"

export const toAutoCard = (r: Row): AutoCard => ({
  key: r.row.userCardId,
  job: r.row.job,
  rarity: r.row.rarity,
  power: r.power,
  skillIds: r.skillIds,
})

/** 一条提醒；fix 是能直接换的那一手，null = 卡池里没有能补的，undefined = 不是换人能解决的 */
interface Issue {
  id: string
  text: string
  tip?: string
  fix?: LineupFix | null
  fixTip?: string
}

function IssueLine({ issue, onFix }: { issue: Issue; onFix: (fix: LineupFix) => void }) {
  const t = useT()
  const { fix } = issue
  return (
    <>
      <HoverTip className="xp-prep__check-tip" side="bottom" align="start" tip={issue.tip}>
        <span className="xp-prep__check-msg" tabIndex={issue.tip ? 0 : undefined}>
          <FiAlertTriangle aria-hidden />
          <span>{issue.text}</span>
        </span>
      </HoverTip>
      {fix && (
        <HoverTip side="bottom" tip={issue.fixTip}>
          <button type="button" className="xp-prep__check-fix" onClick={() => onFix(fix)}>
            {t("prep.check.fix")}
          </button>
        </HoverTip>
      )}
      {fix === null && (
        <HoverTip side="bottom" tip={t("prep.check.noFix")}>
          <span className="xp-prep__check-nofix" tabIndex={0}>
            {t("prep.check.noFix.short")}
          </span>
        </HoverTip>
      )}
    </>
  )
}

/**
 * 队伍体检：平时只占一行，写最要紧的一条提醒和职能齐了几种；展开看其余提醒，和配队页同一块的主动技能属性、五类角色。
 * 只提醒，不拦出发。首发没配满时不下结论。
 */
export const PrepCheck = memo(function PrepCheck({
  team,
  field,
  bench,
  slots,
  benchCap,
  pool,
  onFix,
}: {
  /** 和 field / bench 是同一队的汇总 */
  team: TeamSummary
  /** 按出发时的顺序：真正先上场的几张 */
  field: Row[]
  bench: Row[]
  slots: number
  benchCap: number
  /** 换人候选：稀有度够、没在售、没在出征的全部卡，不受卡册筛选影响 */
  pool: Row[]
  onFix: (fix: LineupFix) => void
}) {
  const t = useT()
  const moreId = useId()
  const [open, setOpen] = useState(false)
  const ready = field.length > 0 && field.length >= slots

  const issues = useMemo<Issue[]>(() => {
    if (!ready) return []
    const fieldCards = field.map(toAutoCard)
    const benchCards = bench.map(toAutoCard)
    const gaps = lineupGaps(fieldCards, benchCards)
    const poolCards = gaps.length > 0 ? pool.map(toAutoCard) : []
    const nameOf = (id: number) =>
      [...field, ...bench, ...pool].find((r) => r.row.userCardId === id)?.face.name ?? ""
    const list: Issue[] = gaps.map((gap) => {
      const fix = suggestLineupFix(poolCards, fieldCards, benchCards, gap.id)
      return {
        id: gap.id,
        text: t(`prep.check.${gap.id}`, { n: gap.count }),
        tip: t(`prep.check.${gap.id}.tip`, { n: gap.count }),
        fix,
        fixTip: fix ? t("prep.check.fix.tip", { out: nameOf(fix.outKey), in: nameOf(fix.inKey) }) : undefined,
      }
    })
    if (bench.length < benchCap)
      list.push({
        id: "bench",
        text: t("prep.check.benchShort", { n: bench.length, max: benchCap }),
        tip: t("prep.warn.benchShort", { n: bench.length, max: benchCap }),
      })
    return list
  }, [ready, field, bench, benchCap, pool, t])

  const { roles } = useMemo(() => evaluateTeamCheckup(team.main, team.bench), [team])
  const covered = t("prep.check.roles", {
    n: roles.filter((role) => role.presence !== "missing").length,
    total: roles.length,
  })
  const [first, ...rest] = issues

  return (
    <div className="xp-prep__check" role="group" aria-label={t("deck.checkup")}>
      <div className="xp-prep__check-line">
        {first ? (
          <IssueLine issue={first} onFix={onFix} />
        ) : ready ? (
          <span className="xp-prep__check-msg is-ok">
            <FiCheck aria-hidden />
            <span>{t("prep.check.ok")}</span>
          </span>
        ) : (
          <span className="xp-prep__check-msg is-idle">
            <span>{t("deck.checkup")}</span>
          </span>
        )}
        <button
          type="button"
          className="xp-prep__check-more"
          aria-expanded={open}
          aria-controls={open ? moreId : undefined}
          aria-label={rest.length > 0 ? `${covered}${t("prep.sep")}${t("prep.check.more", { n: rest.length })}` : covered}
          onClick={() => setOpen((value) => !value)}
        >
          {rest.length > 0 && <b className="arc-num">+{rest.length}</b>}
          <span className="arc-num">{covered}</span>
          <LuChevronDown aria-hidden />
        </button>
      </div>

      {open && (
        <div id={moreId} className="xp-prep__check-body">
          {rest.map((issue) => (
            <div key={issue.id} className="xp-prep__check-line">
              <IssueLine issue={issue} onFix={onFix} />
            </div>
          ))}
          <DeckCheckup team={team} />
        </div>
      )}
    </div>
  )
})
