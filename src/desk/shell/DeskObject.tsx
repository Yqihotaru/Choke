import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from "react"

import { playSfx } from "@/audio/sfx"

import { OBJECT_META, type DeskObjectId } from "@/desk/lib/objects"
import { POOL_META, POOL_ORDER } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { PackArt } from "@/desk/opening/PackArt"
import { hpTone } from "@/flat/expedition/metrics"
import { formatLeft } from "@/flat/ui/time"
const PlantationPot = lazy(() =>
  import("@/plantation/PlantationDeskLink").then((m) => ({ default: m.PlantationPot })),
)
import "@/desk/desk-objects.css"

export interface DealButtonState {
  pool: PackPool
  available: boolean
  pressing: boolean
  /** 每次按下 +1；用作 key，强制重挂按钮让 CSS 动画一定从头播 */
  pressId: number
  onPool: (pool: PackPool) => void
  onPressed: () => void
}

interface Props {
  id: DeskObjectId
  username: string | null
  avatarUrl: string | null
  /** 是否有卡正悬在它上面（卡册收卡 / 纸盒收卡包） */
  dropping: boolean
  deal: DealButtonState
  /** 等级未到：保持物件可见，但盖一层封条 / 等级徽章 */
  locked?: boolean
  /** 封条上的短字，由 lockBadgeOf 给 */
  lockBadge?: string
  /** 对战垫上画的远征状态（进行中 / 保存退出的那一局），null = 没有 */
  expedition?: MatExpedition | null
  /** 公告板角标显示可领奖的委托数，不含签到 */
  badge?: number
}

/** 对战垫要画的远征状态，DeskPage 从 run.current 算好传进来 */
export interface MatExpedition {
  mapName: string
  /** 第几步（从 1 开始） */
  step: number
  stars: number
  maxStars: number
  hpPct: number
  /** 离到期还剩多少毫秒；≤ 0 = 到点了，服务端正在结算 */
  leftMs: number
  suspended: boolean
}

/** 剩不到一小时：时间胶囊换警告色 */
const URGENT_MS = 3_600_000

/** 胶囊里的短时间：时:分，超过一天写天数 */
function clockOf(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  const days = Math.floor(minutes / 1440)
  if (days > 0) return `${days} 天 ${Math.floor((minutes % 1440) / 60)} 时`
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}

/** 桌上的实物。全部用 CSS 画，光从左上来；点一下翻开对应面板，按钮例外。 */
export function DeskObject({
  id,
  username,
  avatarUrl,
  dropping,
  deal,
  locked = false,
  lockBadge,
  expedition = null,
  badge = 0,
}: Props) {
  const meta = OBJECT_META[id]
  return (
    <div
      className={`obj ${dropping ? "is-dropping" : ""} ${locked ? "is-locked" : ""}`}
      data-object={id}
      data-locked={locked || undefined}
    >
      {id === "album" && (
        <div className="obj-binder">
          <div className="obj-binder__tabs">
            <i />
            <i />
            <i />
          </div>
          <div className="obj-binder__cover">
            <div className="obj-binder__spine">
              <i />
              <i />
              <i />
            </div>
            <div className="obj-binder__label">
              <b>{meta.label}</b>
              <em>{meta.sub}</em>
            </div>
          </div>
        </div>
      )}


      {id === "account" && (
        <div className="obj-badge">
          <i className="obj-badge__strap" />
          <i className="obj-badge__clip" />
          <div className="obj-badge__card">
            <em>CHOKE STAFF</em>
            <div className="obj-badge__photo">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt=""
                  draggable={false}
                  referrerPolicy="no-referrer"
                />
              ) : (
                (username ?? "?").slice(0, 1).toUpperCase()
              )}
            </div>
            <b>{username ?? "未登录"}</b>
            <i className="obj-badge__code" />
          </div>
        </div>
      )}

      {id === "market" && (
        <div className="obj-crate">
          <div className="obj-crate__front">
            <i />
            <i />
            <i />
          </div>
          <div className="obj-tag">
            <i />
            <b>{meta.label}</b>
            <em>¥ {meta.sub}</em>
          </div>
        </div>
      )}

      {id === "backpack" && (
        <div className="obj-box">
          <i className="obj-box__lid" />
          <i className="obj-box__clasp" />
          <div className="obj-box__label">
            <b>{meta.label}</b>
            <em>{meta.sub}</em>
          </div>
        </div>
      )}

      {id === "packs" && (
        <div className="obj-stand">
          <i className="obj-stand__back" />
          <div className="obj-stand__row">
            {POOL_ORDER.slice(0, 3).map((pool) => (
              <div key={pool} className="obj-stand__pack">
                <PackArt pool={pool} />
              </div>
            ))}
          </div>
          <div className="obj-stand__front">
            <b>{meta.label}</b>
            <em>{meta.sub}</em>
          </div>
        </div>
      )}

      {id === "deck" && (
        <div className="obj-tray">
          {Array.from({ length: 7 }, (_, index) => (
            <i key={index} className="obj-tray__slot" />
          ))}
          <b className="obj-tray__label">{meta.label}</b>
        </div>
      )}

      {id === "battle" && (
        <div
          className="obj-mat"
          data-live={expedition ? "" : undefined}
          data-hp={expedition ? hpTone(expedition.hpPct) : undefined}
          data-urgent={
            expedition && expedition.leftMs < URGENT_MS ? "" : undefined
          }
        >
          <i className="obj-mat__zone" />
          <i className="obj-mat__zone" />
          <span>VS</span>
          {expedition ? (
            <>
              <i className="obj-mat__pulse" />
              <i
                className="obj-mat__hp"
                style={{ "--hp": `${expedition.hpPct}%` } as CSSProperties}
              />
              <em className="obj-mat__time">
                {expedition.leftMs > 0
                  ? `${expedition.suspended ? "已保存" : "远征中"} · ${clockOf(expedition.leftMs)}`
                  : "正在结算"}
              </em>
              {/* 悬停时浮在垫子上方的小卡：完整信息 */}
              <div className="obj-mat__peek">
                <strong>{expedition.mapName}</strong>
                <small>
                  第 {expedition.step} 步
                  {expedition.maxStars > 0 &&
                    ` · ★ ${expedition.stars}/${expedition.maxStars}`}
                </small>
                <small>
                  HP {expedition.hpPct}%
                  {expedition.leftMs > 0 &&
                    ` · 剩 ${formatLeft(expedition.leftMs)}`}
                </small>
                <em>
                  {expedition.suspended
                    ? "点对战垫继续远征"
                    : "点对战垫回到地图"}{" "}
                  ›
                </em>
              </div>
            </>
          ) : (
            <b>{meta.label}</b>
          )}
        </div>
      )}

      {id === "quests" && (
        <div
          className="obj-board"
          data-news={badge > 0 ? Math.min(badge, 3) : undefined}
        >
          <div className="obj-board__face">
            <i className="obj-board__note" />
            <i className="obj-board__note" />
            <i className="obj-board__note" />
          </div>
          <div className="obj-board__plaque">
            <b>{meta.label}</b>
            <em>{meta.sub}</em>
          </div>
        </div>
      )}

      {id === "shop" && (
        <div className="obj-stall">
          <i className="obj-stall__back" />
          <div className="obj-stall__awning">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="obj-stall__goods">
            <i className="obj-stall__box" />
            <i className="obj-stall__box obj-stall__box--small" />
            <i className="obj-stall__coins" />
          </div>
          <div className="obj-stall__counter">
            <b>{meta.label}</b>
            <em>{meta.sub}</em>
          </div>
        </div>
      )}

      {id === "plantation" && (
        <Suspense fallback={null}>
          <PlantationPot />
        </Suspense>
      )}

      {badge > 0 && !locked && (
        <b className="obj-count" aria-hidden>
          {badge > 99 ? "99+" : badge}
        </b>
      )}

      {id === "button" && (
        <div
          className={`obj-deal ${deal.available ? "" : "is-empty"}`}
          style={{ "--pool": POOL_META[deal.pool].color } as CSSProperties}
        >
          <div
            key={deal.pressId}
            className={`obj-deal__button ${deal.pressing ? "is-pressing" : ""}`}
            onAnimationEnd={deal.onPressed}
          />
          <PoolPicker pool={deal.pool} onPool={deal.onPool} />
        </div>
      )}

      {locked && (
        <div className="obj-lock" aria-hidden>
          <i className="obj-lock__seal">SEALED</i>
          <b className="obj-lock__badge">{lockBadge}</b>
        </div>
      )}
    </div>
  )
}

/** 发牌按钮下的卡池下拉框：平时只显示当前卡池，点开向下展开六个卡池。 */
function PoolPicker({
  pool,
  onPool,
}: {
  pool: PackPool
  onPool: (pool: PackPool) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div
      ref={root}
      className={`obj-pick ${open ? "is-open" : ""}`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="obj-pick__box"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`当前${POOL_META[pool].label}，切换卡池`}
        onClick={() => setOpen((v) => !v)}
      >
        <i
          className="obj-pick__dot"
          style={{ background: POOL_META[pool].color }}
        />
        <span>{POOL_META[pool].label}</span>
        <i className="obj-pick__arrow" />
      </button>
      {open && (
        <div className="obj-pick__menu" role="menu" aria-label="切换卡池">
          {POOL_ORDER.map((it) => (
            <button
              key={it}
              type="button"
              role="menuitemradio"
              aria-checked={it === pool}
              className="obj-pick__item"
              onClick={() => {
                playSfx("tick")
                onPool(it)
                setOpen(false)
              }}
            >
              <i
                className="obj-pick__dot"
                style={{ background: POOL_META[it].color }}
              />
              <span>{POOL_META[it].label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
