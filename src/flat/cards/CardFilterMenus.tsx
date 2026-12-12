import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  LuCheck,
  LuChevronDown,
  LuLock,
  LuSearch,
  LuSparkles,
  LuSwords,
} from "react-icons/lu"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR, flagUrl } from "@/card/data"
import { ELEMENTS, type Job } from "@/card/types"
import {
  toggle,
  useCardCountries,
  type CardFilter,
  type CardTypeFilter,
} from "@/desk/panels/cards/cardFilter"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { skillName } from "@/i18n/skills"
import { JOB_ORDER, SKILLS } from "@choke/shared/skills"
import { TRAITS } from "@choke/shared/content"
import { isTraitId, TRAIT_IDS } from "@choke/shared/traits"

import { countryName } from "./CardPages"

const TYPE_OPTIONS: readonly (readonly [CardTypeFilter, MessageKey])[] = [
  ["all", "cards.type.all"],
  ["pool", "cards.type.pool"],
  ["hero", "cards.type.hero"],
  ["mirror", "cards.type.mirror"],
]
const SKILL_LIST = Object.values(SKILLS)
const SKILL_KINDS = [
  ["all", "cards.filter.all"],
  ["active", "cards.filter.skillActive"],
  ["passive", "deck.skill.passive"],
] as const
type SkillKind = (typeof SKILL_KINDS)[number][0]

/** 下拉里的职业、主动 / 被动只缩小技能选项，不直接筛卡。 */
function skillGroups(
  { skill: picked, job: jobs, element: elements }: CardFilter,
  query: string,
  locale: Locale,
  pickJob: Job | "",
  kind: SkillKind
) {
  const needle = query.trim().toLowerCase()
  return JOB_ORDER.filter((job) => !pickJob || job === pickJob)
    .map((job) => ({
      job,
      skills: SKILL_LIST.filter(
        (skill) =>
          skill.job === job &&
          (skill.id === picked ||
            ((!jobs.length || jobs.includes(job)) &&
              (!elements.length || elements.includes(skill.element)))) &&
          (kind === "all" || Boolean(skill.passive) === (kind === "passive")) &&
          (!needle ||
            skill.name.toLowerCase().includes(needle) ||
            skillName(skill.name, locale).toLowerCase().includes(needle))
      ).sort(
        (a, b) =>
          ELEMENTS.indexOf(a.element) - ELEMENTS.indexOf(b.element) ||
          skillName(a.name, locale).localeCompare(
            skillName(b.name, locale),
            locale
          )
      ),
    }))
    .filter((group) => group.skills.length > 0)
}

function MenuSearch({
  value,
  label,
  onChange,
}: {
  value: string
  label: string
  onChange: (value: string) => void
}) {
  return (
    <label className="lib-search">
      <LuSearch aria-hidden />
      <input
        className="lib-search__input"
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={32}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

/** 桌面下拉升到顶层以免被滚动容器裁切；手机留在触发按钮下方。 */
function FilterMenu({
  label,
  text,
  count = 0,
  active,
  open,
  inline,
  onToggle,
  onClose,
  content,
}: {
  label: string
  text: string
  count?: number
  active: boolean
  open: boolean
  inline: boolean
  onToggle: () => void
  onClose: () => void
  content:
    | {
        kind: "country"
        value: readonly string[]
        change: (country: string[]) => void
      }
    | { kind: "skill"; filter: CardFilter; change: (skill: string) => void }
    | { kind: "trait"; value: string; change: (trait: string) => void }
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const closeAndFocus = useCallback(() => {
    onClose()
    button.current?.focus({ preventScroll: !inline })
  }, [inline, onClose])

  useEffect(() => {
    if (!open) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        onClose()
    }
    function dismissEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      closeAndFocus()
    }
    document.addEventListener("pointerdown", dismissOutside)
    document.addEventListener("keydown", dismissEscape)
    return () => {
      document.removeEventListener("pointerdown", dismissOutside)
      document.removeEventListener("keydown", dismissEscape)
    }
  }, [open, onClose, closeAndFocus])

  useLayoutEffect(() => {
    const menu = panel.current
    const trigger = button.current
    if (!open || inline || !menu || !trigger) return

    function place(menu: HTMLDivElement, trigger: HTMLButtonElement) {
      const anchor = trigger.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      const edge = 8
      const gap = 6
      const menuWidth = Math.min(280, vw - edge * 2)
      const below = vh - anchor.bottom - gap - edge
      const above = anchor.top - gap - edge
      const up = below < 410 && above > below
      Object.assign(menu.style, {
        width: `${menuWidth}px`,
        left: `${Math.max(edge, Math.min(anchor.left, vw - menuWidth - edge))}px`,
        top: up ? "auto" : `${Math.max(edge, anchor.bottom + gap)}px`,
        bottom: up ? `${Math.max(edge, vh - anchor.top + gap)}px` : "auto",
        maxHeight: `${Math.min(410, Math.max(0, up ? above : below), vh - edge * 2)}px`,
      })
    }

    const update = (event?: Event) => {
      if (event?.target instanceof Node && menu.contains(event.target)) return
      place(menu, trigger)
    }
    update()
    menu.showPopover()
    menu.querySelector("input")?.focus({ preventScroll: true })
    window.addEventListener("resize", update)
    window.addEventListener("scroll", update, true)
    return () => {
      window.removeEventListener("resize", update)
      window.removeEventListener("scroll", update, true)
      if (menu.matches(":popover-open")) menu.hidePopover()
      menu.removeAttribute("style")
    }
  }, [inline, open])

  return (
    <div className="lib-menu-wrap" ref={root}>
      <button
        ref={button}
        type="button"
        className="lib-chip lib-menu-trigger"
        data-on={active || open || undefined}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        aria-describedby={active ? `${id}-value` : undefined}
        onClick={onToggle}
      >
        <span id={`${id}-value`} className="lib-menu-value">
          <span>{text}</span>
          {count > 1 && <small>{count}</small>}
        </span>
        <LuChevronDown aria-hidden />
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          popover={inline ? undefined : "manual"}
          className="lib-menu"
          role="group"
          aria-label={label}
        >
          {content.kind === "country" ? (
            <CountryList value={content.value} onChange={content.change} />
          ) : content.kind === "skill" ? (
            <SkillList
              filter={content.filter}
              onChange={(skill) => {
                content.change(skill)
                closeAndFocus()
              }}
            />
          ) : (
            <TraitList
              value={content.value}
              onChange={(trait) => {
                content.change(trait)
                closeAndFocus()
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}

function FilterOption({
  label,
  selected,
  icon,
  hint,
  onClick,
}: {
  label: string
  selected: boolean
  icon?: ReactNode
  hint?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="lib-option"
      aria-pressed={selected}
      onClick={onClick}
    >
      {icon}
      <span className="lib-option__label">{label}</span>
      {hint && <small className="lib-option__hint">{hint}</small>}
      <span className="lib-option__check" aria-hidden>
        {selected && <LuCheck />}
      </span>
    </button>
  )
}

function SkillList({
  filter,
  onChange,
}: {
  filter: CardFilter
  onChange: (skill: string) => void
}) {
  const t = useT()
  const locale = useLocale()
  const [query, setQuery] = useState("")
  const [job, setJob] = useState<Job | "">("")
  const [kind, setKind] = useState<SkillKind>("all")
  const groups = useMemo(
    () => skillGroups(filter, query, locale, job, kind),
    [filter, query, locale, job, kind]
  )
  return (
    <>
      <MenuSearch
        value={query}
        label={t("cards.filter.skillSearch")}
        onChange={setQuery}
      />
      <div className="lib-skill-tools">
        <div
          className="lib-chips"
          role="group"
          aria-label={t("cards.filter.skillJob")}
        >
          <button
            type="button"
            className="lib-chip lib-chip--all"
            aria-pressed={!job}
            onClick={() => setJob("")}
          >
            {t("cards.filter.all")}
          </button>
          {JOB_ORDER.map((item) => (
            <button
              type="button"
              className="lib-chip"
              key={item}
              aria-pressed={job === item}
              onClick={() => setJob(item)}
            >
              {jobName(item, t)}
            </button>
          ))}
        </div>
        <div
          className="lib-chips"
          role="group"
          aria-label={t("cards.filter.skillKind")}
        >
          {SKILL_KINDS.map(([value, key]) => (
            <button
              type="button"
              className={
                value === "all" ? "lib-chip lib-chip--all" : "lib-chip"
              }
              key={value}
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      <div className="lib-pick">
        <FilterOption
          label={t("cards.filter.skillAny")}
          selected={!filter.skill}
          onClick={() => onChange("")}
        />
        {groups.map(({ job, skills }) => (
          <div key={job} role="group" aria-label={jobName(job, t)}>
            <div className="lib-pick__head" aria-hidden>
              <JobGlyph job={job} />
              {jobName(job, t)}
            </div>
            {skills.map((skill) => (
              <FilterOption
                key={skill.id}
                label={skillName(skill.name, locale)}
                selected={filter.skill === skill.id}
                onClick={() => onChange(skill.id)}
                icon={
                  <span
                    className="lib-glyph"
                    style={{ color: ELEMENT_COLOR[skill.element] }}
                    aria-hidden
                  >
                    <ElementGlyph element={skill.element} />
                  </span>
                }
                hint={`${elementName(skill.element, t)} · ${t(skill.passive ? "deck.skill.passive" : "cards.filter.skillActive")}`}
              />
            ))}
          </div>
        ))}
        {groups.length === 0 && (
          <p className="lib-pick__note" role="status">
            {t("cards.filter.skillNone")}
          </p>
        )}
      </div>
    </>
  )
}

function CountryList({
  value,
  onChange,
}: {
  value: readonly string[]
  onChange: (country: string[]) => void
}) {
  const t = useT()
  const locale = useLocale()
  const [query, setQuery] = useState("")
  const countries = useCardCountries()
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (countries.data ?? []).filter(
      ({ code }) =>
        !needle ||
        code.toLowerCase().includes(needle) ||
        countryName(code, "zh").toLowerCase().includes(needle) ||
        countryName(code, "en").toLowerCase().includes(needle)
    )
  }, [countries.data, query])
  return (
    <>
      <MenuSearch
        value={query}
        label={t("cards.filter.countrySearch")}
        onChange={setQuery}
      />
      <div className="lib-pick">
        <FilterOption
          label={t("cards.country.all")}
          selected={!value.length}
          onClick={() => onChange([])}
        />
        {shown.map(({ code, total }) => {
          const flag = flagUrl(code)
          return (
            <FilterOption
              key={code}
              label={countryName(code, locale)}
              selected={value.includes(code)}
              onClick={() => onChange(toggle(value, code))}
              icon={
                flag && (
                  <img
                    className="lib-flag"
                    src={flag}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                )
              }
              hint={total.toLocaleString(locale)}
            />
          )
        })}
        {countries.error ? (
          <p className="lib-pick__note lib-pick__note--error" role="alert">
            {countries.error}{" "}
            <button
              type="button"
              className="arc-btn arc-btn--ghost arc-btn--sm"
              onClick={countries.reload}
            >
              {t("cards.filter.retryCountries")}
            </button>
          </p>
        ) : !countries.data ? (
          <p className="lib-pick__note" role="status">
            {t("cards.filter.countryLoading")}
          </p>
        ) : (
          shown.length === 0 && (
            <p className="lib-pick__note" role="status">
              {t("cards.filter.countryNone")}
            </p>
          )
        )}
      </div>
    </>
  )
}

/** 特质词条下拉列表 */
function TraitList({
  value,
  onChange,
}: {
  value: string
  onChange: (trait: string) => void
}) {
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const shown = TRAIT_IDS.filter((id) => {
    if (!needle) return true
    const def = TRAITS[id]
    return (
      id.toLowerCase().includes(needle) ||
      def.name.toLowerCase().includes(needle) ||
      def.effect.toLowerCase().includes(needle)
    )
  })
  return (
    <>
      <div className="lib-menu__head">
        <MenuSearch
          value={query}
          label="搜索特质词条"
          onChange={setQuery}
        />
      </div>
      <div className="lib-menu__list">
        <FilterOption
          label="全部特质"
          selected={value === ""}
          onClick={() => onChange("")}
        />
        {shown.map((id) => (
          <FilterOption
            key={id}
            label={TRAITS[id].name}
            selected={value === id}
            onClick={() => onChange(id === value ? "" : id)}
          />
        ))}
        {shown.length === 0 && (
          <p className="lib-pick__note" role="status">
            没有符合的特质词条
          </p>
        )}
      </div>
    </>
  )
}

/**
 * 行内的「更多」条件：卡牌类型胶囊、状态开关、国家 / 技能 / 特质下拉与等级 / 战力下限。
 * grouped 时按「类型 / 状态 / 国家与技能 / 数值下限」分四组并带小标题（卡册的下拉面板用），默认是一整排
 */
export function CardFilterMore({
  filter,
  change,
  id,
  inline,
  grouped = false,
}: {
  filter: CardFilter
  change: (patch: Partial<CardFilter>) => void
  id: string
  inline: boolean
  grouped?: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const [menu, setMenu] = useState<"country" | "skill" | "trait" | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const skill = SKILLS[filter.skill]
  const traitDef = isTraitId(filter.trait) ? TRAITS[filter.trait] : null
  const typeChips = (
    <div className="lib-chips" role="group" aria-label={t("cards.type.label")}>
      {TYPE_OPTIONS.map(([value, key]) => (
        <button
          type="button"
          className={value === "all" ? "lib-chip lib-chip--all" : "lib-chip"}
          key={value}
          aria-pressed={filter.cardType === value}
          onClick={() => change({ cardType: value })}
        >
          {t(key)}
        </button>
      ))}
    </div>
  )
  const statusChips = (
    <>
      <button
        type="button"
        className="lib-chip"
        aria-pressed={filter.foil}
        onClick={() => change({ foil: !filter.foil })}
      >
        <LuSparkles aria-hidden />
        {t("cards.foilTag")}
      </button>
      <button
        type="button"
        className="lib-chip"
        aria-pressed={filter.isProtected}
        onClick={() => change({ isProtected: !filter.isProtected })}
      >
        <LuLock aria-hidden />
        已锁定
      </button>
      <button
        type="button"
        className="lib-chip"
        aria-pressed={filter.inExpedition}
        onClick={() => change({ inExpedition: !filter.inExpedition })}
      >
        <LuSwords aria-hidden />
        出战中
      </button>
    </>
  )
  const sourceMenus = (
    <>
      <FilterMenu
        label={t("cards.country.label")}
        active={filter.country.length > 0}
        count={filter.country.length}
        open={menu === "country"}
        inline={inline}
        onToggle={() =>
          setMenu((current) => (current === "country" ? null : "country"))
        }
        onClose={closeMenu}
        text={
          filter.country.length === 1
            ? countryName(filter.country[0], locale)
            : t("cards.country.label")
        }
        content={{
          kind: "country",
          value: filter.country,
          change: (country) => change({ country }),
        }}
      />
      <FilterMenu
        label={t("cards.filter.skill")}
        active={!!filter.skill}
        open={menu === "skill"}
        inline={inline}
        onToggle={() =>
          setMenu((current) => (current === "skill" ? null : "skill"))
        }
        onClose={closeMenu}
        text={skill ? skillName(skill.name, locale) : t("cards.filter.skill")}
        content={{
          kind: "skill",
          filter,
          change: (skill) => change({ skill }),
        }}
      />
      <FilterMenu
        label="特质词条"
        active={!!filter.trait}
        open={menu === "trait"}
        inline={inline}
        onToggle={() =>
          setMenu((current) => (current === "trait" ? null : "trait"))
        }
        onClose={closeMenu}
        text={traitDef ? traitDef.name : "特质词条"}
        content={{
          kind: "trait",
          value: filter.trait,
          change: (trait) => change({ trait }),
        }}
      />
    </>
  )
  const floorInputs = (
    <>
      <label className="lib-num-filter">
        <span>等级 ≥</span>
        <input
          type="text"
          inputMode="numeric"
          className="lib-num-filter__input bk-num"
          placeholder="1"
          maxLength={3}
          value={filter.minLevel ?? ""}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "")
            const val = digits ? Math.min(200, Number.parseInt(digits, 10)) : null
            change({ minLevel: val && val > 1 ? val : null })
          }}
        />
      </label>
      <label className="lib-num-filter">
        <span>战力 ≥</span>
        <input
          type="text"
          inputMode="numeric"
          className="lib-num-filter__input lib-num-filter__input--wide bk-num"
          placeholder="0"
          maxLength={6}
          value={filter.minPower ?? ""}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "")
            const val = digits ? Math.min(1_000_000, Number.parseInt(digits, 10)) : null
            change({ minPower: val && val > 0 ? val : null })
          }}
        />
      </label>
    </>
  )
  if (grouped)
    return (
      <div className="lib-more lib-more--grouped" id={id}>
        <section className="lib-more__sec">
          <h3 className="lib-more__title">{t("cards.type.label")}</h3>
          {typeChips}
        </section>
        <section className="lib-more__sec">
          <h3 className="lib-more__title">{t("album.more.status")}</h3>
          <div className="lib-chips">{statusChips}</div>
        </section>
        <section className="lib-more__sec">
          <h3 className="lib-more__title">{t("album.more.source")}</h3>
          <div className="lib-chips">{sourceMenus}</div>
        </section>
        <section className="lib-more__sec">
          <h3 className="lib-more__title">{t("album.more.floor")}</h3>
          <div className="lib-chips">{floorInputs}</div>
        </section>
      </div>
    )
  return (
    <div className="lib-more" id={id}>
      {typeChips}
      {statusChips}
      {sourceMenus}
      {floorInputs}
    </div>
  )
}
