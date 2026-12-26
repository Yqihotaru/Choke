import { useSyncExternalStore } from "react"

/** 手机布局的断点，和各页样式里的 899px 一致：手机用底栏，电脑用导航球 */
const NARROW = "(max-width: 899px)"
export function subscribeNarrow(notify: () => void) {
  const media = window.matchMedia(NARROW)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}
/** 当下是不是手机布局（不订阅变化，给一次性的动画量尺寸用） */
export const isNarrow = () => window.matchMedia(NARROW).matches

export function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, isNarrow, () => false)
}
