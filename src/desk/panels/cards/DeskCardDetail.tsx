import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { LuTrash2 } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { ModChipPanel } from "./ModChipPanel"
import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { GameCardFace } from "@/card/GameCardFace"
import { CardStatsBars } from "./CardStatsBars"
import { TRAITS } from "@choke/shared/content"
import { isTraitId } from "@choke/shared/traits"
import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  CONSTELLATION_BONUS,
  ELEMENT_LABEL,
  JOB_LABEL,
  battlePower,
  formatNo,
} from "@/card/data"
import { FOIL_COST, FOIL_REROLL_COST, MARKET_MAX_PRICE, essenceOf } from "@/card/economy"
import { defaultListingPrice } from "@choke/shared/economy"
import {
  breakthroughCoinCost,
  constellationCap,
  expToNext,
  investedExp,
  refundExpOf,
  isHeroCardId,
  levelCap,
  totalExpAtLevel,
} from "@choke/shared/progression"
import { ITEMS, SHARDS_PER_DISMANTLE, shardItemId, type ItemStack } from "@choke/shared/items"
import { skillById } from "@choke/shared/skills"
import { describeSkill } from "@choke/shared/skill-check"
import {
  RESONANCE_ATTRIBUTES,
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
} from "@choke/shared/resonance"
import { useModal } from "@/ui/useModal"

import { emitTutorialEvent } from "@/tutorial/events"
import { useTutorialProgress } from "@/tutorial/store"
import { isModuleUnlocked, lockHintOf } from "@/tutorial/unlocks"

import {
  ApiError,
  allocateExpPool,
  ascendCard,
  dismantleCard,
  enhanceCard,
  fetchFuel,
  fetchMe,
  fetchResonance,
  fetchSkillRerollInfo,
  fetchUserCards,
  levelUpCard,
  listMarketCard,
  rerollCardSkill,
  toFace,
  type ApiUserCard,
  type ItemWallet,
  type ResonanceOverview,
  type SkillRerollInfo,
} from "@/desk/session/api"
import "@/desk/book-surface.css"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import { emitDeskData } from "@/desk/session/events"
import "./desk-card-detail.css"
import "@/desk/panels/cards/card-detail-fx.css"
import { HudIcon, type HudIconName } from "@/desk/hud/HudIcon"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import "@/desk/hud/hud.css"
import "@/desk/hud/hud-compat.css"
import "@/desk/panels/cards/card-detail-hud.css"

interface Props {
  card: ApiUserCard
  userId: string | null
  readOnly?: boolean
  /** 桌面 HUD 外观：左边实物卡面，右边一块实底的游戏面板（Flat UI 不传） */
  hud?: boolean
  onClose: () => void
  onChanged?: () => void
  onDismantled?: (userCardId: number) => void
}

type Pending =
  | { kind: "ascend"; material?: ApiUserCard }
  | { kind: "list"; value: number }
  | { kind: "dismantle" }
  | { kind: "exp"; amount: number }
  | { kind: "foil" }
  | { kind: "reroll" }
interface Message {
  text: string
  error?: boolean
}

/** 分解成功后留这么久给玩家看反馈，再关弹窗 */
const DISMANTLE_CLOSE_MS = 1100
/** 与 card-detail-out 的时长一致 */
const CLOSE_MS = 160

function describeStacks(stacks: readonly ItemStack[]): string {
  return stacks.map((stack) => `${ITEMS[stack.itemId]?.name ?? stack.itemId} ×${stack.count}`).join("、")
}

type DetailTab = "train" | "stars" | "skills" | "manage"

const DETAIL_TABS: readonly { id: DetailTab; label: string; icon: HudIconName }[] = [
  { id: "train", label: "养成", icon: "level" },
  { id: "stars", label: "命座", icon: "star" },
  { id: "skills", label: "技能", icon: "bolt" },
  { id: "manage", label: "交易 / 处置", icon: "tag" },
]

/** 每个区块同一种小标题：图标 + 标题 + 一条延长线，右端可以挂一句说明或数字 */
function SectionHead({ icon, title, children }: { icon: HudIconName; title: string; children?: ReactNode }) {
  return (
    <div className="card-detail__sec">
      <span className="card-detail__sec-icon">
        <HudIcon name={icon} />
      </span>
      <h3>{title}</h3>
      {children != null && children !== false && <span className="card-detail__sec-aside">{children}</span>}
    </div>
  )
}

export function CardDetail({ card, userId, readOnly = false, hud = false, onClose, onChanged, onDismantled }: Props) {
  const [current, setCurrent] = useState(card)
  const [fuel, setFuel] = useState<ApiUserCard[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [listed, setListed] = useState(false)
  const [essence, setEssence] = useState<number | null>(null)
  const [expPool, setExpPool] = useState<number | null>(null)
  const [expAllocInput, setExpAllocInput] = useState("")
  const [items, setItems] = useState<ItemWallet | null>(null)
  const [coins, setCoins] = useState<number | null>(null)
  const [rerollInfo, setRerollInfo] = useState<SkillRerollInfo | null>(null)
  const [meLoadFailed, setMeLoadFailed] = useState(false)
  const [fuelLoadFailed, setFuelLoadFailed] = useState(false)
  const [rerollLoadFailed, setRerollLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [resonance, setResonance] = useState<ResonanceOverview | null>(null)
  const [mirrorCards, setMirrorCards] = useState<ApiUserCard[]>([])
  const [mirrorPickerOpen, setMirrorPickerOpen] = useState(false)
  const [selectingSlot, setSelectingSlot] = useState<number | null>(null)
  const [tab, setTab] = useState<DetailTab>(readOnly ? "skills" : "train")
  const [price, setPrice] = useState(() => String(defaultListingPrice(card.rarity)))
  const progress = useTutorialProgress(userId)
  const marketUnlocked = isModuleUnlocked("market", progress)
  const dialogRef = useRef<HTMLDivElement>(null)
  const fuelController = useRef<AbortController | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const closing = useRef(false)
  const [isClosing, setClosing] = useState(false)

  const face = useMemo(() => toFace(current), [current])
  const loadFailures = [
    meLoadFailed && "精华 / 经验池 / 金币",
    fuelLoadFailed && "可熔卡",
    rerollLoadFailed && "洗技能信息",
  ].filter((item): item is string => Boolean(item))

  /** 玩家自己关掉（×、点外面、Esc）：先播一小段退场动画，再真正合上 */
  const close = () => {
    if (closing.current) return
    closing.current = true
    playSfx("close")
    setClosing(true)
    closeTimer.current = window.setTimeout(onClose, CLOSE_MS)
  }

  // Esc 先收起确认条，再关弹窗
  useModal(dialogRef, {
    onClose: () => (pending ? setPending(null) : close()),
  })

  useEffect(() => {
    // 卡被抽出来放到面前
    playSfx("paper")
    return () => window.clearTimeout(closeTimer.current)
  }, [])

  useEffect(() => {
    if (readOnly || !userId) return
    let cancelled = false
    fetchMe()
      .then((data) => {
        if (!cancelled) {
          setMeLoadFailed(false)
          setEssence(data.essence)
          setExpPool(data.expPool ?? 0)
          setItems(data.items ?? {})
          setCoins(data.coins)
        }
      })
      .catch(() => {
        if (!cancelled) setMeLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [readOnly, userId, reloadKey])

  /** 重新拉可熔卡：新请求顶掉还没回来的旧请求，关弹窗时一并取消 */
  const loadFuel = (userCardId: number) => {
    if (!userId) return
    fuelController.current?.abort()
    const controller = new AbortController()
    fuelController.current = controller
    fetchFuel(userId, userCardId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setFuelLoadFailed(false)
          setFuel(data.rows)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFuelLoadFailed(true)
      })
  }

  useEffect(() => {
    if (readOnly || !userId) return
    const controller = new AbortController()
    fuelController.current = controller
    fetchFuel(userId, card.userCardId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setFuelLoadFailed(false)
          setFuel(data.rows)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFuelLoadFailed(true)
      })
    return () => controller.abort()
  }, [readOnly, userId, card.userCardId, reloadKey])

  useEffect(() => {
    if (readOnly || !userId || isHeroCardId(card.id)) return
    const controller = new AbortController()
    fetchSkillRerollInfo(userId, card.userCardId, controller.signal)
      .then((info) => {
        if (!controller.signal.aborted) {
          setRerollLoadFailed(false)
          setRerollInfo(info)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRerollLoadFailed(true)
      })
    return () => controller.abort()
  }, [readOnly, userId, card.id, card.userCardId, reloadKey])

  useEffect(() => {
    if (readOnly || !userId || !isHeroCardId(card.id)) return
    const controller = new AbortController()
    fetchResonance(userId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResonance(data)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setMessage({
          text: reason instanceof Error ? `读取共鸣记录失败：${reason.message}` : "读取共鸣记录失败",
          error: true,
        })
      })
    ;(async () => {
      try {
        const first = await fetchUserCards(userId, {
          cardType: "mirror",
          limit: 60,
          page: 0,
          signal: controller.signal,
        })
        const all = [...first.rows]
        const totalPages = Math.ceil(first.total / 60)
        for (let p = 1; p < totalPages; p += 1) {
          if (controller.signal.aborted) return
          const next = await fetchUserCards(userId, {
            cardType: "mirror",
            limit: 60,
            page: p,
            signal: controller.signal,
          })
          all.push(...next.rows)
        }
        if (!controller.signal.aborted) {
          setMirrorCards(all)
        }
      } catch (reason: unknown) {
        if (controller.signal.aborted) return
        setMessage({
          text: reason instanceof Error ? `读取镜像卡列表失败：${reason.message}` : "读取镜像卡列表失败",
          error: true,
        })
      }
    })()
    return () => controller.abort()
  }, [readOnly, userId, card.id])

  useEffect(() => () => fuelController.current?.abort(), [])

  const hero = isHeroCardId(current.id)
  const cap = levelCap(hero)
  const conCap = constellationCap(hero)
  const need = expToNext(current.level, current.rarity, hero)
  const maxed = current.level >= cap
  const canLevel = !maxed && current.exp >= need
  const btCoins = breakthroughCoinCost(current.level)
  const ownShardId = shardItemId(current.rarity)
  const ownShardCount = items?.[ownShardId] ?? 0
  const sameCardFuel = fuel.filter((row) => row.id === current.id).length
  const resonatedSources = useMemo(
    () => new Set(resonance?.records.map((r) => r.sourceCardId) ?? []),
    [resonance],
  )
  const availableMirrors = useMemo(
    () => mirrorCards.filter((m) => !resonatedSources.has(m.id)),
    [mirrorCards, resonatedSources],
  )
  const canAscend =
    current.constellation < conCap && (hero ? availableMirrors.length > 0 : sameCardFuel > 0)
  const expPct = maxed ? 100 : Math.min(100, (current.exp / Math.max(1, need)) * 100)
  const expRoom = Math.max(
    0,
    totalExpAtLevel(cap, current.rarity, hero) - investedExp(current.level, current.exp, current.rarity, hero),
  )
  const dismantleEssence = essenceOf(current.rarity, current.foil)
  const dismantleExp = refundExpOf(current.level, current.exp, current.rarity, hero)
  const bp = battlePower(face)
  const nextStarBp = battlePower({ ...face, constellation: current.constellation + 1 })

  async function run<
    T extends { card: ApiUserCard; essence?: number; items?: ItemWallet; coins?: number },
  >(
    label: string,
    action: () => Promise<T>,
    done: (result: T) => string,
    sound: () => void,
  ) {
    if (!userId || busy !== null) return
    setBusy(label)
    setMessage(null)
    try {
      const result = await action()
      sound()
      setCurrent(result.card)
      if (typeof result.essence === "number") setEssence(result.essence)
      if (result.items) setItems(result.items)
      if (typeof result.coins === "number") setCoins(result.coins)
      setMessage({ text: done(result) })
      onChanged?.()
      loadFuel(result.card.userCardId)
    } catch (error) {
      playSfx("error")
      const code = error instanceof ApiError ? error.code : undefined
      let text: string
      if (code === "card_listed") {
        setListed(true)
        text = "这张卡正在市场上架，请先下架后再操作"
      } else if (code === "in_expedition") {
        text = "这张卡正在远征出征中，暂不能操作"
      } else if (code === "not_enough_coins") {
        text = "金币不足"
      } else if (code === "not_enough_exp") {
        text = "经验不足"
      } else if (code === "not_enough_items") {
        text = "材料不足"
      } else if (code === "already_foil") {
        text = "这张卡已经是闪卡了"
      } else if (code === "feature_locked") {
        text = error instanceof ApiError ? error.message : "功能暂未解锁"
      } else {
        text = error instanceof Error ? error.message : "操作失败"
      }
      setMessage({ text, error: true })
    } finally {
      setBusy(null)
    }
  }

  const levelUp = () => {
    if (!userId) return
    return run(
      "level",
      () => levelUpCard(userId, current.userCardId),
      (result) => `升级成功，消耗 ${result.spent} EXP`,
      () => {
        playSfx("levelup")
        emitTutorialEvent("card-upgraded")
      },
    )
  }

  const allocateExp = async (amount: number) => {
    if (!userId || busy !== null || listed) return
    if (!Number.isInteger(amount) || amount <= 0) {
      setMessage({ text: "请输入大于 0 的整数经验值", error: true })
      return
    }
    setBusy("exp-pool")
    setMessage(null)
    try {
      const result = await allocateExpPool(userId, current.userCardId, amount)
      playSfx("levelup")
      setCurrent(result.card)
      setExpPool(result.expPool)
      setExpAllocInput("")
      setMessage({ text: `已从经验池分配 +${result.spent.toLocaleString("en-US")} EXP` })
      onChanged?.()
      emitDeskData("user")
    } catch (error) {
      playSfx("error")
      const code = error instanceof ApiError ? error.code : undefined
      if (code === "not_enough_exp_pool") {
        fetchMe()
          .then((me) => setExpPool(me.expPool ?? 0))
          .catch(() => {})
      }
      let text: string
      if (code === "card_listed") {
        setListed(true)
        text = "挂在市场上的卡不能分配经验，请先下架"
      } else if (code === "max_level") {
        text = "已经满级，不需要经验了"
      } else if (code === "exp_over_cap" || code === "not_enough_exp_pool") {
        text = error instanceof ApiError ? error.message : "经验分配失败"
      } else {
        text = error instanceof Error ? error.message : "经验分配失败"
      }
      setMessage({ text, error: true })
    } finally {
      setBusy(null)
    }
  }

  const ascend = async (material?: ApiUserCard) => {
    if (!userId || busy !== null) return
    setBusy("ascend")
    setMessage(null)
    try {
      const result = await ascendCard(userId, current.userCardId, material?.userCardId)
      playSfx("levelup", { rate: 1.25 })
      setCurrent(result.card)
      if (result.resonance && result.summary) {
        setResonance({ records: result.resonance, summary: result.summary })
      }
      if (material) {
        setMirrorCards((prev) => prev.filter((c) => c.userCardId !== result.consumedUserCardId))
        setMirrorPickerOpen(false)
      }
      const resMsg = result.addedResonance
        ? `命座 +1 · 共鸣 +${(result.addedResonance.valueBp / 100).toFixed(1)}% ${result.addedResonance.attribute}`
        : result.capped
          ? "命座 +1（共鸣槽位已满）"
          : "命座 +1"
      setMessage({ text: resMsg })
      onChanged?.()
      loadFuel(result.card.userCardId)
    } catch (error) {
      playSfx("error")
      const code = error instanceof ApiError ? error.code : undefined
      let text: string
      if (code === "duplicate_source") text = "该镜像卡已提供过共鸣，请换一张不同的镜像卡"
      else if (code === "invalid_material") text = "只能消耗镜像卡为本体卡升命座"
      else if (code === "in_expedition") text = "选中的镜像卡正在远征出征中，暂不能消耗"
      else if (code === "max_constellation") text = "命座已达上限"
      else if (code === "missing_material") text = "请先选择一张镜像卡"
      else text = error instanceof Error ? error.message : "升命座失败"
      setMessage({ text, error: true })
    } finally {
      setBusy(null)
    }
  }

  const doReroll = async (slot: number, skillId?: string) => {
    if (!userId || busy !== null || listed) return
    setBusy(`reroll-${slot}`)
    setMessage(null)
    try {
      const result = await rerollCardSkill(userId, current.userCardId, { slot, skillId })
      playSfx("shine")
      setCurrent(result.card)
      setCoins(result.coins)
      setItems(result.items)
      setSelectingSlot(null)
      setRerollInfo((prev) =>
        prev
          ? {
              ...prev,
              skillRerollCount: result.skillRerollCount,
              pityInterval: result.pityInterval,
              remainingUntilSelect: Math.max(0, result.pityInterval - 1 - result.skillRerollCount),
              selectReady: result.selectReady,
            }
          : prev,
      )
      const prevName = skillById(result.previousSkillId)?.name ?? result.previousSkillId
      const nextName = skillById(result.newSkillId)?.name ?? result.newSkillId
      setMessage({
        text: `${result.mode === "select" ? "自选洗技能" : "随机洗技能"}：${prevName} → ${nextName}`,
      })
      onChanged?.()
      fetchSkillRerollInfo(userId, current.userCardId)
        .then((freshInfo) => setRerollInfo(freshInfo))
        .catch(() => {})
    } catch (error) {
      playSfx("error")
      const code = error instanceof ApiError ? error.code : undefined
      if (code === "card_listed") {
        setListed(true)
        setSelectingSlot(null)
        setMessage({ text: "这张卡正在市场上架，请先下架后再洗技能", error: true })
      } else if (code === "in_expedition") {
        setSelectingSlot(null)
        setMessage({ text: "这张卡正在远征出征中，暂不能洗技能", error: true })
      } else if (code === "select_not_ready" || code === "skill_id_required") {
        fetchSkillRerollInfo(userId, current.userCardId)
          .then((fresh) => setRerollInfo(fresh))
          .catch(() => {})
        setMessage({ text: error instanceof Error ? error.message : "洗技能状态已变化，已刷新", error: true })
      } else if (code === "not_enough_coins") {
        setMessage({ text: error instanceof Error ? error.message : "金币不足，无法洗技能", error: true })
      } else if (code === "not_enough_items") {
        setMessage({ text: error instanceof Error ? error.message : "同品质碎片不足，无法洗技能", error: true })
      } else {
        setMessage({ text: error instanceof Error ? error.message : "洗技能失败", error: true })
      }
    } finally {
      setBusy(null)
    }
  }

  const enhance = () => {
    if (!userId) return
    return run(
      "foil",
      () => enhanceCard(userId, current.userCardId, "foil"),
      () => "已镀闪，卡面获得闪卡外观",
      () => playSfx("shine"),
    )
  }

  const reroll = () => {
    if (!userId) return
    return run(
      "foil-reroll",
      () => enhanceCard(userId, current.userCardId, "reroll"),
      () => "已重抽，换了一种全息特效",
      () => playSfx("shine"),
    )
  }

  /** 通用分解：任意卡 → 碎片（闪卡另给精华），本体卡除外。成功后先给反馈，稍后再关弹窗。 */
  const dismantle = async () => {
    if (!userId || busy !== null) return
    setBusy("dismantle")
    setMessage(null)
    let ok = false
    try {
      const result = await dismantleCard(userId, current.userCardId)
      ok = true
      playSfx("shatter")
      setEssence(result.essence)
      setExpPool(result.expPool)
      setItems(result.items)
      setMessage({
        text: `已分解 · ${describeStacks(result.itemsGained)}${result.expGained > 0 ? ` · +${result.expGained.toLocaleString("en-US")} 经验池` : ""}${result.essenceGained > 0 ? ` · +${result.essenceGained} 精华` : ""}`,
      })
      onDismantled?.(result.removedUserCardId)
      onChanged?.()
      emitDeskData("packs")
      closeTimer.current = window.setTimeout(onClose, DISMANTLE_CLOSE_MS)
    } catch (error) {
      playSfx("error")
      setMessage({ text: error instanceof Error ? error.message : "分解失败", error: true })
    } finally {
      if (!ok) setBusy(null)
    }
  }

  const askList = () => {
    if (!userId || busy !== null) return
    if (!marketUnlocked) {
      setMessage({ text: `${lockHintOf("market", progress)}，现在不能上架`, error: true })
      return
    }
    const value = Number(price)
    if (!Number.isInteger(value) || value <= 0 || value > MARKET_MAX_PRICE) {
      setMessage({
        text: `价格必须是 1 – ${MARKET_MAX_PRICE.toLocaleString("en-US")} 的整数`,
        error: true,
      })
      return
    }
    setMessage(null)
    setPending({ kind: "list", value })
  }

  const list = async (value: number) => {
    if (!userId || busy !== null) return
    setBusy("list")
    setMessage(null)
    try {
      await listMarketCard(userId, current.userCardId, value)
      playSfx("coin")
      setListed(true)
      setMessage({ text: `已上架市场 · ${value.toLocaleString("en-US")} 金币` })
      onChanged?.()
      emitDeskData("packs")
    } catch (error) {
      playSfx("error")
      const code = error instanceof ApiError ? error.code : undefined
      let text: string
      if (code === "already_listed") {
        setListed(true)
        text = "这张卡已经在市场上架了"
      } else if (code === "in_expedition") {
        text = "这张卡正在远征出征中，暂不能上架"
      } else if (code === "not_enough_coins") {
        text = "金币不足以支付上架押金"
      } else if (code === "price_out_of_band" || code === "feature_locked") {
        text = error instanceof ApiError ? error.message : "无法上架"
      } else {
        text = error instanceof Error ? error.message : "上架失败"
      }
      setMessage({ text, error: true })
    } finally {
      setBusy(null)
    }
  }

  const confirmPending = () => {
    const action = pending
    setPending(null)
    if (!action) return
    if (action.kind === "ascend") void ascend(action.material)
    else if (action.kind === "list") void list(action.value)
    else if (action.kind === "exp") void allocateExp(action.amount)
    else if (action.kind === "foil") void enhance()
    else if (action.kind === "reroll") void reroll()
    else void dismantle()
  }

  return createPortal(
    <div
      className={`${hud ? "card-detail hud is-hud" : "card-detail"}${isClosing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      ref={dialogRef}
      onClick={close}
    >
      <div className="card-detail__panel" data-light onClick={(event) => event.stopPropagation()}>

        <div className="card-detail__face">
          <GameCardFace card={face} />
        </div>

        <div
          className="card-detail__info"
          style={
            {
              "--rc": RARITY_COLOR[current.rarity],
              "--rc-ink": current.rarity === "Mythic" ? "#fff" : "#1c1216",
            } as CSSProperties
          }
        >
          <div className="card-detail__head">
            <h2 className="card-detail__name">{current.name}</h2>
            <div className="card-detail__tags">
              <span className="card-detail__tag card-detail__tag--rarity">
                <i style={{ "--c": RARITY_COLOR[current.rarity] } as CSSProperties} aria-hidden />
                {rarityName(current.rarity, getLocale())}
              </span>
              <span className="card-detail__tag card-detail__tag--job">
                <JobGlyph job={current.job} />
                {JOB_LABEL[current.job]}
              </span>
              {current.foil && (
                <span className="card-detail__tag card-detail__tag--foil">
                  <HudIcon name="sparkle" aria-hidden />
                  闪卡
                </span>
              )}
              {current.uuid && (
                <button
                  type="button"
                  className="bk-btn bk-btn--sm"
                  style={{ marginLeft: "auto" }}
                  onClick={() => {
                    window.location.assign(`/cards/${current.uuid}`)
                  }}
                >
                  完整详情 / 养成 ↗
                </button>
              )}
            </div>
          </div>

          {isTraitId(face.trait) && (
            <div className="card-detail__trait">
              <div className="card-detail__trait-head">
                <b>{TRAITS[face.trait].name}</b>
                {face.traitVerified && <span className="card-detail__verified">本人认领</span>}
              </div>
              <p>{TRAITS[face.trait].effect}</p>
            </div>
          )}

          <div className="card-detail__stats">
            <div className="bk-stat card-detail__stat">
              <span>
                <HudIcon name="swords" />
                战力
              </span>
              <b key={bp}>{bp.toLocaleString("en-US")}</b>
            </div>
            {readOnly ? (
              <div className="bk-stat card-detail__stat">
                <span>
                  <HudIcon name="codex" />
                  图鉴编号
                </span>
                <b>{formatNo(current.no, current.total).replace("/", " / ")}</b>
              </div>
            ) : (
              <>
                <div className="bk-stat card-detail__stat">
                  <span>
                    <HudIcon name="level" />
                    等级
                  </span>
                  <b key={current.level}>
                    Lv.{current.level}
                    <small> / {cap}</small>
                  </b>
                </div>
                <div className="bk-stat card-detail__stat">
                  <span>
                    <HudIcon name="star" />
                    命座
                  </span>
                  <b key={current.constellation}>
                    {current.constellation}
                    <small> / {conCap}</small>
                  </b>
                  <em className="card-detail__pips" aria-hidden>
                    {Array.from({ length: conCap }, (_, i) => (
                      <i key={i} className={i < current.constellation ? "is-on" : undefined} />
                    ))}
                  </em>
                </div>
              </>
            )}
          </div>

          <CardStatsBars face={face} chips={current.chips ?? []} compact />

          {!readOnly && (
            <div className="card-detail__tabs" role="tablist" aria-label="卡牌操作分区">
              {DETAIL_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className="card-detail__tab"
                  aria-selected={tab === item.id}
                  onClick={() => {
                    if (tab === item.id) return
                    playSfx("tick")
                    setTab(item.id)
                  }}
                >
                  <HudIcon name={item.icon} />
                  <span>{item.label}</span>
                  {item.id === "skills" && rerollInfo?.selectReady && (
                    <HudIcon name="star" className="card-detail__tab-star" aria-label="可以自选技能" />
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="card-detail__body" key={readOnly ? "codex" : tab}>
            {message && (
              <p
                className={`card-detail__message ${message.error ? "is-error" : ""}`}
                role={message.error ? "alert" : "status"}
              >
                <HudIcon name={message.error ? "warn" : "check"} />
                {message.text}
              </p>
            )}

            {loadFailures.length > 0 && (
              <p className="card-detail__load-error" role="alert">
                <span>读取失败：{loadFailures.join("、")}，相关按钮可能被误判为不可用。</span>
                <button
                  type="button"
                  className="bk-btn bk-btn--sm"
                  onClick={() => setReloadKey((key) => key + 1)}
                >
                  重试
                </button>
              </p>
            )}

            {!readOnly && tab === "train" && (
              <>
                <section className="card-detail__group card-detail__level">
                  <SectionHead icon="level" title="等级">
                    {maxed ? (
                      "已满级"
                    ) : (
                      <>
                        EXP <b className="bk-num">{current.exp.toLocaleString("en-US")}</b> /{" "}
                        {need.toLocaleString("en-US")}
                      </>
                    )}
                  </SectionHead>
                  <div className="bk-bar card-detail__exp" style={{ "--p": expPct } as CSSProperties}>
                    <i />
                  </div>
                  {canLevel ? (
                    <div className="card-detail__actions">
                      <button
                        type="button"
                        className="bk-btn bk-btn--main"
                        data-tutorial-id="card-detail-upgrade"
                        onClick={() => void levelUp()}
                        disabled={busy !== null}
                      >
                        {busy === "level"
                          ? "突破中…"
                          : btCoins > 0
                            ? `突破升级（${btCoins} 金币）`
                            : `升到 Lv.${current.level + 1} · ${need} EXP`}
                      </button>
                    </div>
                  ) : (
                    <p className="bk-note">
                      {maxed
                        ? `已经是 Lv.${cap}，不能再升了。`
                        : `还差 ${Math.max(0, need - current.exp).toLocaleString("en-US")} EXP 升到 Lv.${current.level + 1}，可以从下面的经验池补。`}
                    </p>
                  )}
                </section>

                <section className="card-detail__group">
                  <SectionHead icon="orb" title="经验池">
                    远征累计获得，可分给任意卡
                  </SectionHead>
                  <div className="card-detail__pool">
                    <b className="bk-num card-detail__pool-num">
                      {expPool != null ? expPool.toLocaleString("en-US") : "—"}
                      <small>EXP</small>
                    </b>
                    {!maxed && expRoom > 0 && (expPool ?? 0) > 0 && !listed && (
                      <div className="card-detail__actions">
                        {!canLevel && (
                          <button
                            type="button"
                            className="bk-btn bk-btn--sm bk-btn--main"
                            data-tutorial-id="card-detail-pool-alloc"
                            disabled={busy !== null}
                            onClick={() =>
                              void allocateExp(Math.min(expPool ?? 0, Math.max(1, need - current.exp)))
                            }
                          >
                            {busy === "exp-pool"
                              ? "分配中…"
                              : `补到下一级 (+${Math.min(expPool ?? 0, Math.max(1, need - current.exp)).toLocaleString("en-US")})`}
                          </button>
                        )}
                        <button
                          type="button"
                          className="bk-btn bk-btn--sm"
                          disabled={busy !== null}
                          onClick={() => setPending({ kind: "exp", amount: Math.min(expPool ?? 0, expRoom) })}
                        >
                          {expPool! >= expRoom
                            ? `一次喂到满级 (+${expRoom.toLocaleString("en-US")})`
                            : `全部投入 (+${(expPool ?? 0).toLocaleString("en-US")})`}
                        </button>
                        <div className="card-detail__market-row">
                          <input
                            className="bk-input bk-num"
                            type="number"
                            min={1}
                            max={Math.min(expPool ?? 0, expRoom)}
                            placeholder="自定义"
                            value={expAllocInput}
                            onChange={(event) => setExpAllocInput(event.target.value)}
                            aria-label="自定义分配经验值"
                          />
                          <button
                            type="button"
                            className="bk-btn bk-btn--sm"
                            disabled={busy !== null || !expAllocInput.trim()}
                            onClick={() => void allocateExp(Number(expAllocInput))}
                          >
                            分配
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  {pending?.kind === "exp" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认分配"
                      message={`从经验池分 ${pending.amount.toLocaleString("en-US")} EXP 给 ${current.name}（经验池 ${(expPool ?? 0).toLocaleString("en-US")} → ${Math.max(0, (expPool ?? 0) - pending.amount).toLocaleString("en-US")}）。分出去的经验不能直接收回，分解这张卡时会按比例返还到经验池（回收不返还经验池）。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>

                <section className="card-detail__group">
                  <SectionHead icon="sparkle" title="镀闪">
                    {current.foil ? "重抽这张卡的全息特效" : "镀成闪卡，卡面带闪光"}
                  </SectionHead>
                  <div className="card-detail__pool">
                    <span className="card-detail__wallet">
                      <HudIcon name="essence" />
                      <span>闪卡精华</span>
                      <b className="bk-num">{essence ?? "—"}</b>
                      <em>/ 需要 {current.foil ? FOIL_REROLL_COST : FOIL_COST}</em>
                    </span>
                    <button
                      type="button"
                      className="bk-btn"
                      onClick={() => setPending({ kind: current.foil ? "reroll" : "foil" })}
                      disabled={busy !== null || (essence ?? 0) < (current.foil ? FOIL_REROLL_COST : FOIL_COST)}
                    >
                      <HudIcon name="sparkle" />
                      {current.foil ? `重抽特效 · ${FOIL_REROLL_COST}` : `精华镀闪 · ${FOIL_COST}`}
                    </button>
                  </div>
                  {!current.foil && (
                    <p className="bk-note">精华只来自分解闪卡，用于镀闪和重抽特效。</p>
                  )}
                  {pending?.kind === "reroll" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认重抽"
                      message={`消耗 ${FOIL_REROLL_COST} 闪卡精华（${(essence ?? 0).toLocaleString("en-US")} → ${Math.max(0, (essence ?? 0) - FOIL_REROLL_COST).toLocaleString("en-US")}），给 ${current.name} 随机换一种全息特效。只改外观，抽到哪种算哪种。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                  {pending?.kind === "foil" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认镀闪"
                      message={`消耗 ${FOIL_COST} 闪卡精华（${(essence ?? 0).toLocaleString("en-US")} → ${Math.max(0, (essence ?? 0) - FOIL_COST).toLocaleString("en-US")}），把 ${current.name} 镀成闪卡。镀闪后不能撤销。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>
                {userId && (
                  <section className="card-detail__group">
                    <SectionHead icon="sparkle" title="MOD 芯片" />
                    <ModChipPanel
                      userId={userId}
                      userCardId={current.userCardId}
                      onChanged={() => {
                        setReloadKey((k) => k + 1)
                        onChanged?.()
                      }}
                    />
                  </section>
                )}
              </>
            )}

            {!readOnly && tab === "stars" && (
              <>
                <section className="card-detail__group">
                  <SectionHead icon="star" title="命座">
                    <b className="bk-num">{current.constellation}</b> / {conCap}
                  </SectionHead>
                  <ol className="card-detail__stars" aria-label={`命座 ${current.constellation} / ${conCap}`}>
                    {Array.from({ length: conCap }, (_, i) => (
                      <li
                        key={i}
                        className={
                          i < current.constellation ? "is-on" : i === current.constellation ? "is-next" : undefined
                        }
                      >
                        <HudIcon name="star" />
                      </li>
                    ))}
                  </ol>
                  {current.constellation >= conCap ? (
                    <p className="bk-note">命座已满。</p>
                  ) : (
                    <>
                      <div className="card-detail__preview">
                        <span>升到 {current.constellation + 1} 命</span>
                        <b className="bk-num">{bp.toLocaleString("en-US")}</b>
                        <HudIcon name="arrow-right" />
                        <b className="bk-num is-up">{nextStarBp.toLocaleString("en-US")}</b>
                        {!hero && <em>战力 +{Math.round(CONSTELLATION_BONUS[current.rarity] * 100)}% / 命</em>}
                      </div>
                      {hero && (
                        <p className="bk-note">
                          本体卡升命座消耗 1 张镜像卡，同时触发一次共鸣，随机加一项属性。每张镜像卡只能共鸣一次。
                        </p>
                      )}
                    </>
                  )}
                  {current.constellation < conCap && (
                    <div className="card-detail__actions">
                      <button
                        type="button"
                        className="bk-btn bk-btn--main"
                        onClick={() => {
                          if (hero) setMirrorPickerOpen((open) => !open)
                          else setPending({ kind: "ascend" })
                        }}
                        disabled={!canAscend || busy !== null}
                      >
                        <HudIcon name="star" />
                        {busy === "ascend"
                          ? "升命中…"
                          : hero && mirrorPickerOpen
                            ? "收起镜像卡"
                            : `升命座 ${current.constellation} → ${current.constellation + 1}`}
                      </button>
                      <span className="card-detail__fuel">
                        {hero
                          ? `可用镜像卡 ${availableMirrors.length} 张`
                          : fuelLoadFailed
                            ? "同名卡读取失败，点上方「重试」"
                            : `消耗 1 张同名卡 · 持有 ${sameCardFuel} 张`}
                      </span>
                    </div>
                  )}
                  {hero && mirrorPickerOpen && current.constellation < conCap && (
                    <div className="card-detail__mirror-picker">
                      <div className="card-detail__resonance-head">
                        <span>选一张镜像卡消耗（同时触发共鸣）</span>
                      </div>
                      {mirrorCards.length === 0 ? (
                        <p className="card-detail__resonance-empty">背包/卡册里还没有镜像卡。</p>
                      ) : (
                        <div className="card-detail__mirror-list">
                          {mirrorCards.map((m) => {
                            const alreadyUsed = resonatedSources.has(m.id)
                            return (
                              <button
                                key={m.userCardId}
                                type="button"
                                className="bk-btn bk-btn--sm"
                                disabled={alreadyUsed || busy !== null}
                                title={alreadyUsed ? "该镜像卡已提供过共鸣" : `消耗 ${m.name} 升命座`}
                                onClick={() => setPending({ kind: "ascend", material: m })}
                              >
                                {m.name} · {rarityName(m.rarity, getLocale())} Lv.{m.level}
                                {alreadyUsed ? "（已共鸣）" : ""}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  {pending?.kind === "ascend" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认升命座"
                      message={
                        pending.material
                          ? `升命座：消耗镜像卡「${pending.material.name}」（Lv.${pending.material.level}），${current.name} 的命座 ${current.constellation} → ${current.constellation + 1}，并触发共鸣。消耗的卡不会返还。`
                          : `升命座：消耗 1 张同名卡（还剩 ${sameCardFuel} 张），${current.name} 的命座 ${current.constellation} → ${current.constellation + 1}。消耗的卡不会返还。`
                      }
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>

                {hero && resonance && (
                  <section className="card-detail__group card-detail__resonance">
                    <SectionHead icon="link" title="本体共鸣">
                      <b className="bk-num">{resonance.summary.totalSlots}</b> / {RESONANCE_TOTAL_CAP}
                    </SectionHead>
                    <div className="card-detail__resonance-grid">
                      {RESONANCE_ATTRIBUTES.map((attr) => {
                        const bp = resonance.summary.totalBpByAttr[attr]
                        const cnt = resonance.summary.countsByAttr[attr]
                        return (
                          <div key={attr} className="card-detail__resonance-stat">
                            <span>{attr}</span>
                            <b className="bk-num">+{(bp / 100).toFixed(1)}%</b>
                            <em>
                              {cnt}/{RESONANCE_ATTR_CAP}
                            </em>
                          </div>
                        )
                      })}
                    </div>
                    {resonance.records.length > 0 ? (
                      <ul className="card-detail__resonance-list">
                        {resonance.records.map((rec) => (
                          <li key={rec.slot}>
                            <span>#{rec.slot}</span>
                            <b>{rec.sourceCardId}</b>
                            <em className="bk-num">
                              +{(rec.valueBp / 100).toFixed(1)}% {rec.attribute}
                            </em>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="card-detail__resonance-empty">
                        尚无共鸣记录，升命座吞噬镜像卡可获得属性加成。
                      </p>
                    )}
                  </section>
                )}
              </>
            )}

            {(readOnly || tab === "skills") && (
              <section className="card-detail__group card-detail__skills" data-tutorial-id="card-detail-skills">
                <SectionHead icon="bolt" title="技能">
                  {!readOnly && !hero && rerollInfo && (
                    <span className="card-detail__reroll-pity">
                      {rerollInfo.selectReady ? (
                        <>
                          <HudIcon name="star" aria-hidden />
                          已触发逢 {rerollInfo.pityInterval} 自选
                        </>
                      ) : (
                        `洗技能保底 ${rerollInfo.skillRerollCount}/${rerollInfo.pityInterval - 1}`
                      )}
                      {" · "}
                      {rerollInfo.cost.shards} {rarityName(current.rarity, getLocale())} 碎片 + {rerollInfo.cost.coins} 金币
                    </span>
                  )}
                </SectionHead>
                {!readOnly && !hero && (
                  <div className="card-detail__wallet">
                    <HudIcon name="gem" />
                    <span>{rarityName(current.rarity, getLocale())} 碎片</span>
                    <b className="bk-num">{items ? ownShardCount : "—"}</b>
                    <em>洗技能消耗；分解同品质的卡获得</em>
                  </div>
                )}
                {face.skills.map((skill, i) => {
                  const def = skillById(skill.id)
                  const descText = def ? describeSkill(def) : ""
                  const canReroll = !readOnly && !hero && rerollInfo && rerollInfo.candidates.length > 0
                  const isPicking = selectingSlot === i && rerollInfo?.selectReady
                  return (
                    <div
                      className="card-detail__skill"
                      key={`${skill.id}-${i}`}
                      style={
                        {
                          "--el": ELEMENT_COLOR[skill.element],
                          "--el-ink": ELEMENT_INK[skill.element],
                        } as CSSProperties
                      }
                    >
                      <div className="card-detail__skill-head">
                        <span className="card-detail__element" title={`${ELEMENT_LABEL[skill.element]}属性`}>
                          <ElementGlyph element={skill.element} />
                        </span>
                        <b>{skill.name}</b>
                        <span className="card-detail__cost">
                          {ELEMENT_LABEL[skill.element]} · {skill.passive ? "被动" : `主动 ${skill.ap} AP`}
                        </span>
                        {canReroll && (
                          <button
                            type="button"
                            className={`bk-btn bk-btn--sm ${rerollInfo.selectReady ? "bk-btn--main" : "bk-btn--ghost"}`}
                            disabled={busy !== null || listed}
                            title={listed ? "已上架市场的卡不能洗技能" : undefined}
                            onClick={() => {
                              if (rerollInfo.selectReady) {
                                setSelectingSlot(isPicking ? null : i)
                              } else {
                                void doReroll(i)
                              }
                            }}
                          >
                            {busy === `reroll-${i}`
                              ? "洗技能中…"
                              : rerollInfo.selectReady
                                ? isPicking
                                  ? "收起自选"
                                  : "自选替换"
                                : "重洗"}
                          </button>
                        )}
                      </div>
                      {descText && <p className="card-detail__skill-desc">{descText}</p>}
                      {isPicking && rerollInfo && (
                        <div className="card-detail__reroll-pool">
                          {rerollInfo.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              className="card-detail__reroll-opt"
                              style={
                                {
                                  "--el": ELEMENT_COLOR[cand.element],
                                  "--el-ink": ELEMENT_INK[cand.element],
                                } as CSSProperties
                              }
                              disabled={busy !== null}
                              onClick={() => void doReroll(i, cand.id)}
                            >
                              <div className="card-detail__reroll-opt-top">
                                <span className="card-detail__element" title={`${ELEMENT_LABEL[cand.element]}属性`}>
                                  <ElementGlyph element={cand.element} />
                                </span>
                                <b>{cand.name}</b>
                                <span className="card-detail__cost">
                                  {ELEMENT_LABEL[cand.element]} · {cand.passive ? "被动" : `主动 ${cand.ap} AP`}
                                </span>
                              </div>
                              {cand.desc && <p>{cand.desc}</p>}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                {!readOnly && (hero || listed) && (
                  <p className="bk-note">
                    {hero ? "本体卡的技能由问卷决定，不能洗技能。" : "已上架市场的卡不能洗技能，下架后才能洗。"}
                  </p>
                )}
              </section>
            )}

            {!readOnly && tab === "manage" && !hero && (
              <>
                <section className="card-detail__group card-detail__market">
                  <SectionHead icon="market" title="上架市场">
                    <HudIcon name="coin" />
                    <b className="bk-num">{coins != null ? coins.toLocaleString("en-US") : "—"}</b> 金币
                  </SectionHead>
                  {marketUnlocked ? (
                    <>
                      <div className="card-detail__market-row">
                        <input
                          className="bk-input bk-num"
                          type="number"
                          min={1}
                          max={MARKET_MAX_PRICE}
                          value={price}
                          onChange={(event) => setPrice(event.target.value)}
                          aria-label="上架价格"
                        />
                        <span>金币</span>
                        <button
                          type="button"
                          className="bk-btn"
                          onClick={askList}
                          disabled={busy !== null || listed}
                        >
                          {busy === "list" ? "上架中…" : listed ? "已上架" : "上架市场"}
                        </button>
                      </div>
                      {pending?.kind === "list" && (
                        <ConfirmBar
                          busy={busy !== null}
                          confirmLabel="确认上架"
                          message={`以 ${pending.value.toLocaleString("en-US")} 金币上架 ${current.name}？上架后其他玩家可以直接买下，你可以随时下架。`}
                          onCancel={() => setPending(null)}
                          onConfirm={confirmPending}
                        />
                      )}
                      <p className="bk-note">上架后其他玩家可以购买；下架后继续留在卡册。</p>
                    </>
                  ) : (
                    <p className="bk-note">{lockHintOf("market", progress)}，现在不能上架。</p>
                  )}
                </section>

                <section className="card-detail__group card-detail__dispose">
                  <SectionHead icon="trash" title="分解" />
                  <div className="card-detail__actions">
                    <button
                      type="button"
                      className="bk-btn bk-btn--danger"
                      onClick={() => setPending({ kind: "dismantle" })}
                      disabled={busy !== null || listed}
                      title={listed ? "已上架市场的卡不能分解" : undefined}
                    >
                      <LuTrash2 size={14} aria-hidden />
                      {busy === "dismantle" ? "分解中…" : `分解此卡 · 得 ${SHARDS_PER_DISMANTLE} 个${rarityName(current.rarity, getLocale())}碎片`}
                    </button>
                  </div>
                  {pending?.kind === "dismantle" && (
                    <ConfirmBar
                      danger
                      busy={busy !== null}
                      confirmLabel="确认分解"
                      message={`分解这张 ${current.name}？获得 ${SHARDS_PER_DISMANTLE} 个 ${rarityName(current.rarity, getLocale())} 碎片${dismantleExp > 0 ? ` + ${dismantleExp.toLocaleString("en-US")} 经验池` : ""}${dismantleEssence > 0 ? ` + ${dismantleEssence} 精华` : ""}，卡会消失。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                  <p className="bk-note">
                    分解得到 {SHARDS_PER_DISMANTLE} 个{rarityName(current.rarity, getLocale())}
                    碎片，碎片用于洗技能，洗技能要消耗同品质碎片。闪卡另给精华，精华只用于镀闪。已投入的经验按比例返还到经验池。
                  </p>
                </section>
              </>
            )}

            {(readOnly || tab === "manage") && (
              <section className="card-detail__group card-detail__profile">
                <SectionHead icon="user" title="osu! 资料" />
                <dl className="card-detail__meta">
                  {current.country && (
                    <div>
                      <dt>国家 / 地区</dt>
                      <dd>{current.country}</dd>
                    </div>
                  )}
                  {current.globalRank != null && (
                    <div>
                      <dt>全球排名</dt>
                      <dd className="bk-num">#{current.globalRank.toLocaleString("en-US")}</dd>
                    </div>
                  )}
                  {current.pp != null && (
                    <div>
                      <dt>表现分</dt>
                      <dd className="bk-num">{Math.round(Number(current.pp)).toLocaleString("en-US")} pp</dd>
                    </div>
                  )}
                </dl>
                {current.profileUrl && (
                  <a
                    className="bk-btn bk-btn--ghost card-detail__link"
                    href={current.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    查看 osu! 主页
                    <HudIcon name="external" />
                  </a>
                )}
                {(readOnly || hero) && (
                <p className="bk-note">
                  {readOnly
                    ? "图鉴数据 · 基础数值（Lv.1 / 0 命座），实际养成的卡面以卡册为准。"
                    : "本体卡绑定在你的账号上，不能上架或分解。"}
                </p>
                )}
              </section>
            )}
          </div>
          {/* 关闭键挂在信息面板里：图鉴的面板矮、上下居中时也贴在面板右上角。
              放在最后，不打乱面板子元素的入场顺序 */}
          <button
            type="button"
            className={hud ? "card-detail__close hud-icon-btn" : "card-detail__close"}
            onClick={close}
            aria-label="关闭"
          >
            {hud ? <HudIcon name="close" /> : "×"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
