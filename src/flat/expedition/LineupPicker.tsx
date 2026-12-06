import { useCallback, useMemo, useState, type CSSProperties } from "react"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { elementName, enemyTierName, kindLabel } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { nodeTitle } from "@/i18n/nodes"
import { describeStar } from "@choke/shared/battle/stars"
import { recommendText } from "@choke/shared/lineup"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { submitLineup } from "./api"
import { kindOf } from "./layout"
import {
  ELEMENT_COLOR,
  cardBattleStats,
  cardElementsOf,
  computeLineupHp,
  formatMult,
  hpTone,
} from "./metrics"
import { PickTile } from "./Prepare"
import { errorText } from "./util"
import "./prepare.css"

function ElementChip({ element, matched = false }: { element: string; matched?: boolean }) {
  const t = useT()
  return (
    <span className="xp-line__el" data-matched={matched || undefined}>
      <i style={{ "--c": ELEMENT_COLOR[element] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
      {elementName(element, t)}
      {matched && <em aria-hidden>✓</em>}
    </span>
  )
}

/** 战前选阵：VS 对峙情报双卡（我方实时真实 HP + 弱点覆盖 vs 敌方缩放后真实 HP）+ 上场槽位单卡 HP 贡献 */
export function LineupPicker({
  userId,
  view,
  onView,
  onBack,
}: {
  userId: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  onBack: () => void
}) {
  const t = useT()
  const battle = view.battle!
  const slots = view.allocation.slots
  const rows = useMemo(
    () =>
      view.pool
        .map((entry) => {
          const stats = cardBattleStats(entry.face, entry.userCardId)
          return {
            id: entry.userCardId,
            face: entry.face,
            power: battlePower(entry.face),
            hp: stats.hpContribution,
            elements: cardElementsOf(entry.face),
          }
        })
        .sort((a, b) => b.power - a.power || a.id - b.id),
    [view.pool],
  )

  const [picked, setPicked] = useState<number[]>(() => rows.slice(0, slots).map((r) => r.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const node = view.map.nodes[view.position]
  const { enemy, stars, summary } = battle.encounter
  const left = slots - picked.length
  const order = useMemo(() => new Map(picked.map((id, i) => [id, i + 1])), [picked])
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])

  const pickedRows = useMemo(
    () => picked.map((id) => byId.get(id)).filter((r): r is (typeof rows)[number] => r !== undefined),
    [byId, picked],
  )

  // 实时随选阵重算开场精确 HP（与进入 Fight 后 battle/types.ts 的 calcTeamHpMax 逐位一致）
  const teamHp = useMemo(
    () =>
      computeLineupHp(
        pickedRows.map((r) => r.face),
        battle.hpRatioStart,
      ),
    [battle.hpRatioStart, pickedRows],
  )
  const teamPower = useMemo(() => pickedRows.reduce((sum, r) => sum + r.power, 0), [pickedRows])
  const tone = hpTone(teamHp.pct)

  // 实时弱点覆盖检查
  const weaknessSet = useMemo(() => new Set<string>(enemy.weaknesses), [enemy.weaknesses])
  const teamElements = useMemo(() => {
    const set = new Set<string>()
    for (const r of pickedRows) {
      for (const el of r.elements) set.add(el)
    }
    return set
  }, [pickedRows])
  const coveredWeaknesses = useMemo(
    () => enemy.weaknesses.filter((el) => teamElements.has(el)),
    [enemy.weaknesses, teamElements],
  )

  const benchCount = Math.max(0, rows.length - picked.length)
  const goLabel =
    left > 0
      ? t("line.goShort", { n: left })
      : t("line.goEnter", { cur: teamHp.current.toLocaleString("en-US"), max: teamHp.max.toLocaleString("en-US") })

  const toggle = useCallback(
    (id: number) =>
      setPicked((current) => {
        if (current.includes(id)) return current.filter((x) => x !== id)
        return current.length >= slots ? current : [...current, id]
      }),
    [slots],
  )

  const go = async () => {
    setBusy(true)
    setError(null)
    try {
      onView(await submitLineup(userId, picked))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const hpMult = view.difficulty.hpMult
  const listSep = t("line.listSep")

  return (
    <div className="fl-page xp-prep xp-line">
      <header className="xp-prep__head">
        <button type="button" className="xp-prep__back" onClick={onBack}>
          ‹ {t("line.back")}
        </button>
        <h1 className="fl-page__title">{node ? nodeTitle(node.title, getLocale()) ?? kindLabel(kindOf(node), t) : t("line.title")}</h1>
        <p className="bk-note">{t("line.header", { total: rows.length, slots, bench: benchCount })}</p>
      </header>

      {/* 顶部 VS 对峙情报双卡 */}
      <section className="xp-line__vs" aria-label={t("line.vsAria")}>
        <div className="fl-card xp-line__side xp-line__side--ally">
          <div className="xp-line__side-head">
            <span className="xp-line__side-eyebrow">{t("line.allyEyebrow")}</span>
            <span className="xp-line__side-badge bk-num">{t("line.apCap", { v: battle.apMax })}</span>
          </div>
          <div className="xp-line__hp-hero">
            <strong className="bk-num">
              {pickedRows.length > 0
                ? `${teamHp.current.toLocaleString("en-US")} / ${teamHp.max.toLocaleString("en-US")} HP`
                : t("line.pickFirst")}
            </strong>
            <span className="bk-num">{teamHp.pct}%</span>
          </div>
          <div
            className="xp-meter"
            style={{ "--p": teamHp.pct } as CSSProperties}
            data-tone={tone}
            role="progressbar"
            aria-label={t("line.allyHpAria")}
            aria-valuemin={0}
            aria-valuemax={teamHp.max || 100}
            aria-valuenow={teamHp.current}
          />
          <div className="xp-line__ally-stats">
            <span>
              {t("line.squadPower")} <b className="bk-num">{teamPower.toLocaleString("en-US")} BP</b>
            </span>
            <span>
              {t("line.threatTier")} <b className="bk-num">{t("line.tier", { n: view.difficulty.tier })}</b>
            </span>
          </div>
          <div
            className="xp-line__coverage"
            data-state={
              enemy.weaknesses.length === 0
                ? "none"
                : coveredWeaknesses.length > 0
                  ? "hit"
                  : "miss"
            }
          >
            {enemy.weaknesses.length === 0 ? (
              <span>{t("line.noWeakness")}</span>
            ) : coveredWeaknesses.length > 0 ? (
              <span>
                {t("line.covered", { list: coveredWeaknesses.map((el) => elementName(el, t)).join(listSep) })}
              </span>
            ) : (
              <span>
                {t("line.uncovered", { list: enemy.weaknesses.map((el) => elementName(el, t)).join(" / ") })}
              </span>
            )}
          </div>
        </div>

        <div className="fl-card xp-line__side xp-line__side--foe">
          <div className="xp-line__side-head">
            <div className="xp-line__foe-title">
              <h2>{enemy.name}</h2>
              {enemy.title && <span className="bk-note">{enemy.title}</span>}
            </div>
            <span className="xp-line__tier" data-tier={enemy.tier}>
              {enemyTierName(enemy.tier, t)}
            </span>
          </div>
          <div className="xp-line__foe-hero">
            <strong className="bk-num xp-line__hp">
              {enemy.stats.hp.toLocaleString("en-US")} HP
            </strong>
            {hpMult > 1 && <span className="xp-line__mult bk-num">{t("line.threatMult", { m: formatMult(hpMult) })}</span>}
            <ElementChip element={enemy.element} />
          </div>
          <div className="xp-line__weak">
            <span className="xp-line__weak-label">{t("line.knownWeak")}</span>
            {enemy.weaknesses.length > 0 ? (
              enemy.weaknesses.map((el) => (
                <ElementChip key={el} element={el} matched={teamElements.has(el)} />
              ))
            ) : (
              <span className="bk-note">{t("line.none")}</span>
            )}
            {enemy.hiddenWeaknesses.length > 0 && (
              <span className="xp-line__hidden">{t("detail.hiddenWeak", { n: enemy.hiddenWeaknesses.length })}</span>
            )}
          </div>
          {summary && <p className="xp-line__summary">{summary}</p>}
          <p className="xp-line__rec">
            <b>{recommendText(battle.encounter.recommend)}</b>
          </p>
          {stars.length > 0 && (
            <ul className="xp-line__stars">
              {stars.map((cond, i) => {
                const { title, target } = describeStar(cond)
                return (
                  <li key={`${cond.type}-${i}`}>
                    <span className="xp-line__star-no" aria-hidden>
                      ★{i + 1}
                    </span>
                    <b>{title}</b>
                    <span>{target}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      {/* 上场槽位与出征卡池 */}
      <section className="fl-card xp-line__team" aria-label={t("line.lineupAria")}>
        <div className="fl-card__head">
          <h2 className="fl-card__title">{t("line.slotsTitle")}</h2>
          <span className="xp-prep__count" aria-live="polite">
            {t("line.picked")} <b className="bk-num">{picked.length} / {slots}</b> · {t("line.bench")}{" "}
            <b className="bk-num">{benchCount}</b> {t("line.cards")}
          </span>
        </div>
        <div className="xp-line__slots" style={{ "--n": slots } as CSSProperties} data-no-light>
          {Array.from({ length: slots }, (_, i) => {
            const id = picked[i]
            const r = id === undefined ? undefined : byId.get(id)
            return r ? (
              <div className="xp-line__slot-wrap" key={id}>
                <button
                  type="button"
                  className="xp-prep__mini xp-line__slot"
                  aria-label={t("line.slotAria", { i: i + 1, name: r.face.name })}
                  onClick={() => toggle(id)}
                >
                  <GameCardFace card={r.face} thumbnail />
                  <span className="xp-pick__order bk-num">{i + 1}</span>
                </button>
                <span className="xp-line__slot-hp bk-num">+{r.hp.toLocaleString("en-US")} HP</span>
              </div>
            ) : (
              <div className="xp-line__slot-wrap" key={`empty-${i}`}>
                <div className="bk-slot xp-line__slot" aria-label={t("line.slotEmptyAria", { i: i + 1 })}>
                  {i + 1}
                </div>
                <span className="xp-line__slot-hp is-empty">{t("line.emptySlot")}</span>
              </div>
            )
          })}
        </div>

        {error && (
          <p className="bk-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="bk-btn bk-btn--main bk-btn--block xp-prep__go"
          disabled={busy || left > 0}
          onClick={go}
        >
          {busy ? t("line.deploying") : goLabel}
        </button>
      </section>

      <section className="xp-prep__pool" aria-label={t("line.poolAria")}>
        <div className="xp-prep__tools">
          <div className="xp-prep__actions">
            <button
              type="button"
              className="bk-btn bk-btn--sm"
              onClick={() => setPicked(rows.slice(0, slots).map((r) => r.id))}
            >
              {t("line.autoBest")}
            </button>
            <button
              type="button"
              className="bk-btn bk-btn--sm bk-btn--ghost"
              disabled={picked.length === 0}
              onClick={() => setPicked([])}
            >
              {t("line.clear")}
            </button>
          </div>
          <span className="bk-note">{t("line.poolHint", { n: benchCount })}</span>
        </div>
        <div className="xp-pick" data-no-light>
          {rows.map((r) => (
            <PickTile
              key={r.id}
              id={r.id}
              face={r.face}
              power={r.power}
              hpContribution={r.hp}
              elements={r.elements}
              weaknesses={weaknessSet}
              order={order.get(r.id) ?? 0}
              full={picked.length >= slots}
              onToggle={toggle}
            />
          ))}
        </div>
      </section>

      <div className="xp-prep__bar">
        <div className="xp-prep__bar-info">
          <span>{t("line.openHp")}</span>
          <b className="bk-num">
            {teamHp.current.toLocaleString("en-US")}/{teamHp.max.toLocaleString("en-US")}
          </b>
          {error && <small className="xp-danger">{t("line.failed")}</small>}
        </div>
        <button type="button" className="bk-btn bk-btn--main" disabled={busy || left > 0} onClick={go}>
          {busy ? t("line.deploying") : left > 0 ? t("line.goShort", { n: left }) : t("detail.enter")}
        </button>
      </div>
    </div>
  )
}
