import { useCallback, useMemo, useState } from "react"
import type { IconType } from "react-icons"
import {
  GiCrystalShine,
  GiNotebook,
  GiOpenTreasureChest,
  GiTwoCoins,
} from "react-icons/gi"

import { playSfx } from "@/audio/sfx"
import { ApiError } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { supplyResourceLabel } from "@/i18n/supply"

import { claimSupply, setSupplyFocus, type SupplyGain } from "./api"
import { applySupplyData, refreshSupply } from "./store"

const KIND_ICON: Record<string, IconType> = {
  coins: GiTwoCoins,
  pack: GiOpenTreasureChest,
  expPool: GiNotebook,
  item: GiCrystalShine,
}

/** 按资源 kind 选图标；不认识的 kind 用通用宝箱兜底，兼容未来新增种类。 */
export function supplyIcon(kind: string): IconType {
  return KIND_ICON[kind] ?? GiOpenTreasureChest
}

/** 格式化服务端返回的已攒小时数（严禁使用本机时钟或倒计时）。 */
export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** 格式化每日预期产出：整数千分位，小数保留最多两位并去尾零。 */
export function formatPerDay(perDay: number): string {
  const rounded = Math.round(perDay * 100) / 100
  if (Number.isInteger(rounded)) return rounded.toLocaleString("en-US")
  const [intPart, fracPart] = rounded.toFixed(2).replace(/0+$/, "").split(".")
  return `${Number(intPart).toLocaleString("en-US")}.${fracPart}`
}

export interface MergedSupplyGain {
  resourceId: string
  kind: string
  label: string
  count: number
}

/** 将多个箱子领出的同种资源按 resourceId 合并汇总。 */
export function mergeSupplyGains(
  gains: readonly SupplyGain[]
): MergedSupplyGain[] {
  const byId = new Map<string, MergedSupplyGain>()
  for (const gain of gains) {
    const prev = byId.get(gain.resourceId)
    if (prev) {
      prev.count += gain.count
    } else {
      byId.set(gain.resourceId, {
        resourceId: gain.resourceId,
        kind: gain.kind,
        label: gain.label,
        count: gain.count,
      })
    }
  }
  return [...byId.values()]
}

export function supplyGainsText(
  gains: readonly MergedSupplyGain[],
  locale: Locale
): string {
  return gains
    .map(
      (g) =>
        `${supplyResourceLabel(g.resourceId, g.label, locale)} ×${g.count.toLocaleString("en-US")}`
    )
    .join("、")
}

/**
 * 领完补给的战利品弹窗：首页和 /supply 共用。挂在 body 上，只认 --arc-* 令牌和自己的 supply-gains-* 类，
 * 两处渲染一模一样。每样资源一格：按 kind 上色的图标座、名字、等宽大号数量
 */
export function SupplyGainsDialog({
  gains,
  onClose,
}: {
  gains: readonly SupplyGain[]
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const merged = useMemo(() => mergeSupplyGains(gains), [gains])
  return (
    <FlatDialog
      title={t("supply.gains.title")}
      onClose={onClose}
      className="supply-gains-dialog"
    >
      <ul className="supply-gains">
        {merged.map((item) => {
          const Icon = supplyIcon(item.kind)
          return (
            <li
              key={item.resourceId}
              className="supply-gains__item"
              data-kind={item.kind}
            >
              <span className="supply-gains__seat" aria-hidden>
                <Icon />
              </span>
              <span className="supply-gains__name">
                {supplyResourceLabel(item.resourceId, item.label, locale)}
              </span>
              <b className="supply-gains__count">
                +{item.count.toLocaleString("en-US")}
              </b>
            </li>
          )
        })}
      </ul>
      <div className="supply-gains__foot">
        <button
          type="button"
          className="arc-btn arc-btn--primary"
          onClick={onClose}
        >
          {t("supply.gains.ok")}
        </button>
      </div>
    </FlatDialog>
  )
}

/**
 * 领取 / 切换倾向。quiet：页面自己编排领取的音效（/supply 的开箱仪式），成功时不再放 success 音，
 * 提示条只显示文字；出错照常出 error 音。首页不传参数，行为不变
 */
export function useSupplyActions(options: { quiet?: boolean } = {}) {
  const quiet = options.quiet ?? false
  const t = useT()
  const locale = useLocale()
  const { user, notify, refreshUser, refreshPacks } = useFlat()
  const [claiming, setClaiming] = useState(false)
  const [focusing, setFocusing] = useState(false)

  const claim = useCallback(async (): Promise<SupplyGain[] | null> => {
    if (claiming) return null
    setClaiming(true)
    try {
      const res = await claimSupply(user.id)
      applySupplyData(user.id, res.supply)
      if (!quiet) playSfx("success")
      refreshUser()
      refreshPacks()
      const summary = supplyGainsText(mergeSupplyGains(res.gains), locale)
      if (summary)
        notify(
          t("supply.toast.claimed", { summary }),
          quiet ? undefined : "success"
        )
      return res.gains
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "nothing_to_claim") {
        notify(t("supply.toast.nothing"), "info")
        void refreshSupply()
      } else {
        notify(
          reason instanceof Error
            ? reason.message
            : t("supply.toast.claimFail"),
          "error"
        )
      }
      return null
    } finally {
      setClaiming(false)
    }
  }, [claiming, locale, notify, quiet, refreshPacks, refreshUser, t, user.id])

  const chooseFocus = useCallback(
    async (focus: string | null, label?: string): Promise<boolean> => {
      if (focusing) return false
      setFocusing(true)
      try {
        const next = await setSupplyFocus(user.id, focus)
        applySupplyData(user.id, next)
        playSfx("tick")
        const resolvedLabel =
          label ??
          next.focusOptions.find((o) => o.id === focus)?.label ??
          focus ??
          ""
        notify(
          focus
            ? t("supply.toast.focus", {
                label: supplyResourceLabel(focus, resolvedLabel, locale),
              })
            : t("supply.toast.balanced"),
          "info"
        )
        return true
      } catch (reason) {
        notify(
          reason instanceof Error
            ? reason.message
            : t("supply.toast.focusFail"),
          "error"
        )
        void refreshSupply()
        return false
      } finally {
        setFocusing(false)
      }
    },
    [focusing, locale, notify, t, user.id]
  )

  return { claiming, focusing, claim, chooseFocus }
}
