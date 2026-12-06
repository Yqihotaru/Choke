import { useCallback, useId, useRef, useState } from "react"
import { FiFilter } from "react-icons/fi"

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
import { useFlat } from "@/flat/context"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { FlatSelect } from "@/flat/ui/FlatSelect"
import { FlatSwitch } from "@/flat/ui/FlatSwitch"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { elementName, jobName, type Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { describeSkill } from "@choke/shared/skill-check"
import { SKILLS, skillById, skillDealtTo, type SkillDef } from "@choke/shared/skills"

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
const SORT_BY: Record<SortKey, MessageKey> = { rarity: "codex.by.rarity", pp: "codex.by.pp", name: "codex.by.name" }
const SORT_OPTIONS: readonly (readonly [SortKey, MessageKey])[] = [["rarity", "codex.sort.rarity"], ["pp", "cards.sort.pp"], ["name", "codex.sort.name"]]
const OWNED: readonly (readonly [Owned, MessageKey])[] = [["all", "codex.owned.all"], ["owned", "codex.owned.owned"], ["unseen", "codex.owned.unseen"]]

type Filters = { country: string; rarity: string; sort: SortKey }
const DEFAULT_FILTERS: Filters = { country: "", rarity: "", sort: "rarity" }
const NO_COUNTRIES: CodexStats["countries"] = []
const number = new Intl.NumberFormat("en-US")
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 })

function rarityCount(stats: CodexStats, rarity: string) {
  const entry = stats.byRarity[rarity]
  return `${number.format(entry?.owned ?? 0)} / ${number.format(entry?.total ?? 0)}`
}

function CodexSort({ value, onChange, t }: { value: Filters["sort"]; onChange: (value: Filters["sort"]) => void; t: Translate }) {
  return <FlatSelect label={t("cards.sort.label")} value={value} options={SORT_OPTIONS.map(([key, label]) => [key, t(label)] as const)} onChange={onChange} />
}

function FilterDialog({ filters, stats, onApply, onClose }: {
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
      <form className="fl-codex-filter" onSubmit={(event) => { event.preventDefault(); onApply(draft) }}>
        <div>
          <span>{t("codex.filter.country")}</span>
          <CountrySelect value={draft.country} onChange={(country) => setDraft({ ...draft, country })} countries={stats?.countries ?? NO_COUNTRIES} />
        </div>
        <div>
          <span>{t("cards.rarity.label")}</span>
          <FlatSelect label={t("cards.rarity.label")} value={draft.rarity}
            options={[["", t("cards.rarity.allOption")], ...RARITIES.map((key) => [key, stats ? `${rarityName(key, locale)} · ${rarityCount(stats, key)}` : rarityName(key, locale)] as const)]}
            onChange={(rarity) => setDraft({ ...draft, rarity })} />
        </div>
        <div>
          <span>{t("cards.sort.label")}</span>
          <CodexSort value={draft.sort} onChange={(sort) => setDraft({ ...draft, sort })} t={t} />
        </div>
        <div className="fl-codex-filter__actions">
          <button type="button" className="bk-btn bk-btn--ghost" onClick={() => setDraft(DEFAULT_FILTERS)}>{t("cards.filter.clear")}</button>
          <button type="submit" className="bk-btn bk-btn--main">{t("cards.filter.apply")}</button>
        </div>
      </form>
    </FlatDialog>
  )
}

function SkillList({ skills }: { skills: readonly SkillDef[] }) {
  const t = useT()
  return <ul className="fl-codex-skill-list">
    {skills.map((skill) => <li key={skill.id}>
      <b>{skill.name}</b>
      <span>{elementName(skill.element, t)} · {skill.passive ? t("deck.skill.passive") : `${skill.ap} AP`}</span>
      <p>{describeSkill(skill)}</p>
    </li>)}
  </ul>
}

function CodexDetail({ row, onClose }: { row: ApiCardDef; onClose: () => void }) {
  const t = useT()
  const locale = useLocale()
  const sample = row.ownedPreview
  const face = defToFace(row, sample)
  const actual = face.skills.flatMap(({ id }) => skillById(id) ?? [])
  const possible = Object.values(SKILLS).filter((skill) => skill.job === row.job && skillDealtTo(skill, row.rarity))
  return (
    <FlatDialog title={row.name} onClose={onClose}>
      <div className="fl-codex-detail">
        <div className="fl-codex-detail__face"><GameCardFace card={face} /></div>
        <div className="fl-codex-detail__info">
          <p>{rarityName(row.rarity, locale)} · {jobName(row.job, t)} · {row.owned ? t("codex.owned.owned") : t("codex.owned.unseen")}</p>
          <dl>
            <div><dt>{t("codex.detail.baseBP")}</dt><dd>{number.format(battlePower(face))}</dd></div>
            <div><dt>{t("codex.detail.no")}</dt><dd>{formatNo(row.no, row.total).replace("/", " / ")}</dd></div>
          </dl>
          <p>{t("codex.detail.readonly")}</p>
        </div>
      </div>
      <section className="fl-codex-skills" aria-label={t("deck.skills")}>
        {row.owned && <>
          <h3>{t("codex.detail.ownedSkills")}{sample?.serial ? t("codex.detail.serial", { n: number.format(sample.serial) }) : ""}</h3>
          {actual.length ? <SkillList skills={actual} /> : <p className="bk-note">{t("codex.detail.noSkills")}</p>}
        </>}
        <details open={!row.owned}>
          <summary>{t("codex.detail.possible", { n: possible.length })}</summary>
          <p className="bk-note">{t("codex.detail.possibleNote")}</p>
          {possible.length ? <SkillList skills={possible} /> : <p className="bk-note">{t("codex.detail.noPossible")}</p>}
        </details>
      </section>
    </FlatDialog>
  )
}

export function CodexPage() {
  const t = useT()
  const locale = useLocale()
  const { user: { id: userId } } = useFlat()
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [search, setSearch] = useState("")
  const [owned, setOwned] = useState<Owned>("all")
  const [darken, setDarken] = useState(true)
  const [showFilters, setShowFilters] = useState(false)
  const [detail, setDetail] = useState<ApiCardDef | null>(null)
  const [paging, setPaging] = useState({ index: 0, size: 12 })
  const limit = useCardPageSize(12, 6)
  const query = useCardSearch(search)
  const searching = search.trim() !== query
  const pageIndex = paging.size === limit ? paging.index : 0
  const progressRef = useRef<HTMLHeadingElement>(null)
  const resultsRef = useRef<HTMLParagraphElement>(null)
  const resultsId = useId()

  const loadStats = useCallback((signal: AbortSignal) => fetchUserCodexStats(userId, signal), [userId])
  const stats = useResource(loadStats)
  const { country, rarity, sort } = filters
  const loadPage = useCallback((signal: AbortSignal) => fetchCodexPage({
    userId, country, rarity, sort, q: query, owned, limit, offset: pageIndex * limit, signal,
  }), [userId, country, rarity, sort, query, owned, limit, pageIndex])
  const result = useResource(searching ? null : loadPage)
  const data = searching ? null : result.data
  const pageCount = data ? Math.max(1, Math.ceil(data.total / limit)) : 0
  const needsClamp = data !== null && pageIndex >= pageCount
  // A narrower layout starts at page one; a shrinking result set lands on its last page.
  if (paging.size !== limit || needsClamp) {
    setPaging({ index: needsClamp ? pageCount - 1 : 0, size: limit })
  }

  function changeFilters(next: Filters) {
    if (next.country === country && next.rarity === rarity && next.sort === sort) return
    setFilters(next)
    setPaging({ index: 0, size: limit })
  }

  const progress = stats.data && (stats.data.total > 0 ? stats.data.owned / stats.data.total : 0)
  const mobileRarity = RARITIES.find((key) => key === rarity)
  const ready = needsClamp ? null : data
  const loading = !ready && (searching || !result.error)
  const stateLabel = (isOwned: boolean) => t(isOwned ? "codex.owned.owned" : "codex.state.unseen")
  return (
    <section className="fl-page fl-codex" aria-label={t("nav.codex")}>
      <h1 className="fl-page__title">{t("nav.codex")}</h1>
      <CardPageTabs />
      <div className="fl-card fl-codex-progress">
        <div>
          <h2 ref={progressRef} tabIndex={-1}>{t("codex.progress")}</h2>
          <p><strong>{stats.data ? number.format(stats.data.owned) : "—"}</strong> / {stats.data ? number.format(stats.data.total) : "—"}{t("codex.species")}</p>
        </div>
        <div className="fl-codex-progress__meter">
          <strong>{progress === null ? "—" : percent.format(progress)}</strong>
          {progress !== null
            ? <progress aria-label={t("codex.progress")} value={progress} max={1} />
            : <div className="fl-codex-progress__track" aria-hidden="true" />}
        </div>
        {stats.error ? (
          <div className="fl-codex-state" role="alert">
            {stats.error} <button type="button" className="bk-btn bk-btn--ghost" onClick={() => {
              progressRef.current?.focus({ preventScroll: true })
              stats.reload()
            }}>{t("codex.retryStats")}</button>
          </div>
        ) : !stats.data && <span className="sr-only" role="status">{t("codex.statsLoading")}</span>}
      </div>

      <div className="fl-codex-tools">
        <CardSearch value={search} onChange={(value) => {
          if (value.trim() !== search.trim()) setPaging({ index: 0, size: limit })
          setSearch(value)
        }} />
        <div className="fl-library-desktop fl-codex-tools__selects">
          <CountrySelect value={country} onChange={(value) => changeFilters({ ...filters, country: value })} countries={stats.data?.countries ?? NO_COUNTRIES} />
          <CodexSort value={sort} onChange={(value) => changeFilters({ ...filters, sort: value })} t={t} />
        </div>
        <button type="button" className="fl-library-mobile fl-codex-tools__open" aria-haspopup="dialog" onClick={() => setShowFilters(true)}>
          <FiFilter aria-hidden="true" /> {t("cards.filter.open")}
        </button>
        <div className="fl-codex-owned" role="group" aria-label={t("codex.owned.aria")}>
          {OWNED.map(([key, label]) => (
            <button type="button" key={key} aria-pressed={owned === key} onClick={() => {
              if (owned === key) return
              setOwned(key)
              setPaging({ index: 0, size: limit })
            }}>{t(label)}</button>
          ))}
        </div>
        <FlatSwitch className="fl-codex-darken" label={t("codex.darken")} checked={darken} onChange={setDarken} />
      </div>

      <div className="fl-library-desktop fl-codex-rarities" role="group" aria-label={t("cards.rarity.label")}>
        <button type="button" aria-pressed={!rarity} onClick={() => changeFilters({ ...filters, rarity: "" })}>{t("cards.rarity.all")}</button>
        {RARITIES.map((key: Rarity) => (
          <button type="button" key={key} aria-pressed={rarity === key} onClick={() => changeFilters({ ...filters, rarity: key })}>
            <strong>{rarityName(key, locale)}</strong><span>{stats.data ? rarityCount(stats.data, key) : "— / —"}</span>
          </button>
        ))}
      </div>

      <div className="fl-codex-results" aria-labelledby={resultsId} role="region" aria-busy={loading}>
        <div className="fl-codex-results__head">
          <p id={resultsId} tabIndex={-1} ref={resultsRef} role="status">
            {ready ? t("codex.total", { n: number.format(ready.total) }) : loading ? t("codex.loading") : t("codex.results")}
          </p>
          <span className="fl-library-mobile">{mobileRarity && `${rarityName(mobileRarity, locale)} · `}{t("codex.sortedBy", { by: t(SORT_BY[sort]) })}</span>
        </div>
        {!searching && result.error ? (
          <div className="fl-codex-state" role="alert">
            {result.error} <button type="button" className="bk-btn bk-btn--ghost" onClick={() => {
              resultsRef.current?.focus({ preventScroll: true })
              result.reload()
            }}>{t("common.retry")}</button>
          </div>
        ) : loading ? (
          <div className="fl-library-grid" aria-hidden="true">
            {Array.from({ length: limit }, (_, index) => <div key={index} className="fl-codex-placeholder" />)}
          </div>
        ) : ready && (ready.rows.length ? (
          <div className="fl-library-grid">
            {ready.rows.map((row) => {
              const hidden = darken && !row.owned
              return (
                <button type="button" key={row.id} className="fl-library-tile fl-codex-tile" aria-haspopup="dialog"
                  aria-label={hidden ? t("codex.unseenAria") : t("codex.cardAria", { name: row.name, state: stateLabel(Boolean(row.owned)) })}
                  onClick={() => setDetail(row)}>
                  {hidden ? <ShadowFace /> : <GameCardFace card={defToFace(row, row.ownedPreview)} />}
                </button>
              )
            })}
          </div>
        ) : <p className="fl-codex-state">{t("cards.noMatch")}</p>)}
        {ready && ready.total > 0 && (
          <CardPager page={pageIndex} pageCount={pageCount} onChange={(index) => {
            resultsRef.current?.focus()
            setPaging({ index, size: limit })
          }} />
        )}
      </div>

      {showFilters && <FilterDialog filters={filters} stats={stats.data} onClose={() => setShowFilters(false)} onApply={(next) => {
        changeFilters(next)
        setShowFilters(false)
      }} />}
      {detail && <CodexDetail row={detail} onClose={() => setDetail(null)} />}
    </section>
  )
}

function ShadowFace() {
  const t = useT()
  return (
    <span className="fl-codex-shadow" aria-hidden="true">
      <svg viewBox="0 0 112 151" preserveAspectRatio="none" fill="none">
        <path d="M11 28 56 7l45 21v94l-45 21-45-21Z M17 33l39-19 39 19v85l-39 18-39-18Z" />
      </svg>
      <b>?</b>
      <small>{t("codex.state.unseen")}</small>
    </span>
  )
}
