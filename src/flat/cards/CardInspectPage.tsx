import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import { formatPublicId } from "@/lib/publicId"
import {
  LuArrowLeft,
  LuCheck,
  LuCopy,
  LuExternalLink,
  LuLink2,
  LuLock,
  LuLockOpen,
  LuPlus,
  LuRecycle,
  LuRotateCw,
  LuStar,
  LuTrash2,
} from "react-icons/lu"

import {
  JOB_COLOR,
  JOB_LABEL,
  formatNo,
  serialTierClass,
} from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { holoEffectText, type HoloEffect } from "@/card/holo/effects"
import {
  constellationShardCost,
  MARKET_MAX_PRICE,
  essenceOf,
} from "@/card/economy"
import { CardStatsBars } from "@/desk/panels/cards/CardStatsBars"
import { showAchievementToast } from "@/components/achievement-toast/store"
import { HoverTip } from "@/components/HoverTip"
import { CardConstellationPanel } from "./CardConstellationPanel"
import { CardFoilPanel } from "./CardFoilPanel"
import { CardLevelPanel } from "./CardLevelPanel"
import { CardSkillsPanel } from "./CardSkillsPanel"
import { CardTraitPanel } from "./CardTraitPanel"
import { FoldMore } from "./Collapse"
import { InteractiveCardStage } from "./InteractiveCardStage"
import { findConstellationMaterial } from "./constellation-materials"
import {
  ApiError,
  ascendCard,
  buyModChipListing,
  dismantleCard,
  dismantleModChip,
  enhanceCard,
  fetchCardByUuid,
  CARD_PAGE_SIZE,
  fetchMe,
  fetchModChipListings,
  fetchModChips,
  fetchRecycleQuota,
  fetchSkillRerollInfo,
  fetchUserCards,
  listMarketCard,
  markUserCards,
  recycleCardsBatch,
  rerollCardSkill,
  setModSlots,
  switchCardSubJob,
  toFace,
  unlockCardSubJob,
  unlistModChip,
  upgradeModChip,
  type ApiUserCard,
  type ItemWallet,
  type PublicCardDetail,
  type RecycleQuota,
  type SkillRerollInfo,
} from "@/desk/session/api"
import { emitDeskData } from "@/desk/session/events"
import { Link } from "@/flat/Link"
import { FlatContext } from "@/flat/context"
import { FLAT_ROUTES, OWN_LISTINGS_PATH, TRADES_PATH, goBackOr, matchCardUuid, navigate, useRoutePath } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { useT, type MessageKey } from "@/i18n/messages"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { emitTutorialEvent } from "@/tutorial/events"
import {
  defaultListingPrice,
  marketListingFees,
  marketTradeTax,
  npcRecycleValue,
} from "@choke/shared/economy"
import { SHARDS_PER_DISMANTLE, shardItemId } from "@choke/shared/items"
import { MARKET_ENABLED, MOD_SYSTEM_ENABLED } from "@choke/shared/feature-flags"
import {
  MOD_SLOT_COUNT,
  SUB_STATS,
  SUB_STAT_CARD_CAP,
  SYNERGIES,
  activeSynergies,
  chipSubValue,
  subStatTotals,
} from "@choke/shared/mod-chips/rules"
import type { ModChipListingView, ModChipView } from "@choke/shared/mod-chips/view"
import { isHeroCardId, constellationCap, refundExpOf } from "@choke/shared/progression"
import {
  SUB_JOBS,
  defaultSubJobFor,
  isSubJobOf,
  subJobUnlockCost,
  subJobsFor,
  type SubJob,
} from "@choke/shared/sub-jobs"

import { formatHistoryEntry } from "./history-label"

import "./card-inspect.css"

const SUB_STAT_LABEL: Record<string, string> = {
  atk: "攻击",
  int: "智力",
  def: "防御",
  hp: "生命",
  crit: "暴击率",
  critDmg: "暴击伤害",
  upkeep: "回合维护",
  interrupt: "打断",
  pen: "穿透",
}

const MOD_NAME: Record<string, string> = {
  DT: "加速",
  HD: "隐匿",
  HR: "高压",
  EZ: "宽松",
  NF: "兜底",
  SD: "赌狗",
  FL: "聚光",
}

function chipLabel(chip: ModChipView): string {
  return `${chip.kind} ${MOD_NAME[chip.kind] ?? ""} · ${"★".repeat(chip.stars)} · Lv.${chip.level}/${chip.maxLevel}${chip.bound ? " · 绑定" : ""}`
}

/** 操作失败提示贴在哪一块：left 档案区按钮、subjob 子职业、level 升级与注入、foil 闪卡、constellation 命座、skill 技能、mod 芯片、market 挂牌 */
type ErrorScope = "left" | "subjob" | "level" | "foil" | "constellation" | "skill" | "mod" | "market"
type OwnerExtra = "wallet" | "materials" | "skills"
type StaleExtras = Partial<Record<OwnerExtra, "loading" | "error">>
const LOADING_EXTRAS: StaleExtras = { wallet: "loading", materials: "loading", skills: "loading" }
const RECYCLE_SKIP_REASON: Partial<Record<string, MessageKey>> = {
  card_protected: "album.reason.protected",
  card_listed: "album.reason.listed",
  in_expedition: "album.reason.busy",
}

interface MaterialSnapshot {
  rows: ApiUserCard[]
  status: "ready" | "limited"
}

interface ActionFailure {
  scope: ErrorScope
  text: string
  /** 接口错误码：出征中、挂单中这类有明确去处的错误，提示后面带一个入口 */
  code?: string
}

function failure(scope: ErrorScope, err: unknown, fallback: string): ActionFailure {
  return {
    scope,
    text: err instanceof Error ? err.message : fallback,
    code: err instanceof ApiError ? err.code : undefined,
  }
}

/** 按错误码给出下一步去哪：note 补一句说明，links 是入口 */
const FAILURE_NEXT: Record<string, { note?: string; links: { to: string; label: string }[] }> = {
  in_expedition: { links: [{ to: FLAT_ROUTES.expedition, label: "去看远征" }] },
  // 公开市场挂单和私下交易锁卡，服务端都报 card_listed、分不出来，两个入口都给；市场关闭时入口也进不去，不给
  card_listed: MARKET_ENABLED
    ? {
        note: "这张卡可能挂在公开市场，也可能在一笔待处理的私下交易里。",
        links: [
          { to: OWN_LISTINGS_PATH, label: "去我的挂单" },
          { to: TRADES_PATH, label: "去私下交易" },
        ],
      }
    : { links: [] },
  // 芯片挂单不在市场页里，就在芯片弹窗下面的「挂单中的芯片」里下架
  chip_listed: MOD_SYSTEM_ENABLED && MARKET_ENABLED
    ? { note: "挂单中的芯片可以在芯片弹窗下方「挂单中的芯片」里下架。", links: [] }
    : { links: [] },
}

export function CardInspectPage({ guest = false }: { guest?: boolean }) {
  const uuid = matchCardUuid(useRoutePath())
  // 切换卡牌时清空材料选择和待确认操作，旧卡的回包只属于旧实例。
  return <CardInspect key={uuid} uuid={uuid} guest={guest} />
}

function CardInspect({ uuid, guest }: { uuid: string | null; guest: boolean }) {
  const t = useT()
  // 游客看公开卡时外面没有扁平外壳，不能用 useFlat()
  const shell = useContext(FlatContext)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const stillViewingCard = () => mounted.current && matchCardUuid(window.location.pathname) === uuid
  // 从哪来回哪去；直接打开链接、刷新过的没有来处，回卡册
  const goBack = () => {
    if (guest) window.location.assign("/home")
    else goBackOr(FLAT_ROUTES.album)
  }
  const [data, setData] = useState<PublicCardDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setBusy] = useState<string | null>(null)
  const busy = loading || error ? "refresh" : pending
  const [revision, setRevision] = useState(0)
  // 操作失败的提示：贴在对应操作区下面，不用全页横幅。成功不提示，界面上数字变了就是反馈
  const [actionError, setActionError] = useState<ActionFailure | null>(null)
  const errorOf = (scope: ErrorScope) => {
    if (actionError?.scope !== scope) return null
    const next = actionError.code && !guest ? FAILURE_NEXT[actionError.code] : undefined
    return (
      <p className="card-inspect__error" role="alert">
        {actionError.text}
        {next?.note && <> {next.note}</>}
        {next?.links.map((link, index) => (
          <Fragment key={link.to}>
            {index === 0 ? " " : " · "}
            <Link to={link.to}>{link.label}</Link>
          </Fragment>
        ))}
      </p>
    )
  }
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedUuid, setCopiedUuid] = useState(false)
  const [flipped, setFlipped] = useState(false)
  // 图鉴里的「试穿」：只改前端显示，记着是给哪张卡试的，换卡后自然失效
  const [preview, setPreview] = useState<{ userCardId: number; effect: HoloEffect } | null>(null)

  // 主人操作所需的补充信息
  const [wallet, setWallet] = useState<{
    coins: number
    essence: number
    expPool: number
    items: ItemWallet
  } | null>(null)
  const ownerExtras = useRef<AbortController | null>(null)
  const [{ stale, previousResonance }, setExtrasRead] = useState<{
    stale: StaleExtras
    previousResonance: PublicCardDetail["resonance"]
  }>({ stale: LOADING_EXTRAS, previousResonance: null })
  const [materials, setMaterials] = useState<MaterialSnapshot | null>(null)
  const [rerollInfo, setRerollInfo] = useState<SkillRerollInfo | null>(null)
  const [recycleQuota, setRecycleQuota] = useState<RecycleQuota | null>(null)
  const [modChips, setModChips] = useState<ModChipView[]>([])
  // 芯片库存的读取状态：没读完 / 读失败时不能显示成「没有芯片」
  const [modChipsStatus, setModChipsStatus] = useState<"loading" | "ready" | "error">("loading")
  const [modMaterial, setModMaterial] = useState(0)
  const [modListings, setModListings] = useState<ModChipListingView[]>([])
  const [pickerSlot, setPickerSlot] = useState<number | null>(null)
  const [selectingSlot, setSelectingSlot] = useState<number | null>(null)
  const [unlockSubJobTarget, setUnlockSubJobTarget] = useState<SubJob | null>(null)
  const [listPriceInput, setListPrice] = useState<string | null>(null)
  const [confirmKind, setConfirmKind] = useState<"dismantle" | "recycle" | "shards" | number | null>(null)

  // 扁平新手引导「看一张卡的详情」：当前账号自己的卡档案成功读出来才算打开过（每张卡只报一次）。
  // 别人的卡、读取失败（失效链接 404）都不算；换卡时旧档案还没换掉，也要等对上这张卡
  const announced = useRef<string | null>(null)
  useEffect(() => {
    if (guest || !data || !uuid || announced.current === uuid) return
    if (!data.isOwner || data.card.uuid?.toLowerCase() !== uuid.toLowerCase())
      return
    announced.current = uuid
    emitTutorialEvent("card-detail-opened")
  }, [guest, data, uuid])

  useEffect(() => {
    if (!uuid) return
    const controller = new AbortController()
    let active = true
    void fetchCardByUuid(uuid, controller.signal)
      .then((res) => {
        if (!active) return
        setData(res)
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof ApiError && err.code === "not_found") setData(null)
        setError(err instanceof Error ? err.message : "加载卡牌档案失败")
        setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [uuid, revision])

  const ownerId = !guest && data?.isOwner ? data.owner.userId : undefined
  const userCardId = data?.card.userCardId
  const cardId = data?.card.id
  const cardName = data?.card.name
  const cardType = data?.card.cardType
  const rarity = data?.card.rarity
  const isHero = data ? data.card.cardType === "hero" || isHeroCardId(data.card.id) : false

  useEffect(() => {
    if (!ownerId || !userCardId || !cardId || !cardName || !rarity) return
    const controller = new AbortController()
    ownerExtras.current = controller
    const { signal } = controller
    // 已到的数据各自换新，仍旧的项目继续锁住依赖它的操作。
    const readExtra = <T,>(key: OwnerExtra, request: Promise<T>, accept: (value: T) => void) => {
      void request.then((value) => {
        if (signal.aborted) return
        accept(value)
        setExtrasRead((prev) => {
          const next = { ...prev.stale }
          delete next[key]
          return { ...prev, stale: next }
        })
      }).catch(() => {
        if (!signal.aborted) setExtrasRead((prev) => ({ ...prev, stale: { ...prev.stale, [key]: "error" } }))
      })
    }

    readExtra("wallet", fetchMe(signal), (me) => setWallet({
      coins: me.coins,
      essence: me.essence,
      expPool: me.expPool ?? 0,
      items: me.items ?? {},
    }))

    if (MOD_SYSTEM_ENABLED) {
      void fetchModChips(ownerId, signal)
        .then((payload) => {
          if (!signal.aborted) {
            setModChips(payload.chips)
            setModMaterial(payload.material)
            setModChipsStatus("ready")
          }
        })
        .catch(() => {
          if (!signal.aborted) setModChipsStatus((prev) => (prev === "ready" ? prev : "error"))
        })

      if (MARKET_ENABLED) {
        void fetchModChipListings(signal)
          .then((listings) => {
            if (!signal.aborted) setModListings(listings)
          })
          .catch(() => undefined)
      }
    }

    readExtra("skills", fetchSkillRerollInfo(ownerId, userCardId, signal), (info) => {
      setRerollInfo(info)
      if (!info.selectReady) setSelectingSlot(null)
    })

    const loadMaterials = async (): Promise<MaterialSnapshot> => {
      if (isHero) {
        const { rows } = await fetchUserCards(ownerId, { cardType: "mirror", limit: CARD_PAGE_SIZE, signal })
        return { rows, status: "ready" }
      }
      const { material, exhausted } = await findConstellationMaterial(
        ownerId, { id: cardId, userCardId, name: cardName, rarity, cardType }, signal,
      )
      return { rows: material ? [material] : [], status: material || exhausted ? "ready" : "limited" }
    }
    readExtra("materials", loadMaterials(), setMaterials)

    if (!isHero) {
      void fetchRecycleQuota(ownerId, signal)
        .then((q) => {
          if (!signal.aborted) setRecycleQuota(q)
        })
        .catch(() => undefined)
    }
    return () => controller.abort()
  }, [ownerId, userCardId, cardId, cardName, cardType, rarity, isHero, revision])

  const card = data?.card ?? null
  const face = useMemo(() => (card ? toFace(card) : null), [card])
  const previewFoilEffect = preview && preview.userCardId === userCardId ? preview.effect : null
  const setPreviewFoilEffect = (effect: HoloEffect | null) =>
    setPreview(effect && userCardId != null ? { userCardId, effect } : null)
  // 试穿时原卡没镀闪也临时开启全息层
  const stageFace = useMemo(
    () => (face && previewFoilEffect ? { ...face, foil: true, foilEffect: previewFoilEffect } : face),
    [face, previewFoilEffect],
  )

  if (!uuid) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state is-error">
          <p>无效的卡牌编号</p>
          <button
            type="button"
            className="arc-btn arc-btn--sm arc-btn--primary"
            onClick={goBack}
          >
            {guest ? "回到首页" : "返回卡册"}
          </button>
        </div>
      </div>
    )
  }

  if (loading && !data) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state">正在读取卡牌档案…</div>
      </div>
    )
  }

  if (!data || !card || !face) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state is-error">
          <p>{error ?? "找不到这张卡牌"}</p>
          <button
            type="button"
            className="arc-btn arc-btn--sm arc-btn--primary"
            onClick={goBack}
          >
            {guest ? "回到首页" : "返回卡册"}
          </button>
        </div>
      </div>
    )
  }

  const isOwner = Boolean(ownerId)
  const conCap = constellationCap(isHero)
  const chips = MOD_SYSTEM_ENABLED ? (card.chips ?? []) : []
  const modKinds = chips.map((c) => c.kind)
  const synergies = activeSynergies(modKinds)
  const activeSynergyList = SYNERGIES.filter((s) => synergies.includes(s.id))
  const inactiveSynergyList = SYNERGIES.filter((s) => !synergies.includes(s.id))
  const subTotals = subStatTotals(chips)
  const subSum = SUB_STATS.reduce((acc, s) => acc + subTotals[s], 0)
  const refundExp = refundExpOf(card.level, card.exp, card.rarity, isHero)
  const isOverflowRecycle = recycleQuota != null && recycleQuota.remaining <= 0
  const recycleCoins = npcRecycleValue(
    card.rarity,
    card.level,
    card.exp,
    isHero,
    isOverflowRecycle
  )
  const cardTypeLabel = isHero ? "神秘卡包" : card.cardType === "mirror" ? "镜像卡池" : "公共卡池"
  const poolRarity = isHero ? "Prismatic" : card.rarity
  const walletBusy = busy ?? (stale.wallet ? "refresh" : null)
  const skillsBusy = walletBusy ?? (stale.skills ? "refresh" : null)
  const extrasFailed = Object.values(stale).includes("error")
  // 本体卡的旧镜像列表继续用同一份共鸣判定，避免候选在两次回包之间换组。
  const displayedResonance = materials && stale.materials ? previousResonance : data.resonance
  const shardOwned = wallet ? (wallet.items[shardItemId(card.rarity)] ?? 0) : null
  const shardAscendCost = constellationShardCost(card.rarity)

  const listPrice = listPriceInput ?? String(defaultListingPrice(card.rarity))
  const parsedPrice = Number.parseInt(listPrice, 10)
  const validPrice = Number.isFinite(parsedPrice) && parsedPrice >= 1 && parsedPrice <= MARKET_MAX_PRICE
  const listFees = validPrice ? marketListingFees(parsedPrice) : null
  const tradeTax = validPrice ? marketTradeTax(parsedPrice) : 0

  const fullUuid = card.uuid ?? uuid

  // 3 个方形芯片插槽：主人模式用 ModChipView（带升级/拆装），访客模式回退展示 card.chips 快照
  const equippedBySlot: (ModChipView | null)[] = Array.from({ length: MOD_SLOT_COUNT }, (_, slot) =>
    modChips.find((c) => c.equipped?.userCardId === card.userCardId && c.equipped.slot === slot) ?? null,
  )
  const slotIds = equippedBySlot.map((c) => c?.id ?? null)
  const selectableChips = modChips.filter(
    (c) => !c.listed && (!c.equipped || c.equipped.userCardId === card.userCardId),
  )
  const pickerOptions =
    pickerSlot !== null
      ? selectableChips.filter((c) => c.id === slotIds[pickerSlot] || !slotIds.includes(c.id))
      : []
  const marketChipsForSale = modListings.filter((l) => l.sellerId !== ownerId)
  // 自己挂在芯片市场上的：扁平界面里只有这里能下架
  const listedChips = modChips.filter((c) => c.listed)
  const listingOf = (chip: ModChipView) =>
    chip.listingId ?? modListings.find((l) => l.sellerId === ownerId && l.chip.id === chip.id)?.id

  const refreshAll = () => {
    ownerExtras.current?.abort()
    setConfirmKind(null)
    setUnlockSubJobTarget(null)
    setExtrasRead({ stale: LOADING_EXTRAS, previousResonance: displayedResonance })
    emitDeskData("cards")
    // 顶栏的金币、精华、经验在外壳的 user 里，要一起刷新
    void shell?.refreshUser()
    setLoading(true)
    setRevision((n) => n + 1)
  }

  const copyLink = () => {
    const url = `${window.location.origin}/cards/${fullUuid}`
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 1800)
    })
  }

  const copyUuid = () => {
    void navigator.clipboard?.writeText(fullUuid).then(() => {
      setCopiedUuid(true)
      window.setTimeout(() => setCopiedUuid(false), 1800)
    })
  }

  const runAction = async (
    key: string,
    scope: ErrorScope,
    fn: () => Promise<unknown>,
    options?: { refetch?: boolean },
  ) => {
    if (!ownerId || busy) return
    setBusy(key)
    setActionError(null)
    try {
      await fn()
      // refetch: false 的操作只改了这张卡的一两个字段，由 fn 自己就地更新，不重新拉整页
      if (options?.refetch === false) emitDeskData("cards")
      else refreshAll()
    } catch (err) {
      setActionError(failure(scope, err, "操作失败"))
      refreshAll()
    } finally {
      setBusy(null)
    }
  }

  const doEnhance = (action: "foil" | "reroll") => {
    if (walletBusy) return
    setPreviewFoilEffect(null)
    return runAction(action, "foil", () => enhanceCard(ownerId!, card.userCardId, action))
  }

  const toggleMark = (field: "isProtected" | "isFavorite") => {
    const next = field === "isProtected" ? !card.isProtected : !card.isFavorite
    return runAction(field, "left", () => markUserCards(ownerId!, [card.userCardId], { [field]: next }))
  }

  const doAscend = async (opts: number | { useShards: true }) => {
    if (!ownerId || busy) return
    if (typeof opts === "number") {
      if (stale.materials || !materials?.rows.some((row) => row.userCardId === opts)) return
    } else if (walletBusy || shardOwned === null || shardOwned < shardAscendCost) return
    setBusy("ascend")
    setActionError(null)
    setConfirmKind(null)
    try {
      await ascendCard(ownerId, card.userCardId, opts)
      refreshAll()
    } catch (err) {
      setActionError(failure("constellation", err, t("desk.cards.constellationFailed")))
      refreshAll()
    } finally {
      setBusy(null)
    }
  }

  const doRerollSkill = async (slot: number, skillId?: string) => {
    if (!ownerId || skillsBusy) return
    setBusy(`reroll-${slot}`)
    setActionError(null)
    try {
      await rerollCardSkill(ownerId, card.userCardId, { slot, skillId })
      refreshAll()
    } catch (err) {
      setActionError(failure("skill", err, t("desk.cards.rerollFailed")))
      refreshAll()
    } finally {
      setBusy(null)
    }
  }

  // 切换只改这张卡的子职业：战力和属性由前端按 subJob 现算，钱包、芯片、技能都不变，就地更新即可
  const doSwitchSubJob = (subJob: SubJob) =>
    runAction(
      `sub-job-${subJob}`,
      "subjob",
      async () => {
        const res = await switchCardSubJob(ownerId!, card.userCardId, subJob)
        setData((prev) =>
          prev && prev.card.userCardId === res.userCardId
            ? { ...prev, card: { ...prev.card, subJob: res.subJob, unlockedSubJobs: res.unlockedSubJobs } }
            : prev,
        )
        // 这次切换刚好达成隐藏成就：弹成就通知条（服务端只在第一次达成时返回名字）
        if (res.achievement) showAchievementToast({ name: res.achievement, isHidden: true })
      },
      { refetch: false },
    )

  const doUnlockSubJob = async (subJob: SubJob) => {
    if (!ownerId || walletBusy) return
    setUnlockSubJobTarget(null)
    await runAction(`sub-job-unlock-${subJob}`, "subjob", () => unlockCardSubJob(ownerId, card.userCardId, subJob))
  }

  const doEquipChip = async (slot: number, chipId: number | null) => {
    if (!MOD_SYSTEM_ENABLED || !ownerId || busy) return
    const next = slotIds.map((v, i) => (i === slot ? chipId : v))
    setPickerSlot(null)
    await runAction(`chip-slot-${slot}`, "mod", () => setModSlots(ownerId, card.userCardId, next))
  }

  const doListMarket = () => {
    if (!MARKET_ENABLED || walletBusy || !validPrice) return
    return runAction("list", "market", () => listMarketCard(ownerId!, card.userCardId, parsedPrice))
  }

  const doDismantle = async () => {
    if (!ownerId || busy) return
    setBusy("dismantle")
    setActionError(null)
    setConfirmKind(null)
    try {
      await dismantleCard(ownerId, card.userCardId)
      emitDeskData("cards")
      void shell?.refreshUser()
      if (stillViewingCard()) goBack()
    } catch (err) {
      setActionError(failure("left", err, "分解失败"))
      setBusy(null)
    }
  }

  const doRecycle = async () => {
    if (!ownerId || busy) return
    setBusy("recycle")
    setActionError(null)
    setConfirmKind(null)
    try {
      const result = await recycleCardsBatch(ownerId, [card.userCardId])
      if (!stillViewingCard()) {
        emitDeskData("cards")
        void shell?.refreshUser()
        return
      }
      if (result.recycledCount === 0) {
        const code = result.skipped?.[0]?.reason
        const reason = code ? RECYCLE_SKIP_REASON[code] : undefined
        const message = t("album.err.recycleSkipped")
        setActionError({ scope: "left", text: reason ? `${message} ${t(reason)}` : message, code })
        refreshAll()
        setBusy(null)
        return
      }
      emitDeskData("cards")
      void shell?.refreshUser()
      goBack()
    } catch (err) {
      setActionError(failure("left", err, "回收失败"))
      setBusy(null)
    }
  }

  return (
    <div className="card-inspect">
      {/* 顶栏：左导航 / 中名片 */}
      <header className="card-inspect__topbar">
        <div className="card-inspect__crumbs">
          <button
            type="button"
            className="arc-btn arc-btn--sm arc-btn--primary"
            onClick={goBack}
          >
            <LuArrowLeft aria-hidden />
            {guest ? "回首页" : "返回"}
          </button>
        </div>

        <div className="card-inspect__head-title">
          <h1 className="card-inspect__title">{card.name}</h1>
          <span className="card-inspect__eyebrow">
            <span
              className={`card-inspect__rarity-tag${card.rarity === "Prismatic" ? " is-prismatic" : ""}`}
              style={{ color: RARITY_COLOR[card.rarity] }}
            >
              {rarityName(card.rarity, getLocale())}
            </span>
            <span className="card-inspect__eyebrow-sep" aria-hidden>·</span>
            <span
              className="card-inspect__job-tag"
              style={{ "--job-color": JOB_COLOR[card.job] } as React.CSSProperties}
            >
              {JOB_LABEL[card.job]}
            </span>
            {card.foil ? <span className="card-inspect__flash-tag"> · ✦ FLASH</span> : null}
          </span>
        </div>

        <div className="card-inspect__topbar-spacer" aria-hidden />
      </header>

      <hr className="card-inspect__divider" aria-hidden="true" />

      {/* 三栏平铺主体：左(卡面+档案) / 中(属性+养成+特质+技能+MOD) / 右(交易) */}
      <div className="card-inspect__grid">
        {/* 左栏：视觉展台 + 档案 */}
        <aside className="card-inspect__aside">
          <div className="card-inspect__stage">
            <div className="card-inspect__face-stage">
              <InteractiveCardStage
                cardIdKey={card.userCardId}
                face={stageFace ?? face}
                flipped={flipped}
                onFlipChange={setFlipped}
              />
            </div>

            <button
              type="button"
              className="arc-btn arc-btn--sm card-inspect__flip-btn"
              onClick={() => setFlipped((v) => !v)}
            >
              <LuRotateCw aria-hidden />
              {flipped ? "翻回正面" : "翻看卡背"}
            </button>

            <div className="card-inspect__quick-grid">
              {isOwner && (
                <>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm card-inspect__btn--mark"
                    aria-pressed={Boolean(card.isProtected)}
                    disabled={busy !== null}
                    onClick={() => void toggleMark("isProtected")}
                  >
                    {card.isProtected ? <LuLock aria-hidden /> : <LuLockOpen aria-hidden />}
                    {card.isProtected ? "已锁定" : "锁定"}
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm card-inspect__btn--mark"
                    aria-pressed={Boolean(card.isFavorite)}
                    disabled={busy !== null}
                    onClick={() => void toggleMark("isFavorite")}
                  >
                    <LuStar aria-hidden />
                    {card.isFavorite ? "已收藏" : "收藏"}
                  </button>
                </>
              )}
              <button
                type="button"
                className="arc-btn arc-btn--sm card-inspect__btn--link"
                onClick={copyLink}
              >
                {copiedLink ? <LuCheck aria-hidden /> : <LuLink2 aria-hidden />}
                {copiedLink ? "已复制" : "分享"}
              </button>

              {isOwner && (
                <>
                  <HoverTip
                    block
                    tip={
                      isHero
                        ? "本体卡不可分解"
                        : `分解可得 ${SHARDS_PER_DISMANTLE} 碎片${refundExp > 0 ? ` + ${refundExp.toLocaleString("en-US")} 经验` : ""}${card.foil ? ` + ${essenceOf(card.rarity, true)} 精华` : ""}`
                    }
                  >
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm card-inspect__btn--dispose"
                      disabled={isHero || busy !== null || card.listed || card.locked || card.isProtected}
                      onClick={() => setConfirmKind("dismantle")}
                    >
                      <LuTrash2 aria-hidden />
                      分解
                    </button>
                  </HoverTip>
                  <HoverTip
                    block
                    tip={
                      isHero
                        ? "本体卡不可回收"
                        : `回收可得 ${recycleCoins} 金币${recycleQuota ? (recycleQuota.remaining > 0 ? `（全价剩 ${recycleQuota.remaining}/${recycleQuota.dailyLimit}）` : "（超出全价按 25% 折价）") : ""}`
                    }
                  >
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm card-inspect__btn--dispose"
                      disabled={isHero || busy !== null || card.listed || card.locked || card.isProtected}
                      onClick={() => setConfirmKind("recycle")}
                    >
                      <LuRecycle aria-hidden />
                      回收
                    </button>
                  </HoverTip>
                </>
              )}
              {card.profileUrl && (
                <a
                  className="arc-btn arc-btn--sm card-inspect__btn--link"
                  href={card.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <LuExternalLink aria-hidden />
                  osu!
                </a>
              )}
            </div>

            {confirmKind === "dismantle" && (
              <div className="card-inspect__confirm" style={{ width: "100%" }}>
                <span>
                  确认分解「{card.name}」？（返还 {SHARDS_PER_DISMANTLE} 碎片
                  {refundExp > 0 ? ` + ${refundExp.toLocaleString("en-US")} 经验` : ""}
                  {card.foil ? ` + ${essenceOf(card.rarity, true)} 精华` : ""}，不可撤回）
                </span>
                <div className="card-inspect__btn-row">
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm arc-btn--primary"
                    onClick={() => void doDismantle()}
                  >
                    确认分解
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => setConfirmKind(null)}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {confirmKind === "recycle" && (
              <div className="card-inspect__confirm" style={{ width: "100%" }}>
                <span>
                  确认回收「{card.name}」？（获得 {recycleCoins} 金币
                  {recycleQuota
                    ? recycleQuota.remaining > 0
                      ? ` · 全价剩 ${recycleQuota.remaining}/${recycleQuota.dailyLimit}`
                      : " · 超出全价按 25% 折价"
                    : ""}
                  ，不可撤回）
                </span>
                <div className="card-inspect__btn-row">
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm arc-btn--primary"
                    onClick={() => void doRecycle()}
                  >
                    确认回收
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => setConfirmKind(null)}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {errorOf("left")}

            {(data.deckSlot != null || card.locked || (MARKET_ENABLED && data.listing)) && (
              <div className="card-inspect__status-row">
                {data.deckSlot != null && (
                  <span className="card-inspect__badge">编队中 · 槽位 {data.deckSlot}</span>
                )}
                {card.locked && <span className="card-inspect__badge">远征中</span>}
                {MARKET_ENABLED && data.listing && (
                  <span className="card-inspect__badge is-owner">
                    寄售 {data.listing.price.toLocaleString("en-US")} 金币
                  </span>
                )}
              </div>
            )}
          </div>

          <section className="card-inspect__flat card-inspect__archive">
            <h3>卡片档案</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>持有者</dt>
                <dd className="card-inspect__owner-val">
                  <b>{data.owner.username}</b>{" "}
                  <span className="card-inspect__val-muted">#{formatPublicId(data.owner.publicId)}</span>
                </dd>
              </div>
              <div>
                <dt>发行序号</dt>
                <dd>
                  {card.serial ? (
                    <span className={`card-inspect__serial ${serialTierClass(card.serial)}`}>
                      #{card.serial}
                    </span>
                  ) : (
                    <span className="card-inspect__val-muted">—</span>
                  )}
                  {card.pulled ? (
                    <span className="card-inspect__val-dim"> / {card.pulled}</span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt>闪卡特效</dt>
                <dd className={card.foil ? "card-inspect__foil-on" : "card-inspect__foil-off"}>
                  {card.foil ? holoEffectText(card.foilEffect) : "未镀闪"}
                </dd>
              </div>

              <hr className="card-inspect__kv-sep" aria-hidden="true" />

              <div>
                <dt>卡片来源</dt>
                <dd className="card-inspect__val-soft">{cardTypeLabel}</dd>
              </div>
              <div>
                <dt>图鉴编号</dt>
                <dd>
                  {(() => {
                    const [noHead, noTotal] = formatNo(card.no, card.total).split("/")
                    return (
                      <>
                        <span className="card-inspect__val-soft">{noHead}</span>
                        <span className="card-inspect__val-dim"> / {noTotal}</span>
                      </>
                    )
                  })()}
                </dd>
              </div>
              <div>
                <dt>获得时间</dt>
                <dd className="card-inspect__val-muted">
                  {card.obtainedAt ? new Date(card.obtainedAt).toLocaleString("zh-CN") : "—"}
                </dd>
              </div>
              <div>
                <dt>UUID</dt>
                <dd>
                  <HoverTip tip={`点击复制完整 UUID：${fullUuid}`} align="end">
                    <button
                      type="button"
                      className={`card-inspect__uuid-btn${copiedUuid ? " is-copied" : ""}`}
                      onClick={copyUuid}
                    >
                      <span>{copiedUuid ? "已复制" : "复制"}</span>
                      {copiedUuid ? <LuCheck aria-hidden /> : <LuCopy aria-hidden />}
                    </button>
                  </HoverTip>
                </dd>
              </div>
            </dl>
          </section>
        </aside>

        {/* 中栏：战力属性 + 养成 + 原生特质 + 技能配置 + MOD 芯片 */}
        <section className="card-inspect__middle" aria-label="卡牌属性、养成与技能配置">
          <CardStatsBars
            face={face}
            chips={chips}
            compact={false}
            showBp
          />

          <section className="card-inspect__flat card-inspect__tone--tint">
            {(() => {
              const jobSubJobs = subJobsFor(card.job)
              const activeSubJob = isSubJobOf(card.subJob, card.job) ? card.subJob : defaultSubJobFor(card.job)
              const unlockedSet = new Set<SubJob>([
                activeSubJob,
                ...((card.unlockedSubJobs ?? []).filter((id): id is SubJob => isSubJobOf(id, card.job))),
              ])
              const unlockCost = subJobUnlockCost(card.rarity)
              return (
                <>
                  <div className="card-inspect__panel-head">
                    <h3>子职业流派</h3>
                  </div>
                  <div className="card-inspect__subjobs">
                    {jobSubJobs.map((sj) => {
                      const isActive = sj.id === activeSubJob
                      const isUnlocked = unlockedSet.has(sj.id)
                      const isPendingUnlock = unlockSubJobTarget === sj.id
                      const weightRows = [
                        ["HP", sj.weights.hp],
                        ["ATK", sj.weights.atk],
                        ["DEF", sj.weights.def],
                        ["INT", sj.weights.int],
                      ] as const
                      return (
                        <button
                          key={sj.id}
                          type="button"
                          className={`card-inspect__subjob-card${isActive ? " is-active" : ""}${!isUnlocked ? " is-locked" : ""}${isPendingUnlock ? " is-pending" : ""}`}
                          disabled={!isOwner || (isUnlocked ? busy : walletBusy) !== null || isActive || card.locked || card.listed}
                          onClick={() => {
                            if (isUnlocked) {
                              setUnlockSubJobTarget(null)
                              void doSwitchSubJob(sj.id)
                            } else {
                              setUnlockSubJobTarget(isPendingUnlock ? null : sj.id)
                            }
                          }}
                        >
                          <div className="card-inspect__subjob-head">
                            <span className="card-inspect__subjob-name">{sj.name}</span>
                            <span className="card-inspect__subjob-state">
                              {isActive ? (
                                "当前"
                              ) : isUnlocked ? (
                                "切换"
                              ) : (
                                <>
                                  <LuLock aria-hidden />
                                  {isOwner ? `${unlockCost.coins} 金币` : "未解锁"}
                                </>
                              )}
                            </span>
                          </div>
                          <p className="card-inspect__subjob-desc">{sj.desc}</p>
                          <div className="card-inspect__subjob-weights" aria-label="四维权重">
                            {weightRows.map(([label, val]) => {
                              const tier = val >= 1.3 ? "high" : val <= 0.8 ? "low" : "mid"
                              return (
                                <div key={label} className="card-inspect__subjob-w" data-tier={tier}>
                                  <div className="card-inspect__subjob-w-top">
                                    <span>{label}</span>
                                    <b>{val.toFixed(2)}</b>
                                  </div>
                                  <span className="card-inspect__subjob-w-bar" aria-hidden>
                                    <i style={{ width: `${Math.min(100, (val / 2) * 100)}%` }} />
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                  {isOwner && unlockSubJobTarget && (
                    <div className="card-inspect__confirm">
                      <span>
                        确认花费 {unlockCost.coins} 金币为当前卡永久解锁「{SUB_JOBS[unlockSubJobTarget].name}」（{SUB_JOBS[unlockSubJobTarget].desc}）？解锁后可免费切换。
                      </span>
                      <div className="card-inspect__btn-row">
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm arc-btn--primary"
                          disabled={walletBusy !== null}
                          onClick={() => void doUnlockSubJob(unlockSubJobTarget)}
                        >
                          确认解锁
                        </button>
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          onClick={() => setUnlockSubJobTarget(null)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                  {errorOf("subjob")}
                </>
              )
            })()}
          </section>

          {/* 养成：等级提升 / 独立闪卡与全息 / 命座突破 / 本体共鸣 */}
          {(error || (isOwner && extrasFailed)) && (
            <div className="card-inspect__btn-row">
              <span role="status">{error ?? t("cardDetail.extrasFailed")}</span>
              <button type="button" className="arc-btn arc-btn--sm" onClick={refreshAll} disabled={loading || pending !== null}>
                {t("common.retry")}
              </button>
            </div>
          )}
          <CardLevelPanel
            ownerId={ownerId}
            isOwner={isOwner}
            card={card}
            face={face}
            isHero={isHero}
            wallet={wallet}
            busy={walletBusy}
            onBusy={setBusy}
            onError={(text, code) => setActionError(text ? { scope: "level", text, code } : null)}
            onRefresh={refreshAll}
          />
          {errorOf("level")}

          <CardFoilPanel
            isOwner={isOwner}
            card={card}
            face={face}
            essence={wallet?.essence ?? null}
            busy={walletBusy}
            tradeLocked={Boolean(card.listed || data.listing)}
            previewEffect={previewFoilEffect}
            onPreviewChange={setPreviewFoilEffect}
            onEnhance={(action) => void doEnhance(action)}
            error={errorOf("foil")}
          />

          <CardConstellationPanel
            isOwner={isOwner}
            isHero={isHero}
            card={card}
            conCap={conCap}
            busy={busy}
            resonance={displayedResonance}
            materialStatus={materials?.status ?? stale.materials ?? "loading"}
            materialsLocked={Boolean(stale.materials)}
            shardsLocked={Boolean(walletBusy)}
            mirrorCards={isHero ? (materials?.rows ?? []) : []}
            sameCardFuel={isHero ? null : (materials?.rows[0] ?? null)}
            shardOwned={shardOwned}
            shardAscendCost={shardAscendCost}
            confirmation={typeof confirmKind === "number" || confirmKind === "shards" ? confirmKind : null}
            onConfirmChange={setConfirmKind}
            onAscend={(opts) => void doAscend(opts)}
            error={errorOf("constellation")}
          />

          <CardTraitPanel trait={face.trait} verified={face.traitVerified} />

          <CardSkillsPanel
            isOwner={isOwner}
            job={card.job}
            poolRarity={poolRarity}
            skills={face.skills}
            shardLabel={t("backpack.shardName", { rarity: rarityName(poolRarity, getLocale()) })}
            rerollInfo={rerollInfo}
            wallet={wallet}
            busy={skillsBusy}
            revision={revision}
            selectingSlot={selectingSlot}
            onSelectingSlotChange={setSelectingSlot}
            onReroll={(slot, skillId) => void doRerollSkill(slot, skillId)}
            error={errorOf("skill")}
          />

          {MOD_SYSTEM_ENABLED && (
            <section className="card-inspect__flat">
              <div className="card-inspect__panel-head">
                <h3>MOD 芯片插槽</h3>
                <span className="card-inspect__muted">
                  小词条 +{(subSum * 100).toFixed(1)}% / 上限 +{(SUB_STAT_CARD_CAP * 100).toFixed(0)}%
                  {isOwner ? ` · 素材 ${modMaterial}` : ""}
                </span>
              </div>

              <div className="card-inspect__sockets">
                {Array.from({ length: MOD_SLOT_COUNT }, (_, slot) => {
                  const chipView = isOwner ? equippedBySlot[slot] : null
                  const chipSnap = chipView ?? chips[slot] ?? null
                  const filled = Boolean(chipSnap)
                  return (
                    <button
                      key={slot}
                      type="button"
                      className={`card-inspect__socket${filled ? " is-filled" : ""}`}
                      disabled={!isOwner || busy !== null}
                      onClick={() => isOwner && setPickerSlot(slot)}
                    >
                      <span className="card-inspect__socket-slot">槽位 {slot + 1}</span>
                      {chipSnap ? (
                        <>
                          <b className="card-inspect__socket-title">
                            {chipSnap.kind} · {"★".repeat(chipSnap.stars)}
                          </b>
                          <span className="card-inspect__socket-sub">Lv.{chipSnap.level}</span>
                          <div className="card-inspect__socket-subs">
                            {chipSnap.subs.slice(0, 2).map((sub, sIdx) => (
                              <span key={sIdx}>
                                {SUB_STAT_LABEL[sub.stat] ?? sub.stat} +
                                {(
                                  ("value" in sub
                                    ? sub.value
                                    : chipSubValue(sub, chipSnap.stars, chipSnap.level)) * 100
                                ).toFixed(1)}%
                              </span>
                            ))}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="card-inspect__socket-plus" aria-hidden>
                            <LuPlus />
                          </span>
                          <span className="card-inspect__socket-sub">
                            {isOwner ? "点击装配芯片" : "空槽位"}
                          </span>
                        </>
                      )}
                    </button>
                  )
                })}
              </div>

              {activeSynergyList.length > 0 && (
                <div className="card-inspect__synergies">
                  {activeSynergyList.map((syn) => (
                    <span key={syn.id} className="card-inspect__syn is-on">
                      {syn.mods.join("+")} · {syn.name}
                    </span>
                  ))}
                </div>
              )}

              {inactiveSynergyList.length > 0 && (
                <FoldMore
                  label={
                    activeSynergyList.length > 0
                      ? `未激活联合机制（${inactiveSynergyList.length} 个）`
                      : `查看全部联合机制（${inactiveSynergyList.length} 个未激活）`
                  }
                >
                  <div className="card-inspect__synergies">
                    {inactiveSynergyList.map((syn) => (
                      <span key={syn.id} className="card-inspect__syn">
                        {syn.mods.join("+")} · {syn.name}
                      </span>
                    ))}
                  </div>
                </FoldMore>
              )}
              {pickerSlot === null && errorOf("mod")}
            </section>
          )}
        </section>

        {/* 右栏：市场挂牌 + 卡片档案 + 全服流通与撕卡统计 + 流转历史 */}
        <main className="card-inspect__workbench">
          {/* 别人的卡没在卖时，这一块没有内容可写 */}
          {MARKET_ENABLED && (isOwner || data.listing) && (
            <section className="card-inspect__flat">
              <h3>市场挂牌</h3>
                  {data.listing && (
                    <div className="card-inspect__market-banner">
                      <span>正在市场挂牌：{data.listing.price.toLocaleString("en-US")} 金币</span>
                      {!guest && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          onClick={() => navigate(FLAT_ROUTES.market)}
                        >
                          前往市场
                        </button>
                      )}
                    </div>
                  )}

                  {!isOwner ? null : isHero ? (
                    <p className="card-inspect__muted">本体卡不可上架市场。</p>
                  ) : (
                    <div className="card-inspect__dispose-grid">
                      <div className="card-inspect__dispose-box">
                        <div className="card-inspect__btn-row">
                          <input
                            type="number"
                            className="bk-input card-inspect__price-input"
                            min={1}
                            max={MARKET_MAX_PRICE}
                            value={listPrice}
                            onChange={(e) => setListPrice(e.target.value)}
                            aria-label="挂牌价格"
                          />
                          <button
                            type="button"
                            className="arc-btn arc-btn--sm arc-btn--primary"
                            disabled={walletBusy !== null || !validPrice || card.listed || card.locked || card.isProtected}
                            onClick={() => void doListMarket()}
                          >
                            {card.listed ? "已在售" : "上架市场"}
                          </button>
                        </div>
                        {listFees && (
                          <small className="card-inspect__muted">
                            预扣挂牌税 {listFees.listTax} + 押金 {listFees.deposit}（成交退押金，扣成交税 {tradeTax}）
                          </small>
                        )}
                      </div>
                    </div>
                  )}
              {errorOf("market")}
            </section>
          )}

          <section className="card-inspect__flat">
            <h3>全服流通与撕卡统计</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>全服累计抽出</dt>
                <dd>{data.circulation.pulledTotal.toLocaleString("en-US")} 张</dd>
              </div>
              <div>
                <dt>历史抽出人数</dt>
                <dd>{data.circulation.everPulledUsers.toLocaleString("en-US")} 人</dd>
              </div>
              <div>
                <dt>当前全服存世</dt>
                <dd>{data.circulation.activeTotal.toLocaleString("en-US")} 张</dd>
              </div>
              <div>
                <dt>当前持有人数</dt>
                <dd>{data.circulation.activeHolders.toLocaleString("en-US")} 人</dd>
              </div>
              {data.circulation.ownerTorn && (
                <div>
                  <dt>持有者撕掉 / 消耗</dt>
                  <dd>
                    {data.circulation.ownerTorn.total} 张
                    {data.circulation.ownerTorn.total > 0 && (
                      <small className="card-inspect__muted">
                        （分解 {data.circulation.ownerTorn.dismantled} / 回收 {data.circulation.ownerTorn.recycled} / 吞噬{" "}
                        {data.circulation.ownerTorn.fused}）
                      </small>
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <section className="card-inspect__flat">
            <div className="card-inspect__panel-head">
              <h3>流转历史</h3>
              <span className="card-inspect__muted">
                {data.history.length >= 25 ? "最近 25 条记录" : `共 ${data.history.length} 条记录`}
              </span>
            </div>
            {data.history.length === 0 ? (
              <p className="card-inspect__muted">暂无账本流转记录。</p>
            ) : (
              <ol className="card-inspect__history">
                {data.history.map((item) => (
                  <li key={item.id}>
                    <div>
                      <b>{formatHistoryEntry(item.source, item.kind, item.delta)}</b>
                      {item.actorName && (
                        <small>
                          {" "}
                          · {item.actorName}
                          {item.actorPublicId != null && ` #${formatPublicId(item.actorPublicId)}`}
                        </small>
                      )}
                    </div>
                    <time>{new Date(item.createdAt).toLocaleString("zh-CN")}</time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </main>
      </div>

      {/* 芯片槽位选择弹窗（替代原生下拉框） */}
      {MOD_SYSTEM_ENABLED && pickerSlot !== null && isOwner && ownerId && (
        <FlatDialog
          title={`装配槽位 ${pickerSlot + 1} · MOD 芯片`}
          onClose={() => setPickerSlot(null)}
          busy={busy !== null}
        >
          <div className="card-inspect__panel-head">
            <span className="card-inspect__muted">可用素材：{modMaterial}</span>
            {slotIds[pickerSlot] !== null && (
              <button
                type="button"
                className="arc-btn arc-btn--sm arc-btn--danger"
                disabled={busy !== null}
                onClick={() => void doEquipChip(pickerSlot, null)}
              >
                卸下当前芯片
              </button>
            )}
          </div>

          {pickerOptions.length === 0 ? (
            <p className="card-inspect__muted">
              {modChipsStatus === "loading"
                ? "正在读取芯片背包…"
                : modChipsStatus === "error"
                  ? "芯片背包没读出来，关掉弹窗稍后再试。"
                  : modChips.length === 0
                    ? "还没有芯片。"
                    : "没有空闲芯片：其余芯片已装在别的卡上或正在挂单，先卸下或下架再来装。"}
            </p>
          ) : (
            <div className="card-inspect__chip-picker-list">
              {pickerOptions.map((c) => {
                const isHere = c.id === slotIds[pickerSlot]
                return (
                  <div
                    key={c.id}
                    className={`card-inspect__chip-picker-item${isHere ? " is-equipped" : ""}`}
                  >
                    <div className="card-inspect__chip-picker-meta">
                      <b>{chipLabel(c)}</b>
                      <div className="card-inspect__chip-picker-subs">
                        {c.subs.map((sub) => (
                          <span key={sub.stat}>
                            {SUB_STAT_LABEL[sub.stat] ?? sub.stat} +{(sub.value * 100).toFixed(1)}%
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="card-inspect__chip-picker-btns">
                      {c.upgrade && !c.listed && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(`chip-up-${c.id}`, "mod", () => upgradeModChip(ownerId, c.id))
                          }
                        >
                          升级（{c.upgrade.coins} 金币 + {c.upgrade.material} 素材）
                        </button>
                      )}
                      {!c.equipped && !c.listed && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(`chip-dis-${c.id}`, "mod", () => dismantleModChip(ownerId, c.id))
                          }
                        >
                          <LuTrash2 aria-hidden />
                          分解
                        </button>
                      )}
                      {!isHere && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm arc-btn--primary"
                          disabled={busy !== null}
                          onClick={() => void doEquipChip(pickerSlot, c.id)}
                        >
                          装配
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {MARKET_ENABLED && listedChips.length > 0 && (
            <details
              className="card-inspect__syn-more"
              style={{ marginTop: 10 }}
              open={actionError?.code === "chip_listed" || undefined}
            >
              <summary>挂单中的芯片（{listedChips.length} 个）</summary>
              <div className="card-inspect__chip-picker-list">
                {listedChips.map((c) => {
                  const listingId = listingOf(c)
                  const price = modListings.find((l) => l.id === listingId)?.price
                  return (
                    <div key={c.id} className="card-inspect__chip-picker-item">
                      <div className="card-inspect__chip-picker-meta">
                        <b>{chipLabel(c)}</b>
                        {price !== undefined && <span className="card-inspect__muted">挂价 {price} 金币</span>}
                      </div>
                      <button
                        type="button"
                        className="arc-btn arc-btn--sm"
                        disabled={busy !== null || listingId === undefined}
                        onClick={() => {
                          if (listingId !== undefined)
                            void runAction(`chip-unlist-${c.id}`, "mod", () => unlistModChip(ownerId, listingId))
                        }}
                      >
                        下架
                      </button>
                    </div>
                  )
                })}
              </div>
            </details>
          )}

          {MARKET_ENABLED && marketChipsForSale.length > 0 && (
            <details className="card-inspect__syn-more" style={{ marginTop: 10 }}>
              <summary>芯片市场在售（{marketChipsForSale.length} 个）</summary>
              <div className="card-inspect__chip-picker-list">
                {marketChipsForSale.map((listing) => (
                  <div key={listing.id} className="card-inspect__chip-picker-item">
                    <div className="card-inspect__chip-picker-meta">
                      <b>{chipLabel(listing.chip)}</b>
                      <span className="card-inspect__muted">{listing.price} 金币</span>
                    </div>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={busy !== null}
                      onClick={() =>
                        void runAction(`chip-buy-${listing.id}`, "mod", () =>
                          buyModChipListing(ownerId, listing.id),
                        )
                      }
                    >
                      购买
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
          {errorOf("mod")}
        </FlatDialog>
      )}
    </div>
  )
}
