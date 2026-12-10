import { useCallback, useId, useRef, useState, type CSSProperties } from "react"
import {
  LuBookOpen,
  LuCircleCheck,
  LuCircleDashed,
  LuFilterX,
  LuSlidersHorizontal,
  LuTriangleAlert,
} from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
import { battlePower, formatNo } from "@/card/data"
import { RARITIES, type Rarity } from "@/card/types"
import {
  defToFace,
  fetchCodexPage,
  fetchUserCodexStats,
  type ApiCardDef,
  type CodexStats,
} from "@/desk/session/api"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { FlatSwitch } from "@/flat/ui/FlatSwitch"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { elementName, jobName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { resolveQuality, useQualityMode } from "@/quality"
import { describeSkill } from "@choke/shared/skill-check"
import {
  SKILLS,
  skillById,
  skillDealtTo,
  type SkillDef,
} from "@choke/shared/skills"

import {
  CardPageTabs,
  CardPager,
  CardSearch,
  CountrySelect,
  useCardPageSize,
  useCardSearch,
} from "./CardPages"
import "./codex.css"

type SortKey = "rarity" | "pp" | "name"
type Owned = "all" | "owned" | "unseen"
const SORT_BY: Record<SortKey, MessageKey> = {
  rarity: "codex.by.rarity",
  pp: "codex.by.pp",
  name: "codex.by.name",
}
const SORT_OPTIONS: readonly (readonly [SortKey, MessageKey])[] = [
  ["rarity", "codex.sort.rarity"],
  ["pp", "cards.sort.pp"],
  ["name", "codex.sort.name"],
]
const OWNED: readonly (readonly [Owned, MessageKey])[] = [
  ["all", "codex.owned.all"],
  ["owned", "codex.owned.owned"],
  ["unseen", "codex.owned.unseen"],
]

type Filters = { country: string; rarity: string; sort: SortKey }
const DEFAULT_FILTERS: Filters = { country: "", rarity: "", sort: "rarity" }
const NO_COUNTRIES: CodexStats["countries"] = []
const number = new Intl.NumberFormat("en-US")
const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 2,
})

function rarityCount(stats: CodexStats, rarity: string) {
  const entry = stats.byRarity[rarity]
  return `${number.format(entry?.owned ?? 0)} / ${number.format(entry?.total ?? 0)}`
}

function CodexSort({
  value,
  onChange,
  t,
}: {
  value: Filters["sort"]
  onChange: (value: Filters["sort"]) => void
  t: Translate
}) {
  return (
    <FlatSelect
      label={t("cards.sort.label")}
      value={value}
      options={SORT_OPTIONS.map(([key, label]) => [key, t(label)] as const)}
      onChange={onChange}
    />
  )
}

function FilterDialog({
  filters,
  stats,
  onApply,
  onClose,
}: {
  filters: Filters
  stats: CodexStats | null
  onApply: (filters: Filters) => void
  onClose: () => void
}) {
  const t = useT()
  const locale: Locale = useLocale()
  const [draft, setDraft] = useState(filters)
  return (
    <FlatDialog title={t("codex.filter.title")} onClose={onClose}>
      <form
        className="codex-dialog"
        onSubmit={(event) => {
          event.preventDefault()
          onApply(draft)
        }}
      >
        <div>
          <span>{t("codex.filter.country")}</span>
          <CountrySelect
            value={draft.country}
            onChange={(country) => setDraft({ ...draft, country })}
            countries={stats?.countries ?? NO_COUNTRIES}
          />
        </div>
        <div>
          <span>{t("cards.rarity.label")}</span>
          <FlatSelect
            label={t("cards.rarity.label")}
            value={draft.rarity}
            options={[
              ["", t("cards.rarity.allOption")],
              ...RARITIES.map(
                (key) =>
                  [
                    key,
                    stats
                      ? `${rarityName(key, locale)} · ${rarityCount(stats, key)}`
                      : rarityName(key, locale),
                  ] as const
              ),
            ]}
            onChange={(rarity) => setDraft({ ...draft, rarity })}
          />
        </div>
        <div>
          <span>{t("cards.sort.label")}</span>
          <CodexSort
            value={draft.sort}
            onChange={(sort) => setDraft({ ...draft, sort })}
            t={t}
          />
        </div>
        <div className="codex-dialog__actions">
          <button
            type="button"
            className="arc-btn arc-btn--ghost"
            onClick={() => setDraft(DEFAULT_FILTERS)}
          >
            {t("cards.filter.clear")}
          </button>
          <button type="submit" className="arc-btn arc-btn--primary">
            {t("cards.filter.apply")}
          </button>
        </div>
      </form>
    </FlatDialog>
  )
}

function SkillList({ skills }: { skills: readonly SkillDef[] }) {
  const t = useT()
  return (
    <ul className="codex-skill-list">
      {skills.map((skill) => (
        <li key={skill.id}>
          <b>{skill.name}</b>
          <span>
            {elementName(skill.element, t)} ·{" "}
            {skill.passive ? t("deck.skill.passive") : `${skill.ap} AP`}
          </span>
          <p>{describeSkill(skill)}</p>
        </li>
      ))}
    </ul>
  )
}

function CodexDetail({
  row,
  onClose,
}: {
  row: ApiCardDef
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const sample = row.ownedPreview
  const face = defToFace(row, sample)
  const actual = face.skills.flatMap(({ id }) => skillById(id) ?? [])
  const possible = Object.values(SKILLS).filter(
    (skill) => skill.job === row.job && skillDealtTo(skill, row.rarity)
  )
  return (
    <FlatDialog title={row.name} onClose={onClose}>
      <div className="codex-detail">
        <div className="codex-detail__face">
          <GameCardFace card={face} />
        </div>
        <div className="codex-detail__info">
          <div className="codex-detail__tags">
            <span
              className="arc-rarity-pill"
              data-rarity={row.rarity}
              style={{ "--rarity": RARITY_COLOR[row.rarity] } as CSSProperties}
            >
              <i className="arc-rarity-pill__dot" aria-hidden />
              {rarityName(row.rarity, locale)}
            </span>
            <span className="arc-pill">{jobName(row.job, t)}</span>
            <span
              className={row.owned ? "arc-pill arc-pill--cyan" : "arc-pill"}
            >
              {row.owned ? (
                <LuCircleCheck aria-hidden />
              ) : (
                <LuCircleDashed aria-hidden />
              )}
              {row.owned ? t("codex.owned.owned") : t("codex.owned.unseen")}
            </span>
          </div>
          <dl className="codex-detail__stats">
            <div className="arc-well">
              <dt>{t("codex.detail.baseBP")}</dt>
              <dd className="arc-num">{number.format(battlePower(face))}</dd>
            </div>
            <div className="arc-well">
              <dt>{t("codex.detail.no")}</dt>
              <dd className="arc-num">
                {formatNo(row.no, row.total).replace("/", " / ")}
              </dd>
            </div>
          </dl>
          <p className="codex-note">{t("codex.detail.readonly")}</p>
        </div>
      </div>
      <section className="codex-skills" aria-label={t("deck.skills")}>
        {row.owned && (
          <>
            <h3>
              {t("codex.detail.ownedSkills")}
              {sample?.serial
                ? t("codex.detail.serial", { n: number.format(sample.serial) })
                : ""}
            </h3>
            {actual.length ? (
              <SkillList skills={actual} />
            ) : (
              <p className="codex-note">{t("codex.detail.noSkills")}</p>
            )}
          </>
        )}
        <details open={!row.owned}>
          <summary>
            {t("codex.detail.possible", { n: possible.length })}
          </summary>
          <p className="codex-note">{t("codex.detail.possibleNote")}</p>
          {possible.length ? (
            <SkillList skills={possible} />
          ) : (
            <p className="codex-note">{t("codex.detail.noPossible")}</p>
          )}
        </details>
      </section>
    </FlatDialog>
  )
}

export function CodexPage() {
  const t = useT()
  const locale = useLocale()
  const lowQuality = resolveQuality(useQualityMode()) === "low"
  const {
    user: { id: userId },
  } = useFlat()
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [search, setSearch] = useState("")
  // null = 还没定：等收集统计回来再挑默认档，玩家手动点过之后就不再自动改
  const [owned, setOwned] = useState<Owned | null>(null)
  const [darken, setDarken] = useState(true)
  const [showFilters, setShowFilters] = useState(false)
  const [detail, setDetail] = useState<ApiCardDef | null>(null)
  const [paging, setPaging] = useState({ index: 0, size: 12 })
  const limit = useCardPageSize(12, 6)
  const query = useCardSearch(search)
  const searching = search.trim() !== query
  const pageIndex = paging.size === limit ? paging.index : 0
  const progressRef = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLParagraphElement>(null)
  const resultsId = useId()

  const loadStats = useCallback(
    (signal: AbortSignal) => fetchUserCodexStats(userId, signal),
    [userId]
  )
  const stats = useResource(loadStats)
  // 首屏：收集过卡就先看「已收集」，别让收藏率低的玩家一进来满屏问号；统计取不到就退回「全部」
  if (owned === null && (stats.data || stats.error)) {
    setOwned(stats.data && stats.data.owned > 0 ? "owned" : "all")
  }
  const { country, rarity, sort } = filters
  const loadPage = useCallback(
    (signal: AbortSignal) =>
      fetchCodexPage({
        userId,
        country,
        rarity,
        sort,
        q: query,
        owned: owned ?? "all",
        limit,
        offset: pageIndex * limit,
        signal,
      }),
    [userId, country, rarity, sort, query, owned, limit, pageIndex]
  )
  const waiting = searching || owned === null
  const result = useResource(waiting ? null : loadPage)
  const data = waiting ? null : result.data
  const pageCount = data ? Math.max(1, Math.ceil(data.total / limit)) : 0
  const needsClamp = data !== null && pageIndex >= pageCount
  // A narrower layout starts at page one; a shrinking result set lands on its last page.
  if (paging.size !== limit || needsClamp) {
    setPaging({ index: needsClamp ? pageCount - 1 : 0, size: limit })
  }

  function changeFilters(next: Filters) {
    if (
      next.country === country &&
      next.rarity === rarity &&
      next.sort === sort
    )
      return
    setFilters(next)
    setPaging({ index: 0, size: limit })
  }

  const progress =
    stats.data &&
    (stats.data.total > 0 ? stats.data.owned / stats.data.total : 0)
  const mobileRarity = RARITIES.find((key) => key === rarity)
  const ready = needsClamp ? null : data
  const loading = !ready && (waiting || !result.error)
  const stateLabel = (isOwned: boolean) =>
    t(isOwned ? "codex.owned.owned" : "codex.state.unseen")
  const ownedSeg = (
    <div
      className="arc-seg arc-seg--block codex-owned"
      role="group"
      aria-label={t("codex.owned.aria")}
    >
      {OWNED.map(([key, label]) => (
        <button
          type="button"
          className="arc-seg__item"
          key={key}
          aria-pressed={owned === key}
          onClick={() => {
            if (owned === key) return
            setOwned(key)
            setPaging({ index: 0, size: limit })
          }}
        >
          {t(label)}
        </button>
      ))}
    </div>
  )
  return (
    <section
      className="arc-page arc-page--wide arc-page--fill codex-page"
      aria-label={t("nav.codex")}
    >
      <h1 className="arc-sr-only">{t("nav.codex")}</h1>
      <div className="arc-toolbar">
        <CardPageTabs />
        <span className="arc-toolbar__spacer" />
        <div
          className="codex-progress"
          ref={progressRef}
          tabIndex={-1}
          role="group"
          aria-label={t("codex.progress")}
        >
          <span className="codex-progress__label">
            <LuBookOpen aria-hidden />
            {t("codex.owned.owned")}
          </span>
          <span className="codex-progress__count arc-num">
            <b>{stats.data ? number.format(stats.data.owned) : "—"}</b> /{" "}
            {stats.data ? number.format(stats.data.total) : "—"}
            {t("codex.species")}
          </span>
          {progress !== null ? (
            <div
              className="arc-meter arc-meter--cyan codex-progress__meter"
              role="progressbar"
              aria-label={t("codex.progress")}
              aria-valuemin={0}
              aria-valuemax={stats.data?.total}
              aria-valuenow={stats.data?.owned}
              aria-valuetext={percent.format(progress)}
              style={{ "--meter": `${progress * 100}%` } as CSSProperties}
            >
              <span className="arc-meter__fill" />
            </div>
          ) : (
            <div
              className="arc-meter codex-progress__meter"
              aria-hidden="true"
            />
          )}
          <b className="codex-progress__pct arc-num">
            {progress === null ? "—" : percent.format(progress)}
          </b>
          {stats.error ? (
            <span className="codex-progress__error" role="alert">
              {stats.error}{" "}
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={() => {
                  progressRef.current?.focus({ preventScroll: true })
                  stats.reload()
                }}
              >
                {t("codex.retryStats")}
              </button>
            </span>
          ) : (
            !stats.data && (
              <span className="arc-sr-only" role="status">
                {t("codex.statsLoading")}
              </span>
            )
          )}
        </div>
      </div>

      <div className="codex-body">
        <div className="arc-panel codex-filter">
          <CardSearch
            value={search}
            onChange={(value) => {
              if (value.trim() !== search.trim())
                setPaging({ index: 0, size: limit })
              setSearch(value)
            }}
          />
          {ownedSeg}
          <div className="lib-wide codex-selects">
            <CountrySelect
              value={country}
              onChange={(value) =>
                changeFilters({ ...filters, country: value })
              }
              countries={stats.data?.countries ?? NO_COUNTRIES}
            />
            <CodexSort
              value={sort}
              onChange={(value) => changeFilters({ ...filters, sort: value })}
              t={t}
            />
          </div>
          <div className="codex-filter__row">
            <FlatSwitch
              className="codex-darken"
              label={t("codex.darken")}
              checked={darken}
              onChange={setDarken}
            />
            <button
              type="button"
              className="arc-btn arc-btn--sm codex-open"
              aria-haspopup="dialog"
              onClick={() => setShowFilters(true)}
            >
              <LuSlidersHorizontal aria-hidden />
              {t("cards.filter.open")}
            </button>
          </div>
          <div
            className="lib-wide arc-well codex-rarities"
            role="group"
            aria-label={t("cards.rarity.label")}
          >
            <button
              type="button"
              className="codex-rarity codex-rarity--all"
              aria-pressed={!rarity}
              onClick={() => changeFilters({ ...filters, rarity: "" })}
            >
              <span className="codex-rarity__name">
                {t("cards.rarity.all")}
              </span>
              <span className="codex-rarity__count arc-num">
                {stats.data
                  ? `${number.format(stats.data.owned)} / ${number.format(stats.data.total)}`
                  : "— / —"}
              </span>
            </button>
            {RARITIES.map((key: Rarity) => {
              const entry = stats.data?.byRarity[key]
              const share =
                entry && entry.total > 0 ? entry.owned / entry.total : 0
              return (
                <button
                  type="button"
                  key={key}
                  className="codex-rarity"
                  data-rarity={key}
                  aria-pressed={rarity === key}
                  onClick={() => changeFilters({ ...filters, rarity: key })}
                  style={
                    {
                      "--rarity": RARITY_COLOR[key],
                      "--share": `${share * 100}%`,
                    } as CSSProperties
                  }
                >
                  <i className="codex-rarity__dot" aria-hidden />
                  <span className="codex-rarity__name">
                    {rarityName(key, locale)}
                  </span>
                  <span className="codex-rarity__count arc-num">
                    {stats.data ? rarityCount(stats.data, key) : "— / —"}
                  </span>
                  <span className="codex-rarity__bar" aria-hidden />
                </button>
              )
            })}
          </div>
        </div>

        <div
          className="codex-results"
          aria-labelledby={resultsId}
          role="region"
          aria-busy={loading}
        >
          <div className="codex-results__head">
            <p id={resultsId} tabIndex={-1} ref={resultsRef} role="status">
              {ready
                ? t("codex.total", { n: number.format(ready.total) })
                : loading
                  ? t("codex.loading")
                  : t("codex.results")}
            </p>
            <span className="lib-narrow">
              {mobileRarity && `${rarityName(mobileRarity, locale)} · `}
              {t("codex.sortedBy", { by: t(SORT_BY[sort]) })}
            </span>
          </div>
          {!waiting && result.error ? (
            <div className="arc-empty lib-error" role="alert">
              <span className="arc-empty__icon" aria-hidden>
                <LuTriangleAlert />
              </span>
              <p className="arc-empty__text">{result.error}</p>
              <div className="arc-empty__actions">
                <button
                  type="button"
                  className="arc-btn"
                  onClick={() => {
                    resultsRef.current?.focus({ preventScroll: true })
                    result.reload()
                  }}
                >
                  {t("common.retry")}
                </button>
              </div>
            </div>
          ) : loading ? (
            <div className="lib-grid" aria-hidden="true">
              {Array.from({ length: limit }, (_, index) => (
                <div key={index} className="codex-placeholder" />
              ))}
            </div>
          ) : (
            ready &&
            (ready.rows.length ? (
              <div className="lib-grid arc-stagger">
                {ready.rows.map((row) => {
                  const hidden = darken && !row.owned
                  return (
                    <button
                      type="button"
                      key={row.id}
                      className="fl-library-tile lib-tile codex-tile"
                      data-unseen={hidden || undefined}
                      aria-haspopup="dialog"
                      aria-label={
                        hidden
                          ? t("codex.unseenAria")
                          : t("codex.cardAria", {
                              name: row.name,
                              state: stateLabel(Boolean(row.owned)),
                            })
                      }
                      onClick={() => setDetail(row)}
                    >
                      {hidden ? (
                        <ShadowFace />
                      ) : (
                        <GameCardFace
                          card={defToFace(row, row.ownedPreview)}
                          thumbnail={lowQuality}
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuFilterX />
                </span>
                <p className="arc-empty__title">{t("cards.noMatch")}</p>
              </div>
            ))
          )}
          {ready && ready.total > 0 && (
            <CardPager
              page={pageIndex}
              pageCount={pageCount}
              onChange={(index) => {
                resultsRef.current?.focus()
                setPaging({ index, size: limit })
              }}
            />
          )}
        </div>
      </div>

      {showFilters && (
        <FilterDialog
          filters={filters}
          stats={stats.data}
          onClose={() => setShowFilters(false)}
          onApply={(next) => {
            changeFilters(next)
            setShowFilters(false)
          }}
        />
      )}
      {detail && <CodexDetail row={detail} onClose={() => setDetail(null)} />}
    </section>
  )
}

function ShadowFace() {
  const t = useT()
  return (
    <span className="codex-shadow" aria-hidden="true">
      <svg viewBox="0 0 112 151" preserveAspectRatio="none" fill="none">
        <path d="M11 28 56 7l45 21v94l-45 21-45-21Z M17 33l39-19 39 19v85l-39 18-39-18Z" />
      </svg>
      <b>?</b>
      <small>{t("codex.state.unseen")}</small>
    </span>
  )
}
