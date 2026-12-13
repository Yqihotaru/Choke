import { LuChevronLeft, LuChevronRight } from "react-icons/lu"

import type { Rarity } from "@/card/types"
import type { Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"

import type { SwitchPhase } from "../ui/motion"

const COINS = new Intl.NumberFormat("en-US")

export const EXPIRY: Record<Locale, Intl.DateTimeFormat> = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
}

/** 稀有度档：R / E 悬停描边染稀有度色，L 及以上再加一圈光晕 */
export const RARITY_TIER: Partial<Record<Rarity, "mid" | "high">> = {
  R: "mid",
  E: "mid",
  L: "high",
  Mythic: "high",
  Prismatic: "high",
}

/** 「第 X / Y 页」：页码一变就鼓一下（key 换了重挂，重放 ui-bump） */
export function PageCount({
  here,
  pageCount,
}: {
  here: number
  pageCount: number
}) {
  const t = useT()
  return (
    <>
      {t("cards.pager.before")}
      <b key={here} className="arc-num market-bump">
        {COINS.format(here + 1)}
      </b>
      {" / "}
      {COINS.format(Math.max(1, pageCount))}
      {t("cards.pager.after")}
    </>
  )
}

/** 分页：图标方键 + 等宽页码；换视图时跟着筛选行一起淡出 */
export function MarketPager({
  page,
  pageCount,
  phase,
  onChange,
}: {
  page: number
  pageCount: number
  phase: SwitchPhase
  onChange: (next: number) => void
}) {
  const t = useT()
  return (
    <nav
      className="market-pager"
      aria-label={t("cards.pager.aria")}
      data-phase={phase === "exiting" ? phase : undefined}
    >
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.prev")}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        <LuChevronLeft aria-hidden />
      </button>
      <span className="market-pager__label" aria-live="polite">
        <PageCount here={page} pageCount={pageCount} />
      </span>
      <button
        type="button"
        className="arc-btn arc-btn--icon"
        aria-label={t("cards.pager.next")}
        disabled={page + 1 >= pageCount}
        onClick={() => onChange(page + 1)}
      >
        <LuChevronRight aria-hidden />
      </button>
    </nav>
  )
}
