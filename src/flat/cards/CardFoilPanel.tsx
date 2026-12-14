import { useEffect, useId, useState, type ReactNode } from "react"
import { LuChevronDown, LuDiamond, LuLock } from "react-icons/lu"

import { trackCardLight } from "@/card/light"
import {
  HOLO_EFFECTS,
  HOLO_LABEL,
  fallbackHolo,
  isHoloEffect,
  type HoloEffect,
} from "@/card/holo/effects"
import { HoloFoil } from "@/card/holo/HoloFoil"
import { FOIL_COST, FOIL_REROLL_COST } from "@/card/economy"
import type { ApiUserCard } from "@/desk/session/api"
import type { CardFaceData } from "@choke/shared/types"

import "./card-foil-panel.css"

export interface CardFoilPanelProps {
  isOwner: boolean
  card: ApiUserCard
  face: CardFaceData
  /** 持有精华；钱包还没读到时为 null */
  essence: number | null
  busy: string | null
  /** 正在市场挂牌或私下交易中 */
  tradeLocked: boolean
  /** 图鉴里点选的临时试穿特效（只影响左侧大卡显示，不写入数据） */
  previewEffect: HoloEffect | null
  onPreviewChange: (effect: HoloEffect | null) => void
  onEnhance: (action: "foil" | "reroll") => void
  error?: ReactNode
}

const GRID_CLOSE_MS = 320

function FoilArt({ face }: { face: CardFaceData }) {
  return face.art ? (
    <img
      className="card-inspect__foil-art"
      src={face.art}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  ) : (
    <span className="card-inspect__foil-art is-fallback" aria-hidden>
      {face.name.slice(0, 1)}
    </span>
  )
}

export function CardFoilPanel({
  isOwner,
  card,
  face,
  essence,
  busy,
  tradeLocked,
  previewEffect,
  onPreviewChange,
  onEnhance,
  error,
}: CardFoilPanelProps) {
  const drawerId = useId()
  const [open, setOpen] = useState(false)
  // 网格只在展开期间挂载：收起动画走完再卸载，避免 22 层全息常驻
  const [gridMounted, setGridMounted] = useState(false)

  useEffect(trackCardLight, [])

  useEffect(() => {
    if (open || !gridMounted) return
    const timer = window.setTimeout(() => setGridMounted(false), GRID_CLOSE_MS)
    return () => window.clearTimeout(timer)
  }, [open, gridMounted])

  const toggle = () => {
    if (!open) setGridMounted(true)
    else onPreviewChange(null)
    setOpen((v) => !v)
  }

  const effectId: HoloEffect | null = card.foil
    ? isHoloEffect(card.foilEffect)
      ? card.foilEffect
      : fallbackHolo(card.id)
    : null
  const effectName = effectId ? HOLO_LABEL[effectId].note : ""

  const cost = card.foil ? FOIL_REROLL_COST : FOIL_COST
  const short = essence != null && essence < cost ? cost - essence : 0
  const disabled = busy !== null || tradeLocked || short > 0
  const working = busy === "foil" || busy === "reroll"

  return (
    <section className="card-inspect__panel">
      <div className="card-inspect__panel-head">
        <div className="card-inspect__foil-head">
          <h3>
            闪卡与全息
            <span className={`card-inspect__foil-badge${card.foil ? " is-on" : ""}`}>
              {card.foil ? `已镀闪 · ${effectName}` : "未镀闪"}
            </span>
          </h3>
        </div>
        <button
          type="button"
          className={`arc-btn arc-btn--sm card-inspect__foil-toggle${open ? " is-open" : ""}`}
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={toggle}
        >
          <span>{open ? "收起图鉴" : `${HOLO_EFFECTS.length} 种工艺图鉴`}</span>
          <LuChevronDown
            className={`card-inspect__wb-chevron${open ? " is-up" : ""}`}
            aria-hidden
          />
        </button>
      </div>

      <div className="card-inspect__lv-split">
        <div className="card-inspect__foil-info">
          {card.foil ? (
            <div className="card-inspect__foil-sample is-on card-face" aria-hidden>
              <FoilArt face={face} />
              <HoloFoil effect={card.foilEffect} seed={card.id} />
            </div>
          ) : (
            <div className="card-inspect__foil-sample is-empty" aria-hidden>
              <LuDiamond />
            </div>
          )}

          <div className="card-inspect__foil-copy">
            {card.foil ? (
              <>
                <p className="card-inspect__foil-main">
                  <span>
                    当前工艺：{effectName}（{effectId ? HOLO_LABEL[effectId].label : ""}）
                  </span>
                  <span className="card-inspect__foil-tag">工艺库 {HOLO_EFFECTS.length} 种可选</span>
                </p>
                <p className="card-inspect__foil-sub">
                  消耗 {FOIL_REROLL_COST} 精华重抽将必然更换为其他 {HOLO_EFFECTS.length - 1} 种工艺之一
                </p>
              </>
            ) : (
              <>
                <p className="card-inspect__foil-main">
                  消耗 {FOIL_COST} 精华随机解锁 {HOLO_EFFECTS.length} 种全息工艺之一（不改变稀有度与战斗属性）
                </p>
                <p className="card-inspect__foil-sub">
                  精华获取：分解或喂卡吃掉闪卡返还 3~192 精华（依品质递增，NPC 回收不产精华）
                </p>
              </>
            )}
            {tradeLocked && (
              <p className="card-inspect__foil-lock">
                <LuLock aria-hidden />
                挂牌或交易中不可镀闪/重抽，请先下架或撤回
              </p>
            )}
          </div>
        </div>

        <div className="card-inspect__lv-right">
          {!isOwner ? (
            <p className="card-inspect__muted">仅持有者可进行镀闪与全息操作。</p>
          ) : (
            <div className="card-inspect__lv-cta">
              <button
                type="button"
                className="arc-btn card-inspect__lv-main-btn card-inspect__foil-cta"
                disabled={disabled}
                onClick={() => onEnhance(card.foil ? "reroll" : "foil")}
              >
                {working ? "处理中…" : card.foil ? `重抽特效 · ${FOIL_REROLL_COST} 精华` : `镀闪 · ${FOIL_COST} 精华`}
              </button>
              {essence != null && (
                <span className="card-inspect__lv-pool-hint">
                  {tradeLocked ? (
                    "当前状态不可操作"
                  ) : (
                    <>
                      持有精华：{essence.toLocaleString("en-US")}
                      {short > 0 && <span className="card-inspect__foil-short">（还差 {short}）</span>}
                    </>
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {error}

      <div
        id={drawerId}
        className={`card-inspect__wb-collapse${open ? " is-open" : ""}`}
        aria-hidden={!open}
      >
        <div className="card-inspect__wb-collapse-inner">
          {gridMounted && (
            <div className="card-inspect__wb-drawer card-inspect__foil-drawer">
              <p className="card-inspect__foil-lead">
                <span>
                  悬停样本可预览全息反光，点击可在左侧大卡试穿；低画质模式下全息混合层会自动简化
                </span>
                <a
                  className="card-inspect__foil-credit"
                  href="https://github.com/simeydotme/pokemon-cards-css"
                  target="_blank"
                  rel="noreferrer"
                >
                  CSS 全息配方源自开源项目 pokemon-cards-css (simeydotme)
                </a>
              </p>
              {previewEffect && (
                <div className="card-inspect__foil-trial" role="status">
                  <span>
                    试穿中：{HOLO_LABEL[previewEffect].note}
                    <small>仅本地预览，不会改变真实镀闪状态</small>
                  </span>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm card-inspect__foil-trial-exit"
                    onClick={() => onPreviewChange(null)}
                  >
                    退出试穿
                  </button>
                </div>
              )}
              <ul className="card-inspect__foil-grid">
                {HOLO_EFFECTS.map((id) => {
                  const current = effectId === id
                  const trying = previewEffect === id
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        aria-pressed={trying}
                        className={`card-inspect__foil-tile${current ? " is-current" : ""}${trying ? " is-trying" : ""}`}
                        onClick={() => onPreviewChange(trying ? null : id)}
                      >
                        <span className="card-inspect__foil-thumb card-face">
                          <FoilArt face={face} />
                          <HoloFoil effect={id} seed={card.id} />
                        </span>
                        {current && <span className="card-inspect__foil-cur">当前</span>}
                        {trying && <span className="card-inspect__foil-cur is-trying">试穿中</span>}
                        <span className="card-inspect__foil-text">
                          <span className="card-inspect__foil-name">{HOLO_LABEL[id].note}</span>
                          <span className="card-inspect__foil-en">{HOLO_LABEL[id].label}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
