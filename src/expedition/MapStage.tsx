import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { FiCrosshair } from "react-icons/fi"
import type { ExpeditionNodePreview } from "@choke/shared/expedition/view"

import { kindLabel } from "@/i18n/labels"
import { laneStars } from "@/expedition/LaneBadge"
import { getLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { nodeTitle } from "@/i18n/nodes"

import { ROUTE_PALETTE, gridToWorld } from "@/expedition/mapCoords"
import { KIND_LABEL, TILE_DEPTH, TILE_H, TILE_W, type FogWindow, kindOf, type MapLayout, type NodeKind } from "@/expedition/layout"
import { NodeEffects, NodeIcon } from "./NodeIcon"

/** 底层背景图 + 氛围光晕：支持按节点/章节切换图片并平滑淡入淡出，内置暗化与暗角遮罩 */
function StageBackdrop({ bgImage, kind }: { bgImage?: string; kind: NodeKind }) {
  const [prevSrc, setPrevSrc] = useState<string | undefined>(undefined)
  const [currSrc, setCurrSrc] = useState<string | undefined>(bgImage)
  if (bgImage !== currSrc) {
    setPrevSrc(currSrc)
    setCurrSrc(bgImage)
  }

  return (
    <div className="xp-stage-bg" data-kind={kind} aria-hidden>
      {prevSrc && (
        <div
          key={`prev:${prevSrc}`}
          className="xp-stage-bg__img is-leaving"
          style={{ backgroundImage: `url(${prevSrc})` }}
        />
      )}
      {currSrc && (
        <div
          key={`curr:${currSrc}`}
          className="xp-stage-bg__img is-active"
          style={{ backgroundImage: `url(${currSrc})` }}
        />
      )}
      <div className="xp-stage-bg__ambient" />
      <div className="xp-stage-bg__vignette" />
    </div>
  )
}

const HW = TILE_W / 2
const HH = TILE_H / 2
const TOP_FACE = `0,${-HH} ${HW},0 0,${HH} ${-HW},0`
const LEFT_WALL = `${-HW},0 0,${HH} 0,${HH + TILE_DEPTH} ${-HW},${TILE_DEPTH}`
const RIGHT_WALL = `0,${HH} ${HW},0 ${HW},${TILE_DEPTH} 0,${HH + TILE_DEPTH}`
const RING = `0,${-HH - 10} ${HW + 20},0 0,${HH + 10} ${-HW - 20},0`

/** 窄屏阈值：地块缩小 */
const NARROW = 640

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
  nodeDone,
  mapBgImage,
  fog,
  pickable,
  selected,
  hovered: controlledHovered,
  previews,
  busy,
  onSelect,
  onHover,
  onClear,
  onGo,
}: {
  layout: MapLayout
  position: string
  /** 当前格是否已处理完；未完成时，前方路径与后续节点保持暗淡未激活状态 */
  nodeDone: boolean
  /** 地图级默认背景图（节点未配 bgImage 时回退使用） */
  mapBgImage?: string
  /** 与节点详情共用的可见范围及锁定状态 */
  fog: FogWindow
  /** 当前格已完成后真正可立即前往的下一步 */
  pickable: readonly string[]
  /** 当前高亮/选中的格子；null = 没选中 */
  selected: string | null
  /** 外部悬停的格子（来自右侧路线卡片联动） */
  hovered?: string | null
  previews: Record<string, ExpeditionNodePreview>
  busy: boolean
  onSelect: (id: string) => void
  onHover?: (id: string | null) => void
  /** 点了地图空白处 */
  onClear: () => void
  onGo: (id: string) => void
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "-")
  const t = useT()
  const stageRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 960, h: 600 })
  const [animate, setAnimate] = useState(false)
  const [localHovered, setLocalHovered] = useState<string | null>(null)
  const hovered = controlledHovered ?? localHovered
  const setHovered = (id: string | null) => {
    setLocalHovered(id)
    onHover?.(id)
  }

  // 走了一步：记下从哪来，画一颗沿路滑过去的光点
  const [lastPosition, setLastPosition] = useState(position)
  const [trail, setTrail] = useState<{ from: string; to: string; key: number } | null>(null)
  if (lastPosition !== position) {
    setLastPosition(position)
    setTrail((current) => ({ from: lastPosition, to: position, key: (current?.key ?? 0) + 1 }))
  }

  // 拖动镜头 & 滚轮缩放：在默认镜头上叠一个平移与缩放倍率
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [zoomMult, setZoomMult] = useState(1)
  const [dragging, setDragging] = useState(false)
  /** 刚拖过：吞掉松手时的那次 click，免得拖完被当成点空白 / 点格子 */
  const draggedRef = useRef(false)
  const panGesture = useRef<AbortController | null>(null)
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
      panGesture.current?.abort()
    }
  }, [])

  const here = layout.nodes[position]
  const pickSet = useMemo(() => new Set(pickable), [pickable])

  // 为前方 1 步的分叉路线分配固定配色，与右侧路线决策卡片保持一致
  const nextRouteTone = useMemo(() => {
    const map = new Map<string, (typeof ROUTE_PALETTE)[number]>()
    const nextIds = fog.nodes.filter((entry) => entry.visibility === "next").map((entry) => entry.placed.id)
    nextIds.forEach((id, idx) => {
      map.set(id, ROUTE_PALETTE[idx % ROUTE_PALETTE.length]!)
    })
    return map
  }, [fog.nodes])

  // 背景等距棋盘网格线：按半整数边界 (gx ± 0.5, gy ± 0.5) 绘制，与 228×114 菱形地砖四边严格平行对齐
  const isoGridLines = useMemo(() => {
    if (!here) return []
    const lines: { key: string; x1: number; y1: number; x2: number; y2: number; major: boolean }[] = []
    const minGx = here.gx - 8
    const maxGx = here.gx + 10
    const minGy = here.gy - 7
    const maxGy = here.gy + 7
    for (let gx = minGx; gx <= maxGx; gx++) {
      const u = gx + 0.5
      const a = gridToWorld(u, minGy - 0.5)
      const b = gridToWorld(u, maxGy + 0.5)
      lines.push({ key: `gx-${gx}`, x1: a.wx, y1: a.wy, x2: b.wx, y2: b.wy, major: gx === here.gx || gx === here.gx - 1 })
    }
    for (let gy = minGy; gy <= maxGy; gy++) {
      const v = gy + 0.5
      const a = gridToWorld(minGx - 0.5, v)
      const b = gridToWorld(maxGx + 0.5, v)
      lines.push({ key: `gy-${gy}`, x1: a.wx, y1: a.wy, x2: b.wx, y2: b.wy, major: gy === here.gy || gy === here.gy - 1 })
    }
    return lines
  }, [here])

  if (!here) return <div className="xp-stage" ref={stageRef} />

  // 镜头：右侧有固定路线面板（宽屏约 376px），左侧有信息 HUD，把可见路径居中到左中主视野区
  const narrow = size.w < NARROW
  const rightPanelReserve = size.w >= 900 ? 372 : 0
  const usableW = Math.max(320, size.w - rightPanelReserve)
  let baseScale: number
  let tx: number
  let ty: number
  if (narrow) {
    baseScale = clamp(0.45, 0.85, Math.min(size.w / 580, size.h / 460))
    tx = size.w * 0.34 - here.x * baseScale
    ty = size.h * 0.44 - here.y * baseScale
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
    const spanW = maxX - minX + TILE_W + 40
    const spanH = maxY - minY + TILE_H + TILE_DEPTH + 90
    baseScale = clamp(0.76, 1.55, Math.min((usableW * 0.86) / spanW, (size.h * 0.72) / spanH))
    tx = usableW * 0.5 - ((minX + maxX) / 2) * baseScale
    ty = size.h * 0.5 - ((minY + maxY) / 2) * baseScale
  }

  const scale = clamp(0.55, 2.0, baseScale * zoomMult)

  // 默认镜头换了目标（走了一步 / 视口尺寸变化）：拖动量与缩放归零
  const nextCamKey = `${position}|${size.w}x${size.h}`
  if (camKey !== nextCamKey) {
    setCamKey(nextCamKey)
    if (pan.x !== 0 || pan.y !== 0) setPan({ x: 0, y: 0 })
    if (zoomMult !== 1) setZoomMult(1)
  }

  // 拖动范围：看得见的格子外框最远能贴到画面边缘留 40px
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
  const panX = clamp(Math.min(0, usableW - EDGE - boxR), Math.max(0, EDGE - boxL), pan.x)
  const panY = clamp(Math.min(0, size.h - EDGE - boxB), Math.max(0, EDGE - boxT), pan.y)
  const panned = Math.abs(panX) > 1 || Math.abs(panY) > 1 || Math.abs(zoomMult - 1) > 0.04
  tx += panX
  ty += panY

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) < 1) return
    const factor = event.deltaY < 0 ? 1.08 : 0.92
    setZoomMult((z) => clamp(0.65, 1.65, Number((z * factor).toFixed(3))))
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest(".xp-pop, .xp-go, button")) return
    panGesture.current?.abort()
    const gesture = new AbortController()
    panGesture.current = gesture
    const { signal } = gesture
    const pointerId = event.pointerId
    const startX = event.clientX
    const startY = event.clientY
    const from = { x: panX, y: panY }
    let moved = false
    draggedRef.current = false
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return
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
    const end = () => {
      gesture.abort()
      panGesture.current = null
      setDragging(false)
    }
    const onUp = (up: PointerEvent) => {
      if (up.pointerId === pointerId) end()
    }
    window.addEventListener("pointermove", onMove, { signal })
    window.addEventListener("pointerup", onUp, { signal })
    window.addEventListener("pointercancel", onUp, { signal })
    window.addEventListener("blur", end, { signal })
  }
  const anchorX = tx + here.x * scale
  const anchorY = ty + here.y * scale
  const worldTransform = `translate(${tx}px, ${ty}px) scale(${scale})`
  const toScreen = (id: string) => {
    const placed = layout.nodes[id]
    return placed ? { x: tx + placed.x * scale, y: ty + placed.y * scale } : null
  }

  const selectedIsNext = selected !== null && fog.byId[selected]?.visibility === "next"
  const activeBgImage = here.node.bgImage ?? mapBgImage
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
    if ("soloMirror" in hoverEntry.placed.node && hoverEntry.placed.node.soloMirror) {
      parts.push("1v1 独奏决斗（仅本体出战）")
    }
    if (hoverEntry.visibility === "next" && delta !== 0)
      parts.push(t("map.threatTag", { d: delta > 0 ? `+${delta}` : delta }))
    if (hoverEntry.visibility === "next" && preview?.lane) {
      parts.push(t("lane.badge", { stars: preview.lane.stars, risk: t(`lane.risk.${preview.lane.risk}`) }))
    }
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
      onWheel={onWheel}
      onClickCapture={(event) => {
        if (!draggedRef.current) return
        draggedRef.current = false
        event.stopPropagation()
      }}
      onClick={onClear}
    >
      <StageBackdrop bgImage={activeBgImage} kind={kindOf(here.node)} />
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
          {/* 等距棋盘网格线 */}
          <g className="xp-iso-grid" pointerEvents="none" aria-hidden>
            {isoGridLines.map((line) => (
              <line
                key={line.key}
                className={line.major ? "xp-iso-grid__line is-major" : "xp-iso-grid__line"}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
              />
            ))}
          </g>

          {/* 连线层：带方向感与连续流光箭头的路径条带 */}
          <g className="xp-roads">
            {fog.edges.map((edge) => {
              const from = layout.nodes[edge.from]!
              const to = layout.nodes[edge.to]!
              const isDormant = edge.kind === "next" && !nodeDone
              const isChosen = edge.kind === "next" && nodeDone && (selected === edge.to || hovered === edge.to)
              const isMuted = edge.kind === "next" && nodeDone && selectedIsNext && selected !== edge.to && hovered !== edge.to
              const routeTone = edge.kind === "next" && nodeDone ? nextRouteTone.get(edge.to) : undefined
              const d = `M ${from.x} ${from.y} L ${to.x} ${to.y}`
              const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
              const cls = [
                "xp-road",
                `xp-road--${edge.kind}`,
                isDormant ? "is-dormant" : "",
                isChosen ? "is-sel" : "",
                isMuted ? "is-muted" : "",
                edge.locked ? "is-locked" : "",
              ]
                .filter(Boolean)
                .join(" ")
              return (
                <g
                  key={`${edge.from}>${edge.to}`}
                  style={routeTone && !edge.locked ? ({ "--route-c": routeTone.color } as CSSProperties) : undefined}
                >
                  {isChosen && <path className="xp-road__glow" d={d} />}
                  {edge.kind === "next" && nodeDone && !edge.locked && (
                    <path className="xp-road__rim" d={d} />
                  )}
                  <path className={cls} d={d} />
                  {edge.kind === "next" && nodeDone && !edge.locked && (
                    <>
                      <path className={`xp-road__flow${isChosen ? " is-sel" : ""}`} d={d} />
                      {[0.34, 0.5, 0.66].map((frac, ci) => {
                        const cx = from.x + (to.x - from.x) * frac
                        const cy = from.y + (to.y - from.y) * frac
                        return (
                          <polyline
                            key={ci}
                            className={`xp-road__chevron${isChosen ? " is-sel" : ""}`}
                            style={{ animationDelay: `${ci * 0.22}s` }}
                            points="-5,-5 3,0 -5,5"
                            transform={`translate(${cx} ${cy}) rotate(${angle})`}
                          />
                        )
                      })}
                    </>
                  )}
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
              const isDormant = visibility === "next" && !nodeDone
              const isSelected = selected === placed.id
              const isHovered = hovered === placed.id
              const isDimmedBranch = visibility === "next" && nodeDone && selectedIsNext && !isSelected && !isHovered
              const distance = Math.max(0, Math.round(placed.col - here.col) + 1)
              const routeTone = visibility === "next" && nodeDone ? nextRouteTone.get(placed.id) : undefined

              const displayName =
                preview?.encounter && preview.title === KIND_LABEL[kind]
                  ? preview.encounter.name
                  : nodeTitle(preview?.title ?? placed.node.title, getLocale()) ?? kindLabel(kind, t)
              const threatDelta = preview?.threat ?? placed.node.threat ?? 0

              const className = [
                "xp-node",
                `xp-k-${kind}`,
                `xp-vis-${visibility}`,
                isDormant ? "is-dormant" : "",
                isSelected ? "is-sel" : "",
                isHovered ? "is-hovered" : "",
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
                  style={{
                    "--d": distance,
                    ...(routeTone && !locked ? { "--route-c": routeTone.color } : {}),
                  } as CSSProperties}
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
                  onPointerLeave={() => {
                    if (hovered === placed.id) setHovered(null)
                  }}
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
                          <text className="xp-tile__check" x="0" y="6" textAnchor="middle">
                            ✓
                          </text>
                        ) : (
                          <>
                            {/* 玩家地面锚点光环：固定在砖面中心，不随浮标上下位移、不遮挡图标 */}
                            {visibility === "current" && (
                              <ellipse className="xp-player-pawn__base" cx="0" cy="0" rx="34" ry="17" pointerEvents="none" />
                            )}
                            <g className="xp-node__icon" transform={`translate(0 ${visibility === "horizon" || visibility === "current" ? 0 : -HH * 0.28}) scale(${visibility === "horizon" || visibility === "current" ? "1.35 1.1" : "1.22 1.0"})`}>
                              <NodeIcon kind={kind} />
                            </g>
                          </>
                        )}
                        {visibility === "next" && (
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
                    {/* 当前格的呼吸光环 + 玩家发光棋子标识：画在地块之后，浮标高于图标不遮挡 */}
                    {visibility === "current" && (
                      <>
                        <polygon className="xp-tile__pulse" points={RING} />
                        <g className="xp-player-pawn" pointerEvents="none">
                          <polygon className="xp-player-pawn__gem" points="0,-24 14,-4 0,14 -14,-4" />
                          <polygon className="xp-player-pawn__facet" points="0,-24 14,-4 0,14" />
                          <text className="xp-player-pawn__label" x="0" y="-32" textAnchor="middle">
                            YOU
                          </text>
                        </g>
                      </>
                    )}
                    {/* 已走过格子：只在下方显示简洁铭牌，不与砖面重复 */}
                    {visibility === "past" && (
                      <g className="xp-tile__tag xp-tile__tag--past" transform={`translate(0 ${HH + TILE_DEPTH + 24})`}>
                        <rect x={-tagWidth(displayName) / 2} y="-15" width={tagWidth(displayName)} height="30" rx="8" />
                        <text x="0" y="5" textAnchor="middle">
                          {displayName}
                        </text>
                      </g>
                    )}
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
                    {visibility === "next" && preview?.lane && (
                      <g
                        className="xp-lane-tag"
                        data-risk={preview.lane.risk}
                        transform={`translate(${-HW * 0.66} ${-HH * 0.86})`}
                      >
                        <rect x={-(20 + preview.lane.stars * 15) / 2} y="-13" width={20 + preview.lane.stars * 15} height="26" rx="13" />
                        <text x="0" y="5" textAnchor="middle">
                          {laneStars(preview.lane)}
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

      <button
        type="button"
        className="xp-recenter"
        data-active={panned || undefined}
        title={panned ? t("map.backHere") : "视野已居中于当前位置"}
        onClick={(event) => {
          event.stopPropagation()
          setPan({ x: 0, y: 0 })
          setZoomMult(1)
        }}
      >
        <FiCrosshair aria-hidden />
        <span>{t("map.backHere")}</span>
      </button>
    </div>
  )
}
