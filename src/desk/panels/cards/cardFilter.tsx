import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { useCallback, useEffect, useMemo, useState } from "react"

import {
  ELEMENT_LABEL,
  JOB_LABEL,
  JOB_ORDER,
  flagUrl,
} from "@/card/data"
import { SKILLS } from "@/card/jobs"
import { ELEMENTS } from "@/card/types"
import type { Element, Job, Rarity } from "@/card/types"
import { HudFlag, HudSelect, type HudOption } from "@/desk/hud/HudSelect"
import {
  fetchCardCountries,
  type CardSort,
  type SortOrder,
} from "@/desk/session/api"
import { useT, translate } from "@/i18n/messages"

/**
 * 卡册筛选：桌面卡册和扁平卡册 / 卡组共用的一套条件。
 * 条件、转成接口参数、技能和国家下拉都在这里，两边长相各自摆，条件不会再一边有一边没有。
 */

export type CardTypeFilter = "all" | "pool" | "mirror" | "hero"

/**
 * 全部筛选条件；空数组 / 空串 / "all" / false 表示不筛。
 * 稀有度、职业、属性、国家可多选：同一条件里选的几个是「或」，不同条件之间是「且」。
 */
export interface CardFilter {
  rarity: readonly Rarity[]
  job: readonly Job[]
  element: readonly Element[]
  skill: string
  trait: string
  cardType: CardTypeFilter
  foil: boolean
  isProtected: boolean
  inExpedition: boolean
  minLevel: number | null
  minPower: number | null
  /** osu! 国家 / 地区代码 */
  country: readonly string[]
}

export const NO_FILTER: CardFilter = {
  rarity: [],
  job: [],
  element: [],
  skill: "",
  trait: "",
  cardType: "all",
  foil: false,
  isProtected: false,
  inExpedition: false,
  minLevel: null,
  minPower: null,
  country: [],
}

/** 多选里点一下：没有就加上，有就去掉 */
export function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item)
    ? list.filter((value) => value !== item)
    : [...list, item]
}

export const CARD_TYPE_LABEL: Record<CardTypeFilter, string> = {
  get all() {
    return translate(getLocale(), "desk.cards.filterAll")
  },
  get pool() {
    return translate(getLocale(), "desk.cards.typePool")
  },
  get mirror() {
    return translate(getLocale(), "desk.cards.typeMirror")
  },
  get hero() {
    return translate(getLocale(), "desk.cards.typeHero")
  },
}

/** 收在"更多筛选"里的条件开了几个（桌面卡册的按钮角标） */
export function moreCount(filter: CardFilter) {
  return (
    (filter.cardType !== "all" ? 1 : 0) +
    (filter.foil ? 1 : 0) +
    (filter.isProtected ? 1 : 0) +
    (filter.inExpedition ? 1 : 0) +
    (filter.skill ? 1 : 0) +
    (filter.trait ? 1 : 0) +
    (filter.minLevel != null && filter.minLevel > 1 ? 1 : 0) +
    (filter.minPower != null && filter.minPower > 0 ? 1 : 0) +
    (filter.country.length > 0 ? 1 : 0)
  )
}

export function isFiltered(filter: CardFilter, query: string) {
  return (
    !!query ||
    filter.rarity.length > 0 ||
    filter.job.length > 0 ||
    filter.element.length > 0 ||
    moreCount(filter) > 0
  )
}

export function sameFilter(a: CardFilter, b: CardFilter) {
  return (Object.keys(NO_FILTER) as (keyof CardFilter)[]).every((key) => {
    const x = a[key]
    const y = b[key]
    return Array.isArray(x) && Array.isArray(y)
      ? x.length === y.length && x.every((item, i) => item === y[i])
      : x === y
  })
}

/**
 * 在前端用同一套条件过滤一张卡（远征准备页已经把全部卡拉到本地，不再走接口）。
 * 语义对齐服务端：同条件多选是「或」，不同条件是「且」；属性看卡上任一技能的属性。
 */
export function matchCardFilter(
  filter: CardFilter,
  card: {
    rarity: Rarity
    job: Job
    country: string | null
    foil?: boolean
    cardType?: "pool" | "hero" | "mirror"
    trait?: string | null
    level?: number
    isProtected?: boolean
    locked?: boolean
    power?: number
  },
  skillIds: readonly string[]
): boolean {
  if (filter.rarity.length && !filter.rarity.includes(card.rarity)) return false
  if (filter.job.length && !filter.job.includes(card.job)) return false
  if (
    filter.cardType !== "all" &&
    (card.cardType ?? "pool") !== filter.cardType
  )
    return false
  if (filter.foil && !card.foil) return false
  if (filter.isProtected && !card.isProtected) return false
  if (filter.inExpedition && !card.locked) return false
  if (filter.trait && card.trait !== filter.trait) return false
  if (
    filter.minLevel != null &&
    filter.minLevel > 1 &&
    (card.level ?? 1) < filter.minLevel
  )
    return false
  if (
    filter.minPower != null &&
    filter.minPower > 0 &&
    (card.power ?? 0) < filter.minPower
  )
    return false
  if (
    filter.country.length &&
    !(card.country && filter.country.includes(card.country))
  )
    return false
  if (filter.skill && !skillIds.includes(filter.skill)) return false
  if (
    filter.element.length &&
    !skillIds.some((id) => {
      const element = SKILLS[id]?.element
      return element !== undefined && filter.element.includes(element)
    })
  )
    return false
  return true
}

/** 各排序键的默认方向，与服务端 `GET /users/:id/cards` 一致：名字升序，其余降序 */
export function defaultSortOrder(sort: CardSort | "bp"): SortOrder {
  return sort === "name" ? "asc" : "desc"
}

/** 转成 fetchUserCards 的参数 */
export function cardFilterParams(filter: CardFilter) {
  return {
    rarity: filter.rarity.join(",") || undefined,
    job: filter.job.join(",") || undefined,
    element: filter.element.join(",") || undefined,
    skill: filter.skill || undefined,
    trait: filter.trait || undefined,
    isProtected: filter.isProtected || undefined,
    inExpedition: filter.inExpedition || undefined,
    minLevel:
      filter.minLevel != null && filter.minLevel > 1
        ? filter.minLevel
        : undefined,
    minPower:
      filter.minPower != null && filter.minPower > 0
        ? filter.minPower
        : undefined,
    cardType: filter.cardType !== "all" ? filter.cardType : undefined,
    foil: filter.foil || undefined,
    country: filter.country.join(",") || undefined,
  }
}

/** 正在生效的条件：每个值一个标签，点一下去掉（卡册、远征卡池共用） */
export function filterTags(
  filter: CardFilter,
  onChange: (patch: Partial<CardFilter>) => void
): { key: string; label: string; clear: () => void }[] {
  const tags: { key: string; label: string; clear: () => void }[] = []
  for (const item of filter.rarity)
    tags.push({
      key: `rarity-${item}`,
      label: rarityName(item, getLocale()),
      clear: () => onChange({ rarity: toggle(filter.rarity, item) }),
    })
  for (const item of filter.job)
    tags.push({
      key: `job-${item}`,
      label: JOB_LABEL[item],
      clear: () => onChange({ job: toggle(filter.job, item) }),
    })
  for (const item of filter.element)
    tags.push({
      key: `element-${item}`,
      label: translate(getLocale(), "desk.cards.elementSkills", { v: ELEMENT_LABEL[item] }),
      clear: () => onChange({ element: toggle(filter.element, item) }),
    })
  if (filter.skill)
    tags.push({
      key: "skill",
      label: translate(getLocale(), "desk.cards.skillTag", { name: SKILLS[filter.skill]?.name ?? filter.skill }),
      clear: () => onChange({ skill: "" }),
    })
  if (filter.cardType !== "all")
    tags.push({
      key: "type",
      label: CARD_TYPE_LABEL[filter.cardType],
      clear: () => onChange({ cardType: "all" }),
    })
  if (filter.foil)
    tags.push({
      key: "foil",
      label: translate(getLocale(), "desk.cards.foilLabel"),
      clear: () => onChange({ foil: false }),
    })
  for (const item of filter.country)
    tags.push({
      key: `country-${item}`,
      label: translate(getLocale(), "desk.cards.regionTag", { item: countryLabel(item) }),
      clear: () => onChange({ country: toggle(filter.country, item) }),
    })
  return tags
}

/* ---------- 国家 / 地区 ---------- */

/**
 * 手上这批卡里出现过的国家 / 地区和张数（远征卡池的地区下拉只列这些）。
 * 排序与服务端 `/cards/countries` 一致：张数降序，同数按代码升序。
 */
export function countryCounts(
  cards: Iterable<{ country: string | null }>
): { code: string; total: number }[] {
  const counts = new Map<string, number>()
  for (const card of cards)
    if (card.country)
      counts.set(card.country, (counts.get(card.country) ?? 0) + 1)
  return [...counts]
    .map(([code, total]) => ({ code, total }))
    .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code))
}

const regionNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["zh-CN"], { type: "region" })
    : null
const englishNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null

export function countryLabel(code: string): string {
  try {
    return regionNames?.of(code) ?? code
  } catch {
    return code
  }
}

/** 国家下拉的选项：国旗 + 中文名，右边是卡数；查找时中文名、英文名、代码都认 */
export function toCountryOptions(
  countries: readonly { code: string; total?: number }[] | undefined
): HudOption<string>[] {
  return [
    { value: "", label: translate(getLocale(), "desk.cards.allCountries") },
    ...(countries ?? []).map((item) => {
      const flag = flagUrl(item.code)
      let english = ""
      try {
        english = englishNames?.of(item.code) ?? ""
      } catch {
        // 不认识的代码就只按中文名和代码查
      }
      return {
        value: item.code,
        label: countryLabel(item.code),
        icon: flag ? <HudFlag src={flag} /> : undefined,
        hint: item.total?.toLocaleString("en-US"),
        keywords: english,
      }
    }),
  ]
}

/** 国家下拉：单选（图鉴）或多选（卡册，multiple） */
export function CountrySelect(
  props: {
    countries: readonly { code: string; total?: number }[] | undefined
    className?: string
    look?: "hud" | "book"
  } & (
    | { multiple?: false; value: string; onChange: (code: string) => void }
    | {
        multiple: true
        value: readonly string[]
        onChange: (codes: string[]) => void
      }
  )
) {
  const t = useT()
  const { countries, className, look = "book" } = props
  const options = useMemo(() => toCountryOptions(countries), [countries])
  const common = {
    className,
    look,
    label: t("desk.cards.countryRegion"),
    searchable: true,
    searchPlaceholder: t("desk.cards.countrySearch"),
    minWidth: 260,
    options,
  } as const
  return props.multiple ? (
    <HudSelect
      {...common}
      multiple
      value={props.value}
      onChange={props.onChange}
    />
  ) : (
    <HudSelect {...common} value={props.value} onChange={props.onChange} />
  )
}

/** 有卡的国家列表：整个会话只拉一次，卡册每一页、两套界面共用 */
let countriesPromise: Promise<{ code: string; total: number }[]> | null = null

export function useCardCountries() {
  const [state, setState] = useState<{
    data: { code: string; total: number }[] | null
    error: string | null
  }>({ data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    countriesPromise ??= fetchCardCountries()
    countriesPromise.then(
      (data) => {
        if (alive) setState({ data, error: null })
      },
      (error: unknown) => {
        countriesPromise = null
        if (alive)
          setState({
            data: null,
            error: error instanceof Error ? error.message : translate(getLocale(), "desk.cards.countriesFail"),
          })
      }
    )
    return () => {
      alive = false
    }
  }, [attempt])
  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  return { ...state, reload }
}

/* ---------- 技能 ---------- */

type SkillKindFilter = "" | "active" | "passive"
const SKILL_KINDS: { id: SkillKindFilter; label: string }[] = [
  { id: "", get label() {
    return translate(getLocale(), "desk.cards.filterAll")
  } },
  { id: "active", get label() {
    return translate(getLocale(), "desk.cards.active2")
  } },
  { id: "passive", get label() {
    return translate(getLocale(), "desk.cards.passive")
  } },
]

/** 技能下拉：按职业分组；选了职业 / 属性就只列对得上的，已选的那个始终留着 */
function skillGroups(filter: CardFilter) {
  const all = Object.values(SKILLS)
  const picked = SKILLS[filter.skill]
  const jobs = filter.job
  const elements = filter.element
  return JOB_ORDER.filter(
    (job) => !jobs.length || jobs.includes(job) || picked?.job === job
  ).map((job) => ({
    job,
    skills: all
      .filter(
        (skill) =>
          skill.job === job &&
          (skill === picked ||
            ((!jobs.length || jobs.includes(skill.job)) &&
              (!elements.length || elements.includes(skill.element))))
      )
      .sort(
        (a, b) =>
          ELEMENTS.indexOf(a.element) - ELEMENTS.indexOf(b.element) ||
          a.name.localeCompare(b.name, "zh")
      ),
  }))
}

/** 技能下拉：可打字查找，查找框下面两排键帮着按职业、主动 / 被动缩小范围（只帮找技能，不直接筛卡） */
export function SkillSelect({
  filter,
  onChange,
  className,
  look = "book",
}: {
  filter: CardFilter
  onChange: (skill: string) => void
  className?: string
  look?: "hud" | "book"
}) {
  const t = useT()
  const options = useMemo<HudOption<string>[]>(
    () => [
      { value: "", label: t("desk.cards.anySkill") },
      ...skillGroups(filter).flatMap((group) =>
        group.skills.map((skill) => ({
          value: skill.id,
          label: skill.name,
          hint: `${ELEMENT_LABEL[skill.element]}${skill.passive ? t("desk.cards.passiveHint") : ""}`,
          group: JOB_LABEL[group.job],
          // 中文名、英文名、技能 id、职业 / 属性（中英文）都能搜到，和扁平端一致
          keywords: `${skillName(skill.name, "en")} ${ELEMENT_LABEL[skill.element]} ${skill.element} ${JOB_LABEL[group.job]} ${group.job}`,
        }))
      ),
    ],
    [filter, t]
  )
  const [pickJob, setPickJob] = useState<Job | "">("")
  const [pickKind, setPickKind] = useState<SkillKindFilter>("")
  /** 卡册正在只看这几个职业：技能列表也只列它们的 */
  const allowed = filter.job
  const visible = useCallback(
    (option: HudOption<string>) => {
      const skill = SKILLS[option.value]
      if (!skill) return true
      if (pickJob && skill.job !== pickJob) return false
      if (allowed.length && !allowed.includes(skill.job)) return false
      if (pickKind === "active" && skill.passive) return false
      if (pickKind === "passive" && !skill.passive) return false
      return true
    },
    [pickJob, allowed, pickKind]
  )
  const toolbar = (
    <>
      <div
        className="bk-chips album-skill-chips"
        role="group"
        aria-label={t("desk.cards.skillJob")}
      >
        <button
          type="button"
          className="bk-chip"
          aria-pressed={!pickJob}
          onClick={() => setPickJob("")}
        >
          {t("desk.cards.filterAll")}
        </button>
        {JOB_ORDER.map((job) => (
          <button
            key={job}
            type="button"
            className="bk-chip"
            aria-pressed={pickJob === job}
            disabled={allowed.length > 0 && !allowed.includes(job)}
            title={
              allowed.length > 0 && !allowed.includes(job)
                ? t("desk.cards.albumOnlyShowing", { join: allowed.map((item) => JOB_LABEL[item]).join("、") })
                : undefined
            }
            onClick={() => setPickJob(job)}
          >
            {JOB_LABEL[job]}
          </button>
        ))}
      </div>
      <div
        className="bk-chips album-skill-chips"
        role="group"
        aria-label={t("desk.cards.activeOrPassive")}
      >
        {SKILL_KINDS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="bk-chip"
            aria-pressed={pickKind === item.id}
            onClick={() => setPickKind(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>
  )
  return (
    <HudSelect
      className={className}
      look={look}
      label={t("desk.cards.skillLabel")}
      searchable
      minWidth={320}
      value={filter.skill}
      options={options}
      toolbar={toolbar}
      visible={visible}
      onChange={onChange}
    />
  )
}
