import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  ELEMENT_LABEL,
  JOB_LABEL,
  JOB_ORDER,
} from "@/card/data"
import { ELEMENTS, RARITIES } from "@/card/types"
import { RARITY_COLOR, RARITY_SHORT } from "@/desk/lib/rarity"
import { isInHudSelectList } from "@/desk/hud/HudSelect"
import {
  CARD_TYPE_LABEL,
  CountrySelect,
  SkillSelect,
  filterTags,
  moreCount,
  toggle,
  useCardCountries,
  type CardFilter,
  type CardTypeFilter,
} from "@/desk/panels/cards/cardFilter"

// 条件本身在 cardFilter.tsx（扁平卡册也用）；这里沿用旧名字
export type AlbumFilter = CardFilter
export { NO_FILTER, isFiltered } from "@/desk/panels/cards/cardFilter"

/**
 * 卡册左页的筛选：稀有度 / 职业 / 属性三排一眼能点的图标，可以点亮好几个（同一排里是「或」），再点一次就取消。
 * 最后一排是"更多筛选"（卡牌类型、闪卡、技能、国家 / 地区，点开浮在卡上，不把卡往下推）
 * 和正在生效的条件：每个都是标签，单独点掉或一次清空，一眼看出卡为什么变少了。
 */
export function AlbumFilters({
  filter,
  query,
  more,
  onChange,
  onClearQuery,
  onClearAll,
  onMore,
}: {
  filter: AlbumFilter
  /** 已生效的搜索词：也显示成一个可去掉的标签 */
  query: string
  /** "更多筛选"浮层开着；只给当前页传 true（预加载的邻页不挂浮层和监听） */
  more: boolean
  onChange: (patch: Partial<AlbumFilter>) => void
  onClearQuery: () => void
  /** 清空全部筛选和搜索词（并回到第 1 页） */
  onClearAll: () => void
  onMore: (open: boolean) => void
}) {
  const hidden = moreCount(filter)
  const countries = useCardCountries()
  const moreRef = useRef<HTMLDivElement>(null)
  const [popMax, setPopMax] = useState<number | null>(null)

  // 浮层向下展开，最多用到书页底边：书页 overflow 会裁掉超出的部分，放不下就在浮层内滚动
  useLayoutEffect(() => {
    if (!more) return
    const measure = () => {
      const anchor = moreRef.current
      const page = anchor?.closest(".card-book__page")
      if (!anchor || !page) return
      const room =
        page.getBoundingClientRect().bottom -
        anchor.getBoundingClientRect().bottom -
        18
      setPopMax(Math.max(160, Math.floor(room)))
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [more])

  // 浮层开着：点外面、按 Esc 收起（Esc 先给浮层，不关整本书）
  useEffect(() => {
    if (!more) return
    const onDown = (event: PointerEvent) => {
      if (isInHudSelectList(event.target)) return
      if (!moreRef.current?.contains(event.target as Node)) onMore(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      // 技能下拉开着时 Esc 先收下拉
      if (isInHudSelectList(event.target)) return
      event.preventDefault()
      onMore(false)
    }
    document.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [more, onMore])

  const active: { key: string; label: string; clear: () => void }[] = []
  if (query)
    active.push({ key: "q", label: `搜索：${query}`, clear: onClearQuery })
  active.push(...filterTags(filter, onChange))

  return (
    <div className="album-filter">
      <div className="album-filter__row" role="group" aria-label="按稀有度筛选">
        <span className="album-filter__label">稀有度</span>
        <div className="bk-chips">
          {RARITIES.map((item) => (
            <button
              key={item}
              type="button"
              className="bk-chip album-filter__rarity"
              aria-pressed={filter.rarity.includes(item)}
              aria-label={rarityName(item, getLocale())}
              title={rarityName(item, getLocale())}
              onClick={() => onChange({ rarity: toggle(filter.rarity, item) })}
            >
              <i
                style={{ "--c": RARITY_COLOR[item] } as CSSProperties}
                aria-hidden
              />
              {RARITY_SHORT[item]}
            </button>
          ))}
        </div>
      </div>

      <div className="album-filter__row" role="group" aria-label="按职业筛选">
        <span className="album-filter__label">职业</span>
        <div className="bk-chips">
          {JOB_ORDER.map((job) => (
            <button
              key={job}
              type="button"
              className="bk-chip album-filter__job"
              aria-pressed={filter.job.includes(job)}
              onClick={() => onChange({ job: toggle(filter.job, job) })}
            >
              <JobGlyph job={job} />
              {JOB_LABEL[job]}
            </button>
          ))}
        </div>
      </div>

      <div
        className="album-filter__row"
        role="group"
        aria-label="按技能属性筛选"
      >
        <span className="album-filter__label">属性</span>
        <div className="bk-chips album-filter__elements">
          {ELEMENTS.map((element) => (
            <button
              key={element}
              type="button"
              className="bk-chip album-filter__element"
              aria-pressed={filter.element.includes(element)}
              aria-label={`${ELEMENT_LABEL[element]}属性技能`}
              title={`带${ELEMENT_LABEL[element]}属性技能的卡`}
              style={
                {
                  "--c": ELEMENT_COLOR[element],
                  "--ink": ELEMENT_INK[element],
                } as CSSProperties
              }
              onClick={() =>
                onChange({ element: toggle(filter.element, element) })
              }
            >
              <ElementGlyph element={element} />
            </button>
          ))}
        </div>
      </div>

      <div className="album-filter__foot">
        <div ref={moreRef} className="album-filter__more-wrap">
          <button
            type="button"
            className={`bk-chip album-filter__more ${hidden ? "is-on" : ""}`}
            aria-expanded={more}
            aria-controls="album-filter-more"
            onClick={() => onMore(!more)}
          >
            更多筛选
            {hidden > 0 && <small>{hidden}</small>}
            <svg viewBox="0 0 12 12" aria-hidden>
              <path d="M3 4.5 6 7.5 9 4.5" />
            </svg>
          </button>
          {more && (
            <div
              id="album-filter-more"
              className="album-filter__pop"
              role="group"
              aria-label="更多筛选"
              style={popMax ? { maxHeight: popMax } : undefined}
            >
              <div
                className="album-filter__row"
                role="group"
                aria-label="按卡牌类型筛选"
              >
                <span className="album-filter__label">类型</span>
                <div className="bk-chips">
                  {(Object.keys(CARD_TYPE_LABEL) as CardTypeFilter[]).map(
                    (type) => (
                      <button
                        key={type}
                        type="button"
                        className="bk-chip"
                        aria-pressed={filter.cardType === type}
                        onClick={() => onChange({ cardType: type })}
                      >
                        {CARD_TYPE_LABEL[type]}
                      </button>
                    )
                  )}
                </div>
              </div>
              <div className="album-filter__row" role="group" aria-label="闪卡">
                <span className="album-filter__label">闪卡</span>
                <div className="bk-chips">
                  <button
                    type="button"
                    className="bk-chip"
                    aria-pressed={filter.foil}
                    onClick={() => onChange({ foil: !filter.foil })}
                  >
                    只看闪卡
                  </button>
                </div>
              </div>
              <div className="album-filter__row">
                <span className="album-filter__label" aria-hidden>
                  技能
                </span>
                <SkillSelect
                  className="album-filter__skill"
                  filter={filter}
                  onChange={(skill) => onChange({ skill })}
                />
              </div>
              <div className="album-filter__row">
                <span className="album-filter__label" aria-hidden>
                  地区
                </span>
                <CountrySelect
                  className="album-filter__skill"
                  multiple
                  value={filter.country}
                  countries={countries.data ?? undefined}
                  onChange={(country) => onChange({ country })}
                />
              </div>
              {countries.error && (
                <p className="album-filter__pop-note" role="alert">
                  地区列表没读出来。
                  <button
                    type="button"
                    className="album-filter__clear"
                    onClick={countries.reload}
                  >
                    重试
                  </button>
                </p>
              )}
              <p className="album-filter__pop-note">
                选了职业或属性时，这里只列对得上的技能。
              </p>
            </div>
          )}
        </div>

        {active.length > 0 ? (
          <div
            className="bk-chips album-filter__active"
            aria-label="正在生效的筛选"
          >
            {active.map((item) => (
              <button
                key={item.key}
                type="button"
                className="bk-chip is-on album-filter__tag"
                aria-label={`去掉筛选：${item.label}`}
                onClick={item.clear}
              >
                {item.label}
                <svg viewBox="0 0 12 12" aria-hidden>
                  <path d="M3.5 3.5 8.5 8.5M8.5 3.5 3.5 8.5" />
                </svg>
              </button>
            ))}
            {/* 只要有一项条件生效就给「清空筛选」 */}
            <button
              type="button"
              className="album-filter__clear"
              onClick={onClearAll}
            >
              清空筛选
            </button>
          </div>
        ) : (
          <span className="album-filter__none">没有筛选，显示全部卡</span>
        )}
      </div>
    </div>
  )
}
