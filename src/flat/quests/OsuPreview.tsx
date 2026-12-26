import { useEffect, useRef, useState } from "react"
import { LuPause, LuPlay } from "react-icons/lu"

import { useT } from "@/i18n/messages"

const PREVIEW_VOLUME = 0.6

/** 新建一段设好音量的试听。放完、用键盘媒体键或系统控件暂停，都会走 onPause */
function createPreview(
  url: string,
  onPause: (el: HTMLAudioElement) => void,
  onFail: (el: HTMLAudioElement) => void
): HTMLAudioElement {
  const el = new Audio(url)
  el.volume = PREVIEW_VOLUME
  el.addEventListener("pause", () => onPause(el))
  el.addEventListener("error", () => onFail(el))
  return el
}

/** 试听：点了才去加载，再点暂停，离开页面就停。放不出来只在按钮旁边说一句，不影响别的 */
export function OsuPreview({ url }: { url: string }) {
  const t = useT()
  const [state, setState] = useState<"idle" | "loading" | "playing" | "failed">(
    "idle"
  )
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(
    () => () => {
      audio.current?.pause()
      audio.current = null
    },
    []
  )

  const toggle = () => {
    if (state === "loading" || state === "playing") {
      audio.current?.pause()
      setState("idle")
      return
    }
    // 失败的那个丢掉，下次点重新加载；已经换掉、已经离开页面的不再理会
    const fail = (failed: HTMLAudioElement) => {
      if (audio.current !== failed) return
      audio.current = null
      setState("failed")
    }
    const el =
      audio.current ??
      createPreview(
        url,
        (paused) => {
          if (audio.current === paused && paused.paused) setState("idle")
        },
        fail
      )
    audio.current = el
    setState("loading")
    el.play().then(
      () => {
        if (audio.current === el && !el.paused) setState("playing")
      },
      (error: unknown) => {
        // 还在加载就点了暂停，也会走到这里，不算失败
        if (error instanceof DOMException && error.name === "AbortError") return
        fail(el)
      }
    )
  }

  const on = state === "loading" || state === "playing"
  return (
    <div className="osu-preview">
      <button type="button" className="osu-preview__btn" onClick={toggle}>
        {on ? <LuPause aria-hidden /> : <LuPlay aria-hidden />}
        {t(
          state === "playing"
            ? "daily.previewPause"
            : state === "loading"
              ? "daily.previewLoading"
              : "daily.preview"
        )}
      </button>
      <span className="osu-preview__fail" role="status">
        {state === "failed" && t("daily.previewFail")}
      </span>
    </div>
  )
}
