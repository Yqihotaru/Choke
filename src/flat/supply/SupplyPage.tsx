import { useEffect, useState, type CSSProperties } from "react"
import { GiOpenTreasureChest } from "react-icons/gi"
import { LuLock, LuSlidersHorizontal, LuTriangleAlert } from "react-icons/lu"

import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import {
  supplyBoxName,
  supplyBoxSummary,
  supplyLockReason,
  supplyResourceLabel,
} from "@/i18n/supply"

import type { SupplyBoxView, SupplyGain, SupplyOverview } from "./api"
import { refreshSupply, refreshSupplyUnlessPending, useSupply } from "./store"
import {
  SupplyGainsDialog,
  formatHours,
  formatPerDay,
  supplyIcon,
  useSupplyActions,
} from "./supplyUi"
import "./supply.css"

const num = (value: number) => value.toLocaleString("en-US")

/**
 * 补给页：顶栏一句话说明 + 已开箱数 + 一键收取；下面是产出倾向调谐台和补给舱阵。
 * 页名在顶栏面包屑里（金色），这里不放大标题。所有数值都来自服务端，不拿本机时钟算倒计时
 */
export function SupplyPage() {
  const t = useT()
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

  const openBoxes = data?.boxes.filter((b) => !b.locked).length ?? 0

  return (
    <section className="arc-page supply-page" aria-label={t("supply.title")}>
      <div className="arc-toolbar">
        <p className="supply-page__intro">{t("supply.intro")}</p>
        <span className="arc-toolbar__spacer" />
        {data && (
          <div className="arc-toolbar__group">
            <span className="arc-pill arc-pill--gold arc-pill--lg">
              <GiOpenTreasureChest aria-hidden />
              {t("home.supply.unlocked")}
              <b className="arc-num">
                {num(openBoxes)} / {num(data.boxes.length)}
              </b>
            </span>
            <button
              type="button"
              className="arc-btn arc-btn--claim arc-btn--lg is-hero"
              disabled={!data.canClaim || claiming}
              onClick={() => void onClaim()}
            >
              <GiOpenTreasureChest aria-hidden />
              {claiming ? t("common.claiming") : t("common.claimAll")}
            </button>
          </div>
        )}
      </div>

      {data === null ? (
        error !== null ? (
          <div className="arc-empty" role="alert">
            <span className="arc-empty__icon" aria-hidden>
              <LuTriangleAlert />
            </span>
            <p className="arc-empty__title">{error}</p>
            <div className="arc-empty__actions">
              <button
                type="button"
                className="arc-btn"
                disabled={retrying}
                onClick={retry}
              >
                {retrying ? t("common.retrying") : t("common.retry")}
              </button>
            </div>
          </div>
        ) : (
          <div className="arc-empty" role="status" aria-live="polite">
            <span className="arc-empty__icon" aria-hidden>
              <GiOpenTreasureChest />
            </span>
            <p className="arc-empty__title">{t("supply.loading")}</p>
          </div>
        )
      ) : (
        <>
          {error !== null && (
            <p className="supply-page__error" role="alert">
              <LuTriangleAlert aria-hidden />
              {error}
            </p>
          )}

          {data.focusOptions.length > 0 && (
            <FocusTuner
              data={data}
              busy={claiming || focusing}
              focusing={focusing}
              onChoose={chooseFocus}
            />
          )}

          {data.boxes.length === 0 ? (
            <div className="arc-empty" role="status">
              <span className="arc-empty__icon" aria-hidden>
                <GiOpenTreasureChest />
              </span>
              <p className="arc-empty__title">{t("supply.empty")}</p>
            </div>
          ) : (
            <div className="supply-boxes arc-stagger">
              {data.boxes.map((box) => (
                <SupplyBoxCard key={box.id} box={box} />
              ))}
            </div>
          )}
        </>
      )}

      {gains && (
        <SupplyGainsDialog gains={gains} onClose={() => setGains(null)} />
      )}
    </section>
  )
}

/** 产出倾向调谐台：一排分段键，「均衡」在最前；切换中整排锁住并在头部写「正在切换…」 */
function FocusTuner({
  data,
  busy,
  focusing,
  onChoose,
}: {
  data: SupplyOverview
  busy: boolean
  focusing: boolean
  onChoose: (focus: string | null, label?: string) => Promise<boolean>
}) {
  const t = useT()
  const locale = useLocale()
  const focusShare = data.boxes.find((b) => !b.locked)?.focusSharePercent
  // 倾向选项只有 id 和名字；图标借箱子里同 id 资源的 kind
  const kindOf = (id: string) =>
    data.boxes.flatMap((b) => b.resources).find((r) => r.id === id)?.kind ?? ""

  return (
    <section
      className="arc-panel supply-tuner"
      aria-label={t("supply.focus.aria")}
      aria-busy={focusing}
    >
      <div className="supply-tuner__head">
        <span className="supply-tuner__seat" aria-hidden>
          <LuSlidersHorizontal />
        </span>
        <div className="supply-tuner__text">
          <h2 className="arc-panel__title">{t("supply.focus.title")}</h2>
          <p className="supply-tuner__note">
            {focusShare !== undefined
              ? t("supply.focus.noteShare", { n: focusShare })
              : t("supply.focus.note")}
          </p>
        </div>
        <span
          className="supply-tuner__state"
          role="status"
          aria-live="polite"
          data-on={focusing || undefined}
        >
          {focusing ? t("supply.focus.switching") : null}
        </span>
      </div>
      <div
        className="arc-seg supply-tuner__seg"
        role="group"
        aria-label={t("supply.focus.group")}
      >
        <button
          type="button"
          className="arc-seg__item"
          aria-pressed={data.focus === null}
          disabled={busy}
          onClick={() => {
            if (data.focus !== null) void onChoose(null)
          }}
        >
          {t("supply.focus.balanced")}
        </button>
        {data.focusOptions.map((opt) => {
          const Icon = supplyIcon(kindOf(opt.id))
          return (
            <button
              key={opt.id}
              type="button"
              className="arc-seg__item"
              aria-pressed={data.focus === opt.id}
              disabled={busy}
              onClick={() => {
                if (data.focus !== opt.id) void onChoose(opt.id, opt.label)
              }}
            >
              <Icon aria-hidden />
              {supplyResourceLabel(opt.id, opt.label, locale)}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** 一只补给舱：图标座 + 箱名 + 状态胶囊，充能槽，下面每种产出一格迷你战利品卡 */
function SupplyBoxCard({ box }: { box: SupplyBoxView }) {
  const t = useT()
  const locale = useLocale()
  const name = supplyBoxName(box.id, box.name, locale)

  if (box.locked) {
    return (
      <article className="arc-panel supply-box is-locked">
        <header className="supply-box__head">
          <span className="supply-box__seat" aria-hidden>
            <LuLock />
          </span>
          <div className="supply-box__title">
            <h2 className="arc-panel__title">{name}</h2>
            {box.summary && (
              <p className="supply-box__summary">
                {supplyBoxSummary(box.id, box.summary, locale)}
              </p>
            )}
          </div>
          <span className="arc-pill arc-pill--purple supply-box__state">
            <LuLock aria-hidden />
            {box.lockedReason
              ? supplyLockReason(box.lockedReason, locale)
              : t("supply.locked")}
          </span>
        </header>
        <ul className="supply-loot">
          {box.resources.map((r) => {
            const Icon = supplyIcon(r.kind)
            return (
              <li
                key={r.id}
                className="arc-well supply-loot__item"
                data-kind={r.kind}
              >
                <span className="supply-loot__top">
                  <span className="supply-loot__icon" aria-hidden>
                    <Icon />
                  </span>
                  <span className="supply-loot__label">
                    {supplyResourceLabel(r.id, r.label, locale)}
                  </span>
                </span>
                <span className="supply-loot__rate arc-num">
                  {t("supply.perDay", { n: formatPerDay(r.perDay) })}
                </span>
              </li>
            )
          })}
        </ul>
      </article>
    )
  }

  const pct =
    box.capHours > 0 ? Math.min(100, (box.hours / box.capHours) * 100) : 0
  const hasLoot = box.resources.some((r) => r.amount > 0)
  const tone = box.full ? "good" : hasLoot ? "gold" : null
  const className = [
    "arc-panel supply-box",
    // 顶光只给满仓的箱子；未满可领的靠状态胶囊区分，免得整页都在亮
    box.full && "arc-panel--accent",
    box.full && "is-full",
  ]
    .filter(Boolean)
    .join(" ")
  const stateClass = ["arc-pill supply-box__state", tone && `arc-pill--${tone}`]
    .filter(Boolean)
    .join(" ")

  return (
    <article
      className={className}
      style={
        tone
          ? ({ "--panel-accent": `var(--arc-${tone})` } as CSSProperties)
          : undefined
      }
    >
      <header className="supply-box__head">
        <span className="supply-box__seat" aria-hidden>
          <GiOpenTreasureChest />
        </span>
        <div className="supply-box__title">
          <h2 className="arc-panel__title">{name}</h2>
          {box.summary && (
            <p className="supply-box__summary">
              {supplyBoxSummary(box.id, box.summary, locale)}
            </p>
          )}
        </div>
        <span className={stateClass}>
          {tone && <i className="supply-box__pulse" aria-hidden />}
          {box.full
            ? t("home.supply.full")
            : hasLoot
              ? t("home.supply.canClaim")
              : t("home.supply.gathering")}
        </span>
      </header>

      <div className="supply-box__charge">
        <div className="supply-box__charge-line">
          <span>
            {box.full
              ? t("supply.full")
              : t("supply.stored", {
                  h: formatHours(box.hours),
                  cap: box.capHours,
                })}
          </span>
          <b className="arc-num">{Math.floor(pct)}%</b>
        </div>
        <div
          className={[
            "arc-meter arc-meter--lg",
            box.full ? "arc-meter--good" : "arc-meter--gold",
          ].join(" ")}
          role="progressbar"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={box.capHours}
          aria-valuenow={Math.min(box.hours, box.capHours)}
          aria-valuetext={t("supply.stored", {
            h: formatHours(box.hours),
            cap: box.capHours,
          })}
          style={{ "--meter": `${pct}%` } as CSSProperties}
        >
          <span className="arc-meter__fill" />
        </div>
      </div>

      <ul className="supply-loot">
        {box.resources.map((r) => {
          const Icon = supplyIcon(r.kind)
          const focused = box.focus === r.id
          const ready = r.amount > 0
          return (
            <li
              key={r.id}
              className={[
                "arc-well supply-loot__item",
                ready && "is-ready",
                focused && "is-focus",
              ]
                .filter(Boolean)
                .join(" ")}
              data-kind={r.kind}
            >
              <span className="supply-loot__top">
                <span className="supply-loot__icon" aria-hidden>
                  <Icon />
                </span>
                <span className="supply-loot__label">
                  {supplyResourceLabel(r.id, r.label, locale)}
                </span>
                {focused && (
                  <span className="supply-loot__tag">
                    {t("supply.tag.focus")}
                  </span>
                )}
              </span>
              <b className="supply-loot__amt arc-num">
                {ready ? `×${num(r.amount)}` : t("supply.none")}
              </b>
              <span className="supply-loot__rate arc-num">
                {t("supply.perDayShare", {
                  n: formatPerDay(r.perDay),
                  p: r.sharePercent,
                })}
              </span>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
