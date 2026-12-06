import { useEffect } from "react"

import { useTheme } from "@/components/theme-provider"

import { useLobbyBg } from "./useLobbyBg"

/**
 * 大厅背景的氛围色：背景三角形里有一部分跟着它变色，写在 <html> 的 --tri-ambient 上。
 * 只有同源的图能读像素（跨域图会污染画布），所以目前只认「欢迎页插画」；
 * 今日谱面封面在 assets.ppy.sh，不带跨域头，纯净炭灰没有主色，这两种回退成样式里的品牌粉。
 */
const VAR = "--tri-ambient"
const SAMPLE = 24

const WELCOME_IMAGE = { dark: "/welcome-bg-dark.webp", light: "/welcome-bg-light.webp" } as const

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, max === 0 ? 0 : d / max, max / 255]
}

/** 取图里“最有颜色”的那个色相：按饱和度加权，黑的像素权重小；整张图平均饱和度低于 0.03 就当没有主色，返回 null */
export function dominantHue(data: Uint8ClampedArray): { hue: number; saturation: number } | null {
  let x = 0
  let y = 0
  let weight = 0
  let satSum = 0
  let pixels = 0
  let allSat = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    const [h, s, v] = rgbToHsv(data[i]!, data[i + 1]!, data[i + 2]!)
    const w = s * (0.25 + v)
    const rad = (h * Math.PI) / 180
    x += Math.cos(rad) * w
    y += Math.sin(rad) * w
    satSum += s * w
    weight += w
    allSat += s
    pixels++
  }
  if (pixels === 0 || allSat / pixels < 0.03 || weight === 0) return null
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
  return { hue, saturation: satSum / weight }
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function extractAmbient(url: string, light: boolean): Promise<string | null> {
  const img = await loadImage(url)
  if (!img) return null
  try {
    const canvas = document.createElement("canvas")
    canvas.width = SAMPLE
    canvas.height = SAMPLE
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE)
    const found = dominantHue(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data)
    if (!found) return null
    // 统一拉到清楚又不刺眼的饱和度和亮度：深色背景上浅一点，浅色背景上深一点
    const s = Math.round(Math.min(0.85, Math.max(0.5, found.saturation)) * 100)
    return `hsl(${Math.round(found.hue)} ${s}% ${light ? 46 : 64}%)`
  } catch {
    return null
  }
}

/** 跟着大厅背景和明暗主题更新 --tri-ambient；放在外壳里，换页也不丢 */
export function useAmbientColor() {
  const lobbyBg = useLobbyBg()
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    const root = document.documentElement
    if (lobbyBg !== "welcome") {
      root.style.removeProperty(VAR)
      return
    }
    let cancelled = false
    void extractAmbient(WELCOME_IMAGE[resolvedTheme], resolvedTheme === "light").then((color) => {
      if (cancelled) return
      if (color) root.style.setProperty(VAR, color)
      else root.style.removeProperty(VAR)
    })
    return () => {
      cancelled = true
    }
  }, [lobbyBg, resolvedTheme])
}
