import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  ELEMENT_COLOR,
  ELEMENT_LABEL,
  JOB_COLOR,
  JOB_LABEL,
  formatNo,
  serialTierClass,
} from "@/card/data"
import { ElementGlyph } from "@/card/CardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { holoEffectText, type HoloEffect } from "@/card/holo/effects"
import {
  CONSTELLATION_SHARD_COST,
  MARKET_MAX_PRICE,
  essenceOf,
} from "@/card/economy"
import { CardStatsBars } from "@/desk/panels/cards/CardStatsBars"
import { showAchievementToast } from "@/components/achievement-toast/store"
import { CardFoilPanel } from "./CardFoilPanel"
import { CardLevelPanel } from "./CardLevelPanel"
import { InteractiveCardStage } from "./InteractiveCardStage"
import {
  ApiError,
  ascendCard,
  buyModChipListing,
  dismantleCard,
  dismantleModChip,
  enhanceCard,
  fetchCardByUuid,
  fetchFuel,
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
import { FLAT_ROUTES, OWN_LISTINGS_PATH, TRADES_PATH, matchCardUuid, navigate, useRoutePath } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { emitTutorialEvent } from "@/tutorial/events"
import { TRAITS } from "@choke/shared/content"
import { CONSTELLATION_BONUS } from "@choke/shared/config"
import {
  defaultListingPrice,
  marketListingFees,
  marketTradeTax,
  npcRecycleValue,
} from "@choke/shared/economy"
import { SHARDS_PER_DISMANTLE, shardItemId } from "@choke/shared/items"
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
import {
  constellationCap,
  isHeroCardId,
  refundExpOf,
} from "@choke/shared/progression"
import {
  RESONANCE_ATTRIBUTES,
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
} from "@choke/shared/resonance"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import {
  SUB_JOBS,
  defaultSubJobFor,
  isSubJobOf,
  subJobUnlockCost,
  subJobsFor,
  type SubJob,
} from "@choke/shared/sub-jobs"
import { isTraitId } from "@choke/shared/traits"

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

const RESONANCE_LABEL: Record<string, string> = {
  ATK: "攻击",
  DEF: "防御",
  SPD: "速度",
  CRIT: "暴击",
}

function chipLabel(chip: ModChipView): string {
  return `${chip.kind} ${MOD_NAME[chip.kind] ?? ""} · ${"★".repeat(chip.stars)} · Lv.${chip.level}/${chip.maxLevel}${chip.bound ? " · 绑定" : ""}`
}

/** 操作失败提示贴在哪一块：left 档案区按钮、subjob 子职业、level 升级与注入、foil 闪卡、constellation 命座、skill 技能、mod 芯片、market 挂牌 */
type ErrorScope = "left" | "subjob" | "level" | "foil" | "constellation" | "skill" | "mod" | "market"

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
  // 公开市场挂单和私下交易锁卡，服务端都报 card_listed、分不出来，两个入口都给
  card_listed: {
    note: "这张卡可能挂在公开市场，也可能在一笔待处理的私下交易里。",
    links: [
      { to: OWN_LISTINGS_PATH, label: "去我的挂单" },
      { to: TRADES_PATH, label: "去私下交易" },
    ],
  },
  // 芯片挂单不在市场页里，就在芯片弹窗下面的「挂单中的芯片」里下架
  chip_listed: { note: "挂单中的芯片可以在芯片弹窗下方「挂单中的芯片」里下架。", links: [] },
}

export function CardInspectPage({ guest = false }: { guest?: boolean }) {
  const path = useRoutePath()
  const uuid = matchCardUuid(path)
  const goBack = () => {
    if (guest) window.location.assign("/home")
    else navigate(FLAT_ROUTES.album)
  }
  const [data, setData] = useState<PublicCardDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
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
  const [fuel, setFuel] = useState<ApiUserCard[]>([])
  const [mirrorCards, setMirrorCards] = useState<ApiUserCard[]>([])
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
  const [confirmKind, setConfirmKind] = useState<"dismantle" | "recycle" | "shard-ascend" | null>(null)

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

  const load = useCallback(
    (signal?: AbortSignal) => {
      if (!uuid) {
        setError("无效的卡牌编号")
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      fetchCardByUuid(uuid, signal)
        .then((res) => {
          setData(res)
          setLoading(false)
        })
        .catch((err) => {
          if (signal?.aborted) return
          setError(err instanceof Error ? err.message : "加载卡牌档案失败")
          setLoading(false)
        })
    },
    [uuid],
  )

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
        setError(err instanceof Error ? err.message : "加载卡牌档案失败")
        setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [uuid])

  const ownerId = data?.isOwner ? data.owner.userId : undefined
  const userCardId = data?.card.userCardId
  const cardId = data?.card.id
  const isHero = data ? data.card.cardType === "hero" || isHeroCardId(data.card.id) : false

  const loadOwnerExtras = useCallback(
    (signal?: AbortSignal) => {
      if (!ownerId || !userCardId || !cardId) return
      void fetchMe(signal)
        .then((me) => {
          if (!signal?.aborted) {
            setWallet({
              coins: me.coins,
              essence: me.essence,
              expPool: me.expPool ?? 0,
              items: me.items ?? {},
            })
          }
        })
        .catch(() => undefined)

      void fetchModChips(ownerId)
        .then((payload) => {
          if (!signal?.aborted) {
            setModChips(payload.chips)
            setModMaterial(payload.material)
            setModChipsStatus("ready")
          }
        })
        .catch(() => {
          if (!signal?.aborted) setModChipsStatus((prev) => (prev === "ready" ? prev : "error"))
        })

      void fetchModChipListings()
        .then((listings) => {
          if (!signal?.aborted) setModListings(listings)
        })
        .catch(() => undefined)

      void fetchSkillRerollInfo(ownerId, userCardId, signal)
        .then((info) => {
          if (!signal?.aborted) setRerollInfo(info)
        })
        .catch(() => undefined)

      if (isHero) {
        void fetchUserCards(ownerId, { cardType: "mirror", limit: 60, signal })
          .then((res) => {
            if (!signal?.aborted) setMirrorCards(res.rows)
          })
          .catch(() => undefined)
      } else {
        void fetchFuel(ownerId, userCardId, signal)
          .then((res) => {
            if (!signal?.aborted) setFuel(res.rows)
          })
          .catch(() => undefined)
        void fetchRecycleQuota(ownerId, signal)
          .then((q) => {
            if (!signal?.aborted) setRecycleQuota(q)
          })
          .catch(() => undefined)
      }
    },
    [ownerId, userCardId, cardId, isHero],
  )

  useEffect(() => {
    if (!ownerId) return
    const controller = new AbortController()
    loadOwnerExtras(controller.signal)
    return () => controller.abort()
  }, [ownerId, loadOwnerExtras, data?.card.level, data?.card.constellation, data?.card.foil])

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

  if (error || !data || !card || !face) {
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

  const isOwner = data.isOwner
  const conCap = constellationCap(isHero)
  const chips = card.chips ?? []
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
  const starRatePct = Math.round(CONSTELLATION_BONUS[card.rarity] * 100)

  const shardId = shardItemId(card.rarity)
  const shardOwned = wallet?.items[shardId] ?? 0
  const shardAscendCost = CONSTELLATION_SHARD_COST[card.rarity]
  const sameCardFuel = fuel.filter((f) => f.id === card.id)
  const usedMirrorIds = new Set(data.resonance?.records.map((r) => r.sourceCardId) ?? [])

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
    emitDeskData("cards")
    load()
    loadOwnerExtras()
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
    } finally {
      setBusy(null)
    }
  }

  const doEnhance = (action: "foil" | "reroll") => {
    setPreviewFoilEffect(null)
    return runAction(action, "foil", () => enhanceCard(ownerId!, card.userCardId, action))
  }

  const toggleMark = (field: "isProtected" | "isFavorite") => {
    const next = field === "isProtected" ? !card.isProtected : !card.isFavorite
    return runAction(field, "left", () => markUserCards(ownerId!, [card.userCardId], { [field]: next }))
  }

  const doAscend = async (opts?: number | { useShards?: boolean }) => {
    if (!ownerId || busy) return
    setBusy("ascend")
    setActionError(null)
    setConfirmKind(null)
    try {
      await ascendCard(ownerId, card.userCardId, opts)
      refreshAll()
    } catch (err) {
      setActionError(failure("constellation", err, "升命座失败"))
    } finally {
      setBusy(null)
    }
  }

  const doRerollSkill = async (slot: number, skillId?: string) => {
    if (!ownerId || busy) return
    setBusy(`reroll-${slot}`)
    setActionError(null)
    try {
      await rerollCardSkill(ownerId, card.userCardId, { slot, skillId })
      setSelectingSlot(null)
      refreshAll()
    } catch (err) {
      setActionError(failure("skill", err, "洗技能失败"))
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
    if (!ownerId || busy) return
    setUnlockSubJobTarget(null)
    await runAction(`sub-job-unlock-${subJob}`, "subjob", () => unlockCardSubJob(ownerId, card.userCardId, subJob))
  }

  const doEquipChip = async (slot: number, chipId: number | null) => {
    if (!ownerId || busy) return
    const next = slotIds.map((v, i) => (i === slot ? chipId : v))
    setPickerSlot(null)
    await runAction(`chip-slot-${slot}`, "mod", () => setModSlots(ownerId, card.userCardId, next))
  }

  const doListMarket = () => {
    if (!validPrice) return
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
      navigate(FLAT_ROUTES.album)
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
      await recycleCardsBatch(ownerId, [card.userCardId])
      emitDeskData("cards")
      navigate(FLAT_ROUTES.album)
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
                showFlipHint={false}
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
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm card-inspect__btn--dispose"
                    title={
                      isHero
                        ? "本体卡不可分解"
                        : `分解可得 ${SHARDS_PER_DISMANTLE} 碎片${refundExp > 0 ? ` + ${refundExp.toLocaleString("en-US")} 经验` : ""}${card.foil ? ` + ${essenceOf(card.rarity, true)} 精华` : ""}`
                    }
                    disabled={isHero || busy !== null || card.listed || card.locked || card.isProtected}
                    onClick={() => setConfirmKind("dismantle")}
                  >
                    <LuTrash2 aria-hidden />
                    分解
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm card-inspect__btn--dispose"
                    title={
                      isHero
                        ? "本体卡不可回收"
                        : `回收可得 ${recycleCoins} 金币${recycleQuota ? (recycleQuota.remaining > 0 ? `（全价剩 ${recycleQuota.remaining}/${recycleQuota.dailyLimit}）` : "（超出全价按 25% 折价）") : ""}`
                    }
                    disabled={isHero || busy !== null || card.listed || card.locked || card.isProtected}
                    onClick={() => setConfirmKind("recycle")}
                  >
                    <LuRecycle aria-hidden />
                    回收
                  </button>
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

            {(data.deckSlot != null || card.locked || data.listing) && (
              <div className="card-inspect__status-row">
                {data.deckSlot != null && (
                  <span className="card-inspect__badge">编队中 · 槽位 {data.deckSlot}</span>
                )}
                {card.locked && <span className="card-inspect__badge">远征中</span>}
                {data.listing && (
                  <span className="card-inspect__badge is-owner">
                    寄售 {data.listing.price.toLocaleString("en-US")} 金币
                  </span>
                )}
              </div>
            )}
          </div>

          <section className="card-inspect__panel card-inspect__archive">
            <h3>卡片档案</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>持有者</dt>
                <dd className="card-inspect__owner-val">
                  <b>{data.owner.username}</b>{" "}
                  <span className="card-inspect__val-muted">#{data.owner.publicId}</span>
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
                  <button
                    type="button"
                    className={`card-inspect__uuid-btn${copiedUuid ? " is-copied" : ""}`}
                    title={`点击复制完整 UUID：${fullUuid}`}
                    onClick={copyUuid}
                  >
                    <span>{copiedUuid ? "已复制" : "复制"}</span>
                    {copiedUuid ? <LuCheck aria-hidden /> : <LuCopy aria-hidden />}
                  </button>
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

          <section className="card-inspect__panel">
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
                          disabled={!isOwner || busy !== null || isActive || card.locked || card.listed}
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
          <CardLevelPanel
            ownerId={ownerId}
            isOwner={isOwner}
            card={card}
            face={face}
            isHero={isHero}
            wallet={wallet}
            busy={busy}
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
            busy={busy}
            tradeLocked={Boolean(card.listed || data.listing)}
            previewEffect={previewFoilEffect}
            onPreviewChange={setPreviewFoilEffect}
            onEnhance={(action) => void doEnhance(action)}
            error={errorOf("foil")}
          />

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>
                命座突破
                <span className="card-inspect__title-stat">
                  {card.constellation} / {conCap}
                </span>
              </h3>
              <span className="card-inspect__muted">
                {isHero ? "吞噬镜像卡提升星级并触发本体共鸣" : `每颗星基础强度 +${starRatePct}%`}
              </span>
            </div>

            {!isHero && (
              <div className="card-inspect__ascend-row">
                <div className="card-inspect__tiers">
                  {Array.from({ length: conCap }, (_, i) => {
                    const star = i + 1
                    const active = card.constellation >= star
                    return (
                      <div key={star} className={`card-inspect__tier${active ? " is-on" : ""}`}>
                        <span>★{star}</span>
                        <b>+{starRatePct * star}%</b>
                      </div>
                    )
                  })}
                </div>

                {isOwner && card.constellation < conCap && (
                  <div className="card-inspect__ascend-actions">
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm arc-btn--primary"
                      disabled={busy !== null || sameCardFuel.length === 0}
                      onClick={() => void doAscend(sameCardFuel[0]?.userCardId)}
                    >
                      用同名卡升命座（可用 {sameCardFuel.length} 张）
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={busy !== null || shardOwned < shardAscendCost}
                      onClick={() => setConfirmKind("shard-ascend")}
                    >
                      用 {shardAscendCost} 碎片升命座（持有 {shardOwned}）
                    </button>
                  </div>
                )}
              </div>
            )}

            {isOwner && card.constellation < conCap && !isHero && confirmKind === "shard-ascend" && (
              <div className="card-inspect__subblock">
                {confirmKind === "shard-ascend" && (
                  <div className="card-inspect__confirm">
                    <span>
                      确认消耗 {shardAscendCost} 个同品质碎片将命座提升至 {card.constellation + 1} / {conCap}？
                    </span>
                    <div className="card-inspect__btn-row">
                      <button
                        type="button"
                        className="arc-btn arc-btn--sm arc-btn--primary"
                        onClick={() => void doAscend({ useShards: true })}
                      >
                        确认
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
              </div>
            )}

            {isOwner && isHero && card.constellation < conCap && (
              <div className="card-inspect__subblock">
                <p className="card-inspect__muted">选择一张镜像卡吞噬升命座并获得共鸣：</p>
                {mirrorCards.length === 0 ? (
                  <p className="card-inspect__muted">暂无可用镜像卡。</p>
                ) : (
                  <div className="card-inspect__btn-row">
                    {mirrorCards.slice(0, 12).map((m) => {
                      const used = usedMirrorIds.has(m.id)
                      return (
                        <button
                          key={m.userCardId}
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null || used || m.locked || m.listed}
                          onClick={() => void doAscend(m.userCardId)}
                        >
                          {m.name} · Lv.{m.level}
                          {used ? "（已共鸣）" : ""}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            {errorOf("constellation")}
          </section>

          {isHero && data.resonance && (
            <section className="card-inspect__panel">
              <div className="card-inspect__panel-head">
                <h3>本体吞噬共鸣</h3>
                <span className="card-inspect__muted">
                  已用槽位 {data.resonance.summary.totalSlots} / {RESONANCE_TOTAL_CAP}
                </span>
              </div>
              <div className="card-inspect__res-grid">
                {RESONANCE_ATTRIBUTES.map((attr) => {
                  const count = data.resonance!.summary.countsByAttr[attr]
                  const bpAdd = data.resonance!.summary.totalBpByAttr[attr]
                  return (
                    <div className="card-inspect__res-item" key={attr}>
                      <span>{RESONANCE_LABEL[attr] ?? attr}</span>
                      <b>+{(bpAdd / 100).toFixed(1)}%</b>
                      <small>
                        {count} / {RESONANCE_ATTR_CAP} 层
                      </small>
                    </div>
                  )
                })}
              </div>
              {data.resonance.records.length > 0 && (
                <div className="card-inspect__res-records">
                  {data.resonance.records.map((rec) => (
                    <div className="card-inspect__res-row" key={rec.slot}>
                      <span>槽位 #{rec.slot}</span>
                      <b>{rec.sourceCardName ?? rec.sourceCardId}</b>
                      <small>
                        {RESONANCE_LABEL[rec.attribute] ?? rec.attribute} +{(rec.valueBp / 100).toFixed(1)}%
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>原生特质</h3>
              {isTraitId(face.trait) && face.traitVerified && (
                <span className="card-inspect__badge is-owner">本人认领</span>
              )}
            </div>
            {isTraitId(face.trait) ? (
              <>
                <div className="card-inspect__trait-head">
                  <b>{TRAITS[face.trait].name}</b>
                </div>
                <p className="card-inspect__trait-effect">{TRAITS[face.trait].effect}</p>
                <p className="card-inspect__trait-quip">「{TRAITS[face.trait].quip}」</p>
              </>
            ) : (
              <p className="card-inspect__muted">该卡暂无原生特质。</p>
            )}
          </section>

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>技能配置</h3>
              {isOwner && rerollInfo ? (
                <span className="card-inspect__muted">
                  重洗消耗 {rerollInfo.cost.shards} {isHero ? "七彩" : ""}碎片 + {rerollInfo.cost.coins} 金币 · 保底{" "}
                  {rerollInfo.skillRerollCount} / {rerollInfo.pityInterval - 1}
                  {rerollInfo.selectReady ? "（可自选！）" : ""}
                </span>
              ) : (
                <span className="card-inspect__muted">
                  {face.skills.length} 个技能
                </span>
              )}
            </div>
            <div className="card-inspect__skills">
              {face.skills.map((skill, idx) => {
                const def = skillById(skill.id)
                const desc = def ? describeSkill(def) : "技能数据暂缺"
                return (
                  <div
                    className="card-inspect__skill"
                    key={`${skill.id}-${idx}`}
                    style={{ "--el-color": ELEMENT_COLOR[skill.element] } as React.CSSProperties}
                  >
                    <div className="card-inspect__skill-head">
                      <span
                        className="card-inspect__el"
                        style={{ color: ELEMENT_COLOR[skill.element] }}
                        title={ELEMENT_LABEL[skill.element]}
                        aria-label={ELEMENT_LABEL[skill.element]}
                      >
                        <ElementGlyph element={skill.element} />
                      </span>
                      <b>{skill.name}</b>
                      <span className="card-inspect__skill-tag">
                        {skill.passive ? "被动 · 0 AP" : `${skill.ap} AP`}
                      </span>
                      {isOwner && rerollInfo && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null || rerollInfo.candidates.length === 0}
                          onClick={() =>
                            rerollInfo.selectReady
                              ? setSelectingSlot(selectingSlot === idx ? null : idx)
                              : void doRerollSkill(idx)
                          }
                        >
                          {rerollInfo.selectReady ? "自选替换" : "重洗"}
                        </button>
                      )}
                    </div>
                    <p>{desc}</p>
                  </div>
                )
              })}
            </div>

            {isOwner && rerollInfo && selectingSlot !== null && (
              <div className="card-inspect__candidates">
                <div className="card-inspect__panel-head">
                  <b>为槽位 {selectingSlot + 1} 自选目标技能：</b>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    onClick={() => setSelectingSlot(null)}
                  >
                    收起
                  </button>
                </div>
                <div className="card-inspect__skills">
                  {rerollInfo.candidates.map((cand) => (
                    <div
                      className="card-inspect__skill"
                      key={cand.id}
                      style={{ "--el-color": ELEMENT_COLOR[cand.element] } as React.CSSProperties}
                    >
                      <div className="card-inspect__skill-head">
                        <span
                          className="card-inspect__el"
                          style={{ color: ELEMENT_COLOR[cand.element] }}
                          title={ELEMENT_LABEL[cand.element]}
                          aria-label={ELEMENT_LABEL[cand.element]}
                        >
                          <ElementGlyph element={cand.element} />
                        </span>
                        <b>{cand.name}</b>
                        <span className="card-inspect__skill-tag">
                          {cand.passive ? "被动 · 0 AP" : `${cand.ap} AP`}
                        </span>
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm arc-btn--primary"
                          disabled={busy !== null}
                          onClick={() => void doRerollSkill(selectingSlot, cand.id)}
                        >
                          选定
                        </button>
                      </div>
                      <p>{cand.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {errorOf("skill")}
          </section>

          <section className="card-inspect__panel">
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
              <details className="card-inspect__syn-more">
                <summary>
                  {activeSynergyList.length > 0
                    ? `未激活联合机制（${inactiveSynergyList.length} 个）`
                    : `查看全部联合机制（${inactiveSynergyList.length} 个未激活）`}
                </summary>
                <div className="card-inspect__synergies">
                  {inactiveSynergyList.map((syn) => (
                    <span key={syn.id} className="card-inspect__syn">
                      {syn.mods.join("+")} · {syn.name}
                    </span>
                  ))}
                </div>
              </details>
            )}
            {pickerSlot === null && errorOf("mod")}
          </section>
        </section>

        {/* 右栏：市场挂牌 + 卡片档案 + 全服流通与撕卡统计 + 流转历史 */}
        <main className="card-inspect__workbench">
          <section className="card-inspect__panel">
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

                {!isOwner ? (
                  <p className="card-inspect__muted">仅持有者可执行市场挂牌操作。</p>
                ) : isHero ? (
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
                          disabled={busy !== null || !validPrice || card.listed || card.locked || card.isProtected}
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

          <section className="card-inspect__panel">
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

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>流转历史</h3>
              <span className="card-inspect__muted">
                {data.history.length >= 25 ? "最近 25 条记录" : `共 ${data.history.length} 条记录`}
              </span>
            </div>
            {data.history.length === 0 ? (
              <p className="card-inspect__muted">暂无账本流转记录（早期获得的卡牌可能未记入流水）。</p>
            ) : (
              <ol className="card-inspect__history">
                {data.history.map((item) => (
                  <li key={item.id}>
                    <div>
                      <b>{formatHistoryEntry(item.source, item.kind, item.delta)}</b>
                      {item.actorName && (
                        <small>
                          {" "}
                          · {item.actorName} #{item.actorPublicId}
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
      {pickerSlot !== null && isOwner && ownerId && (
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
                    ? "还没有芯片。远征宝箱、精英和 Boss 会掉落，也能在芯片市场买到。"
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

          {listedChips.length > 0 && (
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

          {marketChipsForSale.length > 0 && (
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
