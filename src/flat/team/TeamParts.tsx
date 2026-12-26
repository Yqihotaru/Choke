import {
  memo,
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR, JOB_COLOR, JOB_ORDER } from "@/card/data"
import { ELEMENTS, type Element, type Job, type Rarity } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { formatRatio, teamBattleStatsOf } from "@/expedition/metrics"
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"

import type { TeamSummary } from "./teamSummary"
import "./team.css"

/* 配队页（DeckOverview）和远征准备页右栏共用的零件。
   外层要带 .team-panel，并给 --team-accent-text / --poster-h / --num / --num-from / --num-to，见 team.css */

/** 稀有度小签最多露几种，从高到低 */
const RARITY_CHIPS = 3
/** 换图淡入放完再撤掉垫在下面的旧头像，和 team.css 的过渡时长对应 */
const POSTER_FADE_MS = 320

/** 海报要用到的卡面字段 */
export interface PosterCard {
  art?: string | null
  rarity: Rarity
  job: Job
}

interface PosterImage {
  /** 每换一次图加一，当 key 用：旧头像退到下面时还是同一个元素，不用重新读 */
  id: number
  art: string | null
  state: "loading" | "ready" | "broken"
  /** 垫在下面、等新头像淡入后再撤掉的旧头像 */
  under: { id: number; art: string } | null
}

/** 海报里的一条：换卡时新头像读完再淡入，旧的垫在下面，不闪空。label 是空位上写的号码 */
const PosterStrip = memo(function PosterStrip({
  card,
  label,
}: {
  card: PosterCard | null
  label?: number
}) {
  const art = card?.art ?? null
  const [image, setImage] = useState<PosterImage>({
    id: 0,
    art,
    state: "loading",
    under: null,
  })
  if (image.art !== art) {
    const shown =
      image.state === "ready" && image.art
        ? { id: image.id, art: image.art }
        : image.under
    setImage({
      id: image.id + 1,
      art,
      state: "loading",
      under: art ? shown : null,
    })
  }
  const settling = image.state === "ready" && image.under !== null
  useEffect(() => {
    if (!settling) return
    const timer = window.setTimeout(
      () => setImage((prev) => ({ ...prev, under: null })),
      POSTER_FADE_MS
    )
    return () => window.clearTimeout(timer)
  }, [settling])
  const fallback = card !== null && (!art || image.state === "broken")

  return (
    <i
      className="team-poster__strip"
      data-fallback={fallback || undefined}
      data-vacant={(!card && label !== undefined) || undefined}
      style={
        card
          ? ({ "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties)
          : undefined
      }
    >
      {card && fallback ? (
        <JobGlyph job={card.job} />
      ) : (
        <>
          {!card && label !== undefined && <b className="arc-num">{label}</b>}
          {image.under && (
            <img
              key={image.under.id}
              src={image.under.art}
              alt=""
              data-ready
              draggable={false}
              referrerPolicy="no-referrer"
            />
          )}
          {art && (
            <img
              key={image.id}
              src={art}
              alt=""
              data-ready={image.state === "ready" || undefined}
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setImage((prev) => ({ ...prev, state: "ready" }))}
              onError={() => setImage((prev) => ({ ...prev, state: "broken" }))}
            />
          )}
        </>
      )}
    </i>
  )
})

/** 头像海报：一张卡一条，斜切拼满，下缘渐隐。numbered：空位写上号码；backdrop 垫在所有条后面 */
export function TeamPoster({
  cards,
  numbered = false,
  backdrop,
}: {
  cards: readonly (PosterCard | null)[]
  numbered?: boolean
  backdrop?: ReactNode
}) {
  return (
    <div className="team-poster" aria-hidden>
      {backdrop && <div className="team-poster__backdrop">{backdrop}</div>}
      {cards.map((card, index) => (
        <PosterStrip
          key={index}
          card={card}
          label={numbered ? index + 1 : undefined}
        />
      ))}
    </div>
  )
}

/** 总战力的大数字：标签 + 滚动数字。在 .team-panel 里是大号，外面是小号 */
export function TeamPower({
  team,
  label,
}: {
  team: TeamSummary
  label: string
}) {
  return (
    <p className="team-power">
      <span>{label}</span>
      <AnimatedNumber
        className="team-power__num"
        value={team.mainPower + team.benchPower}
      />
    </p>
  )
}

/** 平均等级和稀有度张数的小签 */
export function TeamChips({ team }: { team: TeamSummary }) {
  const t = useT()
  const locale = useLocale()
  return (
    <div className="team-chips">
      {team.level > 0 && (
        <span className="arc-num">
          {t("deck.overview.avg", { n: team.level })}
        </span>
      )}
      {team.rarities.slice(0, RARITY_CHIPS).map(({ rarity, count }) => (
        <span
          key={rarity}
          className="arc-num is-rarity"
          data-rarity={rarity}
          style={{ "--rarity": RARITY_COLOR[rarity] } as CSSProperties}
        >
          {rarityName(rarity, locale)} {count}
        </span>
      ))}
    </div>
  )
}

/** 斜切比例条：一段都没有时画一条安静的空槽 */
function SlantBar({
  className,
  parts,
}: {
  className: string
  parts: readonly { key: string; value: number; color: string }[]
}) {
  const filled = parts.filter(({ value }) => value > 0)
  return (
    <div className={`team-slant ${className}`} aria-hidden>
      {filled.length ? (
        filled.map(({ key, value, color }) => (
          <i key={key} style={{ flexGrow: value, background: color }} />
        ))
      ) : (
        <i data-empty />
      )}
    </div>
  )
}

/** 先上场的和替补各占多少战力：粉蓝斜切条 + 两边的数 */
export function TeamPowerSplit({
  team,
  mainLabel,
}: {
  team: TeamSummary
  /** 配队页叫「主力」，准备页叫「首发」 */
  mainLabel: string
}) {
  const t = useT()
  return (
    <>
      <SlantBar
        className="team-slant--power"
        parts={[
          { key: "main", value: team.mainPower, color: "var(--fl-primary)" },
          { key: "bench", value: team.benchPower, color: "var(--fl-info)" },
        ]}
      />
      <div className="team-legend">
        <span>
          {mainLabel}{" "}
          <b className="arc-num">{team.mainPower.toLocaleString("en-US")}</b>
        </span>
        <span>
          {t("deck.slot.benchLabel")}{" "}
          <b className="arc-num">{team.benchPower.toLocaleString("en-US")}</b>
        </span>
      </div>
    </>
  )
}

/** 能点的格子是按钮（点一下筛卡册），不给 onClick 就只是一格数据 */
function StatCell({
  className,
  missing,
  pressed,
  label,
  color,
  onClick,
  children,
}: {
  className: string
  missing: boolean
  pressed: boolean
  label: string
  color: string
  onClick?: () => void
  children: ReactNode
}) {
  const shared = {
    className,
    "data-missing": missing || undefined,
    "aria-label": label,
    style: { "--el": color } as CSSProperties,
  }
  return onClick ? (
    <button type="button" aria-pressed={pressed} onClick={onClick} {...shared}>
      {children}
    </button>
  ) : (
    <div role="img" {...shared}>
      {children}
    </div>
  )
}

/** 属性覆盖 n / 9：9 列均衡器。一张卡都没有时整排安静的虚线格，不报「缺」 */
export const ElementCoverage = memo(function ElementCoverage({
  team,
  selected,
  onSelect,
}: {
  team: TeamSummary
  /** 卡册此刻按哪些属性筛 */
  selected: readonly Element[]
  /** 不给就不能点（手机的准备页，卡册不在页面里） */
  onSelect?: (element: Element) => void
}) {
  const t = useT()
  const locale = useLocale()
  const headId = useId()
  const most = Math.max(1, ...team.elements.values())
  const empty = team.main.length + team.bench.length === 0
  return (
    <section className="team-stat team-stat--elements">
      <h3 className="team-stat__head" id={headId}>
        {t("deck.overview.elements")}
        <b className="arc-num">
          {team.elements.size} / {ELEMENTS.length}
        </b>
      </h3>
      <div
        className="team-eq"
        role="group"
        aria-labelledby={headId}
        // 小斜条的高度按最多的那一种分：全队都有同一属性也不会撑高
        style={{ "--n": most } as CSSProperties}
        data-empty={empty || undefined}
        data-long={locale === "en" || undefined}
      >
        {ELEMENTS.map((element) => {
          const count = team.elements.get(element) ?? 0
          const name = elementName(element, t)
          return (
            <StatCell
              key={element}
              className="team-eq__col"
              missing={count === 0}
              pressed={selected.includes(element)}
              label={t(
                onSelect ? "deck.overview.elementAria" : "team.elementCount",
                { name, n: count }
              )}
              color={ELEMENT_COLOR[element]}
              onClick={onSelect && (() => onSelect(element))}
            >
              <b className="arc-num">
                {count || (empty ? "·" : t("deck.overview.missing"))}
              </b>
              <span className="team-eq__bars">
                {Array.from({ length: count || 1 }, (_, i) => (
                  <i key={i} style={{ opacity: 1 - (0.4 * i) / most }} />
                ))}
              </span>
              <span className="team-eq__icon">
                <ElementGlyph element={element} />
              </span>
              <small>{name}</small>
            </StatCell>
          )
        })}
      </div>
    </section>
  )
})

/** 职业构成：斜切比例条 + 四种职业。titled = 带小标题 */
export const JobMix = memo(function JobMix({
  team,
  titled = false,
  selected,
  onSelect,
}: {
  team: TeamSummary
  titled?: boolean
  selected: readonly Job[]
  onSelect?: (job: Job) => void
}) {
  const t = useT()
  const title = t("prep.stats.jobs")
  return (
    <section className="team-stat team-stat--jobs">
      {titled && <h3 className="team-stat__head">{title}</h3>}
      <SlantBar
        className="team-slant--jobs"
        parts={JOB_ORDER.map((job) => ({
          key: job,
          value: team.jobs.get(job) ?? 0,
          color: `color-mix(in srgb, ${JOB_COLOR[job]} 80%, #fff)`,
        }))}
      />
      <div className="team-jobs" role="group" aria-label={title}>
        {JOB_ORDER.map((job) => {
          const count = team.jobs.get(job) ?? 0
          const name = jobName(job, t)
          return (
            <StatCell
              key={job}
              className="team-job"
              missing={count === 0}
              pressed={selected.includes(job)}
              label={t(onSelect ? "deck.overview.jobAria" : "team.jobCount", {
                name,
                n: count,
              })}
              color={JOB_COLOR[job]}
              onClick={onSelect && (() => onSelect(job))}
            >
              <JobGlyph job={job} />
              <span>{name}</span>
              <b className="arc-num">{count}</b>
            </StatCell>
          )
        })}
      </div>
    </section>
  )
})

const TOTALS = [
  { key: "hpMax", label: "prep.kpi.hp", color: "#34d399" },
  { key: "atk", label: "prep.kpi.atk", color: "#f87171" },
  { key: "int", label: "prep.kpi.int", color: "#60a5fa" },
] as const satisfies readonly { key: string; label: MessageKey; color: string }[]

/** 战斗属性：要给每张卡各建一张战斗卡，比较重，两页都传延后的队伍数据进来，点卡先跟手 */
export const BattleStats = memo(function BattleStats({
  team,
  enemy,
  titled = false,
}: {
  team: TeamSummary
  /** 减伤率对着谁算；不给就按没有对手算（配队页） */
  enemy?: Parameters<typeof teamBattleStatsOf>[2]
  titled?: boolean
}) {
  const t = useT()
  const stats = useMemo(
    () => teamBattleStatsOf(team.main, team.bench, enemy),
    [team, enemy]
  )
  const rates: [MessageKey, number][] = [
    ["prep.kpi.phys", stats.physicalReduction],
    ["prep.kpi.magic", stats.magicReduction],
    // 暴击和命中是百分数
    ["prep.kpi.crit", stats.crit / 100],
    ["prep.kpi.hit", stats.hit / 100],
  ]
  const title = t("deck.overview.battle")
  return (
    <section
      className="team-stat team-stat--battle"
      aria-label={titled ? undefined : title}
    >
      {titled && <h3 className="team-stat__head">{title}</h3>}
      <div className="team-totals">
        {TOTALS.map(({ key, label, color }) => (
          <div key={key} style={{ "--c": color } as CSSProperties}>
            <span>{t(label)}</span>
            <b className="arc-num">{stats[key].toLocaleString("en-US")}</b>
          </div>
        ))}
      </div>
      <div className="team-rates">
        {rates.map(([label, value]) => (
          <div key={label}>
            <span>{t(label)}</span>
            <b className="arc-num">{formatRatio(value)}</b>
          </div>
        ))}
      </div>
    </section>
  )
})
