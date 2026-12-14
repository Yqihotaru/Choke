import {
  clearAchievementToasts,
  getToastTiming,
  setToastTiming,
  showAchievementToast,
  type AchievementToastTiming,
} from "./store"

/**
 * 仅开发模式加载（见 AchievementToastHost）。在浏览器控制台里直接用：
 *   __previewAchievementToast()                普通成就
 *   __previewAchievementToast(true)            隐藏成就
 *   __previewAchievementToast(false, "名字")    指定名字（测长标题省略）
 *   __setAchievementToastTiming({ in: 600, hold: 4000, out: 500 })   改时长（毫秒），对下一条生效
 *   __clearAchievementToasts()                 清空队列并收掉当前这条
 * 连点几次可以看排队：一条播完才播下一条，不重叠。
 */
declare global {
  interface Window {
    __previewAchievementToast?: (isHidden?: boolean, name?: string) => void
    __setAchievementToastTiming?: (patch: Partial<AchievementToastTiming>) => AchievementToastTiming
    __clearAchievementToasts?: () => void
  }
}

const SAMPLE_NORMAL = ["初来乍到", "收藏家的第一步", "满级之路", "百战百胜"]
const SAMPLE_HIDDEN = ["扔不掉的邀请函", "选择困难症", "不该被发现的角落"]
const counters = { normal: 0, hidden: 0 }

window.__previewAchievementToast = (isHidden = false, name) => {
  const pool = isHidden ? SAMPLE_HIDDEN : SAMPLE_NORMAL
  const key = isHidden ? "hidden" : "normal"
  showAchievementToast({ name: name ?? pool[counters[key]++ % pool.length], isHidden })
}
window.__setAchievementToastTiming = (patch) => {
  setToastTiming(patch)
  return { ...getToastTiming() }
}
window.__clearAchievementToasts = clearAchievementToasts

export {}
