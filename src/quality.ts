import { useSyncExternalStore } from "react"

/**
 * 画质设置。两项都存在本机：
 * - 画质：自动 / 高 / 低。自动时按设备配置判断，低画质会在 <html> 上写 data-quality="low"，样式见 quality.css
 * - 背景三角形：跟随画质，或者手动指定 0–50 个
 */
export type QualityMode = "auto" | "high" | "low"
/** "auto" 是跟随画质；数字是手动指定的个数 */
export type TriangleSetting = "auto" | number

const QUALITY_KEY = "choke:quality"
const TRIANGLES_KEY = "choke:bg-triangles"
const FAST_DOCK_KEY = "choke:fast-dock"
const EVENT = "choke:quality-change"

export const QUALITY_ORDER: readonly QualityMode[] = ["auto", "high", "low"]
export const MAX_TRIANGLES = 50

export const QUALITY_LABELS: Record<QualityMode, string> = { auto: "自动", high: "高", low: "低" }

/** 实测 6 倍降速：每个三角形约占主线程 0.25 ms/帧，成本和个数大致成正比 */
const AUTO_TRIANGLES = { high: 12, low: 0 } as const

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null /* 隐私模式等读不到时按默认 */
  }
}

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const raw = readRaw(key)
  return raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
  applyQuality()
  window.dispatchEvent(new CustomEvent(EVENT))
}

export const readQualityMode = () => read(QUALITY_KEY, QUALITY_ORDER, "auto")
export function readTriangleSetting(): TriangleSetting {
  const n = Number(readRaw(TRIANGLES_KEY))
  return readRaw(TRIANGLES_KEY) !== null && Number.isInteger(n) && n >= 0 && n <= MAX_TRIANGLES ? n : "auto"
}

export const setQualityMode = (mode: QualityMode) => write(QUALITY_KEY, mode)
export const setTriangleSetting = (setting: TriangleSetting) => write(TRIANGLES_KEY, String(setting))

/** 加快悬浮球动画：打开后展开 / 收起从 ~1s 缩到 0.28s，样式见 arcade-lobby.css */
export const readFastDock = () => readRaw(FAST_DOCK_KEY) === "1"
export const setFastDock = (on: boolean) => write(FAST_DOCK_KEY, on ? "1" : "0")

/** 三角形外观的三个百分比设置 */
export type PercentSetting = { key: string; min: number; max: number; step: number; fallback: number }
export const TRIANGLE_SIZE: PercentSetting = { key: "choke:bg-tri-size", min: 50, max: 300, step: 10, fallback: 100 }
export const TRIANGLE_OPACITY: PercentSetting = { key: "choke:bg-tri-opacity", min: 20, max: 600, step: 10, fallback: 100 }
/** 有多大比例的三角形用背景的氛围色 */
export const TRIANGLE_AMBIENT: PercentSetting = { key: "choke:bg-tri-ambient", min: 0, max: 100, step: 10, fallback: 40 }

export function readPercent(setting: PercentSetting): number {
  const raw = readRaw(setting.key)
  const n = raw === null ? NaN : Number(raw)
  return Number.isFinite(n) ? Math.min(setting.max, Math.max(setting.min, Math.round(n))) : setting.fallback
}
export const setPercent = (setting: PercentSetting, value: number) => write(setting.key, String(value))

export function nextOf<T>(order: readonly T[], current: T): T {
  return order[(order.indexOf(current) + 1) % order.length]!
}

type NavigatorHints = Navigator & {
  deviceMemory?: number
  connection?: { saveData?: boolean }
}

/**
 * 粗略判断是不是低配设备。浏览器只给得出核心数和内存档位，所以只认比较明确的情况：
 * 省流量模式、2 核或 2GB 以下、4 核且 4GB 以下，以及内存 4GB 以下的触屏设备。
 * deviceMemory 只有 Chromium 系有；拿不到时（Safari / iOS / Firefox）对 4 核及以下的触屏设备也按低配兜底，其余按“不低”处理，避免误伤好机器。
 */
export function detectLowEnd(): boolean {
  if (typeof navigator === "undefined") return false
  const nav = navigator as NavigatorHints
  const cores = nav.hardwareConcurrency || 8
  const memory = nav.deviceMemory ?? 8
  if (nav.connection?.saveData) return true
  if (cores <= 2 || memory <= 2) return true
  if (cores <= 4 && memory <= 4) return true
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
  if (touch && memory <= 4) return true
  return touch && nav.deviceMemory === undefined && cores <= 4
}

export function resolveQuality(mode: QualityMode = readQualityMode()): "high" | "low" {
  if (mode === "auto") return detectLowEnd() ? "low" : "high"
  return mode
}

export function resolveTriangleCount(
  setting: TriangleSetting = readTriangleSetting(),
  mode: QualityMode = readQualityMode(),
): number {
  return setting === "auto" ? AUTO_TRIANGLES[resolveQuality(mode)] : Number(setting)
}

/** 把当前画质写到 <html data-quality>；启动时先调一次，免得首屏先按高画质画一遍 */
export function applyQuality() {
  const root = document.documentElement
  root.dataset.quality = resolveQuality()
  if (readFastDock()) root.dataset.dockFast = ""
  else delete root.dataset.dockFast
}

function subscribe(notify: () => void) {
  window.addEventListener(EVENT, notify)
  window.addEventListener("storage", notify)
  return () => {
    window.removeEventListener(EVENT, notify)
    window.removeEventListener("storage", notify)
  }
}

export function useQualityMode(): QualityMode {
  return useSyncExternalStore(subscribe, readQualityMode, () => "auto")
}

export function useTriangleSetting(): TriangleSetting {
  return useSyncExternalStore(subscribe, readTriangleSetting, () => "auto")
}

export function useFastDock(): boolean {
  return useSyncExternalStore(subscribe, readFastDock, () => false)
}

export function usePercent(setting: PercentSetting): number {
  return useSyncExternalStore(subscribe, () => readPercent(setting), () => setting.fallback)
}

/** 实际要画的三角形个数 */
export function useTriangleCount(): number {
  const setting = useTriangleSetting()
  const mode = useQualityMode()
  return resolveTriangleCount(setting, mode)
}
