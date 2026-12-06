import { useEffect, useState } from "react"

import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { supplyBoxName, supplyBoxSummary, supplyLockReason, supplyResourceLabel } from "@/i18n/supply"

import type { SupplyBoxView, SupplyGain } from "./api"
import { refreshSupply, refreshSupplyUnlessPending, useSupply } from "./store"
import {
  SupplyGainsDialog,
  formatHours,
  formatPerDay,
  supplyIcon,
  useSupplyActions,
} from "./supplyUi"
import "./supply.css"

export function SupplyPage() {
  const t = useT()
  const locale = useLocale()
  const { data, error } = useSupply()
  const { claiming, focusing, claim, chooseFocus } = useSupplyActions()
  const [gains, setGains] = useState<SupplyGain[] | null>(null)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    void refreshSupplyUnlessPending()
  }, [])

  const onClaim = async () => {
    const res = await claim()
    if (res && res.length > 0) setGains(res)
  }

  const retry = () => {
    setRetrying(true)
    void refreshSupply().then(() => setRetrying(false))
  }

  const focusShare = data?.boxes.find((b) => !b.locked)?.focusSharePercent
  const busy = claiming || focusing

  return (
    <div className="fl-page supply-page">
      <header className="fl-page__head supply-head">
        <div className="supply-head__intro">
          <h1 className="fl-page__title">{t("supply.title")}</h1>
          <p className="bk-note">{t("supply.intro")}</p>
        </div>
        {data && (
          <button
            type="button"
            className="bk-btn bk-btn--main"
            disabled={!data.canClaim || claiming}
            onClick={() => void onClaim()}
          >
            {claiming ? t("common.claiming") : t("common.claimAll")}
          </button>
        )}
      </header>

      {data === null ? (
        error !== null ? (
          <div className="fl-card bk-empty" role="alert">
            <span className="bk-error">{error}</span>
            <button type="button" className="bk-btn bk-btn--sm" disabled={retrying} onClick={retry}>
              {retrying ? t("common.retrying") : t("common.retry")}
            </button>
          </div>
        ) : (
          <div className="fl-card">
            <p className="bk-note" role="status">
              {t("supply.loading")}
            </p>
          </div>
        )
      ) : (
        <>
          {error !== null && (
            <div className="bk-error" role="alert">
              {error}
            </div>
          )}

          {data.focusOptions.length > 0 && (
            <section className="fl-card supply-focus" aria-label={t("supply.focus.aria")}>
              <div className="fl-card__head">
                <h2 className="fl-card__title">{t("supply.focus.title")}</h2>
                {focusing && <span className="fl-card__meta">{t("supply.focus.switching")}</span>}
              </div>
              <p className="bk-note">
                {focusShare !== undefined
                  ? t("supply.focus.noteShare", { n: focusShare })
                  : t("supply.focus.note")}
              </p>
              <div className="bk-chips" role="group" aria-label={t("supply.focus.group")}>
                <button
                  type="button"
                  className="bk-chip"
                  aria-pressed={data.focus === null}
                  disabled={busy}
                  onClick={() => {
                    if (data.focus !== null) void chooseFocus(null)
                  }}
                >
                  {t("supply.focus.balanced")}
                </button>
                {data.focusOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="bk-chip"
                    aria-pressed={data.focus === opt.id}
                    disabled={busy}
                    onClick={() => {
                      if (data.focus !== opt.id) void chooseFocus(opt.id, opt.label)
                    }}
                  >
                    {supplyResourceLabel(opt.id, opt.label, locale)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {data.boxes.length === 0 ? (
            <div className="fl-card bk-empty">{t("supply.empty")}</div>
          ) : (
            <div className="supply-boxes">
              {data.boxes.map((box) => (
                <SupplyBoxCard key={box.id} box={box} />
              ))}
            </div>
          )}
        </>
      )}

      {gains && <SupplyGainsDialog gains={gains} onClose={() => setGains(null)} />}
    </div>
  )
}

function SupplyBoxCard({ box }: { box: SupplyBoxView }) {
  const t = useT()
  const locale = useLocale()
  if (box.locked) {
    return (
      <article className="fl-card supply-box is-locked">
        <div className="fl-card__head">
          <h2 className="fl-card__title">{supplyBoxName(box.id, box.name, locale)}</h2>
          <span className="supply-box__lock">{box.lockedReason ? supplyLockReason(box.lockedReason, locale) : t("supply.locked")}</span>
        </div>
        {box.summary && <p className="bk-note">{supplyBoxSummary(box.id, box.summary, locale)}</p>}
        <ul className="supply-res">
          {box.resources.map((r) => {
            const Icon = supplyIcon(r.kind)
            return (
              <li key={r.id} className="supply-res__row">
                <span className="supply-res__left">
                  <Icon className="supply-res__icon" aria-hidden />
                  <span className="supply-res__label">{supplyResourceLabel(r.id, r.label, locale)}</span>
                </span>
                <span className="supply-res__sub bk-num">{t("supply.perDay", { n: formatPerDay(r.perDay) })}</span>
              </li>
            )
          })}
        </ul>
      </article>
    )
  }

  const pct = box.capHours > 0 ? Math.min(100, (box.hours / box.capHours) * 100) : 0

  return (
    <article className="fl-card supply-box" data-full={box.full || undefined}>
      <div className="fl-card__head">
        <h2 className="fl-card__title">{supplyBoxName(box.id, box.name, locale)}</h2>
        <span className={box.full ? "supply-box__status is-full" : "supply-box__status bk-num"}>
          {box.full
            ? t("supply.full")
            : t("supply.stored", { h: formatHours(box.hours), cap: box.capHours })}
        </span>
      </div>
      {box.summary && <p className="bk-note">{supplyBoxSummary(box.id, box.summary, locale)}</p>}
      <div className="supply-bar" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
      <ul className="supply-res">
        {box.resources.map((r) => {
          const Icon = supplyIcon(r.kind)
          const focused = box.focus === r.id
          return (
            <li key={r.id} className="supply-res__row">
              <div className="supply-res__main">
                <span className="supply-res__left">
                  <Icon className="supply-res__icon" aria-hidden />
                  <span className="supply-res__label">{supplyResourceLabel(r.id, r.label, locale)}</span>
                  {focused && <span className="supply-res__tag">{t("supply.tag.focus")}</span>}
                </span>
                <span className={r.amount > 0 ? "supply-res__amt bk-num fl-good" : "supply-res__amt is-zero"}>
                  {r.amount > 0 ? `×${r.amount.toLocaleString("en-US")}` : t("supply.none")}
                </span>
              </div>
              <div className="supply-res__sub bk-num">
                {t("supply.perDayShare", { n: formatPerDay(r.perDay), p: r.sharePercent })}
              </div>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
