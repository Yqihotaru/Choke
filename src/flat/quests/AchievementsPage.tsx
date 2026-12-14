import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react"
import { GiTrophyCup } from "react-icons/gi"
import { LuLock, LuTriangleAlert } from "react-icons/lu"

import { useFlat } from "@/flat/context"
import { FLAT_ROUTES, navigate } from "@/flat/router"
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { cue } from "@/flat/ui/cue"
import {
  prefersReducedMotion,
  restartAttr,
  useFlipList,
  usePhaseSwitch,
  useReducedMotion,
  useSlidingIndicator,
  type SwitchPhase,
} from "@/flat/ui/motion"
import { WbCount, WbHead, WbWatermark } from "@/flat/ui/Workbench"
import { WB_THEMES } from "@/flat/ui/workbenchThemes"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { questGroup, questName } from "@/i18n/quests"
import { featureLockHint, featureLockTag } from "@/tutorial/unlocks"
import type { QuestView } from "@choke/shared/quests"

import { useQuestActions, type QuestActions } from "./actions"
import { DailyTabs, useDailyHandoff } from "./DailyHead"
import { queueSlotJump, takeQueuedQuest } from "./jump"
import { QuestRow, compareQuests } from "./QuestRow"
import { refreshQuests, refreshQuestsUnlessPending, useQuests } from "./store"

import "./quests.css"

const num = (value: number) => value.toLocaleString("en-US")

const ALL_GROUP = "__all__"
const NO_QUESTS: readonly QuestView[] = []
const OTHER_GROUP = "其他"

/* 领取的编排（毫秒，R = 领取回包、总览刷新回来、卡片变成已领的那一刻）：
   单领：「已领」章在待领取台上落印 420ms + 确认停顿 220ms = 640ms 后放开，卡片 FLIP 飞进奖杯柜、落地换成小牌；
   R+250 频谱里对应的刻度从斜纹翻成实心并放一圈微光；stamp 300、claim 440。
   一键全领：当前分类里刚领的卡按 DOM 顺序每 60ms 落一枚（前 12 张，再往后直接变已领），频谱刻度按同样顺序依次点亮，
   stamp 音最多 8 声，收尾 star；min(n, 12) × 60 + 640 后整板 FLIP。停顿期间按 Esc 或切分类，立刻放开 */
const STAMP_GAP_MS = 60
const STAMP_MAX = 12
const STAMP_SFX_AT = 300
const STAMP_SFX_MAX = 8
const SINGLE_CLAIM_SFX_AT = 440
const STAR_AFTER_MS = 160
const HOLD_MS = 640
/** 频谱刻度在落章那一刻翻绿（QuestRow 的「已领」章约 250ms 落定） */
const LIT_AT_MS = 250
/** 减弱动效：不停顿、不 FLIP，直接进奖杯柜 */
const REDUCED_CLEAR_MS = 400
/** 飞进奖杯柜的小牌：落地淡入的窗口 */
const LANDING_MS = 700
/** 分类切换：旧卡先退 180ms，再按新分类重挂浮起 */
const GROUP_EXIT_MS = 180
/** 卡片逐张浮起的窗口：盖住首访 760ms 的等待 + 最长错峰；过了就摘掉，之后 FLIP 移动节点时不会重放进场 */
const ENTER_WINDOW_MS = 1800
/** 从任务页里程碑直链过来：等两栏进场放完再把那张卡滚进视野、闪框 */
const QUEUED_JUMP_DELAY_MS = 480

type ClaimMode = "single" | "all"

const groupOf = (quest: QuestView) => quest.group ?? OTHER_GROUP

interface QuestGroup {
  title: string
  /** 服务端给的顺序（频谱刻度按它排，领取前后位置不动） */
  quests: QuestView[]
  claimable: number
  claimed: number
}

/** 成就按 group 分类，类的先后与类内顺序都照服务端给的出现顺序 */
function groupQuests(quests: readonly QuestView[]): QuestGroup[] {
  const groups = new Map<string, QuestGroup>()
  for (const quest of quests) {
    const title = groupOf(quest)
    let group = groups.get(title)
    if (!group) {
      group = { title, quests: [], claimable: 0, claimed: 0 }
      groups.set(title, group)
    }
    group.quests.push(quest)
    if (quest.claimable) group.claimable += 1
    if (quest.claimed) group.claimed += 1
  }
  return [...groups.values()]
}

interface Tiers {
  /** 待领取（停顿期间刚领的也先钉在这里落印） */
  ready: QuestView[]
  /** 进行中：按分类分栏，栏内离完成越近越靠前 */
  active: { title: string; quests: QuestView[] }[]
  /** 已达成 */
  done: QuestView[]
}

/** 按状态分三层；pinned 里的（刚领、还在停顿确认的）继续留在待领取层，放开后再 FLIP 进奖杯柜 */
function buildTiers(
  quests: readonly QuestView[],
  group: string,
  pinned: ReadonlySet<string> | null
): Tiers {
  const ready: QuestView[] = []
  const done: QuestView[] = []
  const active = new Map<string, QuestView[]>()
  for (const quest of quests) {
    if (group !== ALL_GROUP && groupOf(quest) !== group) continue
    if (quest.claimable || pinned?.has(quest.id)) ready.push(quest)
    else if (quest.claimed) done.push(quest)
    else {
      const list = active.get(groupOf(quest))
      if (list) list.push(quest)
      else active.set(groupOf(quest), [quest])
    }
  }
  return {
    ready,
    done,
    active: [...active].map(([title, list]) => ({
      title,
      quests: list.sort(compareQuests),
    })),
  }
}

interface ClaimPlan {
  /** 停顿多久再放开 */
  ms: number
  /** 当前分类里看得见的刚领的卡有几张（瀑布音、收尾音按它排） */
  shown: number
  mode: ClaimMode
}

interface Hold extends ClaimPlan {
  /** 停顿期间钉在待领取层的 id（含上一轮还没放开的）；减弱动效时不钉 */
  pinned: readonly string[]
  /** 这一轮刚从「可领」变成「已领」的 id：落印、频谱点亮、音效按它排 */
  fresh: readonly string[]
}

/**
 * 领取之后先停一会儿：有 id 从「可领」变成「已领」时，卡片内容立即换成已领态（落印），
 * 但还钉在待领取层，plan 给的 ms 之后再放开，交给分层重排、FLIP 飞进奖杯柜。
 * 停顿期间又领了一张就续上（上一轮的继续钉着，不再重演落印）；开了减弱动效就不停顿。
 * release() 立刻放开（Esc、切分类）；landed 是刚放开、正在落地的那批 id
 */
function useHeldClaims(
  quests: readonly QuestView[],
  plan: (fresh: readonly string[]) => ClaimPlan
) {
  const reduced = useReducedMotion()
  const [prev, setPrev] = useState(quests)
  const [hold, setHold] = useState<Hold | null>(null)
  const [prevHold, setPrevHold] = useState<Hold | null>(null)
  const [landed, setLanded] = useState<readonly string[] | null>(null)
  if (prev !== quests) {
    setPrev(quests)
    const was = new Map(prev.map((q) => [q.id, q]))
    const fresh = quests
      .filter((q) => q.claimed && was.get(q.id)?.claimable)
      .map((q) => q.id)
    if (fresh.length > 0) {
      const next = plan(fresh)
      const carried = hold
        ? hold.pinned.filter((id) => !fresh.includes(id))
        : []
      setHold({
        ...next,
        ms: reduced ? REDUCED_CLEAR_MS : next.ms,
        pinned: reduced ? [] : [...carried, ...fresh],
        fresh,
      })
    }
  }
  if (prevHold !== hold) {
    setPrevHold(hold)
    if (!hold && prevHold && prevHold.pinned.length > 0)
      setLanded(prevHold.pinned)
  }

  useEffect(() => {
    if (!hold) return
    const timer = window.setTimeout(() => setHold(null), hold.ms)
    return () => window.clearTimeout(timer)
  }, [hold])
  useEffect(() => {
    if (!landed) return
    const timer = window.setTimeout(() => setLanded(null), LANDING_MS)
    return () => window.clearTimeout(timer)
  }, [landed])

  const release = useCallback(() => setHold(null), [])
  return { hold, release, landed }
}

/**
 * 成就页：远征工作台的琥珀色页，和任务页互为左右镜像。顶上是同位同形的无框大字页签行；
 * 下面通高齐平的双栏：左边常驻的荣誉控制台（总进度、47 根成就频谱、注水分类导览、一键领取），
 * 右边分层徽章墙（待领取奖杯台 → 进行中行卡 → 已达成小牌），在栏内独立滚动。
 * DOM 顺序 = 视觉顺序：键盘先到导览和一键领取，再进墙。
 * 领取的落印、光环、音效、重排都由页面编排，所以动作 hook 走 quiet（提示条只显示文字）
 */
export function AchievementsPage() {
  const { progress } = useFlat()
  const t = useT()
  const locale = useLocale()
  const { data, error } = useQuests()
  const actions = useQuestActions({ quiet: true })
  const handoff = useDailyHandoff("achievements")
  const consoleId = useId()
  const wallId = useId()
  const [retrying, setRetrying] = useState(false)
  const [activeGroup, setActiveGroup] = useState<string>(ALL_GROUP)
  /** 切过分类：之后徽章墙重挂时立刻逐张浮起，不再等页面进场的延迟 */
  const [switched, setSwitched] = useState(false)
  const [mode, setMode] = useState<ClaimMode>("single")
  /** 任务页签到里程碑直链带过来的成就 id（挂载时取一次） */
  const [queued, setQueued] = useState(takeQueuedQuest)
  const ctaRef = useRef<HTMLButtonElement>(null)
  const spectrumRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const lock = featureLockHint("quests", progress)
  const lockTag = lock !== null ? featureLockTag("quests", progress) : null

  useEffect(() => {
    void refreshQuestsUnlessPending()
  }, [])

  const quests = data?.quests ?? NO_QUESTS
  const groups = useMemo(() => groupQuests(quests), [quests])
  const resolvedGroup =
    activeGroup === ALL_GROUP || groups.some((g) => g.title === activeGroup)
      ? activeGroup
      : ALL_GROUP
  const { shown: shownGroup, phase } = usePhaseSwitch(
    resolvedGroup,
    GROUP_EXIT_MS
  )

  const { hold, release, landed } = useHeldClaims(quests, (fresh) => {
    const shown =
      shownGroup === ALL_GROUP
        ? fresh.length
        : fresh.filter((id) => {
            const quest = quests.find((q) => q.id === id)
            return quest !== undefined && groupOf(quest) === shownGroup
          }).length
    return {
      mode,
      shown,
      ms:
        mode === "all"
          ? Math.min(shown, STAMP_MAX) * STAMP_GAP_MS + HOLD_MS
          : HOLD_MS,
    }
  })
  const tiers = useMemo(
    () =>
      buildTiers(
        quests,
        shownGroup,
        hold && hold.pinned.length > 0 ? new Set(hold.pinned) : null
      ),
    [quests, shownGroup, hold]
  )

  // 刚领的卡按待领取台上的 DOM 顺序错峰落印：前 12 张每张晚 60ms，再往后直接是已领态
  const stamps = new Map<string, number>()
  // 频谱刻度跟着落印的顺序依次点亮；不在当前分类里的接在后面
  const lit = new Map<string, number>()
  if (hold) {
    const fresh = new Set(hold.fresh)
    let index = 0
    for (const quest of tiers.ready) {
      if (!fresh.has(quest.id)) continue
      if (index < STAMP_MAX) stamps.set(quest.id, index * STAMP_GAP_MS)
      index += 1
    }
    let order = 0
    for (const id of [
      ...stamps.keys(),
      ...hold.fresh.filter((id) => !stamps.has(id)),
    ]) {
      lit.set(id, LIT_AT_MS + Math.min(order, STAMP_MAX) * STAMP_GAP_MS)
      order += 1
    }
  }

  // 音效在回包那一刻一次排好（cue 走音频时钟）；减弱动效只留一声 claim
  useEffect(() => {
    if (!hold) return
    if (prefersReducedMotion()) {
      cue("claim")
      return
    }
    if (hold.mode === "single") {
      cue("stamp", STAMP_SFX_AT)
      cue("claim", SINGLE_CLAIM_SFX_AT)
      return
    }
    const voiced = Math.min(hold.shown, STAMP_SFX_MAX)
    for (let i = 0; i < voiced; i += 1)
      cue("stamp", STAMP_SFX_AT + i * STAMP_GAP_MS)
    // 当前分类里一张都没领到（领到的都在别的分类）：只出一声确认
    if (voiced > 0)
      cue("star", STAMP_SFX_AT + voiced * STAMP_GAP_MS + STAR_AFTER_MS)
    else cue("claim")
    restartAttr(spectrumRef.current, "data-sheen")
  }, [hold])

  // 停顿确认期间按 Esc：立刻放开
  useEffect(() => {
    if (!hold || hold.pinned.length === 0) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") release()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [hold, release])

  // 从任务页里程碑直链过来：把那张卡滚进墙的视野中间，闪一下框，焦点落到它的按钮上
  useEffect(() => {
    if (!queued || data === null) return
    const timer = window.setTimeout(() => {
      setQueued(null)
      const card = document.querySelector<HTMLElement>(
        `.ach-wall [data-quest-id="${CSS.escape(queued)}"]`
      )
      if (!card) return
      card.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      })
      card.classList.remove("is-slot-ping")
      void card.offsetWidth
      card.classList.add("is-slot-ping")
      window.setTimeout(() => card.classList.remove("is-slot-ping"), 1100)
      card
        .querySelector<HTMLElement>("button:not(:disabled), a[href]")
        ?.focus({ preventScroll: true })
    }, QUEUED_JUMP_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [queued, data])

  useSlidingIndicator(navRef, '[aria-selected="true"]')

  const pickGroup = (group: string) => {
    release()
    setSwitched(true)
    setActiveGroup(group)
  }

  // 导览是竖排页签：上下（窄屏横排时左右）方向键切换并移焦，Home / End 到两头
  const onNavKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const ids = [ALL_GROUP, ...groups.map((g) => g.title)]
    const at = ids.indexOf(resolvedGroup)
    let next: number
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        next = (at + 1) % ids.length
        break
      case "ArrowUp":
      case "ArrowLeft":
        next = (at - 1 + ids.length) % ids.length
        break
      case "Home":
        next = 0
        break
      case "End":
        next = ids.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const id = ids[next]!
    pickGroup(id)
    navRef.current
      ?.querySelector<HTMLElement>(`[data-group="${CSS.escape(id)}"]`)
      ?.focus()
  }

  // 签到 / 打歌类成就的「前往」：要去的板在任务页上。记下来再换页，到了任务页再滚过去
  const goQuests = useCallback((slotId: string) => {
    queueSlotJump(slotId)
    navigate(FLAT_ROUTES.quests)
  }, [])

  const retry = () => {
    setRetrying(true)
    void refreshQuests().then(() => setRetrying(false))
  }

  const claimable = data?.claimable ?? 0
  const claimingAll = actions.busy === "claim-all"
  const onClaimAll = () => {
    if (actions.busy !== null || claimable === 0) return
    restartAttr(ctaRef.current, "data-flash")
    cue("charge")
    setMode("all")
    void actions.claimAll()
  }
  // 单领也要记下「这是单领」：落印、停顿、音效按单领编排
  const rowActions: QuestActions = {
    ...actions,
    claimQuest: (questId) => {
      setMode("single")
      return actions.claimQuest(questId)
    },
  }

  // 「已达成」按已领取 + 待领取算，不然会出现「已达成 0/47」旁边却「一键领取 8 项」
  let totalDone = 0
  for (const q of quests) if (q.claimed || q.claimable) totalDone += 1
  const total = quests.length
  const groupName = (title: string) =>
    title === ALL_GROUP ? t("achievements.all") : questGroup(title, locale)

  return (
    <section
      className="arc-page wb-page achievements-page"
      data-wb="achievements"
      aria-label={t("nav.achievements")}
    >
      <h1 className="arc-sr-only">{t("achievements.title")}</h1>
      <DailyTabs current="achievements" claimable={claimable} hold={handoff} />

      {lock !== null ? (
        <div className="arc-lock" role="status" data-wb-slot="main">
          <span className="arc-empty__icon" aria-hidden>
            <LuLock />
          </span>
          {lockTag && (
            <span className="arc-pill arc-pill--purple">
              <LuLock aria-hidden />
              {lockTag}
            </span>
          )}
          <p className="arc-empty__title">{lock}</p>
        </div>
      ) : data === null && error !== null ? (
        <div className="arc-empty" role="alert" data-wb-slot="main">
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
      ) : data === null ? (
        <div
          className="arc-empty"
          role="status"
          aria-live="polite"
          data-wb-slot="main"
        >
          <span className="arc-empty__icon" aria-hidden>
            <GiTrophyCup />
          </span>
          <p className="arc-empty__title">{t("achievements.loading")}</p>
        </div>
      ) : (
        <div className="daily-board">
          {/* 荣誉控制台：常驻，不随墙滚动 */}
          <section
            className="wb-zone ach-console"
            data-wb-slot="aux"
            aria-labelledby={consoleId}
          >
            {/* 巨幅水印压在一键领取上方的空带里（right 16 / bottom 72），不和按钮重叠 */}
            <WbWatermark text={WB_THEMES.achievements.watermark} />
            <WbHead
              id={consoleId}
              title={t("achievements.consoleTitle")}
              count={
                <WbCount
                  text={t("achievements.reached", {
                    n: "{n}",
                    total: num(total),
                  })}
                  n={<AnimatedNumber value={totalDone} />}
                />
              }
            />

            {/* 成就频谱：一根刻度一条成就，按分类成簇；鼠标点簇等于点导览（键盘走下面的导览） */}
            <div ref={spectrumRef} className="ach-spectrum" aria-hidden>
              {groups.map((group) => (
                <button
                  key={group.title}
                  type="button"
                  tabIndex={-1}
                  className="ach-spectrum__cluster"
                  data-active={resolvedGroup === group.title ? "" : undefined}
                  data-sfx="toggle"
                  style={{ "--n": group.quests.length } as CSSProperties}
                  onClick={() => pickGroup(group.title)}
                >
                  {group.quests.map((quest) => {
                    const state = quest.claimed
                      ? "claimed"
                      : quest.claimable
                        ? "ready"
                        : "todo"
                    const delay = lit.get(quest.id)
                    return (
                      <span
                        key={quest.id}
                        className="ach-spectrum__tick"
                        data-state={state}
                        data-lit={delay !== undefined ? "" : undefined}
                        title={
                          quest.secret
                            ? quest.name
                            : `${questName(quest.id, quest.name, locale)} · ${num(Math.min(quest.progress, quest.target))}/${num(quest.target)}`
                        }
                        style={
                          {
                            "--h": Math.min(1, quest.progress / quest.target),
                            ...(delay !== undefined
                              ? { "--lit-delay": `${delay}ms` }
                              : null),
                          } as CSSProperties
                        }
                      />
                    )
                  })}
                </button>
              ))}
            </div>

            {/* 竖排分类导览：底色按完成度从左往右注水，选中行整圈琥珀描边（滑动指示件） */}
            <div
              ref={navRef}
              className="ach-nav"
              role="tablist"
              aria-orientation="vertical"
              aria-label={t("achievements.tabsAria")}
              onKeyDown={onNavKey}
            >
              {[
                {
                  title: ALL_GROUP,
                  done: totalDone,
                  total,
                  ready: 0,
                },
                ...groups.map((group) => ({
                  title: group.title,
                  done: group.claimed + group.claimable,
                  total: group.quests.length,
                  ready: group.claimable,
                })),
              ].map((row) => {
                const selected = resolvedGroup === row.title
                return (
                  <button
                    key={row.title}
                    type="button"
                    role="tab"
                    className="ach-nav__row"
                    data-group={row.title}
                    aria-selected={selected}
                    aria-controls={wallId}
                    tabIndex={selected ? 0 : -1}
                    data-sfx="toggle"
                    style={
                      {
                        "--fill": row.total > 0 ? row.done / row.total : 0,
                      } as CSSProperties
                    }
                    onClick={() => pickGroup(row.title)}
                  >
                    <span className="ach-nav__name">
                      {groupName(row.title)}
                    </span>
                    <span className="ach-nav__count arc-num">
                      {row.done}/{row.total}
                    </span>
                    {/* 「全部」不挂 +N：全屏的可领总数只在页签和一键领取上说 */}
                    {row.ready > 0 && (
                      <span className="ach-nav__badge arc-num">
                        +{row.ready}
                      </span>
                    )}
                  </button>
                )
              })}
              <span className="wb-indicator ach-nav__ind" aria-hidden />
            </div>

            {/* 在途时不用 disabled（会压到半透明），改成 aria-busy + aria-disabled；
                在途期间摘掉 is-hero，让呼吸让位给闪光和蓄能流光 */}
            <button
              ref={ctaRef}
              type="button"
              className={[
                "arc-btn arc-btn--lg ach-console__cta",
                (claimable > 0 || claimingAll) && "arc-btn--claim",
                claimable > 0 && actions.busy === null && "is-hero",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={
                !claimingAll && (claimable === 0 || actions.busy !== null)
              }
              aria-busy={claimingAll || undefined}
              aria-disabled={claimingAll || undefined}
              onClick={onClaimAll}
            >
              {claimingAll
                ? t("common.claiming")
                : claimable > 0
                  ? t("achievements.claimCount", { n: num(claimable) })
                  : t("achievements.nothingToClaim")}
            </button>
          </section>

          {/* 分层徽章墙：栏内独立滚动 */}
          <section
            className="wb-zone ach-wall"
            id={wallId}
            role="tabpanel"
            aria-label={`${t("achievements.listAria")} · ${groupName(resolvedGroup)}`}
            data-wb-slot="main"
          >
            <AchievementsWall
              key={shownGroup}
              tiers={tiers}
              showGroups={shownGroup === ALL_GROUP}
              phase={phase}
              enter={switched ? "switch" : "page"}
              holding={hold !== null}
              stamps={stamps}
              landed={landed}
              actions={rowActions}
              onJump={goQuests}
              signedToday={data.signIn.signedToday}
            />
          </section>
        </div>
      )}
    </section>
  )
}

/**
 * 分层徽章墙（按分类重挂：key = 正在显示的分类，滚动位置也跟着回到顶上）。
 * 待领取用竖排奖杯台、进行中用紧凑行卡、已达成用压暗小牌，三档体量依次递减。
 * 换分类时旧卡先退（data-phase="exiting"），重挂后逐张浮起；领取后的分层重排用 FLIP 补位（WAAPI，无 fill）。
 * 逐张浮起只在挂载后的一小段窗口里生效：之后重排移动 DOM 节点时，不会把进场动画再放一遍
 */
function AchievementsWall({
  tiers,
  showGroups,
  phase,
  enter,
  holding,
  stamps,
  landed,
  actions,
  onJump,
  signedToday,
}: {
  tiers: Tiers
  /** 「全部」视图：进行中按分类分栏、挂分类小标题；单个分类时导览上已经写着 */
  showGroups: boolean
  phase: SwitchPhase
  /** page：随页面进场（等页签和首访延迟）；switch：切分类后的重挂，立刻浮起 */
  enter: "page" | "switch"
  /** 正在落印 / 停顿：进场窗口立刻收掉 */
  holding: boolean
  stamps: ReadonlyMap<string, number>
  landed: readonly string[] | null
  actions: QuestActions
  onJump: (slotId: string) => void
  signedToday: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const ref = useRef<HTMLDivElement>(null)
  const [entering, setEntering] = useState(true)
  // 一领就收掉进场窗口：落印、FLIP 移动节点时不能再叠进场动画
  if (holding && entering) setEntering(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setEntering(false), ENTER_WINDOW_MS)
    return () => window.clearTimeout(timer)
  }, [])
  useFlipList(ref, {
    selector: "[data-quest-id]",
    idAttribute: "data-quest-id",
    duration: 420,
  })

  const empty =
    tiers.ready.length + tiers.active.length + tiers.done.length === 0
  const row = (quest: QuestView, variant: "podium" | "row" | "tile") => (
    <QuestRow
      key={quest.id}
      quest={quest}
      actions={actions}
      onJump={onJump}
      signedToday={signedToday}
      variant={variant}
      stampDelay={stamps.get(quest.id)}
      landing={variant === "tile" && (landed?.includes(quest.id) ?? false)}
    />
  )
  // 进场错峰按层排：待领取（有的话）是第 0 层，进行中各栏依次往后，奖杯柜最后（封顶 4）
  const activeAt = tiers.ready.length > 0 ? 1 : 0

  return (
    <div className="ach-wall__scroll">
      {empty ? (
        <div className="arc-empty" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <GiTrophyCup />
          </span>
          <p className="arc-empty__title">{t("achievements.empty")}</p>
        </div>
      ) : (
        <div
          ref={ref}
          className="ach-board"
          data-phase={phase}
          data-enter={entering ? enter : undefined}
        >
          {tiers.ready.length > 0 && (
            <section
              className="ach-group ach-tier"
              data-tier="ready"
              style={{ "--g": 0 } as CSSProperties}
            >
              <WbHead title={t("achievements.tierReady")} />
              <ul className="ach-grid">
                {tiers.ready.map((quest) => row(quest, "podium"))}
              </ul>
            </section>
          )}
          {tiers.active.map((group, index) => (
            <section
              key={group.title}
              className="ach-group ach-tier"
              data-tier="active"
              style={{ "--g": Math.min(activeAt + index, 4) } as CSSProperties}
            >
              <WbHead
                title={
                  showGroups
                    ? t("achievements.tierActiveGroup", {
                        group: questGroup(group.title, locale),
                      })
                    : t("achievements.tierActive")
                }
              />
              <ul className="ach-grid">
                {group.quests.map((quest) => row(quest, "row"))}
              </ul>
            </section>
          ))}
          {tiers.done.length > 0 && (
            <section
              className="ach-group ach-tier"
              data-tier="done"
              style={
                {
                  "--g": Math.min(activeAt + tiers.active.length, 4),
                } as CSSProperties
              }
            >
              <WbHead
                title={t("achievements.tierDone")}
                count={<b className="arc-num">{num(tiers.done.length)}</b>}
              />
              <ul className="ach-grid">
                {tiers.done.map((quest) => row(quest, "tile"))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
