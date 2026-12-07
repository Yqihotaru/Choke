import { useMemo, useRef, useState, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"
import { battlePower } from "@/card/data"
import { CardDragLayer } from "@/desk/shell/DragGhost"
import { submitLineup } from "@/flat/expedition/api"
import { describeStar } from "@choke/shared/battle/stars"
import { recommendText } from "@choke/shared/lineup"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { makeCardSlots, placeCard, removeCard } from "./cardSlots"
import { initialLineup, saveLineup } from "./memory"
import {
  ELEMENT_COLOR,
  ELEMENT_LABEL,
  cardBattleStats,
  cardElementsOf,
  computeLineupHp,
  formatMult,
  hpTone,
} from "@/flat/expedition/metrics"
import { PickCard, PickSlots, usePickLineup, type PickCardInfo } from "./PickBoard"
import { enemyTierLabel, errorText, titleOf } from "./util"
import "./lineup.css"

const elementName = (element: string) => ELEMENT_LABEL[element] ?? element

function ElementChip({ element, matched = false }: { element: string; matched?: boolean }) {
  return (
    <span className="xp-line__el" data-matched={matched || undefined}>
      <i style={{ "--c": ELEMENT_COLOR[element] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
      {elementName(element)}
      {matched && <em aria-hidden>✓</em>}
    </span>
  )
}

/**
 * 战前布阵：上面敌我对峙情报，中间上场槽位，下面这次带出来的卡。
 * - 第一场空着让玩家自己配；之后默认摆上一场的阵容（只记这一局，见 memory.ts）。
 * - 卡池拖到槽：空槽补上、有卡的槽换下去；槽之间拖：交换；槽里拖回卡池：下场。点一下也能上 / 下。
 */
export function LineupPicker({
  userId,
  view,
  onView,
  onBack,
  onBusyChange,
  className,
}: {
  userId: string
  view: ExpeditionView
  onView: (view: ExpeditionView) => void
  onBack: () => void
  onBusyChange?: (busy: boolean) => void
  className?: string
}) {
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
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])

  const [picked, setPicked] = useState(() => initialLineup(userId, view))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  usePickLineup(rootRef, picked, setPicked, busy)

  const node = view.map.nodes[view.position]
  const { enemy, stars, summary } = battle.encounter
  const pickedIds = useMemo(() => picked.filter((id) => id !== null), [picked])
  const left = slots - pickedIds.length
  const order = useMemo(() => {
    const out = new Map<number, number>()
    picked.forEach((id, i) => {
      if (id !== null) out.set(id, i + 1)
    })
    return out
  }, [picked])
  const pickedRows = useMemo(
    () => pickedIds.map((id) => byId.get(id)).filter((row) => row !== undefined),
    [byId, pickedIds],
  )

  // 实时随选阵重算开场精确 HP（与进入 Fight 后 battle/types.ts 的 calcTeamHpMax 逐位一致）
  const teamHp = useMemo(
    () => computeLineupHp(pickedRows.map((r) => r.face), battle.hpRatioStart),
    [battle.hpRatioStart, pickedRows],
  )
  const teamPower = useMemo(() => pickedRows.reduce((sum, r) => sum + r.power, 0), [pickedRows])
  const tone = hpTone(teamHp.pct)

  const weaknessSet = useMemo(() => new Set<string>(enemy.weaknesses), [enemy.weaknesses])
  const teamElements = useMemo(() => {
    const set = new Set<string>()
    for (const r of pickedRows) for (const el of r.elements) set.add(el)
    return set
  }, [pickedRows])
  const coveredWeaknesses = enemy.weaknesses.filter((el) => teamElements.has(el))
  const benchCount = Math.max(0, rows.length - slots)

  const cards = useMemo(() => {
    const map = new Map<number, PickCardInfo>()
    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        face: r.face,
        meta: (
          <>
            <span className="xp-pick__hp">HP {r.hp.toLocaleString("en-US")}</span>
            <span className="xp-pick__power">BP {r.power.toLocaleString("en-US")}</span>
            {r.elements.slice(0, 3).map((el) => (
              <span
                key={el}
                className="xp-pick__el"
                data-matched={weaknessSet.has(el) || undefined}
                style={{ "--c": ELEMENT_COLOR[el] ?? "var(--bk-dim)" } as CSSProperties}
              >
                <i aria-hidden />
                {elementName(el)}
              </span>
            ))}
          </>
        ),
      })
    }
    return map
  }, [rows, weaknessSet])

  /** 点击入队时找第一个空格；拿下卡时不挪动其他卡。 */
  const toggle = (id: number) => {
    if (busy) return
    if (order.has(id)) {
      setPicked((current) => removeCard(current, id))
      playSfx("tick")
      return
    }
    if (left === 0) return
    setPicked((current) => placeCard(current, id, current.indexOf(null)))
    playSfx("deal")
  }

  const go = async () => {
    if (busy || left !== 0) return
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      const next = await submitLineup(userId, pickedIds)
      saveLineup(userId, view.id, pickedIds)
      onView(next)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  const goLabel = busy
    ? "出战中……"
    : left > 0
      ? `还差 ${left} 张`
      : `进入战斗（${teamHp.current.toLocaleString("en-US")} / ${teamHp.max.toLocaleString("en-US")} HP）`
  const hpMult = view.difficulty.hpMult

  return (
    <div ref={rootRef} className={`xp-line ${className ?? ""}`}>
      <header className="xp-line__head">
        <button type="button" className="bk-btn bk-btn--sm bk-btn--ghost" disabled={busy} onClick={onBack}>
          ‹ 回地图
        </button>
        <h2>{node ? titleOf(node) : "战前布阵"}</h2>
        <p className="bk-note">
          从 {rows.length} 张出征卡里选 {slots} 张上场，其余 {benchCount} 张进替补。
        </p>
      </header>

      <section className="xp-line__vs" aria-label="敌我开场对峙情报">
        <div className="fl-card xp-line__side">
          <div className="xp-line__side-head">
            <span className="xp-line__side-eyebrow">我方开场 · 随阵容实时算</span>
            <span className="xp-line__side-badge bk-num">AP 上限 {battle.apMax}</span>
          </div>
          <div className="xp-line__hp-hero">
            <strong className="bk-num">
              {pickedRows.length > 0
                ? `${teamHp.current.toLocaleString("en-US")} / ${teamHp.max.toLocaleString("en-US")} HP`
                : "先把卡拖到上场槽"}
            </strong>
            <span className="bk-num">{teamHp.pct}%</span>
          </div>
          <div
            className="xp-meter"
            style={{ "--p": teamHp.pct } as CSSProperties}
            data-tone={tone}
            role="progressbar"
            aria-label="我方开场生命"
            aria-valuemin={0}
            aria-valuemax={teamHp.max || 100}
            aria-valuenow={teamHp.current}
          />
          <div className="xp-line__ally-stats">
            <span>
              上场战力 <b className="bk-num">{teamPower.toLocaleString("en-US")} BP</b>
            </span>
            <span>
              威胁 <b className="bk-num">{view.difficulty.tier} 档</b>
            </span>
          </div>
          <div
            className="xp-line__coverage"
            data-state={enemy.weaknesses.length === 0 ? "none" : coveredWeaknesses.length > 0 ? "hit" : "miss"}
          >
            {enemy.weaknesses.length === 0 ? (
              <span>对手没有公开弱点，按职业和爆发自由配。</span>
            ) : coveredWeaknesses.length > 0 ? (
              <span>✓ 已覆盖弱点：{coveredWeaknesses.map(elementName).join("、")}</span>
            ) : (
              <span>还没带上弱点属性（{enemy.weaknesses.map(elementName).join(" / ")}）</span>
            )}
          </div>
        </div>

        <div className="fl-card xp-line__side">
          <div className="xp-line__side-head">
            <div className="xp-line__foe-title">
              <h3>{enemy.name}</h3>
              {enemy.title && <span className="bk-note">{enemy.title}</span>}
            </div>
            <span className="xp-line__tier" data-tier={enemy.tier}>
              {enemyTierLabel(enemy.tier)}
            </span>
          </div>
          <div className="xp-line__foe-hero">
            <strong className="bk-num xp-line__hp">{enemy.stats.hp.toLocaleString("en-US")} HP</strong>
            {hpMult > 1 && <span className="xp-line__mult bk-num">威胁 {formatMult(hpMult)}</span>}
            <ElementChip element={enemy.element} />
          </div>
          <div className="xp-line__weak">
            <span className="xp-line__weak-label">公开弱点</span>
            {enemy.weaknesses.length > 0 ? (
              enemy.weaknesses.map((el) => <ElementChip key={el} element={el} matched={teamElements.has(el)} />)
            ) : (
              <span className="bk-note">无</span>
            )}
            {enemy.hiddenWeaknesses.length > 0 && (
              <span className="xp-line__hidden">另有 {enemy.hiddenWeaknesses.length} 个隐藏弱点</span>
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

      <section className="fl-card xp-line__team" aria-label="上场阵容">
        <div className="xp-line__team-head">
          <h3>上场</h3>
          <span className="xp-line__count" aria-live="polite">
            <b className="bk-num">
              {pickedIds.length} / {slots}
            </b>{" "}
            · 顺序就是槽位顺序
          </span>
        </div>
        <div className="xp-line__team-body">
          <PickSlots
            slots={slots}
            cards={picked}
            byId={cards}
            onTap={toggle}
            marks={(index) => {
              const id = picked[index]
              const r = id === null ? undefined : byId.get(id)
              return (
                <span className="xp-pickslot__mark bk-num" data-tone={r ? "good" : undefined}>
                  {r ? `+${r.hp.toLocaleString("en-US")} HP` : "空槽"}
                </span>
              )
            }}
          />
          <div className="xp-line__go">
            {error && (
              <p className="bk-error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="bk-btn bk-btn--main bk-btn--block xp-line__start"
              disabled={busy || left > 0}
              onClick={go}
            >
              {goLabel}
            </button>
            <div className="xp-line__tools">
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                disabled={busy}
                onClick={() => setPicked(makeCardSlots(slots, rows.slice(0, slots).map((r) => r.id)))}
              >
                自动选最强
              </button>
              <button
                type="button"
                className="bk-btn bk-btn--sm bk-btn--ghost"
                disabled={busy || pickedIds.length === 0}
                onClick={() => setPicked(makeCardSlots(slots))}
              >
                清空
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="xp-pickpool xp-line__pool" aria-label="出征卡池" data-card-drop="pick" data-pick-slot={-1}>
        <p className="bk-note">拖到上场槽，或点一下上场；槽里的卡拖到别的槽换位置，拖回这里就是下场。</p>
        <div className="xp-line__grid" data-no-light>
          {rows.map((r) => (
            <PickCard
              key={r.id}
              card={cards.get(r.id)!}
              zone="pool"
              from={-1}
              order={order.get(r.id) ?? 0}
              dim={left === 0}
              label={`${r.face.name}，HP ${r.hp}，战力 ${r.power}${order.has(r.id) ? `，在第 ${order.get(r.id)} 格` : ""}`}
              onClick={() => toggle(r.id)}
            />
          ))}
        </div>
      </section>

      <CardDragLayer root={rootRef} />
    </div>
  )
}
