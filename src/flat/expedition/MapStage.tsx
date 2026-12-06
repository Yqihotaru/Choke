import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { FiCrosshair, FiX } from "react-icons/fi"
import type { ExpeditionNodePreview } from "@choke/shared/expedition/view"

import { kindLabel } from "@/i18n/labels"
import { getLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { nodeTitle } from "@/i18n/nodes"

import { KIND_LABEL, TILE_DEPTH, TILE_H, TILE_W, computeFogWindow, kindOf, type MapLayout } from "./layout"
import { NodeEffects, NodeIcon } from "./NodeIcon"

const HW = TILE_W / 2
const HH = TILE_H / 2
const TOP_FACE = `0,${-HH} ${HW},0 0,${HH} ${-HW},0`
const LEFT_WALL = `${-HW},0 0,${HH} 0,${HH + TILE_DEPTH} ${-HW},${TILE_DEPTH}`
const RIGHT_WALL = `0,${HH} ${HW},0 ${HW},${TILE_DEPTH} 0,${HH + TILE_DEPTH}`
const RING = `0,${-HH - 10} ${HW + 20},0 0,${HH + 10} ${-HW - 20},0`

/** 窄屏阈值：气泡改成贴底的面板，地块缩小 */
const NARROW = 640
/** 选中格旁的详情浮窗宽度 / 最大高度 */
const POP_W = 320
const POP_MAX_H = 460

function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value))
}

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text
}

/** 当前格铭牌宽度：按字数估算（中文 ≈ 1 字宽，ASCII ≈ 0.6），两侧留白 */
function tagWidth(text: string): number {
  let units = 0
  for (const char of text) units += char.charCodeAt(0) < 128 ? 0.6 : 1
  return Math.max(120, Math.round(units * 15 + 32))
}

/**
 * 等距 2.5D 菱形地块推进地图。
 * 视野规则不变：身后 1 步、当前、前方 1 步可看详情，前方 2 步只显示类别轮廓。
 * 宽屏时选中格的详情以浮窗贴在格子旁边；悬停只出文字小提示；双击可前往的格子直接出发。
 */
export function MapStage({
  layout,
  position,
  flags,
  pickable,
  selected,
  previews,
  busy,
  onSelect,
  onClear,
  popover,
  popoverKey,
  onGo,
}: {
  layout: MapLayout
  position: string
  /** 已拿到的剧情 / 事件标记（区分前方 1 步是否缺标记而锁定） */
  flags: readonly string[]
  /** 当前格已完成后真正可立即前往的下一步 */
  pickable: readonly string[]
  /** 详情浮窗对应的格子；null = 没选中 */
  selected: string | null
  previews: Record<string, ExpeditionNodePreview>
  busy: boolean
  onSelect: (id: string) => void
  /** 点了地图空白处 */
  onClear: () => void
  onGo: (id: string) => void
  /** 贴在选中格旁边的详情浮窗；不传则不显示 */
  popover?: ReactNode
  /** 浮窗内容换了（换格 / 状态变化）时用来重播入场动画 */
  popoverKey?: string
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "-")
  const t = useT()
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

  // 拖动镜头：在默认镜头上叠一个平移量；只能拖到看得见的格子范围（身后 1 步 ~ 前方 2 步）为止
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  /** 刚拖过：吞掉松手时的那次 click，免得拖完被当成点空白 / 点格子 */
  const draggedRef = useRef(false)
  const [camKey, setCamKey] = useState("")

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
    () => computeFogWindow(layout, position, flags),
    [flags, layout, position],
  )
  const pickSet = useMemo(() => new Set(pickable), [pickable])

  if (!here) return <div className="xp-stage" ref={stageRef} />

  // 镜头。
  // 宽屏：把看得见的这一串格子（身后 1 步 ~ 前方 2 步）的外框中心放在画面正中略偏下，按外框大小缩放（占约 70%）。
  // 窄屏：当前格放在偏左略下；选中格时详情卡片贴底盖住下半屏（< 900px，和 .xp-chat__sheet 同一断点），镜头上移并以选中格为准
  const narrow = size.w < NARROW
  const sheetUp = popover != null && selected !== null && window.matchMedia("(max-width: 899px)").matches
  let scale: number
  let tx: number
  let ty: number
  if (narrow || sheetUp) {
    const focus = (sheetUp && layout.nodes[selected!]) || here
    scale = narrow
      ? clamp(0.45, 0.8, Math.min(size.w / 620, size.h / 480))
      : clamp(0.75, 1.5, Math.min(size.w / 720, size.h / 430))
    tx = size.w * (sheetUp ? 0.5 : 0.26) - focus.x * scale
    ty = size.h * (sheetUp ? 0.2 : 0.46) - focus.y * scale
  } else {
    let minX = here.x
    let maxX = here.x
    let minY = here.y
    let maxY = here.y
    for (const { placed } of fog.nodes) {
      minX = Math.min(minX, placed.x)
      maxX = Math.max(maxX, placed.x)
      minY = Math.min(minY, placed.y)
      maxY = Math.max(maxY, placed.y)
    }
    // 外框加上地块本身、侧壁和下方铭牌的大小
    const spanW = maxX - minX + TILE_W
    const spanH = maxY - minY + TILE_H + TILE_DEPTH + 60
    scale = clamp(0.7, 1.6, Math.min((size.w * 0.85) / spanW, (size.h * 0.8) / spanH))
    tx = size.w / 2 - ((minX + maxX) / 2) * scale
    ty = size.h * 0.5 - ((minY + maxY) / 2) * scale
  }

  // 默认镜头换了目标（走了一步 / 窄屏选了别的格子）：拖动量归零
  const nextCamKey = `${position}|${sheetUp ? selected : ""}|${size.w}x${size.h}`
  if (camKey !== nextCamKey) {
    setCamKey(nextCamKey)
    if (pan.x !== 0 || pan.y !== 0) setPan({ x: 0, y: 0 })
  }

  // 拖动范围：看得见的格子外框（含地块大小）最远能贴到画面边缘留 40px
  let boxL = Infinity
  let boxR = -Infinity
  let boxT = Infinity
  let boxB = -Infinity
  for (const { placed } of fog.nodes) {
    const sx = tx + placed.x * scale
    const sy = ty + placed.y * scale
    boxL = Math.min(boxL, sx - HW * scale)
    boxR = Math.max(boxR, sx + HW * scale)
    boxT = Math.min(boxT, sy - HH * scale)
    boxB = Math.max(boxB, sy + (HH + TILE_DEPTH + 40) * scale)
  }
  const EDGE = 40
  const panX = clamp(Math.min(0, size.w - EDGE - boxR), Math.max(0, EDGE - boxL), pan.x)
  const panY = clamp(Math.min(0, size.h - EDGE - boxB), Math.max(0, EDGE - boxT), pan.y)
  const panned = Math.abs(panX) > 1 || Math.abs(panY) > 1
  tx += panX
  ty += panY

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest(".xp-pop, .xp-go, button")) return
    const startX = event.clientX
    const startY = event.clientY
    const from = { x: panX, y: panY }
    let moved = false
    draggedRef.current = false
    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - startX
      const dy = move.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 6) return
      if (!moved) {
        moved = true
        draggedRef.current = true
        setDragging(true)
      }
      setPan({ x: from.x + dx, y: from.y + dy })
    }
    const onUp = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      setDragging(false)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
  }
  const anchorX = tx + here.x * scale
  const anchorY = ty + here.y * scale
  const worldTransform = `translate(${tx}px, ${ty}px) scale(${scale})`
  const toScreen = (id: string) => {
    const placed = layout.nodes[id]
    return placed ? { x: tx + placed.x * scale, y: ty + placed.y * scale } : null
  }

  const selectedIsNext = selected !== null && fog.byId[selected]?.visibility === "next"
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
    const parts = [kindLabel(kind, t)]
    if (hoverEntry.visibility === "next" && delta !== 0)
      parts.push(t("map.threatTag", { d: delta > 0 ? `+${delta}` : delta }))
    if (hoverEntry.visibility === "horizon") parts.push(t("map.horizonTip"))
    else if (hoverEntry.visibility === "past") parts.push(t("map.passed"))
    else if (hoverEntry.locked) parts.push(t("map.lockedTip"))
    else parts.push(pickSet.has(hoverEntry.placed.id) ? t("map.dblGo") : t("map.clickView"))
    tip = {
      title:
        hoverEntry.visibility === "horizon"
          ? "？？？"
          : preview?.encounter && preview.title === KIND_LABEL[kind]
            ? preview.encounter.name
            : nodeTitle(preview?.title ?? hoverEntry.placed.node.title, getLocale()) ?? kindLabel(kind, t),
      sub: parts.join(" · "),
    }
  }

  // 详情浮窗：默认放在选中格右侧，放不下就翻到左侧；竖直方向对齐格子并夹在舞台内
  const popAt = popover && selected !== null ? toScreen(selected) : null
  let popStyle: CSSProperties | undefined
  if (popAt) {
    const gap = (HW + 24) * scale
    const fitsRight = popAt.x + gap + POP_W + 12 <= size.w
    const px = clamp(12, Math.max(12, size.w - POP_W - 12), fitsRight ? popAt.x + gap : popAt.x - gap - POP_W)
    const half = Math.min(size.h - 24, POP_MAX_H) / 2
    const py = clamp(12 + half, Math.max(12 + half, size.h - 12 - half), popAt.y)
    popStyle = { "--px": `${Math.round(px)}px`, "--py": `${Math.round(py)}px` } as CSSProperties
  }

  const trailFrom = trail ? layout.nodes[trail.from] : undefined
  const trailTo = trail ? layout.nodes[trail.to] : undefined

  return (
    <div
      className="xp-stage"
      ref={stageRef}
      data-animate={animate}
      data-dragging={dragging || undefined}
      style={{ "--xp-lantern-x": lanternX, "--xp-lantern-y": lanternY } as CSSProperties}
      onPointerDown={onPointerDown}
      onClickCapture={(event) => {
        if (!draggedRef.current) return
        draggedRef.current = false
        event.stopPropagation()
      }}
      onClick={onClear}
    >
      <div className="xp-atmosphere" aria-hidden />
      <svg
        className="xp-svgmap"
        viewBox={`0 0 ${size.w} ${size.h}`}
        role="group"
        aria-label={t("map.stageAria")}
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
          {/* 光柱底端渐隐：不在地块顶面上切出一道硬边 */}
          <linearGradient id={`${beamFadeId}-v`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="18%" stopColor="#fff" stopOpacity="1" />
          </linearGradient>
          <mask id={`${beamMaskId}-v`} maskContentUnits="objectBoundingBox">
            <rect x="0" y="0" width="1" height="1" fill={`url(#${beamFadeId}-v)`} />
          </mask>
          <linearGradient id={`${uid}-sheen`} x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.14" />
            <stop offset="55%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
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
                  : nodeTitle(preview?.title ?? placed.node.title, getLocale()) ?? kindLabel(kind, t)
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
                  ? t("map.outline", { kind: kindLabel(kind, t) })
                  : t("map.nodeAria", {
                      name: displayName,
                      kind: kindLabel(kind, t),
                      status:
                        visibility === "current"
                          ? t("map.stCurrent")
                          : visibility === "past"
                            ? t("map.stPast")
                            : locked
                              ? t("map.stLocked")
                              : canMove
                                ? t("map.stCanGo")
                                : t("map.stRoute"),
                    })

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
                    {/* 当前格的光柱：画在地块之前（后面一层），从顶面上角后方升起，被地块挡住的部分自然看不见 */}
                    {visibility === "current" && (
                      <g mask={`url(#${beamMaskId}-v)`} pointerEvents="none">
                        <rect
                          className="xp-tile__beam"
                          x={-HW * 0.6}
                          y={-HH - 220}
                          width={HW * 1.2}
                          height={240}
                          fill={`url(#${kind === "boss" ? bossBeamId : beamId})`}
                          mask={`url(#${beamMaskId})`}
                        />
                      </g>
                    )}
                    <g className="xp-node__lift">
                      <g className="xp-node__land">
                        <polygon className="xp-tile__left" points={LEFT_WALL} />
                        <polygon className="xp-tile__right" points={RIGHT_WALL} />
                        <polygon className="xp-tile__top" points={TOP_FACE} />
                        {/* 顶面高光：从上角向下渐隐，不画成带硬边的斜条 */}
                        <polygon className="xp-tile__sheen" points={TOP_FACE} fill={`url(#${uid}-sheen)`} />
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
                          <g className="xp-node__icon" transform={`translate(0 ${visibility === "horizon" || visibility === "current" ? 0 : -HH * 0.28}) scale(${visibility === "horizon" || visibility === "current" ? "1.35 1.1" : "1.22 1.0"})`}>
                            <NodeIcon kind={kind} />
                          </g>
                        )}
                        {visibility !== "horizon" && visibility !== "current" && (
                          <text className="xp-tile__name" x="0" y={HH * 0.56} textAnchor="middle">
                            {truncate(displayName, 9)}
                          </text>
                        )}
                        {visibility === "horizon" && (
                          <text className="xp-tile__kind" x="0" y={HH * 0.5} textAnchor="middle">
                            {kindLabel(kind, t)}
                          </text>
                        )}
                      </g>
                    </g>
                    {/* 当前格的呼吸光环：画在地块之后，扩散时不被侧壁挡住 */}
                    {visibility === "current" && <polygon className="xp-tile__pulse" points={RING} />}
                    {visibility === "next" && threatDelta !== 0 && (
                      <g
                        className={`xp-threat-tag ${threatDelta > 0 ? "is-warn" : "is-good"}`}
                        transform={`translate(${HW * 0.66} ${-HH * 0.86})`}
                      >
                        <rect x="-36" y="-13" width="72" height="26" rx="13" />
                        <text x="0" y="5" textAnchor="middle">
                          {t("map.threatTag", { d: threatDelta > 0 ? `+${threatDelta}` : threatDelta })}
                        </text>
                      </g>
                    )}
                    {/* 当前格：完整名字放在下方铭牌里，宽度按字数撑开，不截断 */}
                    {visibility === "current" && (
                      <g className="xp-tile__tag" transform={`translate(0 ${HH + TILE_DEPTH + 30})`}>
                        <rect x={-tagWidth(displayName) / 2} y="-18" width={tagWidth(displayName)} height="36" rx="10" />
                        <text x="0" y="6" textAnchor="middle">
                          {displayName}
                        </text>
                      </g>
                    )}
                    {visibility === "next" && locked && (
                      <g className="xp-tile__tag xp-tile__tag--locked" transform={`translate(0 ${HH + TILE_DEPTH + 26})`}>
                        <rect x="-82" y="-14" width="164" height="28" rx="10" />
                        <text x="0" y="5" textAnchor="middle">
                          🔒 {t("map.lockedTip")}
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
            <span>{selected === id ? t("map.depart") : pickable.length === 1 ? t("map.advance") : t("map.canGo")}</span>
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

      {popStyle && (
        <div className="xp-pop" style={popStyle} onClick={(event) => event.stopPropagation()}>
          <button type="button" className="xp-pop__close" aria-label={t("map.closeAria")} onClick={onClear}>
            <FiX aria-hidden />
          </button>
          <div className="xp-detail" key={popoverKey}>
            {popover}
          </div>
        </div>
      )}

      {hasAnyFogAhead && (
        <div className="xp-fog-copy" aria-hidden>
          <b>{t("map.unknownRoad")}</b>
          <span>{t("map.unfolding")}</span>
        </div>
      )}

      {panned && (
        <button
          type="button"
          className="xp-recenter"
          onClick={(event) => {
            event.stopPropagation()
            setPan({ x: 0, y: 0 })
          }}
        >
          <FiCrosshair aria-hidden />
          <span>{t("map.backHere")}</span>
        </button>
      )}
    </div>
  )
}
