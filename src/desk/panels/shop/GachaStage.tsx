import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from "react"
import { FiHelpCircle } from "react-icons/fi"

import { RARITIES, type Rarity } from "@/card/types"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudSection, HudStat, HudStats } from "@/desk/hud/HudParts"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import { useLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import "@/desk/hud/hud.css"
import "@/desk/panels/shop/gacha-panel.css"

/** 卡池的一句话说明（信息栏标题下面那行） */
export const GACHA_NOTE: Record<PackPool, string> = {
  starter: "一次性 · 必出传奇",
  normal: "日常主力",
  golden: "任务产出",
  radiant: "周常奖励",
  sky: "月常奖励",
  prism: "赛季牌面",
  bulk: "补给箱产出",
}

export interface GachaPoolItem {
  id: PackPool
  /** 短名：「普通」「黄金」…… */
  name: string
  /** null = 库存不知道（显示 ?） */
  count: number | null
}

interface FlatLabels {
  title: string
  picker: string
  open: string
  stock: string
  perPack: string
  /** 库存行下面灰色的卡包描述 */
  desc: string
  skip: string
  odds: string
  foil: string
  mirrorNote: string
  rulesLabel: string
  rulesAria: string
  onOpenRules?: () => void
  poolLabel: (item: GachaPoolItem) => string
  rarityLabel: (rarity: Rarity) => string
  formatChance: (chance: number) => string
}

/** 稀有度条的最短宽度（占整条的百分比）：再小的概率也要看得见 */
const ODDS_BAR_MIN = 7

export function percent(value: number) {
  if (value >= 10) return `${Math.round(value * 10) / 10}%`
  if (value >= 1) return `${Math.round(value * 100) / 100}%`
  return `${Math.round(value * 1000) / 1000}%`
}

/**
 * 开包台：卡包按卡池扇形排开，选中的卡包抬到面前，右边一栏是卡池信息。
 * 桌面抽卡面板和扁平开包页共用；开包怎么开、结果怎么摆由外面决定。
 * 颜色全读 --hud-*，扁平页在外层把这些变量换成扁平色板。
 */
export function GachaStage({
  pools,
  pool,
  onSelect,
  selectDisabled,
  canOpen,
  hint,
  onOpen,
  artRef,
  results,
  packSize,
  weights,
  foilRate,
  oddsTitle = "出卡概率",
  flat,
  skip,
  onSkip,
  skipDisabled,
  notices,
  actions,
  pager,
  lift,
}: {
  pools: readonly GachaPoolItem[]
  pool: PackPool
  onSelect: (id: PackPool) => void
  selectDisabled?: boolean
  canOpen: boolean
  /** 抬起的卡包下面那句提示 */
  hint: string
  onOpen: () => void
  /** 抬起的卡包：开包层从这里放大出来 */
  artRef?: Ref<HTMLButtonElement>
  /** 有值时替换掉抬起的卡包（桌面「跳过动画」时摆开出的卡） */
  results?: ReactNode
  packSize: number
  weights: Record<string, number> | undefined
  foilRate: number | undefined
  oddsTitle?: string
  flat?: FlatLabels
  skip: boolean
  onSkip: (next: boolean) => void
  skipDisabled?: boolean
  /** 信息栏里的错误、提醒 */
  notices?: ReactNode
  /** 信息栏底部的按钮 */
  actions?: ReactNode
  /** 卡包选择区下面的翻页条（卡包多于一页时由外部传入） */
  pager?: ReactNode
  /** 抬起的卡包后面的内容（扁平页放发牌动画） */
  lift?: ReactNode
}) {
  const locale = useLocale()
  const current = pools.find((item) => item.id === pool)
  const name = current?.name ?? ""
  const count = current?.count ?? null
  const total = RARITIES.reduce(
    (sum, rarity) => sum + Math.max(0, weights?.[rarity] ?? 0),
    0
  )
  const odds =
    total > 0
      ? RARITIES.filter((rarity) => flat || (weights?.[rarity] ?? 0) > 0).map(
          (rarity) => [rarity, (weights?.[rarity] ?? 0) / total] as const
        )
      : []
  const formatChance = flat?.formatChance ?? ((chance: number) => percent(chance * 100))
  const mid = (pools.length - 1) / 2
  const fanRef = useRef<HTMLDivElement>(null)

  // 窄屏扇形改成横滑：选中的卡包不在视野里时滚到中间（排不满不会滚）
  useEffect(() => {
    const fan = fanRef.current
    const picked = fan?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!fan || !picked || fan.scrollWidth <= fan.clientWidth) return
    const box = fan.getBoundingClientRect()
    const item = picked.getBoundingClientRect()
    fan.scrollLeft += item.left - box.left - (box.width - item.width) / 2
  }, [pool, pools.length])

  const probabilities = (
    <>
      <HudSection icon="star" title={oddsTitle} />
      <dl className="gacha-odds" aria-label={flat?.odds ?? oddsTitle}>
        {odds.map(([rarity, chance]) => (
          <div key={rarity} style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}>
            <dt>
              <i aria-hidden />
              {flat?.rarityLabel(rarity) ?? rarityName(rarity, locale)}
            </dt>
            <dd>{formatChance(chance)}</dd>
          </div>
        ))}
        {(flat || (!!foilRate && foilRate > 0)) && (
          <div className="gacha-odds__foil">
            <dt>
              <HudIcon name="sparkle" />
              {flat?.foil ?? "闪卡"}
            </dt>
            <dd>{formatChance(foilRate ?? 0)}</dd>
          </div>
        )}
      </dl>
    </>
  )

  return (
    <div className="gacha-stage" data-pool={pool}>
      <section className="gacha" data-hud-backdrop>
        {results ?? (
          <div className={`gacha-lift ${canOpen ? "" : "is-empty"}`}>
            {lift}
            <button
              type="button"
              className="gacha-lift__pack"
              ref={artRef}
              aria-label={flat?.open ?? `拆开${name}卡包`}
              disabled={!canOpen}
              data-sfx="none"
              onClick={onOpen}
            >
              <PackArt pool={pool} />
            </button>
            <p className="gacha-lift__hint">{hint}</p>
          </div>
        )}

        <div className="gacha-fan" ref={fanRef} role="group" aria-label={flat?.picker ?? "卡池"}>
          {pools.map((item, index) => {
            // 扇形按张数摊开：最外侧固定转 12°、下沉 14px，卡包多了也不会越排越歪
            const t = mid > 0 ? (index - mid) / mid : 0
            return (
              <button
                key={item.id}
                type="button"
                className={`gacha-fan__pack ${item.count === 0 ? "is-zero" : ""}`}
                aria-pressed={pool === item.id}
                aria-label={flat?.poolLabel(item) ?? `${item.name}卡包，库存 ${item.count ?? "未知"}`}
                disabled={selectDisabled}
                data-sfx="none"
                style={
                  {
                    "--r": `${t * 12}deg`,
                    "--y": `${t * t * 14}px`,
                    "--fan-i": index,
                  } as CSSProperties
                }
                onClick={() => onSelect(item.id)}
              >
                <span className="gacha-fan__art" aria-hidden>
                  <PackArt pool={item.id} />
                </span>
                <span className="gacha-fan__label">
                  <b>{item.name}</b>
                  <span className="hud-count">{item.count ?? "?"}</span>
                </span>
              </button>
            )
          })}
        </div>
        {pager}
      </section>

      <aside className="gacha-info" aria-label={flat?.title ?? "卡池信息"}>
        {flat ? (
          <>
            <h2 className="gacha-info__title">{flat.title}</h2>
            <p className="gacha-info__stock">{flat.stock} · {flat.perPack}</p>
            <p className="gacha-info__desc">{flat.desc}</p>
            <div className="fl-odds" role="group" aria-label={flat.odds}>
              <div className="fl-odds__head">
                <span>{flat.odds}</span>
                <span className="fl-odds__meta">
                  <span className="fl-odds__foil">
                    <HudIcon name="sparkle" />
                    {flat.foil} {formatChance(foilRate ?? 0)}
                  </span>
                  <span className="fl-odds__mirror">· {flat.mirrorNote}</span>
                  {flat.onOpenRules && (
                    <button
                      type="button"
                      className="fl-odds__rules-btn"
                      aria-label={flat.rulesAria}
                      onClick={flat.onOpenRules}
                    >
                      <FiHelpCircle aria-hidden />
                      <span>{flat.rulesLabel}</span>
                    </button>
                  )}
                </span>
              </div>
              {odds.map(([rarity, chance]) => (
                <div
                  key={rarity}
                  className="fl-odds__row"
                  data-empty={chance <= 0 || undefined}
                  style={{ "--c": RARITY_COLOR[rarity] } as CSSProperties}
                >
                  <span className="fl-odds__name">{flat.rarityLabel(rarity)}</span>
                  <span className="fl-odds__track" aria-hidden>
                    <i style={{ width: chance <= 0 ? 0 : `${Math.min(100, Math.max(ODDS_BAR_MIN, chance * 100))}%` }} />
                  </span>
                  <span className="fl-odds__value">{formatChance(chance)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>{`${name}卡包`}</h2>
            <p className="gacha-info__sub">{GACHA_NOTE[pool]}</p>
            <HudStats>
              <HudStat icon="packs" label="库存" tone="gold">
                {count ?? "?"}
                <small> 包</small>
              </HudStat>
              <HudStat icon="album" label="每包">
                {packSize}
                <small> 张</small>
              </HudStat>
            </HudStats>
            {probabilities}
          </>
        )}

        {notices}

        <div className="gacha-info__foot">
          <label className="gacha-skip">
            <input
              type="checkbox"
              checked={skip}
              disabled={skipDisabled}
              onChange={() => onSkip(!skip)}
            />
            <span className="gacha-skip__track" aria-hidden />
            <span>{flat?.skip ?? "跳过开包动画"}</span>
          </label>
          {actions}
        </div>
      </aside>
    </div>
  )
}
