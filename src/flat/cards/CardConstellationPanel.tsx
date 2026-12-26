import { useState, type CSSProperties, type ReactNode } from "react"
import { LuChevronDown } from "react-icons/lu"

import { JOB_LABEL } from "@/card/data"
import type { ApiUserCard, PublicCardDetail } from "@/desk/session/api"
import { useT } from "@/i18n/messages"
import { CONSTELLATION_BONUS, RARITY_BASE, heroConstellationFactor } from "@choke/shared/config"
import {
  RESONANCE_ATTRIBUTES,
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
  RESONANCE_VALUE_BP,
  resonanceAttributeOf,
  type ResonanceAttribute,
} from "@choke/shared/resonance"

import { Collapse } from "./Collapse"
import "./card-constellation.css"

/** 汇总条里的属性名：速度对应的战斗属性是命中，标出来方便和战斗属性栏对照 */
const RES_TITLE: Record<ResonanceAttribute, string> = {
  ATK: "攻击 ATK",
  DEF: "防御 DEF",
  SPD: "速度（命中）",
  CRIT: "暴击 CRIT",
}

/** 吞噬收益和悬浮提示里的短称 */
const RES_EFFECT: Record<ResonanceAttribute, string> = {
  ATK: "攻击",
  DEF: "防御",
  SPD: "命中",
  CRIT: "暴击",
}

const ATTR_JOB_LABEL: Record<ResonanceAttribute, string> = {
  ATK: JOB_LABEL.warrior,
  DEF: JOB_LABEL.tank,
  SPD: JOB_LABEL.support,
  CRIT: JOB_LABEL.mage,
}

const RES_RGB: Record<ResonanceAttribute, string> = {
  ATK: "248 113 113",
  DEF: "96 165 250",
  SPD: "52 211 153",
  CRIT: "192 132 252",
}

const RES_VALUE_TEXT = `${(RESONANCE_VALUE_BP / 100).toFixed(1)}%`
const BRONZE_STARS = 6
const MAX_CANDIDATES = 24

type ResonanceData = NonNullable<PublicCardDetail["resonance"]>

interface CardConstellationPanelProps {
  isOwner: boolean
  isHero: boolean
  card: ApiUserCard
  conCap: number
  busy: string | null
  resonance: PublicCardDetail["resonance"]
  materialStatus: "loading" | "ready" | "limited" | "error"
  materialsLocked: boolean
  shardsLocked: boolean
  mirrorCards: ApiUserCard[]
  sameCardFuel: ApiUserCard | null
  shardOwned: number | null
  shardAscendCost: number
  /** 等待确认的消耗：材料卡的 userCardId，或者碎片 */
  confirmation: number | "shards" | null
  onConfirmChange: (next: number | "shards" | null) => void
  onAscend: (opts: number | { useShards: true }) => void
  error?: ReactNode
}

interface Candidate {
  card: ApiUserCard
  attr: ResonanceAttribute
  blockReason: string | null
  attrFull: boolean
}

function emptySummary(): ResonanceData["summary"] {
  return {
    totalBpByAttr: { ATK: 0, DEF: 0, SPD: 0, CRIT: 0 },
    countsByAttr: { ATK: 0, DEF: 0, SPD: 0, CRIT: 0 },
    totalSlots: 0,
  }
}

function blockReasonOf(m: ApiUserCard, used: boolean): string | null {
  if (used) return "同玩家已共鸣"
  if (m.isProtected) return "已锁定"
  if (m.listed) return "挂牌中"
  if (m.locked) return "远征中"
  return null
}

export function CardConstellationPanel({
  isOwner,
  isHero,
  card,
  conCap,
  busy,
  resonance,
  materialStatus,
  materialsLocked,
  shardsLocked,
  mirrorCards,
  sameCardFuel,
  shardOwned,
  shardAscendCost,
  confirmation,
  onConfirmChange,
  onAscend,
  error,
}: CardConstellationPanelProps) {
  const t = useT()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [showBlocked, setShowBlocked] = useState(false)

  const con = card.constellation
  const maxed = con >= conCap
  const bonus = CONSTELLATION_BONUS[card.rarity]
  const starRatePct = Math.round(bonus * 100)
  const factorAt = (n: number) => (isHero ? heroConstellationFactor(card.rarity, n) : 1 + bonus * n)
  const capPower = Math.round(RARITY_BASE[card.rarity] * heroConstellationFactor(card.rarity, conCap))

  const summary = resonance?.summary ?? emptySummary()
  const records = resonance?.records ?? []
  const recordBySlot = new Map(records.map((r) => [r.slot, r]))
  const usedSourceIds = new Set(records.map((r) => r.sourceCardId))

  const candidates: Candidate[] = mirrorCards.map((m) => {
    const attr = resonanceAttributeOf(m.job)
    return {
      card: m,
      attr,
      blockReason: blockReasonOf(m, usedSourceIds.has(m.id)),
      attrFull: summary.countsByAttr[attr] >= RESONANCE_ATTR_CAP,
    }
  })
  const usable = candidates.filter((c) => c.blockReason === null)
  const blocked = candidates.filter((c) => c.blockReason !== null)
  const selected = usable.find((c) => c.card.userCardId === selectedId) ?? null
  const materialBusy = busy !== null || materialsLocked

  const blockedToggle = blocked.length > 0 && (
    <button
      type="button"
      className="card-con__toggle"
      aria-expanded={showBlocked}
      onClick={() => setShowBlocked((v) => !v)}
    >
      不可用镜像卡 ({blocked.length})
      <LuChevronDown className={showBlocked ? "is-up" : undefined} aria-hidden />
    </button>
  )

  const renderCandidate = (c: Candidate) => {
    const m = c.card
    const isBlocked = c.blockReason !== null
    const isSelected = selected?.card.userCardId === m.userCardId
    return (
      <button
        key={m.userCardId}
        type="button"
        className={`card-con__cand${isSelected ? " is-selected" : ""}${isBlocked ? " is-blocked" : ""}`}
        style={{ "--res-rgb": RES_RGB[c.attr] } as CSSProperties}
        disabled={isBlocked || materialBusy}
        aria-pressed={isSelected}
        onClick={() => {
          setSelectedId(isSelected ? null : m.userCardId)
          if (typeof confirmation === "number") onConfirmChange(null)
        }}
      >
        {m.art ? (
          <img
            className="card-con__cand-avatar"
            src={m.art}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        ) : (
          <span className="card-con__cand-avatar is-fallback" aria-hidden>
            {m.name.slice(0, 1)}
          </span>
        )}
        <span className="card-con__cand-body">
          <span className="card-con__cand-name">
            <b>{m.name}</b>
            <small>Lv.{m.level}</small>
          </span>
          <span className="card-con__cand-meta">
            {JOB_LABEL[m.job]} · {RES_EFFECT[c.attr]}+{RES_VALUE_TEXT}
          </span>
          {isBlocked ? (
            <span className="card-con__tag is-blocked">{c.blockReason}</span>
          ) : c.attrFull ? (
            <span className="card-con__tag is-warn">
              该属性已满 {RESONANCE_ATTR_CAP}/{RESONANCE_ATTR_CAP}，仅升命座不加共鸣
            </span>
          ) : null}
        </span>
      </button>
    )
  }
  const previewText = maxed
    ? `已满命 ×${factorAt(con).toFixed(2)}`
    : `当前 ×${factorAt(con).toFixed(2)} → 下一命 ×${factorAt(con + 1).toFixed(2)}${
        isHero ? `（${conCap} 命追平 ${capPower.toLocaleString("en-US")}）` : ""
      }`

  const canAct = isOwner && !maxed
  const confirmCard = isHero
    ? usable.find(({ card: material }) => material.userCardId === confirmation)?.card
    : sameCardFuel?.userCardId === confirmation ? sameCardFuel : null
  const canUseShards = !shardsLocked && shardOwned !== null && shardOwned >= shardAscendCost
  const goal = { next: con + 1, cap: conCap }
  const confirmText = confirmCard
    ? t(isHero ? "cardDetail.con.confirmMirror" : confirmCard.foil ? "cardDetail.con.confirmFoil" : "cardDetail.con.confirmCard", {
        ...goal,
        name: confirmCard.name,
        level: confirmCard.level,
      })
    : confirmation === "shards"
      ? t("cardDetail.con.confirmShards", { ...goal, n: shardAscendCost })
      : null

  const renderStar = (star: number) => {
    const prism = isHero && star > BRONZE_STARS
    const on = con >= star
    const next = !maxed && star === con + 1
    const record = isHero && on ? recordBySlot.get(star) : undefined
    const hasTip = isHero && on
    const value = `×${factorAt(star).toFixed(2)}`
    const tipText = record
      ? `槽位 #${star} · 吞噬 ${record.sourceCardName ?? record.sourceCardId} (${ATTR_JOB_LABEL[record.attribute]}) · ${RES_EFFECT[record.attribute]} +${(record.valueBp / 100).toFixed(1)}%`
      : `槽位 #${star} · 该属性已满层，仅升命座未加共鸣`
    return (
      <div
        key={star}
        className={`card-con__star ${prism ? "is-prism" : "is-bronze"}${on ? " is-on" : ""}${next ? " is-next" : ""}`}
        tabIndex={hasTip ? 0 : undefined}
      >
        <b>★{star}</b>
        <span>{value}</span>
        {hasTip && (
          <div className="card-con__tip" role="tooltip">
            {tipText}
          </div>
        )}
      </div>
    )
  }

  const stars = Array.from({ length: conCap }, (_, i) => renderStar(i + 1))
  const railClass = isHero ? "grid grid-cols-6 lg:grid-cols-12 gap-2" : "grid grid-cols-6 gap-2"

  return (
    <section className="card-con card-inspect__sect card-inspect__tone--tint">
      <div className="card-con__head">
        <div className="card-con__head-left">
          <h3 className="card-con__title">命座突破</h3>
          <span className="card-inspect__title-stat">
            {con} / {conCap}
          </span>
          <span className="card-con__sub card-con__dim text-xs text-white/60">
            {isHero ? "吞噬镜像卡升星并激活本体共鸣" : `每颗星基础强度 +${starRatePct}%`}
          </span>
        </div>
        <span className="card-con__preview">{previewText}</span>
      </div>

      {isHero ? (
        <>
          <div className={railClass}>{stars}</div>

          <div className="card-con__res">
            <div className="card-con__res-head">
              <span className="text-sm font-semibold">
                本体共鸣 · 已用槽位 {summary.totalSlots} / {RESONANCE_TOTAL_CAP}
              </span>
              <span className="card-con__dim text-xs text-white/60">
                职业映射：战士→ATK · 坦克→DEF · 辅助→命中 · 法师→暴击（单项上限 {RESONANCE_ATTR_CAP} 层，同玩家镜像限吞 1 次）
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3">
              {RESONANCE_ATTRIBUTES.map((attr) => {
                const count = summary.countsByAttr[attr]
                const bp = summary.totalBpByAttr[attr]
                return (
                  <div
                    key={attr}
                    className={`card-con__res-item${count > 0 ? " is-active" : ""}${count >= RESONANCE_ATTR_CAP ? " is-full" : ""}`}
                    style={{ "--res-rgb": RES_RGB[attr] } as CSSProperties}
                  >
                    <span className="card-con__res-name">{RES_TITLE[attr]}</span>
                    <b>+{(bp / 100).toFixed(1)}%</b>
                    <small>
                      ({count}/{RESONANCE_ATTR_CAP})
                    </small>
                  </div>
                )
              })}
            </div>
          </div>

          {canAct && (
            <div className="card-con__split">
              <div className="card-con__cand-col">
                {materialStatus === "loading" ? (
                  <p className="card-con__empty">{t("cardDetail.con.findingMirror")}</p>
                ) : materialStatus === "error" ? null : mirrorCards.length === 0 ? (
                  <p className="card-con__empty">背包里还没有镜像卡，获得镜像卡后可在这里吞噬升命座。</p>
                ) : (
                  <>
                    {usable.length === 0 ? (
                      <p className="card-con__empty">
                        <span>暂无可吞噬的镜像卡。</span>
                        {blockedToggle}
                      </p>
                    ) : (
                      <>
                        <div className="card-con__cands">{usable.slice(0, MAX_CANDIDATES).map(renderCandidate)}</div>
                        {blocked.length > 0 && <div className="card-con__fold">{blockedToggle}</div>}
                      </>
                    )}
                    {blocked.length > 0 && (
                      <Collapse open={showBlocked}>
                        <div className="card-con__cands">{blocked.slice(0, MAX_CANDIDATES).map(renderCandidate)}</div>
                      </Collapse>
                    )}
                  </>
                )}
              </div>
              <div className="card-con__actions">
                <button
                  type="button"
                  className="arc-btn card-inspect__lv-main-btn arc-btn--primary"
                  disabled={materialBusy || !selected}
                  onClick={() => selected && onConfirmChange(selected.card.userCardId)}
                >
                  吞噬并升至 ★{con + 1}
                </button>
                {!selected && materialStatus === "ready" && (
                  <p className="card-con__dim text-xs text-white/55">请先选择 1 张可用镜像卡</p>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className={canAct ? "card-con__split" : undefined}>
          <div className={railClass}>{stars}</div>
          {canAct && (
            <div className="card-con__actions">
              <button
                type="button"
                className="arc-btn arc-btn--primary card-inspect__lv-main-btn"
                disabled={materialBusy || !sameCardFuel}
                onClick={() => sameCardFuel && onConfirmChange(sameCardFuel.userCardId)}
              >
                <span>{materialStatus === "loading" ? t("cardDetail.con.findingDuplicate") : "用同名卡升命座"}</span>
                {materialStatus === "ready" && !sameCardFuel && (
                  <small className="card-con__btn-note">{t("cardDetail.con.noDuplicate")}</small>
                )}
              </button>
              <button
                type="button"
                className="arc-btn card-inspect__lv-main-btn"
                disabled={busy !== null || !canUseShards}
                onClick={() => onConfirmChange("shards")}
              >
                <span>用 {shardAscendCost} 碎片升命座</span>
                {shardOwned !== null && <small className="card-con__btn-note">持有 {shardOwned}</small>}
              </button>
              <p className="card-con__dim text-xs text-white/55">优先消耗最低级未保护同名卡，不继承材料卡技能</p>
            </div>
          )}
        </div>
      )}

      {canAct && materialStatus === "limited" && (
        <p className="card-con__dim">{t("cardDetail.con.searchLimited")}</p>
      )}
      {canAct && confirmText && (
        <div className="card-inspect__confirm">
          <span>{confirmText}</span>
          <div className="card-inspect__btn-row">
            <button
              type="button"
              className="arc-btn arc-btn--sm arc-btn--primary"
              disabled={confirmation === "shards" ? !canUseShards : materialBusy}
              data-telemetry={isHero ? "card.resonance" : undefined}
              onClick={() => {
                if (confirmCard) onAscend(confirmCard.userCardId)
                else if (confirmation === "shards" && canUseShards) onAscend({ useShards: true })
              }}
            >
              {t("cardDetail.con.confirm")}
            </button>
            <button type="button" className="arc-btn arc-btn--sm" onClick={() => onConfirmChange(null)}>
              {t("album.cancel")}
            </button>
          </div>
        </div>
      )}

      {error}
    </section>
  )
}
