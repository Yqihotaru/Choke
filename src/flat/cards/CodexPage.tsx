import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import {
  LuBookOpen,
  LuCircleCheck,
  LuCircleDashed,
  LuFilterX,
  LuSlidersHorizontal,
  LuTriangleAlert,
} from "react-icons/lu"

import { GameCardFace } from "@/card/GameCardFace"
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
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import type { Translate } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { SKILLS, skillDealtTo } from "@choke/shared/skills"

import {
  CardDetailDrawer,
  useNarrowerThan,
  type DrawerSide,
} from "./CardDetailDrawer"
import {
  CardDetailSkillList,
  CardDetailSkills,
  cardArchiveRows,
} from "./CardDetailView"
import {
  CardPageTabs,
  CardPager,
  CardSearch,
  CountrySelect,
  countryName,
  useCardPageSize,
  useCardSearch,
} from "./CardPages"
import { FilterTagRow, type ExtraFilterTag } from "./OwnedCardLibrary"
import "./codex.css"
import { dealStyle, useCardDeal } from "./useCardDeal"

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

/** 「已收 / 总数」：已收的数字写重，总数写淡 */
function CodexCount({ entry }: { entry?: { owned: number; total: number } }) {
  return (
    <span className="codex-rarity__count arc-num">
      <b>{entry ? number.format(entry.owned) : "—"}</b> /{" "}
      {entry ? number.format(entry.total) : "—"}
    </span>
  )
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

/** 手机上的「筛选」弹窗：品质已经摊在页面上，这里只剩地区、排序和显示方式 */
function FilterDialog({
  filters,
  darken,
  countries,
  onApply,
  onClose,
}: {
  filters: Filters
  darken: boolean
  countries: CodexStats["countries"]
  onApply: (filters: Filters, darken: boolean) => void
  onClose: () => void
}) {
  const t = useT()
  const [draft, setDraft] = useState(filters)
  const [dim, setDim] = useState(darken)
  return (
    <FlatDialog title={t("codex.filter.title")} onClose={onClose}>
      <form
        className="codex-dialog"
        onSubmit={(event) => {
          event.preventDefault()
          onApply(draft, dim)
        }}
      >
        <div>
          <span>{t("codex.filter.country")}</span>
          <CountrySelect
            value={draft.country}
            onChange={(country) => setDraft({ ...draft, country })}
            countries={countries}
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
        <FlatSwitch
          className="codex-darken"
          label={t("codex.darken")}
          checked={dim}
          onChange={setDim}
        />
        <div className="codex-dialog__actions">
          <button
            type="button"
            className="arc-btn arc-btn--ghost"
            onClick={() =>
              setDraft({ ...DEFAULT_FILTERS, rarity: draft.rarity })
            }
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

/** 面板至少 480px，再让出被点的那张卡：主区窄于这个视口就放不下，改用弹窗 */
const DIALOG_BELOW = 1120

type DrawerWidths = Record<DrawerSide, string>

/**
 * 从左、从右弹出时各能用多宽：缺省一半，碰到该露出来的那几列卡就收窄。
 * 中线右边的卡从左边弹出，所以左面板最多到右半边第一列；右面板反过来。
 */
function drawerWidths(host: HTMLElement): DrawerWidths {
  const box = host.getBoundingClientRect()
  let left = box.width / 2
  let right = box.width / 2
  for (const tile of host.querySelectorAll<HTMLElement>(".codex-tile")) {
    const rect = tile.getBoundingClientRect()
    if (sideFor(tile, host) === "left")
      left = Math.min(left, rect.left - box.left - 12)
    else right = Math.min(right, box.right - rect.right - 12)
  }
  return { left: `${Math.floor(left)}px`, right: `${Math.floor(right)}px` }
}

/** 选边和卡册一样：点偏右的卡从左边弹出，点偏左的从右边弹出 */
function sideFor(tile: HTMLElement, host: HTMLElement): DrawerSide {
  const box = host.getBoundingClientRect()
  const rect = tile.getBoundingClientRect()
  return rect.left + rect.width / 2 >= box.left + box.width / 2
    ? "left"
    : "right"
}

function CodexDetail({
  row,
  side,
  width,
  onClose,
}: {
  row: ApiCardDef | null
  side: DrawerSide
  width?: string
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const shared = {
    side,
    width,
    onClose,
    dialogBelow: DIALOG_BELOW,
    ariaLabel: t("nav.codex"),
    className: "codex-drawer",
    hideLevel: true,
  }
  // 「可能抽到的技能」只对当时那张卡有效：换一张就回到默认
  const [possibleFor, setPossibleFor] = useState<string | null>(null)
  if (!row) return <CardDetailDrawer {...shared} face={null} />
  const showPossible = possibleFor === row.id
  const face = defToFace(row, row.ownedPreview)
  const possible = Object.values(SKILLS).filter(
    (skill) => skill.job === row.job && skillDealtTo(skill, row.rarity)
  )
  // 没收集过只有「可能抽到的技能」；收集过默认看样本卡的实际技能
  const possibleOnly = !row.owned || showPossible
  return (
    <CardDetailDrawer
      {...shared}
      face={face}
      archive={cardArchiveRows(face, { t, locale, withCodexNo: true })}
      tags={
        <span className={row.owned ? "cdv-tag is-owned" : "cdv-tag"}>
          {row.owned ? (
            <LuCircleCheck aria-hidden />
          ) : (
            <LuCircleDashed aria-hidden />
          )}
          {row.owned ? t("codex.owned.owned") : t("codex.owned.unseen")}
        </span>
      }
      skills={
        <div className="codex-skills" role="group" aria-label={t("deck.skills")}>
          {row.owned && (
            <div className="arc-seg arc-seg--block" role="group">
              {(
                [
                  [false, t("codex.detail.ownedSkills")],
                  [true, t("codex.detail.possible", { n: possible.length })],
                ] as const
              ).map(([flag, label]) => (
                <button
                  key={String(flag)}
                  type="button"
                  className="arc-seg__item"
                  aria-pressed={showPossible === flag}
                  onClick={() => setPossibleFor(flag ? row.id : null)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {possibleOnly ? (
            possible.length ? (
              <CardDetailSkillList key={row.id} defs={possible} />
            ) : (
              <p className="codex-note">{t("codex.detail.noPossible")}</p>
            )
          ) : face.skills.length ? (
            <CardDetailSkills key={row.id} face={face} />
          ) : (
            <p className="codex-note">{t("codex.detail.noSkills")}</p>
          )}
        </div>
      }
    />
  )
}

/** 一格图鉴卡。单独记忆：打字搜索、开详情时整页重渲染，不带着 12 张卡面一起重画 */
const CodexTile = memo(function CodexTile({
  row,
  darken,
  active,
  popup,
  dealIndex,
  onOpen,
}: {
  row: ApiCardDef
  darken: boolean
  /** 详情正开着的就是这一张 */
  active: boolean
  /** 窄屏上点开的是弹窗；宽屏是侧边面板，再点一下收起 */
  popup: boolean
  /** 进页面发牌时的序号 */
  dealIndex: number | undefined
  onOpen: (row: ApiCardDef, tile: HTMLElement) => void
}) {
  const t = useT()
  const locale = useLocale()
  return (
    <button
      type="button"
      className="fl-library-tile lib-tile codex-tile"
      data-unseen={!row.owned || undefined}
      style={dealStyle(dealIndex)}
      aria-haspopup={popup ? "dialog" : undefined}
      aria-expanded={popup ? undefined : active}
      aria-label={
        row.owned
          ? t("codex.cardAria", {
              name: row.name,
              state: t("codex.owned.owned"),
            })
          : t("codex.unseenAria", {
              name: row.name,
              rarity: rarityName(row.rarity, locale),
            })
      }
      onClick={(event) => onOpen(row, event.currentTarget)}
    >
      {row.owned ? (
        <GameCardFace card={defToFace(row, row.ownedPreview)} />
      ) : darken ? (
        <UnseenFace row={row} />
      ) : (
        // 列表里没收集的卡不直连 osu! 拉头像和横幅（Design/备忘录.md 的图鉴带宽约定），点开详情才加载
        <GameCardFace card={defToFace({ ...row, art: null, banner: null })} />
      )}
    </button>
  )
})

/** 没收集的卡：一块平的浅槽，只留稀有度色点、名字和稀有度名 */
function UnseenFace({ row }: { row: ApiCardDef }) {
  const locale = useLocale()
  return (
    <span
      className="codex-unseen"
      data-rarity={row.rarity}
      style={{ "--rarity": RARITY_COLOR[row.rarity] } as CSSProperties}
      aria-hidden="true"
    >
      <i className="codex-unseen__dot" />
      <b>{row.name}</b>
      <small>{rarityName(row.rarity, locale)}</small>
    </span>
  )
}

export function CodexPage() {
  const t = useT()
  const locale = useLocale()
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
  const [side, setSide] = useState<DrawerSide>("right")
  const [widths, setWidths] = useState<DrawerWidths | null>(null)
  const popup = useNarrowerThan(DIALOG_BELOW)
  const bodyRef = useRef<HTMLDivElement>(null)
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
  // 首屏：收集过卡就先看「已收集」，别让收藏率低的玩家一进来满屏都是没收集的；统计取不到就退回「全部」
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

  // 进页面发一次牌。「全部 / 已收集」的默认档是自动挑的，不算换条件，手动切换在 changeOwned 里结束
  const { deal, dealIndexOf, finishDeal } = useCardDeal({
    skip: false,
    rows: data?.rows,
    visible: data?.rows.length ?? 0,
    conditions: [filters, search, pageIndex],
  })

  const openDetail = useCallback((row: ApiCardDef, tile: HTMLElement) => {
    finishDeal()
    const host = bodyRef.current
    if (host) {
      setSide(sideFor(tile, host))
      setWidths(drawerWidths(host))
    }
    setDetail((prev) => (prev?.id === row.id ? null : row))
  }, [finishDeal])
  const closeDetail = useCallback(() => setDetail(null), [])
  const showing = detail !== null
  useEffect(() => {
    if (!showing) return
    const sync = () => {
      if (bodyRef.current) setWidths(drawerWidths(bodyRef.current))
    }
    window.addEventListener("resize", sync)
    return () => window.removeEventListener("resize", sync)
  }, [showing])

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

  function changeOwned(next: Owned) {
    if (owned === next) return
    finishDeal()
    setOwned(next)
    setPaging({ index: 0, size: limit })
  }

  function changeSearch(next: string) {
    if (next.trim() !== search.trim()) setPaging({ index: 0, size: limit })
    setSearch(next)
  }

  /** 清掉搜索、品质和地区；「全部 / 已收集 / 未收集」和排序是看法不是条件，不动 */
  function clearFilters() {
    changeFilters({ ...filters, country: "", rarity: "" })
    changeSearch("")
  }

  const progress =
    stats.data &&
    (stats.data.total > 0 ? stats.data.owned / stats.data.total : 0)
  const ready = needsClamp ? null : data
  const loading = !ready && (waiting || !result.error)
  const pickedRarity = RARITIES.find((key) => key === rarity)
  const tags: ExtraFilterTag[] = []
  if (pickedRarity)
    tags.push({
      key: "rarity",
      label: rarityName(pickedRarity, locale),
      clear: () => changeFilters({ ...filters, rarity: "" }),
    })
  if (country)
    tags.push({
      key: "country",
      label: t("cards.filter.countryTag", {
        name: countryName(country, locale),
      }),
      clear: () => changeFilters({ ...filters, country: "" }),
    })
  if (search.trim())
    tags.push({
      key: "query",
      label: t("cards.filter.queryTag", { q: search.trim() }),
      clear: () => changeSearch(""),
    })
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
          onClick={() => changeOwned(key)}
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
              style={
                {
                  // 收集率常年不到 1%：只要收到过就至少露一小截
                  "--meter":
                    progress > 0 ? `max(6px, ${progress * 100}%)` : "0%",
                } as CSSProperties
              }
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

      <div className="codex-body" ref={bodyRef}>
        <div className="arc-panel codex-filter">
          <div className="codex-find">
            <CardSearch value={search} onChange={changeSearch} />
            <button
              type="button"
              className="arc-btn codex-open"
              aria-haspopup="dialog"
              onClick={() => setShowFilters(true)}
            >
              <LuSlidersHorizontal aria-hidden />
              {t("cards.filter.open")}
            </button>
          </div>
          {ownedSeg}
          <div
            className="arc-well codex-rarities"
            role="group"
            aria-label={t("codex.rarity.aria")}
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
              <CodexCount entry={stats.data ?? undefined} />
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
                  onClick={() =>
                    changeFilters({
                      ...filters,
                      rarity: rarity === key ? "" : key,
                    })
                  }
                  style={
                    {
                      "--rarity": RARITY_COLOR[key],
                      // 收到了就至少露 4px，不到 1% 时也看得出和 0 的区别
                      "--share": share > 0 ? `max(4px, ${share * 100}%)` : "0%",
                    } as CSSProperties
                  }
                >
                  <i className="codex-rarity__dot" aria-hidden />
                  <span className="codex-rarity__name">
                    {rarityName(key, locale)}
                  </span>
                  <CodexCount
                    entry={
                      stats.data ? (entry ?? { owned: 0, total: 0 }) : undefined
                    }
                  />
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
          onWheel={finishDeal}
        >
          <div className="codex-results__head">
            <p id={resultsId} tabIndex={-1} ref={resultsRef} role="status">
              {ready
                ? owned === "all" && ready.ownedTotal !== undefined
                  ? t("codex.totalOwned", {
                      n: number.format(ready.total),
                      m: number.format(ready.ownedTotal),
                    })
                  : t("codex.total", { n: number.format(ready.total) })
                : loading
                  ? t("codex.loading")
                  : t("codex.results")}
            </p>
            {tags.length > 0 && (
              <FilterTagRow tags={tags} onClear={clearFilters} />
            )}
            <span className="lib-narrow codex-sorted">
              {t("codex.sortedBy", { by: t(SORT_BY[sort]) })}
            </span>
            <div className="lib-wide codex-view">
              {owned !== "owned" && (
                <FlatSwitch
                  label={t("codex.darken")}
                  checked={darken}
                  onChange={setDarken}
                />
              )}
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
              <div className="lib-grid codex-grid" data-deal={deal}>
                {ready.rows.map((row, index) => (
                  <CodexTile
                    key={row.id}
                    row={row}
                    darken={darken}
                    active={detail?.id === row.id}
                    popup={popup}
                    dealIndex={dealIndexOf(index)}
                    onOpen={openDetail}
                  />
                ))}
              </div>
            ) : (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuFilterX />
                </span>
                <p className="arc-empty__title">
                  {t(owned === "owned" ? "codex.empty.owned" : "cards.noMatch")}
                </p>
                <div className="arc-empty__actions">
                  {owned === "owned" && (
                    <button
                      type="button"
                      className="arc-btn"
                      onClick={() => changeOwned("all")}
                    >
                      {t("codex.empty.seeAll")}
                    </button>
                  )}
                  {tags.length > 0 && (
                    <button
                      type="button"
                      className="arc-btn"
                      onClick={clearFilters}
                    >
                      {t("cards.filter.clearAll")}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
          {ready && ready.total > 0 && (
            <CardPager
              page={pageIndex}
              pageCount={pageCount}
              edges
              onChange={(index) => {
                resultsRef.current?.focus()
                setPaging({ index, size: limit })
              }}
            />
          )}
        </div>

        <CodexDetail
          row={detail}
          side={side}
          width={widths?.[side]}
          onClose={closeDetail}
        />
      </div>

      {showFilters && (
        <FilterDialog
          filters={filters}
          darken={darken}
          countries={stats.data?.countries ?? NO_COUNTRIES}
          onClose={() => setShowFilters(false)}
          onApply={(next, dim) => {
            changeFilters(next)
            setDarken(dim)
            setShowFilters(false)
          }}
        />
      )}
    </section>
  )
}
