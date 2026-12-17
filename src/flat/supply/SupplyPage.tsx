import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react"
import { GiOpenTreasureChest } from "react-icons/gi"
import { LuLock, LuTriangleAlert } from "react-icons/lu"

import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { cue } from "@/flat/ui/cue"
import {
  prefersReducedMotion,
  restartAttr,
  useSlidingIndicator,
} from "@/flat/ui/motion"
import { HitBurst, WbCount, WbHead, WbWatermark } from "@/flat/ui/Workbench"
import { WB_THEMES } from "@/flat/ui/workbenchThemes"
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
  supplyIcon,
  useSupplyActions,
} from "./supplyUi"
import "./supply.css"

const num = (value: number) => value.toLocaleString("en-US")

/* 一键收取的三拍仪式（毫秒）：
   第一拍蓄能和请求并行；第二拍开舱在 R′ = max(回包, 360ms)；第三拍入账在 R′ + 420ms 打开收获弹窗。
   比直接弹窗最多多等 420ms，仪式里按 Esc 或点任意处立刻跳到弹窗 */
const CHARGE_MIN_MS = 360
const SETTLE_MS = 420
const OPEN_GAP_MS = 90
/** 开舱音最多排 3 声，再多就只演光环 */
const OPEN_SFX_MAX = 3
const CLAIM_SFX_AT = 300
/** 切换倾向的「正在切换…」和胶囊流光最少亮这么久（同胶囊滑行时长）：本地回包只要几毫秒，不然一帧都看不到 */
const FOCUS_MIN_MS = 280

type Ritual = "idle" | "charging" | "burst"
/** 倾向切换确认后的供能波：哪种资源闪、第几次（换 seq 重挂闪光层） */
type LootFlash = { id: string; seq: number } | null

/** 补给舱的专属主题色：按页面顺序轮换暖金 / 品牌粉 / 科技青，锁着的舱一律星耀紫（色值见 supply.css 的 data-tone） */
const BAY_TONES = ["gold", "osu", "cyan"] as const
type BayTone = (typeof BAY_TONES)[number] | "purple"
/** 舱头状态胶囊：可领 / 满仓 / 在攒 / 锁着 */
type BayState = "ready" | "full" | "idle" | "locked"

const canClaimBox = (box: SupplyBoxView) =>
  !box.locked && box.resources.some((r) => r.amount > 0)

/** 一只舱的蓄能百分比（服务端快照，不拿本机时钟算） */
const chargeOf = (box: SupplyBoxView) =>
  box.capHours > 0 ? Math.min(100, (box.hours / box.capHours) * 100) : 0

/**
 * 距满仓还要多少小时：≥10 取整，<10 留 1 位小数（「约 71.9 小时」既说约又精确到 0.1，读着自相矛盾）。
 * 纯服务端快照算术 capHours − hours，页面停留期间不跳动，不拿本机时钟倒数
 */
const formatLeft = (hours: number) =>
  hours >= 10 ? String(Math.round(hours)) : formatHours(hours)

/** 日产读数：≥100 取整，≥10 留 1 位，<10 留 2 位，去掉尾零。只管这一页的显示，不改 supplyUi 的 formatPerDay */
function formatDaily(perDay: number) {
  if (perDay >= 100) return num(Math.round(perDay))
  return perDay.toFixed(perDay >= 10 ? 1 : 2).replace(/\.?0+$/, "")
}

/** AnimatedNumber 只滚整数：日产按「百分之一」滚，显示时再除回去，小数也能原地滚动 */
const formatDailyCents = (cents: number) => formatDaily(cents / 100)

/**
 * 补给页 · 通高磨砂工作台：远征工作台的金色页。
 * 左栏顶部是横跨机库的产出倾向调谐总线，下面是一整块磨砂机库板，板内三条等高的横向补给舱；
 * 右栏是通高的补给总览（可收 / 日产），一键领取钉在栏底。页名在顶栏面包屑里（金色），这里不放大标题。
 * 所有数值都来自服务端快照，不拿本机时钟算倒计时
 */
export function SupplyPage() {
  const t = useT()
  const { data: live, error } = useSupply()
  // 收取的音效由页面的仪式编排：hook 走 quiet，成功不再放 success，提示条只显示文字
  const { claiming, claim, chooseFocus } = useSupplyActions({
    quiet: true,
  })
  const [gains, setGains] = useState<SupplyGain[] | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [ritual, setRitual] = useState<Ritual>("idle")
  /** 蓄能那一拍先冻住领取前的快照：回包再快，也要等到开舱那一拍进度槽才抽空 */
  const [held, setHeld] = useState<SupplyOverview | null>(null)
  /** 这一次参与仪式的舱（按页面顺序） */
  const [claimIds, setClaimIds] = useState<readonly string[]>([])
  /** 开舱光环：换 seq 重挂；光环放完自己卸载，不跟着仪式结束被提前摘掉 */
  const [burst, setBurst] = useState<{ ids: readonly string[]; seq: number }>({
    ids: [],
    seq: 0,
  })
  /** 倾向切换确认后，各舱里对应资源按舱序闪一次 */
  const [lootFlash, setLootFlash] = useState<LootFlash>(null)
  /** 悬停 / 聚焦调谐选项时预演：只高亮受影响的托盘行和总览行，不发请求 */
  const [preview, setPreview] = useState<string | null>(null)
  /** 倾向切换中：从点下去到 max(回包, FOCUS_MIN_MS) */
  const [switching, setSwitching] = useState(false)

  const ctaRef = useRef<HTMLButtonElement>(null)
  const timers = useRef<number[]>([])
  /** 还在蓄能（没回包）时被跳过：回包一到直接入账 */
  const skipRef = useRef(false)
  /** 回包以后就绪的「直接入账」，跳过时调用 */
  const finishRef = useRef<(() => void) | null>(null)
  const alive = useRef(false)

  const data = held ?? live
  const busy = claiming || ritual !== "idle"

  useEffect(() => {
    void refreshSupplyUnlessPending()
  }, [])

  useEffect(() => {
    alive.current = true
    const pending = timers.current
    return () => {
      alive.current = false
      pending.forEach((timer) => window.clearTimeout(timer))
    }
  }, [])

  // 仪式里按 Esc 或点任意处：立刻跳到收获弹窗（还没回包就等回包一到）
  useEffect(() => {
    if (ritual === "idle") return
    const skip = () => {
      const go = finishRef.current
      if (!go) {
        skipRef.current = true
        return
      }
      // 还没到开舱那一拍：开舱那串音没排，补一声确认
      if (ritual === "charging") cue("claim")
      go()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      // 这次 Esc 的默认动作是「关掉最上层弹窗」：同步入账的话，刚 showModal 的收获弹窗会被它当场 cancel，
      // 收益就看不见了。所以拦下默认动作，并把入账推到这次按键处理完之后的下一拍（随 timers 一起清理）
      event.preventDefault()
      timers.current.push(window.setTimeout(skip, 0))
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", skip)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", skip)
    }
  }, [ritual])

  const later = (run: () => void, ms: number) => {
    timers.current.push(window.setTimeout(run, ms))
  }

  const finish = (res: SupplyGain[]) => {
    // 原地清空：卸载时的清理拿的是同一个数组
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current.length = 0
    finishRef.current = null
    setHeld(null)
    setRitual("idle")
    setClaimIds([])
    setGains(res)
  }

  const onClaim = async () => {
    if (busy || !live) return
    restartAttr(ctaRef.current, "data-flash")
    // 减弱动效：不演仪式，回包直接弹窗，只出一声 claim
    if (prefersReducedMotion()) {
      const res = await claim()
      if (!alive.current || !res || res.length === 0) return
      cue("claim")
      setGains(res)
      return
    }

    // 第一拍 · 蓄能（和请求并行）：可领舱的宝箱座依次微震、进度槽提亮
    cue("charge")
    const ids = live.boxes.filter(canClaimBox).map((box) => box.id)
    skipRef.current = false
    finishRef.current = null
    setHeld(live)
    setClaimIds(ids)
    setRitual("charging")
    const startedAt = performance.now()
    const res = await claim()
    if (!alive.current) return
    if (!res || res.length === 0) {
      // 出错 / 没东西可领：立刻退回 idle，错误音和提示由 hook 出
      setHeld(null)
      setClaimIds([])
      setRitual("idle")
      return
    }
    if (skipRef.current) {
      cue("claim")
      finish(res)
      return
    }
    finishRef.current = () => finish(res)
    later(
      () => {
        // 第二拍 · 开舱：放开快照，进度槽和座内水位借 520ms 过渡自然抽空；宝箱座中心逐舱炸开命中光环
        setHeld(null)
        setRitual("burst")
        setBurst((last) => ({ ids, seq: last.seq + 1 }))
        ids
          .slice(0, OPEN_SFX_MAX)
          .forEach((_, index) => cue("open", index * OPEN_GAP_MS))
        cue("claim", CLAIM_SFX_AT)
        // 第三拍 · 入账
        later(() => finish(res), SETTLE_MS)
      },
      Math.max(0, CHARGE_MIN_MS - (performance.now() - startedAt))
    )
  }

  const choose = async (focus: string | null, label?: string) => {
    setSwitching(true)
    const [ok] = await Promise.all([
      chooseFocus(focus, label),
      new Promise<void>((done) => window.setTimeout(done, FOCUS_MIN_MS)),
    ])
    if (!alive.current) return ok
    setSwitching(false)
    // 切换中的状态放完，供能波再从左往右扫过各舱
    if (ok && focus !== null)
      setLootFlash((last) => ({ id: focus, seq: (last?.seq ?? 0) + 1 }))
    return ok
  }

  const retry = () => {
    setRetrying(true)
    void refreshSupply().then(() => setRetrying(false))
  }

  return (
    <section
      className="arc-page wb-page supply-page"
      data-wb="supply"
      aria-label={t("supply.title")}
    >
      <h1 className="arc-sr-only">{t("supply.title")}</h1>
      {data === null ? (
        error !== null ? (
          <div className="arc-empty" role="alert" data-wb-slot="main">
            <span className="arc-empty__icon" aria-hidden>
              <LuTriangleAlert />
            </span>
            <p className="arc-empty__title">{error}</p>
            <p className="arc-empty__text">{t("supply.fetchFailHint")}</p>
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
          <div
            className="arc-empty"
            role="status"
            aria-live="polite"
            data-wb-slot="main"
          >
            <span className="arc-empty__icon" aria-hidden>
              <GiOpenTreasureChest />
            </span>
            <p className="arc-empty__title">{t("supply.loading")}</p>
          </div>
        )
      ) : data.boxes.length === 0 ? (
        <div className="arc-empty" role="status" data-wb-slot="main">
          <span className="arc-empty__icon" aria-hidden>
            <GiOpenTreasureChest />
          </span>
          <p className="arc-empty__title">{t("supply.empty")}</p>
          <p className="arc-empty__text">{t("supply.emptyHint")}</p>
        </div>
      ) : (
        <div className="wb-split supply-stage">
          <div className="supply-main">
            {error !== null && (
              <p className="supply-page__error" role="alert">
                <LuTriangleAlert aria-hidden />
                {error}
              </p>
            )}

            {data.focusOptions.length > 0 && (
              <FocusTuner
                data={data}
                busy={busy || switching}
                focusing={switching}
                onChoose={choose}
                onPreview={setPreview}
              />
            )}

            <SupplyHangar
              data={data}
              ritual={ritual}
              claimIds={claimIds}
              burst={burst}
              lootFlash={lootFlash}
              preview={preview}
            />
          </div>
          <SupplyOverviewPanel
            data={data}
            busy={busy}
            preview={preview}
            ctaRef={ctaRef}
            onClaim={() => void onClaim()}
          />
        </div>
      )}

      {gains && (
        <SupplyGainsDialog gains={gains} onClose={() => setGains(null)} />
      )}
    </section>
  )
}

/**
 * 产出倾向调谐总线：横跨机库顶部，表达它同时给各舱供能。5 段等分铺满整行，「均衡」在最前。
 * 一枚金色指示胶囊滑到选中项；点下去胶囊先滑过去（服务端确认前 aria-pressed 仍是旧值），切换中胶囊里跑蓄能流光。
 * 说明按所有已解锁舱的真实倾向占比给范围，每个选项标出它真正影响几只舱；悬停 / 聚焦即预演
 */
function FocusTuner({
  data,
  busy,
  focusing,
  onChoose,
  onPreview,
}: {
  data: SupplyOverview
  busy: boolean
  focusing: boolean
  onChoose: (focus: string | null, label?: string) => Promise<boolean>
  onPreview: (id: string | null) => void
}) {
  const t = useT()
  const locale = useLocale()
  const headId = useId()
  const noteId = useId()
  const segRef = useRef<HTMLDivElement>(null)
  /** 刚点的那一项：胶囊先滑过去，回包（成功或失败）后回到服务端的选中项 */
  const [pending, setPending] = useState<{ focus: string | null } | null>(null)
  const target = pending ? pending.focus : data.focus
  useSlidingIndicator(segRef, "[data-ind-target]")

  const unlocked = data.boxes.filter((b) => !b.locked)
  const shares = unlocked.map((b) => b.focusSharePercent)
  const lo = Math.min(...shares)
  const hi = Math.max(...shares)
  const range = lo === hi ? String(lo) : `${lo}–${hi}`
  /** 已解锁舱里产这种资源的舱数：不含它的舱选了也按原占比产 */
  const baysWith = (id: string) =>
    unlocked.filter((b) => b.resources.some((r) => r.id === id)).length
  // 倾向选项只有 id 和名字；图标借箱子里同 id 资源的 kind
  const kindOf = (id: string) =>
    data.boxes.flatMap((b) => b.resources).find((r) => r.id === id)?.kind ?? ""

  const pick = (focus: string | null, label?: string) => {
    if (focus === data.focus) return
    setPending({ focus })
    void onChoose(focus, label).finally(() => setPending(null))
  }
  const previewOn = (id: string) => ({
    onPointerEnter: () => onPreview(id),
    onPointerLeave: () => onPreview(null),
    onFocus: () => onPreview(id),
    onBlur: () => onPreview(null),
  })

  return (
    <section
      className="wb-zone supply-tuner"
      data-wb-slot="main"
      aria-labelledby={headId}
      aria-busy={focusing}
    >
      <div className="supply-tuner__label">
        <WbHead id={headId} title={t("supply.focus.title")} />
        <p
          id={noteId}
          className="supply-tuner__note arc-num"
          role="status"
          aria-live="polite"
          data-on={focusing || undefined}
          title={
            shares.length > 0
              ? t("supply.focus.shareHint", { r: range })
              : undefined
          }
        >
          {focusing
            ? t("supply.focus.switching")
            : shares.length > 0
              ? t("supply.focus.share", { r: range })
              : null}
        </p>
      </div>
      <div
        ref={segRef}
        className="arc-seg supply-tuner__seg"
        role="group"
        aria-label={t("supply.focus.group")}
        aria-describedby={noteId}
      >
        <button
          type="button"
          className="arc-seg__item"
          aria-pressed={data.focus === null}
          data-ind-target={target === null || undefined}
          disabled={busy}
          onClick={() => pick(null)}
        >
          <span className="supply-tuner__name">
            {t("supply.focus.balanced")}
          </span>
        </button>
        {data.focusOptions.map((opt) => {
          const Icon = supplyIcon(kindOf(opt.id))
          return (
            <button
              key={opt.id}
              type="button"
              className="arc-seg__item"
              aria-pressed={data.focus === opt.id}
              data-ind-target={target === opt.id || undefined}
              disabled={busy}
              onClick={() => pick(opt.id, opt.label)}
              {...previewOn(opt.id)}
            >
              <Icon aria-hidden />
              <span className="supply-tuner__name">
                {supplyResourceLabel(opt.id, opt.label, locale)}
              </span>
              <small className="supply-tuner__bays">
                {t("supply.focus.bays", { n: baysWith(opt.id) })}
              </small>
            </button>
          )
        })}
        <span
          className="wb-indicator supply-tuner__ind"
          data-charging={focusing || undefined}
          aria-hidden
        />
      </div>
    </section>
  )
}

/**
 * 通高磨砂机库板：和调谐总线、补给总览同一套 .wb-zone 玻璃，区头「/ 补给舱 · N 舱运转中」，
 * 板内是等高的横向补给舱行。舱数 --bays 从真实数组长度得出；≥4 舱时板内纵向滚动（定高舞台装不下 4 条）。
 * 机库是容器查询的根：板宽不够三段并排时（<700）舱改成「宝箱座 + 情报」在上、托盘在下
 */
function SupplyHangar({
  data,
  ritual,
  claimIds,
  burst,
  lootFlash,
  preview,
}: {
  data: SupplyOverview
  ritual: Ritual
  claimIds: readonly string[]
  burst: { ids: readonly string[]; seq: number }
  lootFlash: LootFlash
  preview: string | null
}) {
  const t = useT()
  const headId = useId()
  const bays = data.boxes.length
  const running = data.boxes.filter((b) => !b.locked).length
  return (
    <section
      className="wb-zone supply-hangar"
      data-wb-slot="aux"
      aria-labelledby={headId}
    >
      <WbHead
        id={headId}
        title={t("supply.boxes.title")}
        count={
          <WbCount
            text={t("supply.boxes.running", { n: "{n}" })}
            n={num(running)}
          />
        }
      />
      <div
        className="supply-rows wb-stagger"
        data-many={bays >= 4 || undefined}
        style={{ "--bays": bays } as CSSProperties}
      >
        {data.boxes.map((box, index) => {
          const order = claimIds.indexOf(box.id)
          return (
            <SupplyBay
              key={box.id}
              box={box}
              index={index}
              tone={box.locked ? "purple" : BAY_TONES[index % BAY_TONES.length]}
              focus={data.focus}
              claim={order >= 0 && ritual !== "idle" ? ritual : undefined}
              claimOrder={Math.max(order, 0)}
              burstOrder={burst.ids.indexOf(box.id)}
              burstSeq={burst.seq}
              lootFlash={lootFlash}
              preview={preview}
            />
          )
        })}
      </div>
    </section>
  )
}

/**
 * 右栏通高补给总览：平均蓄能、最早满仓、「可收 / 日产」表，CARGO 水印锁在表和 CTA 坞之间的留白槽里，
 * 一键领取（本屏唯一的呼吸主键）钉在栏底。数字全部取自服务端快照，最早满仓写「约 N 小时后」，不用本机时钟倒数
 */
function SupplyOverviewPanel({
  data,
  busy,
  preview,
  ctaRef,
  onClaim,
}: {
  data: SupplyOverview
  busy: boolean
  preview: string | null
  ctaRef: RefObject<HTMLButtonElement | null>
  onClaim: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const headId = useId()
  const unlocked = data.boxes.filter((b) => !b.locked)
  const lockedCount = data.boxes.length - unlocked.length
  const metered = unlocked.filter((b) => b.capHours > 0)
  const charge =
    metered.length > 0
      ? metered.reduce((sum, box) => sum + chargeOf(box), 0) / metered.length
      : 0
  const filling = metered.filter((b) => !b.full)
  const nextFull =
    filling.length > 0
      ? Math.min(...filling.map((b) => Math.max(0, b.capHours - b.hours)))
      : null
  const nextFullText =
    metered.length === 0
      ? "—"
      : nextFull === null
        ? t("supply.overview.allFull")
        : nextFull < 1
          ? t("supply.overview.nextFullSoon")
          : t("supply.overview.nextFullIn", { h: formatLeft(nextFull) })

  // 可收 / 日产：已解锁舱的同种资源按 id 求和；可收为 0 也留一行，收完能看见它滚到 0，切倾向能看见日产原地滚
  const ledger = new Map<
    string,
    { id: string; kind: string; label: string; amount: number; perDay: number }
  >()
  for (const box of unlocked) {
    for (const r of box.resources) {
      const prev = ledger.get(r.id)
      if (prev) {
        prev.amount += r.amount
        prev.perDay += r.perDay
      } else
        ledger.set(r.id, {
          id: r.id,
          kind: r.kind,
          label: r.label,
          amount: r.amount,
          perDay: r.perDay,
        })
    }
  }
  const rows = [...ledger.values()]
  const perDayText = t("supply.perDay", { n: "{n}" })

  return (
    <aside
      className="wb-focus supply-focus"
      data-wb-slot="focus"
      aria-labelledby={headId}
    >
      <WbHead
        large
        id={headId}
        title={t("supply.overview.title")}
        count={
          lockedCount > 0
            ? t("supply.overview.running", {
                n: num(unlocked.length),
                m: num(data.boxes.length),
              })
            : undefined
        }
      />
      <dl className="supply-kpi">
        <div className="supply-kpi__item">
          <dt>{t("supply.overview.charge")}</dt>
          <dd className="supply-kpi__value arc-num">{Math.floor(charge)}%</dd>
          <dd className="supply-kpi__meter">
            <span
              className="arc-meter arc-meter--gold"
              role="progressbar"
              aria-label={t("supply.overview.charge")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(charge)}
              style={{ "--meter": `${charge}%` } as CSSProperties}
            >
              <span className="arc-meter__fill wb-meter-grow" />
            </span>
          </dd>
        </div>
        <div className="supply-kpi__item">
          <dt>{t("supply.overview.nextFull")}</dt>
          <dd className="arc-num">{nextFullText}</dd>
        </div>
      </dl>

      <div className="supply-ledger">
        {rows.length === 0 ? (
          <p className="supply-ledger__none">{t("home.supply.none")}</p>
        ) : (
          <>
            <div className="supply-ledger__head" aria-hidden>
              <span>{t("supply.overview.resource")}</span>
              <span>{t("supply.overview.claimable")}</span>
              <span>{t("supply.overview.daily")}</span>
            </div>
            <ul className="supply-ledger__list">
              {rows.map((r) => {
                const Icon = supplyIcon(r.kind)
                return (
                  <li
                    key={r.id}
                    className={[
                      "supply-ledger__row",
                      r.amount <= 0 && "is-empty",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    data-kind={r.kind}
                    data-preview={preview === r.id || undefined}
                  >
                    <span className="supply-ledger__res">
                      <span className="supply-ledger__icon" aria-hidden>
                        <Icon />
                      </span>
                      <span className="supply-ledger__label">
                        {supplyResourceLabel(r.id, r.label, locale)}
                      </span>
                    </span>
                    <span className="supply-ledger__amt">
                      <span className="arc-sr-only">
                        {t("supply.overview.claimable")}
                      </span>
                      ×<AnimatedNumber value={r.amount} />
                    </span>
                    <span className="supply-ledger__daily">
                      <span className="arc-sr-only">
                        {t("supply.overview.daily")}
                      </span>
                      <WbCount
                        text={perDayText}
                        n={
                          <AnimatedNumber
                            value={Math.round(r.perDay * 100)}
                            format={formatDailyCents}
                          />
                        }
                      />
                    </span>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>

      {/* 水印槽：表和 CTA 坞之间的弹性留白；槽太矮放不下时由容器查询藏起，绝不压字压按钮 */}
      <div className="supply-focus__slot" aria-hidden>
        <WbWatermark text={WB_THEMES.supply.watermark} />
      </div>

      <div className="supply-dock">
        {/* 在途时不用 disabled（会被压到半透明），改成 aria-busy + aria-disabled；
            仪式期间摘掉 is-hero，让呼吸让位给闪光和蓄能流光 */}
        <button
          ref={ctaRef}
          type="button"
          className={[
            "arc-btn arc-btn--claim arc-btn--lg supply-claim",
            !busy && "is-hero",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          disabled={!busy && !data.canClaim}
          onClick={() => {
            if (!busy) onClaim()
          }}
        >
          <GiOpenTreasureChest aria-hidden />
          {busy ? t("common.claiming") : t("common.claimAll")}
        </button>
        <p className="supply-dock__note">{t("supply.intro")}</p>
      </div>
    </aside>
  )
}

/**
 * 一条横向补给舱，三段栅格：专属色宝箱座 | 情报（名字 + 状态胶囊、摘要、4 段刻度进度槽 + 百分比、已攒 / 满仓时间 + 倾向芯片）| 等宽产出托盘。
 * 宝箱座里按真实蓄能从下往上铺一层半透明水位，满仓外圈脉冲环；收取仪式里 charging 宝箱座依次微震、进度槽提亮，
 * burst 从宝箱座中心炸开命中光环。锁着的舱用同一副骨架：虚线紫座 + 锁，进度换成解锁条件和满仓上限，托盘只作产出预览
 */
function SupplyBay({
  box,
  index,
  tone,
  focus,
  claim,
  claimOrder,
  burstOrder,
  burstSeq,
  lootFlash,
  preview,
}: {
  box: SupplyBoxView
  /** 在机库里的位置：供能波按它自上而下错开 60ms */
  index: number
  tone: BayTone
  /** 当前倾向（服务端快照）；null 是均衡 */
  focus: string | null
  claim?: "charging" | "burst"
  /** 在这次收取里排第几：微震错开 80ms */
  claimOrder: number
  /** 在这次开舱光环里排第几；-1 = 不参与 */
  burstOrder: number
  burstSeq: number
  lootFlash: LootFlash
  preview: string | null
}) {
  const t = useT()
  const locale = useLocale()
  const nameId = useId()
  const summaryId = useId()
  const name = supplyBoxName(box.id, box.name, locale)
  const summary = box.summary
    ? supplyBoxSummary(box.id, box.summary, locale)
    : ""
  const locked = box.locked
  const full = !locked && box.full
  const pct = locked ? 0 : chargeOf(box)
  const hasLoot = !locked && box.resources.some((r) => r.amount > 0)
  const state: BayState = locked
    ? "locked"
    : full
      ? "full"
      : hasLoot
        ? "ready"
        : "idle"
  const stateText = {
    locked: t("supply.locked"),
    full: t("supply.state.full"),
    ready: t("home.supply.canClaim"),
    idle: t("home.supply.gathering"),
  }[state]
  const stored = t("supply.stored", {
    h: formatHours(box.hours),
    cap: box.capHours,
  })
  const left = Math.max(0, box.capHours - box.hours)
  const focusRes =
    focus === null ? undefined : box.resources.find((r) => r.id === focus)
  const chip =
    focus === null
      ? t("supply.focus.balanced")
      : focusRes
        ? t("supply.chip.focus", {
            label: supplyResourceLabel(focusRes.id, focusRes.label, locale),
            p: box.focusSharePercent,
          })
        : t("supply.chip.excluded")

  const className = ["supply-bay", full && "is-full", locked && "is-locked"]
    .filter(Boolean)
    .join(" ")
  const style = {
    "--bay-pct": `${pct}%`,
    "--claim-delay": `${Math.min(claimOrder, 6) * 80}ms`,
  } as CSSProperties

  return (
    <article
      className={className}
      data-tone={tone}
      data-claim={claim}
      style={style}
      aria-labelledby={nameId}
      aria-describedby={summary ? summaryId : undefined}
    >
      {/* 宝箱座只是装饰：进度语义挂在情报段的进度槽上 */}
      <div
        className="supply-bay__seat"
        aria-hidden
        style={
          {
            "--supply-fill": `${pct}%`,
            "--burst-delay": `${Math.min(Math.max(burstOrder, 0), 4) * OPEN_GAP_MS}ms`,
          } as CSSProperties
        }
      >
        {locked ? <LuLock /> : <GiOpenTreasureChest />}
        {burstOrder >= 0 && (
          <HitBurst key={burstSeq} color="var(--bay-accent)" />
        )}
      </div>

      <div className="supply-bay__info">
        <div className="supply-bay__title">
          <h3 id={nameId} className="supply-bay__name" title={name}>
            {name}
          </h3>
          <span className="arc-pill supply-bay__state" data-state={state}>
            {locked ? (
              <LuLock aria-hidden />
            ) : (
              state !== "idle" && <i className="supply-bay__dot" aria-hidden />
            )}
            {stateText}
          </span>
        </div>
        {/* 原作者摘要不改字：按档位截成 2 / 1 行，全文挂 title 和 aria-describedby；没有摘要也占位，各舱情报段等高 */}
        <p
          id={summaryId}
          className="supply-bay__summary"
          title={summary || undefined}
        >
          {summary}
        </p>
        {locked ? (
          <p className="supply-bay__reason">
            {box.lockedReason
              ? supplyLockReason(box.lockedReason, locale)
              : t("supply.locked")}
          </p>
        ) : (
          <div className="supply-bay__gauge">
            <div
              className="supply-bay__meter"
              role="progressbar"
              aria-label={name}
              aria-valuemin={0}
              aria-valuemax={box.capHours}
              aria-valuenow={Math.min(box.hours, box.capHours)}
              aria-valuetext={
                full ? t("supply.full") : `${Math.floor(pct)}% · ${stored}`
              }
            >
              <span className="supply-bay__fill wb-meter-grow" />
            </div>
            <b className="supply-bay__pct arc-num" aria-hidden>
              {Math.floor(pct)}
              <small>%</small>
            </b>
          </div>
        )}
        <div className="supply-bay__meta">
          <span className="supply-bay__eta arc-num">
            {locked ? (
              t("supply.cap", { cap: box.capHours })
            ) : full ? (
              t("supply.full")
            ) : (
              <>
                {stored}
                {" · "}
                {left < 1
                  ? t("supply.etaSoon")
                  : t("supply.eta", { h: formatLeft(left) })}
              </>
            )}
          </span>
          {!locked && (
            <span
              className="arc-pill supply-bay__chip"
              data-on={focusRes ? "" : undefined}
            >
              {chip}
            </span>
          )}
        </div>
      </div>

      {/* 托盘：本舱资源一律横向等分（2 种 2 等分、3 种 3 等分），不出现 2+1；各舱托盘左右边线对齐 */}
      <ul className="supply-tray">
        {box.resources.map((r) => {
          const Icon = supplyIcon(r.kind)
          const ready = !locked && r.amount > 0
          const daily = formatDaily(r.perDay)
          return (
            <li
              key={r.id}
              className={[
                "supply-tray__item",
                ready && "is-ready",
                !locked && focus === r.id && "is-focus",
              ]
                .filter(Boolean)
                .join(" ")}
              data-kind={r.kind}
              data-preview={(!locked && preview === r.id) || undefined}
            >
              {!locked && lootFlash?.id === r.id && (
                <span
                  key={lootFlash.seq}
                  className="supply-tray__flash"
                  style={
                    { "--flash-delay": `${index * 60}ms` } as CSSProperties
                  }
                  aria-hidden
                />
              )}
              <span className="supply-tray__icon" aria-hidden>
                <Icon />
              </span>
              <span className="supply-tray__label">
                {supplyResourceLabel(r.id, r.label, locale)}
              </span>
              <b className="supply-tray__amt arc-num">
                {locked ? "—" : ready ? `×${num(r.amount)}` : t("supply.none")}
              </b>
              {/* 占比放进单独的 span：格子太窄时只在视觉上收起（读屏照读），全文挂 title */}
              <span
                className="supply-tray__rate arc-num"
                title={t("supply.perDayShare", {
                  n: daily,
                  p: r.sharePercent,
                })}
              >
                {t("supply.perDay", { n: daily })}
                <span className="supply-tray__share">
                  {` · ${r.sharePercent}%`}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
