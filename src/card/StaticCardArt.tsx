import { useEffect, useRef } from "react"

const loadOnEntry = new WeakMap<Element, () => void>()
// 只索引仍在页面上的缩略图。卡册、首发和替补共用像素，最后一张卸载就释放。
const readyArt = new Map<string, Set<HTMLCanvasElement>>()
// 同一批进入视口的重复卡只解码一次，最后一个使用者离开时终止加载。
type PendingArt = { image: HTMLImageElement; ready: Promise<void>; users: number }
const pendingArt = new Map<string, PendingArt>()

function acquireArt(src: string) {
  let task = pendingArt.get(src)
  if (!task) {
    const image = new Image()
    image.referrerPolicy = "no-referrer"
    image.src = src
    task = { image, ready: image.decode(), users: 0 }
    pendingArt.set(src, task)
  }
  task.users++
  return task
}

let observer: IntersectionObserver | undefined

function watch(canvas: HTMLCanvasElement, load: () => void) {
  observer ??= new IntersectionObserver((entries, io) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      io.unobserve(target)
      const callback = loadOnEntry.get(target)
      loadOnEntry.delete(target)
      callback?.()
    }
  }, { rootMargin: "160px" })
  loadOnEntry.set(canvas, load)
  observer.observe(canvas)
  return () => {
    observer?.unobserve(canvas)
    loadOnEntry.delete(canvas)
  }
}

/** Draw once, including for GIFs. No pixel reads or CORS-enabled image request needed. */
export function StaticCardArt({ src, eager, onError }: {
  src: string
  eager: boolean
  onError: (src: string) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const width = 128
  const height = 128

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    // 只画一次的静态图：用软件画布，不然每张卡一个 GPU 合成层，圆角裁切每帧各开一个渲染通道
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) { onError(src); return }
    let active = true
    let pending: PendingArt | undefined
    const release = () => {
      if (pending && --pending.users === 0) {
        pendingArt.delete(src)
        pending.image.removeAttribute("src")
      }
      pending = undefined
    }
    delete canvas.dataset.ready
    context.clearRect(0, 0, width, height)

    const markReady = () => {
      canvas.dataset.ready = ""
      const group = readyArt.get(src) ?? new Set<HTMLCanvasElement>()
      group.add(canvas)
      readyArt.set(src, group)
    }

    function load() {
      const existing = readyArt.get(src)?.values().next().value
      if (existing && context) {
        context.drawImage(existing, 0, 0)
        markReady()
        return
      }
      pending = acquireArt(src)
      const art = pending.image
      void pending.ready.then(() => {
        if (!active || !canvas || !context) return
        const scale = Math.max(width / art.naturalWidth, height / art.naturalHeight)
        const w = art.naturalWidth * scale
        const h = art.naturalHeight * scale
        context.drawImage(art, (width - w) / 2, (height - h) / 2, w, h)
        markReady()
      }).catch(() => {
        if (active) onError(src)
      }).finally(release)
    }

    const stop = eager ? (load(), undefined) : watch(canvas, load)
    return () => {
      active = false
      stop?.()
      const group = readyArt.get(src)
      group?.delete(canvas)
      if (group?.size === 0) readyArt.delete(src)
      release()
    }
  }, [src, eager, onError, width, height])

  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />
}
