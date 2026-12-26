import { useCallback, useEffect, useState } from "react"

/**
 * 等结算层实际淡入盖满才隐藏舞台。标签页暂停出帧时，定时器可能比淡入先结束。
 */
export function useStageCovered(open: boolean) {
  const [covered, setCovered] = useState(false)
  const onCovered = useCallback(() => setCovered(true), [])
  useEffect(() => {
    if (!open) return
    return () => setCovered(false)
  }, [open])
  return { stageCovered: open && covered, onCovered }
}
