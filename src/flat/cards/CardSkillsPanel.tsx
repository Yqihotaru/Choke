import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react"
import { LuChevronDown, LuInfo } from "react-icons/lu"

import { ElementGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR, ELEMENT_LABEL } from "@/card/data"
import type { CardSkill, Element } from "@/card/types"
import { HoverTip } from "@/components/HoverTip"
import type { ItemWallet, SkillRerollInfo } from "@/desk/session/api"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { rerollSkillPool, skillAttackStat, skillById, type SkillDef } from "@choke/shared/skills"
import type { Job, Rarity } from "@choke/shared/types"

import { Collapse } from "./Collapse"
import { RichSkillText, skillExtraEffects, skillNumbersText, skillScalesWithStat } from "./skill-text"
import "./card-skills.css"

export interface CardSkillsPanelProps {
  isOwner: boolean
  /** 卡的职业与「洗技能时按哪档稀有度算」：本体卡按棱彩，与服务端 reroll-skill 一致 */
  job: Job
  poolRarity: Rarity
  skills: CardSkill[]
  /** 重洗吃哪种碎片，例如「史诗碎片」；本体卡与棱彩卡是「棱彩碎片」 */
  shardLabel: string
  rerollInfo: SkillRerollInfo | null
  /** 首次读取前没有余额；能否提交由父组件的 busy 控制。 */
  wallet: { coins: number; items: ItemWallet } | null
  busy: string | null
  revision: number
  selectingSlot: number | null
  onSelectingSlotChange: (slot: number | null) => void
  onReroll: (slot: number, skillId?: string) => void
  error?: ReactNode
}

export interface SkillRowFallback {
  name: string
  element: Element
  ap: number
  passive?: boolean
}

const COST_TAG_LABEL = { once: "单次限用", accumulate: "累积" } as const
const COST_TAG_TIP = {
  once: "整场战斗限用 1 次",
  accumulate: "远征中每用 1 次，本场永久 +1 AP",
} as const

export function SkillRow({
  def,
  fallback,
  action,
  compact = false,
}: {
  def: SkillDef | undefined
  fallback: SkillRowFallback
  action?: ReactNode
  compact?: boolean
}) {
  const name = def?.name ?? fallback.name
  const element = (def?.element ?? fallback.element) as Element
  const passive = def ? Boolean(def.passive) : Boolean(fallback.passive)
  const ap = def ? def.ap : fallback.ap
  const color = ELEMENT_COLOR[element] ?? ELEMENT_COLOR.physical
  const elementLabel = ELEMENT_LABEL[element] ?? element

  const numbers = def ? skillNumbersText(def) : ""
  const handwritten = def?.desc?.trim() ?? ""
  // 数值行是主效果；手写概括当副文。自动描述为空时（极少数）退回手写文案当主效果
  const mainText = numbers || handwritten || "技能数据暂缺"
  const subText = numbers && handwritten && handwritten !== numbers ? handwritten : ""
  const extras = def ? skillExtraEffects(def, mainText) : []

  const stat = def && skillScalesWithStat(def) ? skillAttackStat(def) : null
  const costTag = def?.costTag && def.costTag !== "normal" ? def.costTag : null
  const minRarity = def?.minRarity && def.minRarity !== "C" ? def.minRarity : null

  return (
    <li
      className={`card-sk__row flex items-start gap-3 ${compact ? "px-3 py-2.5" : "px-3 py-3"}`}
      style={{ "--sk-c": color } as CSSProperties}
    >
      <HoverTip tip={`${elementLabel}属性`} align="start" className="mt-0.5 flex-none">
        <span
          className={`card-sk__icon ${passive ? "is-passive" : "is-active"}`}
          role="img"
          aria-label={`${elementLabel}属性`}
          tabIndex={0}
        >
          <ElementGlyph element={element} />
        </span>
      </HoverTip>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b className="card-sk__strong text-sm font-semibold text-white">{name}</b>
          <span className={`card-sk__chip ${passive ? "is-passive" : "is-active"}`}>{passive ? "被动" : `${ap} AP`}</span>
          <span className="card-sk__chip is-element">{elementLabel}</span>
          {stat && (
            <HoverTip tip={`伤害按 ${stat === "atk" ? "ATK" : "INT"} 结算`}>
              <span className={`card-sk__chip is-stat card-sk__t--${stat}`} tabIndex={0}>
                {stat === "atk" ? "ATK" : "INT"}
              </span>
            </HoverTip>
          )}
          {costTag && (
            <HoverTip tip={COST_TAG_TIP[costTag]}>
              <span className="card-sk__chip is-flag" tabIndex={0}>
                {COST_TAG_LABEL[costTag]}
              </span>
            </HoverTip>
          )}
          {minRarity && (
            <HoverTip tip={`${rarityName(minRarity, getLocale())}及以上稀有度才会出现`}>
              <span className="card-sk__chip is-flag" tabIndex={0}>
                {rarityName(minRarity, getLocale())}及以上
              </span>
            </HoverTip>
          )}
        </div>

        <p className={`card-sk__body mt-1 leading-relaxed text-white/80 ${compact ? "text-xs" : "text-sm"}`}>
          {numbers ? <RichSkillText text={mainText} def={def} /> : mainText}
        </p>
        {extras.map((e) => (
          <p key={e.name} className="card-sk__sub mt-1 text-xs leading-relaxed text-white/60">
            <b className="card-sk__strong font-semibold text-white/80">【{e.name}】</b>
            <RichSkillText text={e.description} def={def} />
          </p>
        ))}
        {subText && <p className="card-sk__sub mt-1 text-xs leading-relaxed text-white/55">{subText}</p>}
      </div>

      {action && <div className="flex flex-none items-center gap-1.5 self-center pl-2">{action}</div>}
    </li>
  )
}

function GhostButton({
  children,
  onClick,
  disabled,
  blocked,
  primary,
  telemetry,
}: {
  children: ReactNode
  onClick: () => void
  /** 正在处理别的操作：纯置灰，不弹说明 */
  disabled?: boolean
  /** 条件不满足（材料不足等）：保持可聚焦，让悬浮说明能出现 */
  blocked?: boolean
  primary?: boolean
  /** 匿名统计的点击标识（data-telemetry） */
  telemetry?: string
}) {
  const off = disabled || blocked
  return (
    <button
      type="button"
      data-telemetry={telemetry}
      className={`card-sk__btn inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
        primary ? "is-primary border-white/25 bg-white/[0.08] text-white" : "border-white/15 bg-white/[0.04] text-white/85"
      } ${off ? "cursor-not-allowed opacity-40" : "hover:bg-white/[0.1]"}`}
      disabled={disabled}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (!off) onClick()
      }}
    >
      {children}
    </button>
  )
}

export function CardSkillsPanel({
  isOwner,
  job,
  poolRarity,
  skills,
  shardLabel,
  rerollInfo,
  wallet,
  busy,
  revision,
  selectingSlot,
  onSelectingSlotChange,
  onReroll,
  error,
}: CardSkillsPanelProps) {
  const manage = isOwner && rerollInfo != null
  // 收起动画期间要继续显示刚才那个槽位，不能随 selectingSlot 变 null 就跳变
  const [lastSlot, setLastSlot] = useState(0)
  if (selectingSlot !== null && selectingSlot !== lastSlot) setLastSlot(selectingSlot)
  const shownSlot = selectingSlot ?? lastSlot

  // 随机重洗的行内二次确认：第一次点击变「确认消耗?」，3 秒不点自动复位
  const [confirmation, setConfirmation] = useState<{ slot: number; revision: number } | null>(null)
  const confirmSlot = confirmation?.revision === revision ? confirmation.slot : null
  useEffect(() => {
    if (confirmSlot === null) return
    const timer = window.setTimeout(() => setConfirmation(null), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmSlot])

  // 可洗出技能池：展开过一次才挂载列表，之后保持挂载让收起动画走完
  const [poolOpen, setPoolOpen] = useState(false)
  const [poolMounted, setPoolMounted] = useState(false)
  const poolId = useId()
  const pool = rerollSkillPool(
    job,
    poolRarity,
    skills.map((s) => ({ skillId: s.id })),
  )

  // 用最近一次读到的余额展示缺口，父组件负责锁住读到新余额前的操作。
  const lacks: string[] = []
  let shardOwned: number | null = null
  let shardShort = 0
  let coinShort = 0
  if (rerollInfo) {
    const { cost } = rerollInfo
    if (wallet) {
      shardOwned = wallet.items[cost.shardItemId] ?? 0
      shardShort = Math.max(0, cost.shards - shardOwned)
      coinShort = Math.max(0, cost.coins - wallet.coins)
      if (shardShort > 0) lacks.push(`${shardLabel}不足（还差 ${shardShort.toLocaleString("en-US")}）`)
      if (coinShort > 0) lacks.push(`金币不足（还差 ${coinShort.toLocaleString("en-US")}）`)
    }
  }
  const noCandidates = rerollInfo != null && rerollInfo.candidates.length === 0
  const blockLines = noCandidates ? ["没有可替换的候选技能"] : lacks
  const blocked = blockLines.length > 0
  const anyBusy = busy !== null

  const withBlockTip = (button: ReactNode) =>
    blocked && !anyBusy ? (
      <HoverTip
        align="end"
        tip={blockLines.map((line) => (
          <span key={line}>{line}</span>
        ))}
      >
        {button}
      </HoverTip>
    ) : (
      button
    )

  const pityMax = rerollInfo ? rerollInfo.pityInterval - 1 : 0
  const pityTip = rerollInfo ? (
    <>
      <span>
        整张卡共享保底计数。随机重洗累计 {pityMax} 次后，第 {rerollInfo.pityInterval} 次可从当前合法技能池中自选 1
        个技能替换（替换后计数归零）。
      </span>
      {!rerollInfo.selectReady && <span>再随机重洗 {rerollInfo.remainingUntilSelect} 次后可自选。</span>}
    </>
  ) : null
  const slotTip =
    "卡面固定渲染 3 格布局以对齐排版；实际技能槽位在发卡时决定（C~L 固定 2 槽，Mythic/Prismatic 及新本体卡 3 槽），不会随养成解锁第 3 槽。"

  const rowAction = (idx: number) => {
    if (!manage || !rerollInfo) return undefined
    const working = busy === `reroll-${idx}`
    const confirming = confirmSlot === idx && !rerollInfo.selectReady && !blocked && !anyBusy
    return (
      <>
        {withBlockTip(
          <GhostButton
            disabled={anyBusy}
            blocked={blocked}
            primary={confirming}
            onClick={() => {
              if (rerollInfo.selectReady) {
                onSelectingSlotChange(selectingSlot === idx ? null : idx)
                return
              }
              if (confirmSlot === idx) {
                setConfirmation(null)
                onReroll(idx)
              } else {
                setConfirmation({ slot: idx, revision })
              }
            }}
          >
            {working ? "处理中…" : rerollInfo.selectReady ? "自选替换" : confirming ? "确认消耗?" : "重洗"}
          </GhostButton>,
        )}
        {confirming && <GhostButton onClick={() => setConfirmation(null)}>取消</GhostButton>}
      </>
    )
  }

  return (
    <section className="card-sk card-inspect__sect card-inspect__tone--cool">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="card-sk__strong text-base font-semibold leading-snug text-white">技能配置</h3>
          <HoverTip tip={slotTip} align="start">
            <span className="card-sk__slots" tabIndex={0}>
              共 {skills.length} 槽位
            </span>
          </HoverTip>
        </div>

        {manage && rerollInfo && (
          <div className="flex flex-col items-end gap-1 text-xs tabular-nums">
            <span className="card-sk__dim text-white/60">
              消耗 <b className="card-sk__shard font-semibold text-violet-300">{rerollInfo.cost.shards}</b> {shardLabel}
              {" + "}
              <b className="card-sk__coin font-semibold text-amber-300">{rerollInfo.cost.coins.toLocaleString("en-US")}</b>{" "}
              金币
              {wallet && (
                <>
                  {" · 持有 "}
                  <span className={shardShort > 0 ? "card-sk__short text-rose-300" : undefined}>
                    {(shardOwned ?? 0).toLocaleString("en-US")} 碎片
                  </span>
                  {" / "}
                  <span className={coinShort > 0 ? "card-sk__short text-rose-300" : undefined}>
                    {wallet.coins.toLocaleString("en-US")} 金币
                  </span>
                </>
              )}
            </span>
            <HoverTip tip={pityTip} align="end">
              <span className="card-sk__dim inline-flex cursor-help items-center gap-1 text-white/60" tabIndex={0}>
                保底{" "}
                {rerollInfo.selectReady ? (
                  <b className="card-sk__coin font-semibold text-amber-300">
                    {rerollInfo.skillRerollCount} / {pityMax} · 本次可自选替换
                  </b>
                ) : (
                  <>
                    {rerollInfo.skillRerollCount} / {pityMax}
                  </>
                )}
                <LuInfo className="size-3.5 opacity-70" aria-hidden />
              </span>
            </HoverTip>
          </div>
        )}
      </div>

      <ul className="card-sk__list mt-4 divide-y divide-white/[0.06]">
        {skills.map((skill, idx) => (
          <SkillRow
            key={`${skill.id}-${idx}`}
            def={skillById(skill.id)}
            fallback={{ name: skill.name, element: skill.element, ap: skill.ap, passive: skill.passive }}
            action={rowAction(idx)}
          />
        ))}
      </ul>

      {manage && rerollInfo && (
        <Collapse open={selectingSlot !== null}>
          <div className="card-sk__sep mt-5 border-t border-white/10 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="card-sk__strong text-sm font-semibold text-white">为槽位 {shownSlot + 1} 自选目标技能</b>
              <GhostButton onClick={() => onSelectingSlotChange(null)}>收起</GhostButton>
            </div>
            <ul className="card-sk__list mt-3 divide-y divide-white/[0.06]">
              {rerollInfo.candidates.map((cand) => (
                <SkillRow
                  key={cand.id}
                  def={skillById(cand.id)}
                  fallback={{ name: cand.name, element: cand.element, ap: cand.ap, passive: cand.passive }}
                  action={withBlockTip(
                    <GhostButton
                      primary
                      disabled={anyBusy}
                      blocked={blocked}
                      telemetry="card.skill_reroll"
                      onClick={() => onReroll(shownSlot, cand.id)}
                    >
                      选定
                    </GhostButton>,
                  )}
                />
              ))}
            </ul>
          </div>
        </Collapse>
      )}

      {pool.length > 0 && (
        <div className="card-sk__pool mt-5">
          <button
            type="button"
            className={`arc-btn arc-btn--sm card-sk__pool-toggle${poolOpen ? " is-open" : ""}`}
            aria-expanded={poolOpen}
            aria-controls={poolId}
            onClick={() => {
              setPoolMounted(true)
              setPoolOpen((v) => !v)
            }}
          >
            <span>{poolOpen ? "收起技能池" : `可洗出技能池 (${pool.length})`}</span>
            <LuChevronDown className={`card-inspect__wb-chevron${poolOpen ? " is-up" : ""}`} aria-hidden />
          </button>
          <Collapse open={poolOpen} id={poolId}>
            <div className="card-sk__pool-body pt-3">
              <p className="card-sk__dim text-xs leading-relaxed text-white/55">
                同职业、稀有度匹配，且不含卡上已有技能的全部候选；随机重洗从中等概率抽取。
              </p>
              {poolMounted && (
                <ul className="card-sk__list card-sk__pool-list mt-3 divide-y divide-white/[0.06]">
                  {pool.map((def) => (
                    <SkillRow
                      key={def.id}
                      def={def}
                      fallback={{ name: def.name, element: def.element, ap: def.ap, passive: def.passive }}
                    />
                  ))}
                </ul>
              )}
            </div>
          </Collapse>
        </div>
      )}

      {error}
    </section>
  )
}
