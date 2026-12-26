import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import { LuBadgeCheck } from "react-icons/lu"

import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  battlePower,
  bpColor,
  formatNo,
} from "@/card/data"
import {
  HOLO_LABEL,
  holoEffectText,
  isHoloEffect,
} from "@/card/holo/effects"
import type { CardFaceData } from "@/card/types"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import {
  STAT_ROWS,
  computeStatCalc,
  statRowMetrics,
} from "@/desk/panels/cards/CardStatsBars"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { elementName, jobName, type Translate } from "@/i18n/labels"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { TRAITS } from "@choke/shared/content"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById, type SkillDef } from "@choke/shared/skills"
import { SUB_JOBS, isSubJobOf } from "@choke/shared/sub-jobs"
import { isTraitId } from "@choke/shared/traits"
import type { CardSkill } from "@choke/shared/types"
import { InteractiveCardStage } from "./InteractiveCardStage"
import "./card-detail-view.css"

/** 档案里的一项；label 已翻译好，value 可以是任何节点 */
export interface CardDetailArchiveRow {
  key: string
  label: string
  value: ReactNode
  /** 需要留意的一项（正在挂牌）：标签和数值用琥珀色 */
  notice?: boolean
}

export interface CardDetailViewProps {
  /** 卡面数据：名字、品质、四维、技能、特质都从它来 */
  face: CardFaceData
  /** 卡面展台的 key：换成另一张卡时自动翻回正面、技能说明收起；缺省用 face.id */
  stageKey?: number | string
  /** 等级 / 命座上限：传了显示「当前 / 上限」，没传只显示当前值 */
  levelCap?: number
  constellationCap?: number
  /** 没有实例（图鉴）：不显示等级和命座，BP（基础战力）仍然显示 */
  hideLevel?: boolean
  /** 同款张数，大于 1 才显示 */
  stackCount?: number
  /** 名字行右上角：抽屉里放关闭按钮。居中弹窗的关闭键由 FlatDialog 自带 */
  corner?: ReactNode
  /** 品质 / 职业 / 闪卡之后追加的标签（图鉴的「已收集」等），自己带样式用 .cdv-tag */
  tags?: ReactNode
  /** 盖在卡面上的东西（市场成交的印章、爆开动画）；容器是卡面大小，pointer-events 默认穿透 */
  stageOverlay?: ReactNode
  /** 换掉默认的技能 + 特质区（图鉴要在「样本卡技能」和「可能抽到的技能」之间切换），默认区用 CardDetailSkills */
  skills?: ReactNode
  /**
   * 卡面下方的区域：一排等宽的快捷按钮（用 CardDetailTool）。市场把价格块放在这里，
   * 区域不是一排按钮的高度时宿主覆盖 --cdv-tools-h（默认 44px），卡面会相应缩小。
   */
  tools?: ReactNode
  /** 卡面下的档案块，一行一项：不传或空数组就不渲染；常规几项见 cardArchiveRows */
  archive?: readonly CardDetailArchiveRow[]
  /** 操作区上方的内容：升级花费、市场成交参考等 */
  extra?: ReactNode
  /** 底部操作区，始终贴底可见；布局类见 card-detail-view.css 的 cdv-actions / cdv-cost */
  actions?: ReactNode
  /**
   * 宿主给了固定高度（侧边面板、居中弹窗）：≥900px 时按容器高度排布，左右两栏都不滚动，
   * 底部操作区贴底；放不下时逐级收紧（见 TIGHT），最后才让正文区滚动。
   * 不传则自然排布（手机、嵌在页面里）。
   */
  fit?: boolean
  /**
   * 竖排，和 fit 一起用：宿主又窄又高（配队页的右栏）。上面左边卡面、右边名字标签和等级 BP 命座，
   * 往下整宽依次是快捷按钮、四维、技能和特质、档案，操作区贴底。
   * 只看这个参数，不按宽度自动切换：其他侧边面板和弹窗不受影响。
   */
  tall?: boolean
  className?: string
}

const STAT_LABEL: Record<(typeof STAT_ROWS)[number]["key"], MessageKey> = {
  hpContribution: "cardDetail.stat.hp",
  atk: "cardDetail.stat.atk",
  def: "cardDetail.stat.def",
  int: "cardDetail.stat.int",
}

/** 闪卡特效的短名：认识的 id 取单语名字，不认识的退回 holoEffectText 的兜底文案 */
function foilShortName(id: string | null | undefined, locale: Locale): string {
  if (!id || !isHoloEffect(id)) return holoEffectText(id)
  const { label, note } = HOLO_LABEL[id]
  return locale === "en" ? label : note
}

/**
 * 档案的常规四项：序号、当前存世、闪卡特效、获得时间。
 * 序号只有实例才有，口径同卡面右下角（#序号 / 累计发行，发行数小于序号时取序号）；
 * 没有实例序号的卡（图鉴、预览）改写「图鉴编号」。
 * withCodexNo：有实例序号时也保留「图鉴编号」，两项都显示（图鉴用）。
 * activeTotal：undefined 不显示这一项，null 显示「—」（数据还在加载，位置先占住）；
 * obtainedAt：undefined 不显示这一项，null / 空串显示「—」。
 */
export function cardArchiveRows(
  face: CardFaceData,
  opts: {
    t: Translate
    locale: Locale
    obtainedAt?: string | null
    activeTotal?: number | null
    withCodexNo?: boolean
  }
): CardDetailArchiveRow[] {
  const { t, locale, obtainedAt, activeTotal, withCodexNo } = opts
  const rows: CardDetailArchiveRow[] = []
  if (!face.serial || withCodexNo) {
    rows.push({
      key: "codexNo",
      label: t("cardDetail.archive.codexNo"),
      value: formatNo(face.no, face.total),
    })
  }
  if (face.serial) {
    rows.push({
      key: "serial",
      label: t("cardDetail.archive.serial"),
      value: `#${face.serial} / ${Math.max(face.pulled ?? 0, face.serial)}`,
    })
  }
  if (activeTotal !== undefined) {
    rows.push({
      key: "active",
      label: t("cardDetail.archive.active"),
      value:
        activeTotal === null
          ? "—"
          : t("cardDetail.archive.copies", {
              n: activeTotal.toLocaleString("en-US"),
            }),
    })
  }
  rows.push({
    key: "foil",
    label: t("cardDetail.archive.foil"),
    value: face.foil ? (
      // 档案只留一个名字（中文用「标准全息」，英文用「Classic Holo」），完整写法放在 title 里
      <span title={holoEffectText(face.foilEffect)}>
        {foilShortName(face.foilEffect, locale)}
      </span>
    ) : (
      t("cardDetail.archive.noFoil")
    ),
  })
  if (obtainedAt !== undefined) {
    rows.push({
      key: "obtained",
      label: t("cardDetail.archive.obtained"),
      value: obtainedAt
        ? new Date(obtainedAt).toLocaleDateString(
            locale === "en" ? "en-US" : "zh-CN"
          )
        : "—",
    })
  }
  return rows
}

/** 卡面下的快捷按钮：图标 + 短文字，等宽铺满卡面宽度 */
export function CardDetailTool({
  icon,
  label,
  text,
  pressed,
  accent,
  href,
  disabled,
  onClick,
}: {
  icon: ReactNode
  /** 完整名称，当 aria-label 和 title */
  label: string
  /** 按钮上显示的短文字，缺省用 label */
  text?: string
  /** 开关类按钮的按下状态；分享这类一次性动作不传 */
  pressed?: boolean
  /** 按下时的强调色，缺省用品牌粉 */
  accent?: string
  /** 传了就渲染成新窗口打开的链接 */
  href?: string
  disabled?: boolean
  onClick?: () => void
}) {
  const className = pressed ? "cdv-tool is-pressed" : "cdv-tool"
  const style = accent
    ? ({ "--cdv-tool-accent": accent } as CSSProperties)
    : undefined
  const content = (
    <>
      {icon}
      <span>{text ?? label}</span>
    </>
  )
  if (href) {
    return (
      <a
        className={className}
        style={style}
        href={href}
        target="_blank"
        rel="noreferrer"
        aria-label={label}
        title={label}
      >
        {content}
      </a>
    )
  }
  return (
    <button
      type="button"
      className={className}
      style={style}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {content}
    </button>
  )
}

/** 技能说明：平时写全；高度实在不够才收到两行，被截掉时可点开看全文，悬停也能看到完整文字 */
function ClampText({ text, className }: { text: string; className: string }) {
  const t = useT()
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [clamped, setClamped] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // ResizeObserver 挂上后会立刻回调一次；展开时没有截断可言，不重测
    const observer = new ResizeObserver(() => {
      if (el.classList.contains("is-open")) return
      setClamped(el.scrollHeight > el.clientHeight + 1)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [text])

  const toggle = () => setOpen((v) => !v)
  const interactive = clamped || open
  const onKeyDown = (event: KeyboardEvent<HTMLParagraphElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    toggle()
  }

  return (
    <p
      ref={ref}
      className={`${className} cdv-clamp${open ? " is-open" : ""}${interactive ? " is-interactive" : ""}`}
      title={interactive && !open ? text : undefined}
      {...(interactive
        ? {
            role: "button",
            tabIndex: 0,
            "aria-expanded": open,
            "aria-label": `${text}（${open ? t("cardDetail.skillClose") : t("cardDetail.skillOpen")}）`,
            onClick: toggle,
            onKeyDown,
          }
        : {})}
    >
      {text}
    </p>
  )
}

/** 属性色块的底色：配白字的几种色略压深，小字也过 AA */
function chipStyle(element: string): CSSProperties {
  const ink = ELEMENT_INK[element]
  const color = ELEMENT_COLOR[element]
  return {
    color: ink,
    background:
      ink === "#ffffff" ? `color-mix(in srgb, ${color} 90%, #000)` : color,
  }
}

/** 一块技能：带字的属性色块、名字，AP / 被动靠右；说明在下一行 */
function SkillItem({
  name,
  element,
  ap,
  passive,
  desc,
}: {
  name: string
  element: string
  ap: number
  passive: boolean
  desc: string
}) {
  const t = useT()
  return (
    <li className="cdv-skill">
      <div className="cdv-skill__head">
        <span className="cdv-skill__chip" style={chipStyle(element)}>
          {elementName(element, t)}
        </span>
        <b className="cdv-skill__name" title={name}>
          {name}
        </b>
        <span className={`cdv-skill__cost${passive ? " is-passive" : ""}`}>
          {passive ? t("cardDetail.passive") : t("cardDetail.ap", { n: ap })}
        </span>
      </div>
      {desc && <ClampText text={desc} className="cdv-skill__desc" />}
    </li>
  )
}

function SkillRow({ skill }: { skill: CardSkill }) {
  const locale = useLocale()
  const def = skillById(skill.id)
  return (
    <SkillItem
      name={def ? skillName(def.name, locale) : skill.name}
      element={def?.element ?? skill.element}
      ap={def?.ap ?? skill.ap}
      // 被动技能的 AP 恒为 0：写「被动」，不写「0 AP」
      passive={def?.passive ?? skill.passive ?? false}
      desc={def ? describeSkill(def) : ""}
    />
  )
}

/** 按技能定义列一串技能（图鉴「可能抽到的技能」）：样式和卡上的技能一致 */
export function CardDetailSkillList({ defs }: { defs: readonly SkillDef[] }) {
  const locale = useLocale()
  return (
    <ul
      className="cdv-skills"
      style={{ "--cdv-n": defs.length } as CSSProperties}
    >
      {defs.map((def) => (
        <SkillItem
          key={def.id}
          name={skillName(def.name, locale)}
          element={def.element}
          ap={def.ap}
          passive={Boolean(def.passive)}
          desc={describeSkill(def)}
        />
      ))}
    </ul>
  )
}

/** 特质和技能同一种块：属性的位置写「特质」，本人认领的在右边挂徽章；梗台词只在高度宽裕时露出 */
function TraitRow({
  trait,
  verified,
}: {
  trait: { name: string; effect: string; quip: string }
  verified: boolean
}) {
  const t = useT()
  return (
    <li className="cdv-skill">
      <div className="cdv-skill__head">
        <span className="cdv-skill__chip is-trait">{t("cardDetail.trait")}</span>
        <b className="cdv-skill__name" title={trait.name}>
          {trait.name}
        </b>
        {verified && (
          <span
            className="cdv-skill__verified"
            title={t("cardDetail.traitVerified")}
          >
            <LuBadgeCheck
              aria-label={t("cardDetail.traitVerified")}
              role="img"
            />
          </span>
        )}
      </div>
      <ClampText text={trait.effect} className="cdv-skill__desc" />
      <p className="cdv-skill__quip">「{trait.quip}」</p>
    </li>
  )
}

/** 默认的技能 + 特质区；宿主用 skills 插槽换掉整块时，想保留默认内容就把它放回去 */
export function CardDetailSkills({ face }: { face: CardFaceData }) {
  const trait = isTraitId(face.trait) ? TRAITS[face.trait] : null
  const count = face.skills.length + (trait ? 1 : 0)
  if (count === 0) return null
  return (
    // --cdv-n：高度有富余时按块数分
    <ul className="cdv-skills" style={{ "--cdv-n": count } as CSSProperties}>
      {face.skills.map((skill, idx) => (
        <SkillRow key={`${skill.id}-${idx}`} skill={skill} />
      ))}
      {trait && (
        <TraitRow trait={trait} verified={Boolean(face.traitVerified)} />
      )}
    </ul>
  )
}

/** 四维数据条，四行；高度不够时 2×2。数值和分段条长都来自 CardStatsBars 的同一套公式 */
function StatGrid({ face }: { face: CardFaceData }) {
  const t = useT()
  const calc = useMemo(() => computeStatCalc(face), [face])
  return (
    <ul className="cdv-stats">
      {STAT_ROWS.map((row) => {
        const m = statRowMetrics(calc, row.key)
        return (
          <li
            key={row.key}
            className="cdv-stat"
            style={{ "--cdv-stat": row.color } as CSSProperties}
          >
            <span className="cdv-stat__k">{t(STAT_LABEL[row.key])}</span>
            <b className="cdv-stat__v">
              {Math.round(m.rawFinal).toLocaleString("en-US")}
            </b>
            <span className="cdv-stat__bar" aria-hidden>
              <i className="is-base" style={{ width: `${m.lvlPct}%` }} />
              {m.conDelta > 0 && (
                <i className="is-con" style={{ width: `${m.conPct}%` }} />
              )}
              {m.resDelta > 0 && (
                <i className="is-res" style={{ width: `${m.resPct}%` }} />
              )}
              {m.chipDelta > 0 && (
                <i className="is-chip" style={{ width: `${m.chipPct}%` }} />
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * 放不下时逐级收紧，写在 data-tight 上，后一级包含前一级（样式见 card-detail-view.css）：
 * 1 缩卡面、2 收紧间距、3 四维改 2×2（竖排本来就是，改成卡面和字号再小一档）、4 说明收到两行。
 * 全用上还放不下，正文区才滚动。
 */
const TIGHT = ["", "1", "1 2", "1 2 3", "1 2 3 4"] as const

function tighten(root: HTMLElement, body: HTMLElement, fromStart: boolean) {
  let level = fromStart ? 0 : TIGHT.indexOf(root.dataset.tight as "" | "1")
  if (level < 0) level = 0
  root.dataset.tight = TIGHT[level]
  while (
    level < TIGHT.length - 1 &&
    body.scrollHeight > body.clientHeight
  ) {
    level += 1
    root.dataset.tight = TIGHT[level]
  }
}

/** 职业：有子职业时写「法师 · 术士」，和卡面右下角对得上 */
function jobText(face: CardFaceData, t: Translate): string {
  const job = jobName(face.job, t)
  return isSubJobOf(face.subJob, face.job)
    ? `${job} · ${SUB_JOBS[face.subJob].name}`
    : job
}

/**
 * 统一的卡牌详情（纯展示，不发请求）：左边卡面、快捷按钮、档案；右边名字和标签、
 * 等级 BP 命座、四维、技能和特质，底部是操作区。没传的内容不渲染，也不留空位。
 */
export function CardDetailView({
  face,
  stageKey,
  levelCap,
  constellationCap,
  hideLevel = false,
  stackCount,
  corner,
  tags,
  stageOverlay,
  skills,
  tools,
  archive,
  extra,
  actions,
  fit = false,
  tall = false,
  className,
}: CardDetailViewProps) {
  const t = useT()
  const locale = useLocale()
  const key = stageKey ?? face.id
  const bp = useMemo(() => battlePower(face), [face])
  const rows = archive?.length ?? 0
  const hasFoot = Boolean(extra || actions)

  const rootRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const footRef = useRef<HTMLElement>(null)
  const refit = useCallback((fromStart: boolean) => {
    if (rootRef.current && bodyRef.current)
      tighten(rootRef.current, bodyRef.current, fromStart)
  }, [])
  // 换卡、换技能清单、换语言：从最宽松的一级重新试，在绘制前定好，不闪
  useLayoutEffect(() => {
    if (fit) refit(true)
  }, [fit, refit, face, skills, rows, hideLevel, locale])
  // 其余重渲染（报错、成交参考回来）只往紧里收
  useLayoutEffect(() => {
    if (fit) refit(false)
  })
  // 容器变大变小、操作区变高变矮、中文字体晚到时重新试
  useEffect(() => {
    const root = rootRef.current
    if (!fit || !root) return
    // 在观察回调里直接排，赶在绘制前；弹窗也是打开那一刻才有尺寸
    const again = () => refit(true)
    const observer = new ResizeObserver(again)
    observer.observe(root)
    if (footRef.current) observer.observe(footRef.current)
    document.fonts?.addEventListener("loadingdone", again)
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener("loadingdone", again)
    }
  }, [fit, refit, hasFoot])

  const card = (
    <div className="cdv__card">
      <InteractiveCardStage cardIdKey={key} face={face} />
      {stageOverlay && <div className="cdv__overlay">{stageOverlay}</div>}
    </div>
  )
  const toolRow = tools && <div className="cdv__tools">{tools}</div>
  const archiveBlock = rows > 0 && (
    <dl className="cdv-archive">
      {archive!.map((row) => (
        <div key={row.key} className={row.notice ? "is-notice" : undefined}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
  const head = (
    <header className="cdv__head">
      <div className="cdv__title">
        <h2 className="cdv__name" title={face.name}>
          {face.name}
        </h2>
        {corner && <div className="cdv__corner">{corner}</div>}
      </div>
      <div className="cdv-tags">
        <span className="cdv-tag is-rarity" data-rarity={face.rarity}>
          {rarityName(face.rarity, locale)}
        </span>
        <span className="cdv-tag">{jobText(face, t)}</span>
        {face.foil && (
          <span className="cdv-tag is-foil">{t("cards.foilTag")}</span>
        )}
        {(stackCount ?? 1) > 1 && (
          <span className="cdv-tag">
            {t("cardDetail.stack", { n: stackCount ?? 1 })}
          </span>
        )}
        {tags}
      </div>
    </header>
  )
  const vitals = (
    <div
      className="cdv-vitals"
      style={{ "--bp": bpColor(bp) } as CSSProperties}
    >
      {!hideLevel && (
        <span className="cdv-vital">
          <i>{t("cardDetail.level")}</i>
          <b>
            {face.level}
            {levelCap != null && <small> / {levelCap}</small>}
          </b>
        </span>
      )}
      <span className="cdv-vital is-bp">
        <i>BP</i>
        <b>{bp.toLocaleString("en-US")}</b>
      </span>
      {!hideLevel && (
        <span className="cdv-vital">
          <i>{t("cardDetail.constellation")}</i>
          <b>
            {face.constellation}
            {constellationCap != null && <small> / {constellationCap}</small>}
          </b>
        </span>
      )}
    </div>
  )
  const skillBlock = skills ?? <CardDetailSkills face={face} key={key} />
  const foot = hasFoot && (
    <footer className="cdv__foot" ref={footRef}>
      {extra}
      {actions}
    </footer>
  )

  return (
    <div
      ref={rootRef}
      className={[
        "cdv",
        fit && (tall ? "cdv--tall" : "cdv--fit"),
        tools && "has-tools",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        {
          "--cdv-rar": RARITY_COLOR[face.rarity],
          "--cdv-rows": rows,
        } as CSSProperties
      }
    >
      {fit && tall ? (
        <>
          <div className="cdv__body" ref={bodyRef}>
            <div className="cdv-lead">
              {card}
              <div className="cdv-lead__side">
                {head}
                {vitals}
              </div>
            </div>
            {toolRow}
            <StatGrid face={face} />
            {skillBlock}
            {archiveBlock}
          </div>
          {foot}
        </>
      ) : (
        <div className="cdv__main">
          <div className="cdv__stage">
            {card}
            {toolRow}
            {archiveBlock}
          </div>

          <div className="cdv__info">
            {head}
            <div className="cdv__body" ref={bodyRef}>
              {vitals}
              <StatGrid face={face} />
              {skillBlock}
            </div>
            {foot}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * 居中弹窗版：内容和侧边面板一样，名字在右栏。弹窗标题只留给读屏，关闭键浮在右上角；
 * 其余参数同 CardDetailView（fit 恒开）。
 */
export function CardDetailDialog({
  onClose,
  busy,
  dialogClassName,
  ...view
}: Omit<CardDetailViewProps, "fit" | "tall" | "corner"> & {
  onClose: () => void
  /** 请求在途时关不掉弹窗 */
  busy?: boolean
  /** 加在弹窗外壳上的类名（宿主页面自己的样式钩子） */
  dialogClassName?: string
}) {
  return (
    <FlatDialog
      title={view.face.name}
      onClose={onClose}
      busy={busy}
      className={dialogClassName ? `cdv-dialog ${dialogClassName}` : "cdv-dialog"}
    >
      <CardDetailView {...view} fit />
    </FlatDialog>
  )
}
