import { SUB_JOB_BURST_COUNT, SUB_JOB_BURST_WINDOW_MS } from "@choke/shared/quests"

/** 每张卡最近几次真正切换的时间；进程内记，重启或多实例各记各的，隐藏成就不值得为此建表 */
const recent = new Map<string, number[]>()

/** 记录太多时顺手清掉已经过期的，免得闲置的卡一直占着 */
const SWEEP_ABOVE = 5000

function sweep(now: number) {
  for (const [key, times] of recent) {
    if (now - times[times.length - 1]! >= SUB_JOB_BURST_WINDOW_MS) recent.delete(key)
  }
}

/**
 * 记一次「这张卡真的换了子职业」。窗口内攒够次数返回 true 并清空，之后要重新攒。
 * 切到当前已经是的子职业不算，调用方自己过滤。
 */
export function noteSubJobSwitch(userId: string, userCardId: number, now = Date.now()): boolean {
  if (recent.size > SWEEP_ABOVE) sweep(now)
  const key = `${userId}:${userCardId}`
  const times = (recent.get(key) ?? []).filter((at) => now - at < SUB_JOB_BURST_WINDOW_MS)
  times.push(now)
  if (times.length >= SUB_JOB_BURST_COUNT) {
    recent.delete(key)
    return true
  }
  recent.set(key, times)
  return false
}
