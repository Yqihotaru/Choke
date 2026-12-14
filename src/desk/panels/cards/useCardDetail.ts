import { useReducer, useEffect, useMemo, useRef, useState } from "react"

import { playSfx } from "@/audio/sfx"
import { battlePower } from "@/card/data"
import { MARKET_MAX_PRICE, essenceOf } from "@/card/economy"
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
import { defaultListingPrice } from "@choke/shared/economy"
import { ITEMS, shardItemId, type ItemStack } from "@choke/shared/items"
import { skillById } from "@choke/shared/skills"
import { useT } from "@/i18n/messages"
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
import { emitDeskData } from "@/desk/session/events"

export interface CardDetailProps {
  card: ApiUserCard
  userId: string | null
  readOnly?: boolean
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

/** 详情的读写与确认状态由两个视图共用，具体按钮和标签页留在视图。 */
export function useCardDetail({ card, userId, readOnly = false, onClose, onChanged, onDismantled }: CardDetailProps) {
  const t = useT()
  const [current, setCurrent] = useState(card)
  const [fuel, setFuel] = useState<ApiUserCard[]>([])
  const [busy, setBusyLabel] = useState<string | null>(null)
  const running = useRef(false)
  function setBusy(label: string | null) {
    running.current = label !== null
    setBusyLabel(label)
  }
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
  const [reloadKey, retry] = useReducer((n: number) => n + 1, 0)
  const [resonance, setResonance] = useState<ResonanceOverview | null>(null)
  const [mirrorCards, setMirrorCards] = useState<ApiUserCard[]>([])
  const [mirrorPickerOpen, setMirrorPickerOpen] = useState(false)
  const [selectingSlot, setSelectingSlot] = useState<number | null>(null)
  const [price, setPrice] = useState(() => String(defaultListingPrice(card.rarity)))
  const progress = useTutorialProgress(userId)
  const marketUnlocked = isModuleUnlocked("market", progress)
  const dialogRef = useRef<HTMLDivElement>(null)
  const [fuelVersion, reloadFuel] = useReducer((n: number) => n + 1, 0)
  const [skillVersion, reloadSkill] = useReducer((n: number) => n + 1, 0)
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

  useEffect(() => {
    if (readOnly || !userId) return
    const controller = new AbortController()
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
  }, [readOnly, userId, card.userCardId, reloadKey, fuelVersion])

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
  }, [readOnly, userId, card.id, card.userCardId, reloadKey, skillVersion])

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

  async function run<
    T extends { card: ApiUserCard; essence?: number; items?: ItemWallet; coins?: number },
  >(
    label: string,
    action: () => Promise<T>,
    done: (result: T) => string,
    sound: () => void,
  ) {
    if (!userId || readOnly || running.current) return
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
      reloadFuel()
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
    if (!userId || readOnly || running.current || listed) return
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
    if (!userId || readOnly || running.current) return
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
      reloadFuel()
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
    if (!userId || readOnly || running.current || listed) return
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
      reloadSkill()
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
        reloadSkill()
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
    if (!userId || readOnly || running.current) return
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
    if (!userId || readOnly || running.current) return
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
    if (!userId || readOnly || running.current) return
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
      } else if (code === "in_deck") {
        text = "这张卡正在卡组中，请先从卡组移出后再上架"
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

  return {
    listingNote: current.chips?.length ? t("market.chipsStay") : "上架后其他玩家可以购买；下架后继续留在卡册。",
    progress, marketUnlocked, dialogRef, face, loadFailures, close, hero, cap, conCap,
    need, maxed, canLevel, btCoins, ownShardCount, sameCardFuel, resonatedSources,
    availableMirrors, canAscend, expPct, expRoom, dismantleEssence, dismantleExp, reroll, bp, levelUp, allocateExp,
    doReroll, askList, confirmPending, current, busy, message, pending,
    listed, essence, expPool, expAllocInput, items, coins, rerollInfo, fuelLoadFailed,
    resonance, mirrorCards, mirrorPickerOpen, selectingSlot, price, isClosing, setPending,
    setExpAllocInput, retry, setMirrorPickerOpen, setSelectingSlot, setPrice, enhance,
  }
}
