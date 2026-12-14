import type { CSSProperties, ReactNode } from "react"
import { describeStar } from "@choke/shared/battle/stars"
import { clampThreat, tierOf, type DifficultyStatus } from "@choke/shared/expedition/difficulty"
import type { ExpeditionBattleView, ExpeditionNodePreview } from "@choke/shared/expedition/view"

import { elementName, enemyTierName, kindLabel } from "@/i18n/labels"
import { useT } from "@/i18n/messages"

import { type NodeKind } from "@/expedition/layout"
import { ELEMENT_COLOR, formatMult } from "@/expedition/metrics"
import { KindBadge } from "./NodeIcon"

function ElementDot({ element }: { element: string }) {
  const t = useT()
  return (
    <span className="xp-el-pill">
      <i style={{ "--c": ELEMENT_COLOR[element] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
      {elementName(element, t)}
    </span>
  )
}

function DetailHead({ kind, eyebrow, title }: { kind: NodeKind; eyebrow: string; title: string }) {
  const t = useT()
  return (
    <header className={`xp-detail__head xp-k-${kind}`}>
      <KindBadge kind={kind} />
      <div>
        <span className="xp-run__eyebrow">
          {eyebrow} · {kindLabel(kind, t)}
        </span>
        <h3>{title}</h3>
      </div>
    </header>
  )
}

function DetailFoot({ children }: { children: ReactNode }) {
  return <footer className="xp-detail__foot">{children}</footer>
}

/** 当前格的战斗 / 危险战 / 首领：完整敌情 + 进入战斗 */
export function BattleDetail({
  kind,
  title,
  battle,
  preview,
  diff,
  busy,
  onEnter,
}: {
  kind: NodeKind
  title: string
  battle: ExpeditionBattleView
  preview: ExpeditionNodePreview | undefined
  diff: DifficultyStatus
  busy: boolean
  onEnter: () => void
}) {
  const t = useT()
  const { enemy } = battle.encounter
  const baseHp = preview?.encounter?.hp
  return (
    <>
      <DetailHead kind={kind} eyebrow={t("detail.eyebrowHere")} title={title} />
      <div className="xp-detail__body">
        <div className="xp-foe-card">
          <div className="xp-foe-card__top">
            <div>
              <b>{enemy.name}</b>
              {enemy.title && <small>{enemy.title}</small>}
            </div>
            <span className="xp-foe-card__tier" data-tier={enemy.tier}>
              {enemyTierName(enemy.tier, t)}
            </span>
          </div>
          <dl className="xp-foe-card__stats">
            <div>
              <dt>{t("detail.element")}</dt>
              <dd>
                <ElementDot element={enemy.element} />
              </dd>
            </div>
            <div>
              <dt>{t("detail.enemyHp")}</dt>
              <dd className="bk-num">
                <strong>{enemy.stats.hp.toLocaleString("en-US")}</strong>
                {baseHp !== undefined && baseHp !== enemy.stats.hp && (
                  <small>
                    {t("detail.baseHp", { base: baseHp.toLocaleString("en-US"), mult: formatMult(diff.hpMult) })}
                    {diff.atkMult !== 1 ? ` · ${t("detail.atk", { v: formatMult(diff.atkMult) })}` : ""}
                    {diff.defMult !== 1 ? ` · ${t("detail.def", { v: formatMult(diff.defMult) })}` : ""}
                  </small>
                )}
              </dd>
            </div>
          </dl>
          <div className="xp-foe-card__weak">
            <span>{t("detail.weakness")}</span>
            <div className="xp-foe-card__weak-list">
              {enemy.weaknesses.length > 0 ? (
                enemy.weaknesses.map((el) => <ElementDot key={el} element={el} />)
              ) : (
                <em>{t("detail.noWeakness")}</em>
              )}
              {enemy.hiddenWeaknesses.length > 0 && (
                <span className="xp-chip">{t("detail.hiddenWeak", { n: enemy.hiddenWeaknesses.length })}</span>
              )}
            </div>
          </div>
          {battle.encounter.summary && <p className="xp-prose">{battle.encounter.summary}</p>}
          {battle.encounter.stars.length > 0 && (
            <ul className="xp-foe-card__stars">
              {battle.encounter.stars.map((cond, i) => {
                const { title: starTitle, target } = describeStar(cond)
                return (
                  <li key={`${cond.type}-${i}`}>
                    <span aria-hidden>★{i + 1}</span>
                    <b>{starTitle}</b>
                    <small>{target}</small>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {battle.status === "lost" && <p className="xp-note">{t("detail.lostNote")}</p>}
      </div>
      <DetailFoot>
        <button type="button" className="bk-btn bk-btn--main xp-detail__go" disabled={busy} onClick={onEnter}>
          {battle.status === "lost"
            ? t("detail.retry")
            : battle.lineup.length > 0
              ? t("detail.continue")
              : t("detail.enter")}
        </button>
      </DetailFoot>
    </>
  )
}

/** 前方 1 步：公开预览（不剧透台词、事件选项和敌方技能）+ 前往 */
export function NextDetail({
  kind,
  title,
  preview,
  locked,
  canMove,
  busy,
  diff,
  onGo,
  onBack,
}: {
  kind: NodeKind
  title: string
  preview: ExpeditionNodePreview | undefined
  locked: boolean
  canMove: boolean
  busy: boolean
  diff: DifficultyStatus
  onGo: () => void
  onBack: () => void
}) {
  const t = useT()
  const delta = preview?.threat ?? 0
  const nextTier = delta !== 0 ? tierOf(clampThreat(diff.threat + delta), diff) : diff.tier
  return (
    <>
      <DetailHead kind={kind} eyebrow={locked ? t("detail.eyebrowBlocked") : t("detail.eyebrowRoute")} title={title} />
      <div className="xp-detail__body">
        {locked && <p className="xp-note">{t("detail.blockedNote")}</p>}
        {preview?.hint && <p className="xp-prose">{preview.hint}</p>}
        {delta !== 0 && (
          <div className="xp-forecast" data-up={nextTier > diff.tier || undefined}>
            <span className={`xp-chip ${delta > 0 ? "xp-chip--warn" : "xp-chip--good"}`}>
              {t("detail.forecastUp", { d: delta > 0 ? `+${delta}` : delta })}
            </span>
            <small>
              {nextTier === diff.tier
                ? t("detail.forecastSame", { tier: diff.tier })
                : t("detail.forecastChange", { from: diff.tier, to: nextTier })}
            </small>
          </div>
        )}
        {preview?.encounter ? (
          <div className="xp-foe-card xp-foe-card--brief">
            <div className="xp-foe-card__top">
              <div>
                <b>{preview.encounter.name}</b>
                {preview.encounter.title && <small>{preview.encounter.title}</small>}
              </div>
              <span className="xp-foe-card__tier" data-tier={preview.encounter.tier}>
                {enemyTierName(preview.encounter.tier, t)}
              </span>
            </div>
            <div className="xp-foe-card__weak-list">
              <ElementDot element={preview.encounter.element} />
              {preview.encounter.weaknesses.length > 0 ? (
                preview.encounter.weaknesses.map((el) => <ElementDot key={`w-${el}`} element={el} />)
              ) : (
                <em>{t("detail.noWeakness")}</em>
              )}
            </div>
          </div>
        ) : (
          <p className="bk-note">
            {kind === "event"
              ? t("detail.eventOpen")
              : kind === "story"
                ? t("detail.storyOpen")
                : preview?.rewardHint ?? t("detail.nodeOpen")}
          </p>
        )}
      </div>
      {!locked && (
        <DetailFoot>
          {canMove ? (
            <button type="button" className="bk-btn bk-btn--main xp-detail__go" disabled={busy} onClick={onGo}>
              {t("detail.go")} <kbd>⏎</kbd>
            </button>
          ) : (
            <button type="button" className="bk-btn xp-detail__go" onClick={onBack}>
              {t("detail.resolveFirst")}
            </button>
          )}
        </DetailFoot>
      )}
    </>
  )
}

/** 身后 1 步：只读归档 */
export function PastDetail({ kind, title, hint }: { kind: NodeKind; title: string; hint?: string }) {
  const t = useT()
  return (
    <>
      <DetailHead kind={kind} eyebrow={t("detail.eyebrowPast")} title={title} />
      <div className="xp-detail__body">
        <p className="bk-note">{hint ?? t("detail.walked")}</p>
      </div>
    </>
  )
}

/** 当前格：已处理完待选路、终点、无路 */
export function CurrentDetail({
  kind,
  title,
  hint,
  state,
  routes,
  actions,
}: {
  kind: NodeKind
  title: string
  hint?: string
  state: "pick" | "end" | "stuck"
  routes: number
  actions?: ReactNode
}) {
  const t = useT()
  return (
    <>
      <DetailHead kind={kind} eyebrow={t("detail.eyebrowHere")} title={title} />
      <div className="xp-detail__body">
        {hint && <p className="xp-prose">{hint}</p>}
        <p className="bk-note">
          {state === "pick"
            ? routes > 1
              ? t("detail.handledMany", { n: routes })
              : t("detail.handledOne")
            : state === "end"
              ? t("detail.endReady")
              : t("detail.stuck")}
        </p>
      </div>
      {actions && <DetailFoot>{actions}</DetailFoot>}
    </>
  )
}
