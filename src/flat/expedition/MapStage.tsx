import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import type { ExpeditionNodePreview } from "@choke/shared/expedition/view"

import { KIND_LABEL, TILE_DEPTH, TILE_H, TILE_W, computeFogWindow, kindOf, titleOf, type MapLayout } from "./layout"
import { NodeEffects, NodeIcon } from "./NodeIcon"

const HW = TILE_W / 2
const HH = TILE_H / 2
const TOP_FACE = `0,${-HH} ${HW},0 0,${HH} ${-HW},0`
const LEFT_WALL = `${-HW},0 0,${HH} 0,${HH + TILE_DEPTH} ${-HW},${TILE_DEPTH}`
const RIGHT_WALL = `0,${HH} ${HW},0 ${HW},${TILE_DEPTH} 0,${HH + TILE_DEPTH}`
const RING = `0,${-HH - 10} ${HW + 20},0 0,${HH + 10} ${-HW - 20},0`

/** 窄屏阈值：气泡改成贴底的面板，地块缩小 */
const NARROW = 640

function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value))
}

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text
}

/**
 * 等距 2.5D 菱形地块推进地图。
 * 视野规则不变：身后 1 步、当前、前方 1 步可看详情，前方 2 步只显示类别轮廓。
 * 地图上不弹窗：点格子在行动栏里看详情；悬停只出文字小提示；双击可前往的格子直接出发。
 */
export function MapStage({
  layout,
  position,
  availableNext,
  pickable,
  selected,
  previews,
  busy,
  onSelect,
  onClear,
  onGo,
}: {
  layout: MapLayout
  position: string
  /** 服务端给出的可通行下一步（用于区分前方 1 步是否受 flag 锁定） */
  availableNext: readonly string[]
  /** 当前格已完成后真正可立即前往的下一步 */
  pickable: readonly string[]
  selected: string
  previews: Record<string, ExpeditionNodePreview>
  busy: boolean
  onSelect: (id: string) => void
  /** 点了地图空白处 */
  onClear: () => void
  onGo: (id: string) => void
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "-")
  const stageRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 960, h: 600 })
  const [animate, setAnimate] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)

  // 走了一步：记下从哪来，画一颗沿路滑过去的光点
  const [lastPosition, setLastPosition] = useState(position)
  const [trail, setTrail] = useState<{ from: string; to: string; key: number } | null>(null)
  if (lastPosition !== position) {
    setLastPosition(position)
    setTrail((current) => ({ from: lastPosition, to: position, key: (current?.key ?? 0) + 1 }))
  }

  useLayoutEffect(() => {
    const element = stageRef.current
    if (!element) return
    const measure = () => {
      const next = { w: element.clientWidth || 960, h: element.clientHeight || 600 }
      setSize((current) => (current.w === next.w && current.h === next.h ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const frame = requestAnimationFrame(() => setAnimate(true))
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  const here = layout.nodes[position]
  const fog = useMemo(
    () => computeFogWindow(layout, position, availableNext),
    [availableNext, layout, position],
  )
  const pickSet = useMemo(() => new Set(pickable), [pickable])

  if (!here) return <div className="xp-stage" ref={stageRef} />

  // 镜头：当前格放在左下，前方两步向右上展开（地图区已让出右侧行动栏）
  const narrow = size.w < NARROW
  const scale = narrow
    ? clamp(0.45, 0.8, Math.min(size.w / 620, size.h / 480))
    : clamp(0.7, 1.4, Math.min(size.w / 800, size.h / 470))
  const anchorX = size.w * (narrow ? 0.24 : 0.26)
  const anchorY = size.h * (narrow ? 0.64 : 0.68)
  const tx = anchorX - here.x * scale
  const ty = anchorY - here.y * scale
  const worldTransform = `translate(${tx}px, ${ty}px) scale(${scale})`
  const toScreen = (id: string) => {
    const placed = layout.nodes[id]
    return placed ? { x: tx + placed.x * scale, y: ty + placed.y * scale } : null
  }

  const selectedIsNext = fog.byId[selected]?.visibility === "next"
  const hasAnyFogAhead = fog.nodes.some((entry) => entry.visibility === "horizon") || fog.hasBeyond.size > 0
  const beamId = `${uid}-beam`
  const bossBeamId = `${uid}-boss-beam`
  const beamFadeId = `${uid}-beam-fade`
  const beamMaskId = `${uid}-beam-mask`
  const lanternX = `${Math.round((anchorX / Math.max(1, size.w)) * 100)}%`
  const lanternY = `${Math.round((anchorY / Math.max(1, size.h)) * 100)}%`

  // 悬停小提示：纯文字，不带按钮
  const hoverEntry = hovered ? fog.byId[hovered] : undefined
  const hoverAt = hovered && hoverEntry && hoverEntry.visibility !== "current" ? toScreen(hovered) : null
  let tip: { title: string; sub: string } | null = null
  if (hoverEntry && hoverAt) {
    const kind = kindOf(hoverEntry.placed.node)
    const preview = previews[hoverEntry.placed.id]
    const delta = preview?.threat ?? hoverEntry.placed.node.threat ?? 0
    const parts = [KIND_LABEL[kind]]
    if (hoverEntry.visibility === "next" && delta !== 0) parts.push(`威胁 ${delta > 0 ? `+${delta}` : delta}`)
    if (hoverEntry.visibility === "horizon") parts.push("前方两步 · 详情未知")
    else if (hoverEntry.visibility === "past") parts.push("已通过")
    else if (hoverEntry.locked) parts.push("条件未满足")
    else parts.push(pickSet.has(hoverEntry.placed.id) ? "双击前往" : "点击查看")
    tip = {
      title:
        hoverEntry.visibility === "horizon"
          ? "？？？"
          : preview?.encounter && preview.title === KIND_LABEL[kind]
            ? preview.encounter.name
            : preview?.title ?? titleOf(hoverEntry.placed.node),
      sub: parts.join(" · "),
    }
  }

  const trailFrom = trail ? layout.nodes[trail.from] : undefined
  const trailTo = trail ? layout.nodes[trail.to] : undefined

  return (
    <div
      className="xp-stage"
      ref={stageRef}
      data-animate={animate}
      style={{ "--xp-lantern-x": lanternX, "--xp-lantern-y": lanternY } as CSSProperties}
      onClick={onClear}
    >
      <div className="xp-atmosphere" aria-hidden />
      <svg
        className="xp-svgmap"
        viewBox={`0 0 ${size.w} ${size.h}`}
        role="group"
        aria-label="远征 2.5D 推进地图（仅显示周围视野）"
      >
        <defs>
          <linearGradient id={beamId} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" className="xp-svg-beam-0" />
            <stop offset="55%" className="xp-svg-beam-1" />
            <stop offset="100%" className="xp-svg-beam-2" />
          </linearGradient>
          <linearGradient id={bossBeamId} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" className="xp-svg-boss-0" />
            <stop offset="100%" className="xp-svg-boss-1" />
          </linearGradient>
          {/* 光柱左右两侧羽化 */}
          <linearGradient id={beamFadeId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="26%" stopColor="#fff" stopOpacity="1" />
            <stop offset="74%" stopColor="#fff" stopOpacity="1" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id={beamMaskId} maskContentUnits="objectBoundingBox">
            <rect x="0" y="0" width="1" height="1" fill={`url(#${beamFadeId})`} />
          </mask>
        </defs>

        <g className="xp-world" style={{ transform: worldTransform }}>
          {/* 连线层：沿等距网格的直线 */}
          <g className="xp-roads">
            {fog.edges.map((edge) => {
              const from = layout.nodes[edge.from]!
              const to = layout.nodes[edge.to]!
              const isChosen = edge.kind === "next" && selected === edge.to
              const isMuted = edge.kind === "next" && selectedIsNext && selected !== edge.to
              const d = `M ${from.x} ${from.y} L ${to.x} ${to.y}`
              const cls = [
                "xp-road",
                `xp-road--${edge.kind}`,
                isChosen ? "is-sel" : "",
                isMuted ? "is-muted" : "",
                edge.locked ? "is-locked" : "",
              ]
                .filter(Boolean)
                .join(" ")
              return (
                <g key={`${edge.from}>${edge.to}`}>
                  {isChosen && <path className="xp-road__glow" d={d} />}
                  <path className={cls} d={d} />
                </g>
              )
            })}
            {/* 前方 2 步之后延伸进迷雾的短尾迹 */}
            {Array.from(fog.hasBeyond).map((fromId) => {
              const from = layout.nodes[fromId]!
              return (
                <path
                  key={`beyond:${fromId}`}
                  className="xp-road xp-road--beyond"
                  d={`M ${from.x} ${from.y} L ${from.x + 170} ${from.y - 85}`}
                />
              )
            })}
          </g>

          {/* 菱形地块层 */}
          <g className="xp-nodes">
            {fog.nodes.map((entry, index) => {
              const { placed, visibility, locked } = entry
              const kind = kindOf(placed.node)
              const clipId = `${uid}-clip-${index}`
              const preview = previews[placed.id]
              const canMove = pickSet.has(placed.id)
              const clickable = visibility !== "horizon"
              const isSelected = selected === placed.id
              const isDimmedBranch = visibility === "next" && selectedIsNext && !isSelected
              const distance = Math.max(0, Math.round(placed.col - here.col) + 1)

              const displayName =
                preview?.encounter && preview.title === KIND_LABEL[kind]
                  ? preview.encounter.name
                  : preview?.title ?? titleOf(placed.node)
              const threatDelta = preview?.threat ?? placed.node.threat ?? 0

              const className = [
                "xp-node",
                `xp-k-${kind}`,
                `xp-vis-${visibility}`,
                isSelected ? "is-sel" : "",
                canMove ? "is-pick" : "",
                locked ? "is-locked" : "",
                isDimmedBranch ? "is-dimmed" : "",
              ]
                .filter(Boolean)
                .join(" ")

              const ariaLabel =
                visibility === "horizon"
                  ? `前方两步，${KIND_LABEL[kind]}轮廓`
                  : `${displayName}，${KIND_LABEL[kind]}${
                      visibility === "current"
                        ? "，当前位置"
                        : visibility === "past"
                          ? "，已通过"
                          : locked
                            ? "，条件未满足"
                            : canMove
                              ? "，可前往"
                              : "，前方路线"
                    }`

              return (
                <g
                  key={placed.id}
                  className={className}
                  transform={`translate(${placed.x} ${placed.y})`}
                  style={{ "--d": distance } as CSSProperties}
                  onClick={
                    clickable
                      ? (event) => {
                          event.stopPropagation()
                          onSelect(placed.id)
                        }
                      : undefined
                  }
                  onDoubleClick={
                    canMove
                      ? (event) => {
                          event.stopPropagation()
                          if (!busy) onGo(placed.id)
                        }
                      : undefined
                  }
                  onPointerEnter={() => setHovered(placed.id)}
                  onPointerLeave={() => setHovered((current) => (current === placed.id ? null : current))}
                  role={clickable ? "button" : "presentation"}
                  tabIndex={clickable ? 0 : -1}
                  aria-label={ariaLabel}
                  aria-pressed={clickable ? isSelected : undefined}
                  onKeyDown={
                    clickable
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            if (isSelected && canMove && !busy) onGo(placed.id)
                            else onSelect(placed.id)
                          }
                        }
                      : undefined
                  }
                >
                  <g className="xp-node__rise">
                    <ellipse className="xp-tile__shadow" cx="0" cy={TILE_DEPTH + 14} rx={HW * 0.78} ry={HH * 0.62} />
                    <g className="xp-node__lift">
                      <g className="xp-node__land">
                        <polygon className="xp-tile__left" points={LEFT_WALL} />
                        <polygon className="xp-tile__right" points={RIGHT_WALL} />
                        <polygon className="xp-tile__top" points={TOP_FACE} />
                        <polygon className="xp-tile__sheen" points={`0,${-HH} ${HW},0 ${HW * 0.55},${HH * 0.1} ${-HW * 0.45},${-HH * 0.45}`} />
                        <clipPath id={clipId}>
                          <polygon points={TOP_FACE} />
                        </clipPath>
                        {visibility !== "past" && <NodeEffects kind={kind} clipId={clipId} hw={HW} hh={HH} />}
                        <polygon className="xp-tile__ring" points={RING} />

                        {visibility === "past" ? (
                          <text className="xp-tile__check" x="0" y={-HH * 0.12} textAnchor="middle">
                            ✓
                          </text>
                        ) : (
                          <g className="xp-node__icon" transform={`translate(0 ${visibility === "horizon" ? 0 : -HH * 0.22}) scale(1.35 1.1)`}>
                            <NodeIcon kind={kind} />
                          </g>
                        )}
                        {visibility !== "horizon" && (
                          <text className="xp-tile__name" x="0" y={HH * 0.48} textAnchor="middle">
                            {truncate(displayName, 9)}
                          </text>
                        )}
                        {visibility === "horizon" && (
                          <text className="xp-tile__kind" x="0" y={HH * 0.5} textAnchor="middle">
                            {KIND_LABEL[kind]}
                          </text>
                        )}
                      </g>
                    </g>
                    {/* 当前格的呼吸光环：画在地块之后，扩散时不被侧壁挡住 */}
                    {visibility === "current" && <polygon className="xp-tile__pulse" points={RING} />}

                    {visibility === "current" && (
                      <rect
                        className="xp-tile__beam"
                        x={-HW * 0.6}
                        y={-200}
                        width={HW * 1.2}
                        height={200}
                        fill={`url(#${kind === "boss" ? bossBeamId : beamId})`}
                        mask={`url(#${beamMaskId})`}
                        pointerEvents="none"
                      />
                    )}
                    {visibility === "next" && threatDelta !== 0 && (
                      <g
                        className={`xp-threat-tag ${threatDelta > 0 ? "is-warn" : "is-good"}`}
                        transform={`translate(${HW * 0.66} ${-HH * 0.86})`}
                      >
                        <rect x="-36" y="-13" width="72" height="26" rx="13" />
                        <text x="0" y="5" textAnchor="middle">
                          威胁 {threatDelta > 0 ? `+${threatDelta}` : threatDelta}
                        </text>
                      </g>
                    )}
                    {visibility === "current" && (
                      <g className="xp-tile__tag" transform={`translate(0 ${HH + TILE_DEPTH + 26})`}>
                        <rect x="-50" y="-14" width="100" height="28" rx="14" />
                        <text x="0" y="5" textAnchor="middle">
                          当前位置
                        </text>
                      </g>
                    )}
                    {visibility === "next" && locked && (
                      <g className="xp-tile__tag xp-tile__tag--locked" transform={`translate(0 ${HH + TILE_DEPTH + 26})`}>
                        <rect x="-56" y="-14" width="112" height="28" rx="14" />
                        <text x="0" y="5" textAnchor="middle">
                          🔒 条件未满足
                        </text>
                      </g>
                    )}
                  </g>
                </g>
              )
            })}
          </g>

          {/* 推进光点：沿路从上一格滑到这一格 */}
          {trail && trailFrom && trailTo && (
            <g key={trail.key} className="xp-traveler" pointerEvents="none">
              <circle className="xp-traveler__halo" r="22">
                <animateMotion dur="0.6s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" path={`M ${trailFrom.x} ${trailFrom.y} L ${trailTo.x} ${trailTo.y}`} />
              </circle>
              <circle className="xp-traveler__core" r="9">
                <animateMotion dur="0.6s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" path={`M ${trailFrom.x} ${trailFrom.y} L ${trailTo.x} ${trailTo.y}`} />
              </circle>
            </g>
          )}
        </g>
      </svg>

      {/* 可前往的格子头顶浮出「前往」：单击选中、双击出发 */}
      {pickable.map((id) => {
        const at = toScreen(id)
        if (!at) return null
        return (
          <button
            key={`go:${id}`}
            type="button"
            className="xp-go"
            data-solo={pickable.length === 1 || undefined}
            data-on={selected === id || undefined}
            style={{ "--gx": `${Math.round(at.x)}px`, "--gy": `${Math.round(at.y - (HH + 30) * scale)}px` } as CSSProperties}
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation()
              if (selected === id) onGo(id)
              else onSelect(id)
            }}
          >
            <span>{selected === id ? "出发 ⏎" : pickable.length === 1 ? "前进" : "可前往"}</span>
          </button>
        )
      })}

      {tip && hoverAt && (
        <div
          className="xp-tip"
          style={{ "--tx": `${Math.round(hoverAt.x)}px`, "--ty": `${Math.round(hoverAt.y + (HH + TILE_DEPTH + 14) * scale)}px` } as CSSProperties}
          aria-hidden
        >
          <b>{truncate(tip.title, 14)}</b>
          <span>{tip.sub}</span>
        </div>
      )}

      {hasAnyFogAhead && (
        <div className="xp-fog-copy" aria-hidden>
          <b>未知前路</b>
          <span>步步揭晓…</span>
        </div>
      )}
    </div>
  )
}
