import { useSyncExternalStore } from "react"

import { getSfxVolume, SFX_VOLUME_EVENT } from "./sfx"

function subscribe(listener: () => void) {
  window.addEventListener(SFX_VOLUME_EVENT, listener)
  return () => window.removeEventListener(SFX_VOLUME_EVENT, listener)
}

/** 当前音效音量（0～1），顶栏静音键和账号设置里的滑块改了都会跟着变 */
export function useSfxVolume(): number {
  return useSyncExternalStore(subscribe, getSfxVolume, getSfxVolume)
}
