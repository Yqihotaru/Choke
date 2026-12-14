import { ApiError } from "@/desk/session/api"
import { findCardLink as find, type FoundCardLink } from "@choke/shared/chat"

export type { FoundCardLink }

/** 在输入的文字里找本站的卡片分享链接；识别规则在 shared，这里只补上当前站点 */
export const findCardLink = (text: string): FoundCardLink | null =>
  find(text, window.location.origin)

export const cardLinkPath = (uuid: string) => `/cards/${uuid}`

export const CHAT_CARD_TYPE = "application/x-choke-card"

export function chatCardDrag(uuid?: string | null) {
  if (!uuid) return undefined
  return {
    draggable: true,
    onDragStart(event: React.DragEvent) {
      event.dataTransfer.clearData()
      event.dataTransfer.effectAllowed = "copy"
      event.dataTransfer.setData(CHAT_CARD_TYPE, cardLinkPath(uuid))
    },
  }
}

export function cardErrorText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "not_found") return "找不到这张卡，可能已被分解"
    if (error.code === "forbidden" || error.code === "unauthorized")
      return "当前账号无法查看这张卡"
  }
  return "暂时无法验证卡牌"
}
