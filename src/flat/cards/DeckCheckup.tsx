import { memo, useMemo, type CSSProperties } from "react"

import {
  evaluateTeamCheckup,
  type RoleCheckId,
  type RolePresence,
} from "@/battle/teamCheckup"
import { ElementGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR } from "@/card/data"
import { HoverTip } from "@/components/HoverTip"
import type { TeamSummary } from "@/flat/team/teamSummary"
import { elementName } from "@/i18n/labels"
import { useT, type MessageKey } from "@/i18n/messages"
import { ELEMENT_CYCLE } from "@choke/shared/battle/config"

const ROLE_TEXT: Record<
  RoleCheckId,
  { label: MessageKey; missing: MessageKey }
> = {
  tank: { label: "deck.checkup.tank", missing: "deck.checkup.tank.missing" },
  interrupt: {
    label: "deck.checkup.interrupt",
    missing: "deck.checkup.interrupt.missing",
  },
  heavyHit: {
    label: "deck.checkup.heavyHit",
    missing: "deck.checkup.heavyHit.missing",
  },
  breaker: {
    label: "deck.checkup.breaker",
    missing: "deck.checkup.breaker.missing",
  },
  sustain: {
    label: "deck.checkup.sustain",
    missing: "deck.checkup.sustain.missing",
  },
}

/**
 * 卡组体检：主动技能覆盖了哪几种属性、五类角色齐不齐，主力和替补分开算。
 * 只提示，不拦保存，也不影响练习战。上面的「属性覆盖」数的是卡（含被动和物理），两处口径不同。
 */
export const DeckCheckup = memo(function DeckCheckup({
  team,
}: {
  team: TeamSummary
}) {
  const t = useT()
  const { elements, roles } = useMemo(() => {
    const main = evaluateTeamCheckup(team.main).coveredElements
    const all = evaluateTeamCheckup(team.main, team.bench)
    return {
      elements: ELEMENT_CYCLE.map((element) => {
        const state: RolePresence = main.has(element)
          ? "field"
          : all.coveredElements.has(element)
            ? "bench"
            : "missing"
        return { element, state }
      }),
      roles: all.roles,
    }
  }, [team])
  const empty = team.main.length + team.bench.length === 0

  const join = (names: string[]) => names.join(t("deck.stuck.sep"))
  const elementLines = (
    [
      ["field", "deck.checkup.main"],
      ["bench", "deck.checkup.bench"],
      ["missing", "deck.checkup.missing"],
    ] as const
  ).flatMap(([state, key]) => {
    const names = elements
      .filter((item) => item.state === state)
      .map(({ element }) => elementName(element, t))
    return names.length ? [t(key, { names: join(names) })] : []
  })

  return (
    <section
      className="team-stat deck-checkup"
      aria-labelledby="deck-checkup-title"
      data-empty={empty || undefined}
    >
      <div className="team-stat__head deck-checkup__head">
        <h3 id="deck-checkup-title">{t("deck.checkup")}</h3>
        <small>{t("deck.checkup.active")}</small>
        <HoverTip
          align="end"
          tip={elementLines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        >
          <span
            className="deck-checkup__els"
            role="img"
            tabIndex={0}
            aria-label={`${t("deck.checkup.active")} ${elementLines.join(" ")}`}
          >
            {elements.map(({ element, state }) => (
              <span
                key={element}
                className="deck-checkup__el"
                data-state={state}
                style={{ "--el": ELEMENT_COLOR[element] } as CSSProperties}
              >
                <ElementGlyph element={element} />
              </span>
            ))}
          </span>
        </HoverTip>
      </div>
      <div className="deck-checkup__roles">
        {roles.map(({ id, presence, fieldNames, benchNames }) => {
          const label = t(ROLE_TEXT[id].label)
          const lines =
            presence === "missing"
              ? [t(ROLE_TEXT[id].missing)]
              : [
                  ...(fieldNames.length
                    ? [t("deck.checkup.main", { names: join(fieldNames) })]
                    : []),
                  ...(benchNames.length
                    ? [t("deck.checkup.bench", { names: join(benchNames) })]
                    : []),
                ]
          return (
            <HoverTip
              key={id}
              block
              tip={lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            >
              <span
                className="deck-checkup__role"
                role="img"
                tabIndex={0}
                data-state={presence}
                aria-label={`${label} ${lines.join(" ")}`}
              >
                {label}
              </span>
            </HoverTip>
          )
        })}
      </div>
    </section>
  )
})
