import { useEffect, useState } from "react"
import { toDeskCard } from "@/desk/lib/drag"
import type { CardData } from "@/desk/lib/types"
import { fetchCardByUuid, toFace } from "@/desk/session/api"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { CardLink, type CardLinkData } from "./CardLink"
import { cardErrorText } from "./card-link"

export function SharedCardDialog({
  snapshot,
  onClose,
}: {
  snapshot: CardLinkData
  onClose: () => void
}) {
  // 原生 dialog 随 React 卸载时，浏览器可能已把焦点还给 body。
  const [trigger] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true })
    },
    [trigger]
  )
  const [detail, setDetail] = useState<{
    card: CardData
    Content: typeof import("@/flat/packs/PulledCardInspectModal").CardInspectContent
  } | null>(null)
  const [error, setError] = useState("")
  const [revision, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchCardByUuid(snapshot.uuid, controller.signal),
      import("@/flat/packs/PulledCardInspectModal"),
    ])
      .then(([{ card }, { CardInspectContent }]) => {
        if (!controller.signal.aborted)
          setDetail({
            card: toDeskCard(toFace(card)),
            Content: CardInspectContent,
          })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(cardErrorText(error))
      })
    return () => controller.abort()
  }, [snapshot.uuid, revision])
  return (
    <FlatDialog
      title={detail ? "卡牌详情 · 当前状态" : "卡牌详情 · 分享时"}
      className="chat-inspect"
      onClose={onClose}
    >
      {detail ? (
        <detail.Content card={detail.card} />
      ) : (
        <div className="chat-inspect__snapshot">
          <CardLink card={snapshot} plain />
          <span role="status">{error || "正在读取当前详情…"}</span>
          {error && (
            <button
              className="arc-btn"
              onClick={() => {
                setError("")
                retry((n) => n + 1)
              }}
            >
              重试
            </button>
          )}
        </div>
      )}
    </FlatDialog>
  )
}
