import { useEffect, useState } from "react"
import { fetchCardByUuid, type PublicCardDetail } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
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
  const { toggleChat } = useFlat()
  // 原生 dialog 随 React 卸载时，浏览器可能已把焦点还给 body。
  const [trigger] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true })
    },
    [trigger]
  )
  // 详情组件和读取一起等：详情组件是懒加载的，聊天首包不带它
  const [detail, setDetail] = useState<{
    data: PublicCardDetail
    View: typeof import("./SharedCardDetail").SharedCardView
  } | null>(null)
  const [error, setError] = useState("")
  const [revision, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchCardByUuid(snapshot.uuid, controller.signal),
      import("./SharedCardDetail"),
    ])
      .then(([data, { SharedCardView }]) => {
        if (!controller.signal.aborted)
          setDetail({ data, View: SharedCardView })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(cardErrorText(error))
      })
    return () => controller.abort()
  }, [snapshot.uuid, revision])
  // 去完整详情页：等地址换完再收起弹窗；
  // 手机上的聊天浮窗盖着整屏，一起收起来，不然看不到打开的页面
  const leave = () => {
    const drawer = Boolean(window.history.state?.chatDrawer)
    queueMicrotask(() => {
      onClose()
      if (drawer) toggleChat()
    })
  }
  return (
    <FlatDialog
      title={detail ? "卡牌详情 · 当前状态" : "卡牌详情 · 分享时"}
      className={detail ? "cdv-dialog" : "chat-inspect"}
      onClose={onClose}
    >
      {detail ? (
        <detail.View detail={detail.data} onLeave={leave} />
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
