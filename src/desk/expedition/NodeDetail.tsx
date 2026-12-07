import type { CSSProperties, ReactNode } from "react"
import { describeStar } from "@choke/shared/battle/stars"
import { clampThreat, tierOf, type DifficultyStatus } from "@choke/shared/expedition/difficulty"
import type { ExpeditionBattleView, ExpeditionNodePreview } from "@choke/shared/expedition/view"

import { KIND_LABEL, type NodeKind } from "@/flat/expedition/layout"
import { ELEMENT_COLOR, ELEMENT_LABEL, formatMult } from "@/flat/expedition/metrics"
import { KindBadge } from "@/flat/expedition/NodeIcon"
import { enemyTierLabel } from "./util"

function ElementDot({ element }: { element: string }) {
  return (
    <span className="xp-el-pill">
      <i style={{ "--c": ELEMENT_COLOR[element] ?? "var(--bk-dim)" } as CSSProperties} aria-hidden />
      {ELEMENT_LABEL[element] ?? element}
    </span>
  )
}

function DetailHead({ kind, eyebrow, title }: { kind: NodeKind; eyebrow: string; title: string }) {
  return (
    <header className={`xp-detail__head xp-k-${kind}`}>
      <KindBadge kind={kind} />
      <div>
        <span className="xp-run__eyebrow">
          {eyebrow} · {KIND_LABEL[kind]}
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
  const { enemy } = battle.encounter
  const baseHp = preview?.encounter?.hp
  return (
    <>
      <DetailHead kind={kind} eyebrow="当前所在" title={title} />
      <div className="xp-detail__body">
        <div className="xp-foe-card">
          <div className="xp-foe-card__top">
            <div>
              <b>{enemy.name}</b>
              {enemy.title && <small>{enemy.title}</small>}
            </div>
            <span className="xp-foe-card__tier" data-tier={enemy.tier}>
              {enemyTierLabel(enemy.tier)}
            </span>
          </div>
          <dl className="xp-foe-card__stats">
            <div>
              <dt>属性</dt>
              <dd>
                <ElementDot element={enemy.element} />
              </dd>
            </div>
            <div>
              <dt>敌方生命</dt>
              <dd className="bk-num">
                <strong>{enemy.stats.hp.toLocaleString("en-US")}</strong>
                {baseHp !== undefined && baseHp !== enemy.stats.hp && (
                  <small>
                    基础 {baseHp.toLocaleString("en-US")} · {formatMult(diff.hpMult)}
                    {diff.atkMult !== 1 ? ` · 攻 ${formatMult(diff.atkMult)}` : ""}
                    {diff.defMult !== 1 ? ` · 防 ${formatMult(diff.defMult)}` : ""}
                  </small>
                )}
              </dd>
            </div>
          </dl>
          <div className="xp-foe-card__weak">
            <span>弱点</span>
            <div className="xp-foe-card__weak-list">
              {enemy.weaknesses.length > 0 ? (
                enemy.weaknesses.map((el) => <ElementDot key={el} element={el} />)
              ) : (
                <em>无公开弱点</em>
              )}
              {enemy.hiddenWeaknesses.length > 0 && (
                <span className="xp-chip">另有 {enemy.hiddenWeaknesses.length} 个隐藏弱点</span>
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
        {battle.status === "lost" && <p className="xp-note">本场战败；可用相同种子重新挑战或调整阵容。</p>}
      </div>
      <DetailFoot>
        <button type="button" className="bk-btn bk-btn--main xp-detail__go" disabled={busy} onClick={onEnter}>
          {battle.status === "lost" ? "再次挑战" : battle.lineup.length > 0 ? "继续战斗" : "进入战斗"}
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
  const delta = preview?.threat ?? 0
  const nextTier = delta !== 0 ? tierOf(clampThreat(diff.threat + delta), diff) : diff.tier
  return (
    <>
      <DetailHead kind={kind} eyebrow={locked ? "暂时走不了" : "前方路线"} title={title} />
      <div className="xp-detail__body">
        {locked && <p className="xp-note">这条路要在之前的剧情或事件里做出特定选择才会打开。</p>}
        {preview?.hint && <p className="xp-prose">{preview.hint}</p>}
        {delta !== 0 && (
          <div className="xp-forecast" data-up={nextTier > diff.tier || undefined}>
            <span className={`xp-chip ${delta > 0 ? "xp-chip--warn" : "xp-chip--good"}`}>
              进入后威胁 {delta > 0 ? `+${delta}` : delta}
            </span>
            <small>
              {nextTier === diff.tier ? `仍是 ${diff.tier} 档` : `${diff.tier} 档 → ${nextTier} 档`}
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
                {enemyTierLabel(preview.encounter.tier)}
              </span>
            </div>
            <div className="xp-foe-card__weak-list">
              <ElementDot element={preview.encounter.element} />
              {preview.encounter.weaknesses.length > 0 ? (
                preview.encounter.weaknesses.map((el) => <ElementDot key={`w-${el}`} element={el} />)
              ) : (
                <em>无公开弱点</em>
              )}
            </div>
          </div>
        ) : (
          <p className="bk-note">
            {kind === "event"
              ? "抵达后展开事件抉择。"
              : kind === "story"
                ? "抵达后触发剧情对话。"
                : preview?.rewardHint ?? "抵达后立即触发节点效果。"}
          </p>
        )}
      </div>
      {!locked && (
        <DetailFoot>
          {canMove ? (
            <button type="button" className="bk-btn bk-btn--main xp-detail__go" disabled={busy} onClick={onGo}>
              前往 <kbd>⏎</kbd>
            </button>
          ) : (
            <button type="button" className="bk-btn xp-detail__go" onClick={onBack}>
              先处理当前格
            </button>
          )}
        </DetailFoot>
      )}
    </>
  )
}

/** 身后 1 步：只读归档 */
export function PastDetail({ kind, title, hint }: { kind: NodeKind; title: string; hint?: string }) {
  return (
    <>
      <DetailHead kind={kind} eyebrow="已通过" title={title} />
      <div className="xp-detail__body">
        <p className="bk-note">{hint ?? "已经走过这里，不能回头。"}</p>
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
  return (
    <>
      <DetailHead kind={kind} eyebrow="当前所在" title={title} />
      <div className="xp-detail__body">
        {hint && <p className="xp-prose">{hint}</p>}
        <p className="bk-note">
          {state === "pick"
            ? routes > 1
              ? `已处理完。前方有 ${routes} 条路，点地图上标着「可前往」的格子看看。`
              : "已处理完。点前方「前进」的格子，或按回车出发。"
            : state === "end"
              ? "已经抵达终点，可以通关结算。"
              : "前方的路暂时走不通。可以到此结算，或保存并退出。"}
        </p>
      </div>
      {actions && <DetailFoot>{actions}</DetailFoot>}
    </>
  )
}
