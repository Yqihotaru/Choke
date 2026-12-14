import { findCardLink as find, type FoundCardLink } from "@choke/shared/chat"

export type { FoundCardLink }

/** 在输入的文字里找本站的卡片分享链接；识别规则在 shared，这里只补上当前站点 */
export const findCardLink = (text: string): FoundCardLink | null => find(text, window.location.origin)

export const cardLinkPath = (uuid: string) => `/cards/${uuid}`
