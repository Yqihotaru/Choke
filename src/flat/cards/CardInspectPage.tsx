import { useCallback, useEffect, useMemo, useState } from "react"
import {
  LuArrowLeft,
  LuCheck,
  LuCopy,
  LuExternalLink,
  LuLink2,
  LuLock,
  LuLockOpen,
  LuPlus,
  LuRotateCw,
  LuStar,
} from "react-icons/lu"

import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  ELEMENT_LABEL,
  JOB_LABEL,
  battlePower,
  formatNo,
} from "@/card/data"
import { holoEffectText } from "@/card/holo/effects"
import {
  CONSTELLATION_SHARD_COST,
  FOIL_COST,
  FOIL_REROLL_COST,
  MARKET_MAX_PRICE,
  essenceOf,
} from "@/card/economy"
import { CardStatsBars } from "@/desk/panels/cards/CardStatsBars"
import { InteractiveCardStage } from "./InteractiveCardStage"
import {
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
  levelUpCard,
  listMarketCard,
  markUserCards,
  recycleCardsBatch,
  rerollCardSkill,
  setModSlots,
  toFace,
  upgradeModChip,
  type ApiUserCard,
  type ItemWallet,
  type PublicCardDetail,
  type RecycleQuota,
  type SkillRerollInfo,
} from "@/desk/session/api"
import { emitDeskData } from "@/desk/session/events"
import { FLAT_ROUTES, matchCardUuid, navigate, useRoutePath } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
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
  breakthroughCoinCost,
  constellationCap,
  expToNext,
  investedExp,
  isHeroCardId,
  levelCap,
  refundExpOf,
} from "@choke/shared/progression"
import {
  RESONANCE_ATTRIBUTES,
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
} from "@choke/shared/resonance"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import { isTraitId } from "@choke/shared/traits"

import "./card-inspect.css"

const SUB_STAT_LABEL: Record<string, string> = {
  atk: "攻击",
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

const HISTORY_SOURCE_LABEL: Record<string, string> = {
  "pack-open": "开包抽出",
  gacha: "抽卡获得",
  "starter-pack": "新手包获得",
  "hero-pack": "神秘问卷觉醒",
  "market-buy": "市场购入",
  "market-list": "上架市场",
  "market-unlist": "下架取回",
  "market-expire": "挂牌到期退回",
  level: "卡牌升级",
  "exp-allocate": "经验池灌注",
  foil: "精华镀闪",
  "foil-reroll": "重抽全息特效",
  ascend: "命座突破",
  fuse: "吞噬共鸣",
  "reroll-skill": "洗练技能",
  dismantle: "分解销毁",
  "npc-recycle": "回收",
  mail: "邮件领取",
}

function formatHistoryEntry(source: string, kind: string, delta: number): string {
  if (HISTORY_SOURCE_LABEL[source]) return HISTORY_SOURCE_LABEL[source]
  if (kind === "card" && delta > 0) return `获得卡牌 (${source})`
  if (kind === "card" && delta < 0) return `移出卡牌 (${source})`
  return `${source} (${delta >= 0 ? `+${delta}` : delta})`
}

function chipLabel(chip: ModChipView): string {
  return `${chip.kind} ${MOD_NAME[chip.kind] ?? ""} · ${"★".repeat(chip.stars)} · Lv.${chip.level}/${chip.maxLevel}${chip.bound ? " · 绑定" : ""}`
}

export function CardInspectPage({ guest = false }: { guest?: boolean }) {
  const path = useRoutePath()
  const uuid = matchCardUuid(path)
  const [data, setData] = useState<PublicCardDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedUuid, setCopiedUuid] = useState(false)
  const [flipped, setFlipped] = useState(false)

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
  const [modMaterial, setModMaterial] = useState(0)
  const [modListings, setModListings] = useState<ModChipListingView[]>([])
  const [pickerSlot, setPickerSlot] = useState<number | null>(null)
  const [selectingSlot, setSelectingSlot] = useState<number | null>(null)
  const [listPriceInput, setListPrice] = useState<string | null>(null)
  const [confirmKind, setConfirmKind] = useState<"dismantle" | "recycle" | "shard-ascend" | null>(null)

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
          }
        })
        .catch(() => undefined)

      void fetchModChipListings()
        .then((listings) => {
          if (!signal?.aborted) setModListings(listings)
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
        void fetchSkillRerollInfo(ownerId, userCardId, signal)
          .then((info) => {
            if (!signal?.aborted) setRerollInfo(info)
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

  if (!uuid) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state is-error">
          <p>无效的卡牌编号</p>
          <button
            type="button"
            className="arc-btn arc-btn--sm arc-btn--primary"
            onClick={() => (guest ? window.location.assign("/home") : navigate(FLAT_ROUTES.album))}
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
            onClick={() => (guest ? window.location.assign("/home") : navigate(FLAT_ROUTES.album))}
          >
            {guest ? "回到首页" : "返回卡册"}
          </button>
        </div>
      </div>
    )
  }

  const isOwner = data.isOwner
  const cap = levelCap(isHero)
  const conCap = constellationCap(isHero)
  const needExp = expToNext(card.level, card.rarity, isHero)
  const bp = battlePower(face)
  const chips = card.chips ?? []
  const modKinds = chips.map((c) => c.kind)
  const synergies = activeSynergies(modKinds)
  const activeSynergyList = SYNERGIES.filter((s) => synergies.includes(s.id))
  const inactiveSynergyList = SYNERGIES.filter((s) => !synergies.includes(s.id))
  const subTotals = subStatTotals(chips)
  const subSum = SUB_STATS.reduce((acc, s) => acc + subTotals[s], 0)
  const totalInvested = investedExp(card.level, card.exp, card.rarity, isHero)
  const refundExp = refundExpOf(card.level, card.exp, card.rarity, isHero)
  const isOverflowRecycle = recycleQuota != null && recycleQuota.remaining <= 0
  const recycleCoins = npcRecycleValue(
    card.rarity,
    card.level,
    card.exp,
    isHero,
    isOverflowRecycle
  )
  const breakCost = breakthroughCoinCost(card.level)
  const cardTypeLabel = isHero ? "本体卡 (HERO)" : card.cardType === "mirror" ? "镜像卡 (MIRROR)" : "公共卡池"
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

  const runAction = async (key: string, successText: string | null, fn: () => Promise<unknown>) => {
    if (!ownerId || busy) return
    setBusy(key)
    setNotice(null)
    try {
      await fn()
      if (successText) setNotice({ text: successText })
      refreshAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "操作失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const doLevelUp = async (usePool: boolean) => {
    if (!ownerId || busy) return
    setBusy(usePool ? "pool-lv" : "lv")
    setNotice(null)
    try {
      const res = await levelUpCard(ownerId, card.userCardId, { count: 1, usePool })
      setNotice({ text: `升级成功！当前 Lv.${res.card.level}` })
      refreshAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "升级失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const doEnhance = (action: "foil" | "reroll") =>
    runAction(action, action === "foil" ? "镀闪成功！" : "已重抽全息特效！", () =>
      enhanceCard(ownerId!, card.userCardId, action),
    )

  const toggleMark = (field: "isProtected" | "isFavorite") => {
    const next = field === "isProtected" ? !card.isProtected : !card.isFavorite
    return runAction(field, null, () => markUserCards(ownerId!, [card.userCardId], { [field]: next }))
  }

  const doAscend = async (opts?: number | { useShards?: boolean }) => {
    if (!ownerId || busy) return
    setBusy("ascend")
    setNotice(null)
    setConfirmKind(null)
    try {
      const res = await ascendCard(ownerId, card.userCardId, opts)
      setNotice({ text: `命座突破成功！当前 ${res.card.constellation} / ${conCap}` })
      refreshAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "升命座失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const doRerollSkill = async (slot: number, skillId?: string) => {
    if (!ownerId || busy) return
    setBusy(`reroll-${slot}`)
    setNotice(null)
    try {
      const res = await rerollCardSkill(ownerId, card.userCardId, { slot, skillId })
      setSelectingSlot(null)
      setNotice({ text: `技能已重洗为「${skillById(res.newSkillId)?.name ?? res.newSkillId}」` })
      refreshAll()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "洗技能失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const doEquipChip = async (slot: number, chipId: number | null) => {
    if (!ownerId || busy) return
    const next = slotIds.map((v, i) => (i === slot ? chipId : v))
    setPickerSlot(null)
    await runAction(`chip-slot-${slot}`, chipId ? `已装配至槽位 ${slot + 1}` : `已卸下槽位 ${slot + 1}`, () =>
      setModSlots(ownerId, card.userCardId, next),
    )
  }

  const doListMarket = () => {
    if (!validPrice) return
    return runAction("list", `已按 ${parsedPrice} 金币挂牌市场`, () =>
      listMarketCard(ownerId!, card.userCardId, parsedPrice),
    )
  }

  const doDismantle = async () => {
    if (!ownerId || busy) return
    setBusy("dismantle")
    setNotice(null)
    setConfirmKind(null)
    try {
      await dismantleCard(ownerId, card.userCardId)
      emitDeskData("cards")
      navigate(FLAT_ROUTES.album)
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "分解失败", error: true })
      setBusy(null)
    }
  }

  const doRecycle = async () => {
    if (!ownerId || busy) return
    setBusy("recycle")
    setNotice(null)
    setConfirmKind(null)
    try {
      await recycleCardsBatch(ownerId, [card.userCardId])
      emitDeskData("cards")
      navigate(FLAT_ROUTES.album)
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "回收失败", error: true })
      setBusy(null)
    }
  }

  return (
    <div className="card-inspect">
      {/* 顶栏：左导航与分享 / 中名片 */}
      <header className="card-inspect__topbar">
        <div className="card-inspect__crumbs">
          <button
            type="button"
            className="arc-btn arc-btn--sm arc-btn--primary"
            onClick={() => (guest ? window.location.assign("/home") : navigate(FLAT_ROUTES.album))}
          >
            <LuArrowLeft aria-hidden />
            {guest ? "回首页" : "返回"}
          </button>
          <button type="button" className="arc-btn arc-btn--sm" onClick={copyLink}>
            {copiedLink ? <LuCheck aria-hidden /> : <LuLink2 aria-hidden />}
            {copiedLink ? "已复制" : "分享"}
          </button>
          <button
            type="button"
            className="arc-btn arc-btn--sm"
            title={`点击复制完整 UUID：${fullUuid}`}
            onClick={copyUuid}
          >
            {copiedUuid ? <LuCheck aria-hidden /> : <LuCopy aria-hidden />}
            {copiedUuid ? "已复制 UUID" : "复制 UUID"}
          </button>
        </div>

        <div className="card-inspect__head-title">
          <h1 className="card-inspect__title">{card.name}</h1>
          <span className="card-inspect__eyebrow">
            {rarityName(card.rarity, getLocale())} · {JOB_LABEL[card.job]}
            {card.foil ? " · ✦ FLASH" : ""}
          </span>
        </div>

        <div className="card-inspect__topbar-spacer" aria-hidden />
      </header>

      <hr className="card-inspect__divider" aria-hidden="true" />

      {notice && (
        <div className={`card-inspect__notice${notice.error ? " is-error" : ""}`} role="status">
          {notice.text}
        </div>
      )}

      {/* 三栏平铺主体：左(卡面+档案) / 中(属性+养成+特质+技能+MOD) / 右(交易) */}
      <div className="card-inspect__grid">
        {/* 左栏：视觉展台 + 档案 */}
        <aside className="card-inspect__aside">
          <div className="card-inspect__stage">
            <div className="card-inspect__face-stage">
              <InteractiveCardStage
                cardIdKey={card.userCardId}
                face={face}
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

            <div className="card-inspect__quick-row">
              {isOwner && (
                <>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    aria-pressed={Boolean(card.isProtected)}
                    disabled={busy !== null}
                    onClick={() => void toggleMark("isProtected")}
                  >
                    {card.isProtected ? <LuLock aria-hidden /> : <LuLockOpen aria-hidden />}
                    {card.isProtected ? "已锁定" : "锁定"}
                  </button>
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    aria-pressed={Boolean(card.isFavorite)}
                    disabled={busy !== null}
                    onClick={() => void toggleMark("isFavorite")}
                  >
                    <LuStar aria-hidden />
                    {card.isFavorite ? "已收藏" : "收藏"}
                  </button>
                </>
              )}
              {card.profileUrl && (
                <a
                  className="arc-btn arc-btn--sm"
                  href={card.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <LuExternalLink aria-hidden />
                  osu!
                </a>
              )}
            </div>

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

          <section className="card-inspect__panel">
            <h3>档案与归属</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>持有者</dt>
                <dd>
                  {data.owner.username} <small>#{data.owner.publicId}</small>
                  {isOwner && <span className="card-inspect__badge is-owner">我的卡</span>}
                </dd>
              </div>
              <div>
                <dt>卡型</dt>
                <dd>{cardTypeLabel}</dd>
              </div>
              <div>
                <dt>图鉴编号</dt>
                <dd>{formatNo(card.no, card.total)}</dd>
              </div>
              <div>
                <dt>发行序号</dt>
                <dd>
                  {card.serial ? `#${card.serial}` : "—"}
                  {card.pulled ? ` / 累计发行 ${card.pulled}` : ""}
                </dd>
              </div>
              <div>
                <dt>闪卡特效</dt>
                <dd>{card.foil ? holoEffectText(card.foilEffect) : "未镀闪"}</dd>
              </div>
              <div>
                <dt>获得时间</dt>
                <dd>{card.obtainedAt ? new Date(card.obtainedAt).toLocaleString("zh-CN") : "—"}</dd>
              </div>
              <div>
                <dt>UUID</dt>
                <dd className="card-inspect__uuid-val" title="点击复制完整 UUID" onClick={copyUuid}>
                  {fullUuid}
                </dd>
              </div>
            </dl>
          </section>

          <section className="card-inspect__panel">
            <h3>全服流通与撕卡统计</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>全服累计抽出</dt>
                <dd>{data.circulation.pulledTotal.toLocaleString("en-US")} 张</dd>
              </div>
              <div>
                <dt>当前全服存世</dt>
                <dd>
                  {data.circulation.activeTotal.toLocaleString("en-US")} 张（{data.circulation.activeHolders} 人持有）
                </dd>
              </div>
              <div>
                <dt>历史抽到过人数</dt>
                <dd>{data.circulation.everPulledUsers.toLocaleString("en-US")} 人</dd>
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
        </aside>

        {/* 中栏：战力属性 + 养成 + 原生特质 + 技能配置 + MOD 胚子 */}
        <section className="card-inspect__middle" aria-label="卡牌属性、养成与技能配置">
          <div className="card-inspect__kpis">
            <div className="card-inspect__kpi">
              <span>战力 BP</span>
              <b>{bp.toLocaleString("en-US")}</b>
            </div>
            <div className="card-inspect__kpi">
              <span>等级</span>
              <b>
                Lv.{card.level} <small>/ {cap}</small>
              </b>
            </div>
            <div className="card-inspect__kpi">
              <span>命座</span>
              <b>
                {card.constellation} <small>/ {conCap}</small>
              </b>
            </div>
          </div>

          <CardStatsBars face={face} chips={chips} compact />

          {/* 养成：等级与闪卡 / 命座突破 / 本体共鸣 */}
          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>等级与闪卡</h3>
              <span className="card-inspect__muted">
                总投入 {totalInvested.toLocaleString("en-US")} EXP
                {wallet ? ` · 经验池 ${wallet.expPool.toLocaleString("en-US")} · 精华 ${wallet.essence}` : ""}
              </span>
            </div>
            <div className="card-inspect__exp-row">
              <span>
                当前进度：
                {card.level >= cap
                  ? "已满级"
                  : `EXP ${card.exp.toLocaleString("en-US")} / ${needExp.toLocaleString("en-US")}`}
              </span>
              {breakCost > 0 && <span>下级突破金币：{breakCost}</span>}
            </div>
            {isOwner ? (
              <div className="card-inspect__btn-row">
                {card.level < cap && (
                  <>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm arc-btn--primary"
                      disabled={busy !== null || card.exp < needExp}
                      onClick={() => void doLevelUp(false)}
                    >
                      升 1 级
                    </button>
                    <button
                      type="button"
                      className="arc-btn arc-btn--sm"
                      disabled={busy !== null}
                      onClick={() => void doLevelUp(true)}
                    >
                      用经验池升 1 级
                    </button>
                  </>
                )}
                {!card.foil ? (
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    disabled={busy !== null || (wallet != null && wallet.essence < FOIL_COST)}
                    onClick={() => void doEnhance("foil")}
                  >
                    消耗 {FOIL_COST} 精华镀闪
                  </button>
                ) : (
                  <button
                    type="button"
                    className="arc-btn arc-btn--sm"
                    disabled={busy !== null || (wallet != null && wallet.essence < FOIL_REROLL_COST)}
                    onClick={() => void doEnhance("reroll")}
                  >
                    消耗 {FOIL_REROLL_COST} 精华重抽全息
                  </button>
                )}
              </div>
            ) : (
              <p className="card-inspect__muted">仅持有者可进行升级与镀闪操作。</p>
            )}
          </section>

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>命座突破（{card.constellation} / {conCap}）</h3>
              <span className="card-inspect__muted">
                {isHero ? "吞噬镜像卡提升星级并触发全队共鸣" : `每颗星基础强度 +${starRatePct}%`}
              </span>
            </div>

            {!isHero && (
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
            )}

            {isOwner && card.constellation < conCap && !isHero && (
              <div className="card-inspect__subblock">
                <div className="card-inspect__btn-row">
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
              {isOwner && !isHero && rerollInfo ? (
                <span className="card-inspect__muted">
                  重洗消耗 {rerollInfo.cost.shards} 碎片 + {rerollInfo.cost.coins} 金币 · 保底{" "}
                  {rerollInfo.skillRerollCount} / {rerollInfo.pityInterval - 1}
                  {rerollInfo.selectReady ? "（可自选！）" : ""}
                </span>
              ) : (
                <span className="card-inspect__muted">
                  {face.skills.length} 个技能{isHero ? " · 本体卡不可重洗" : ""}
                </span>
              )}
            </div>
            <div className="card-inspect__skills">
              {face.skills.map((skill, idx) => {
                const def = skillById(skill.id)
                const desc = def ? describeSkill(def) : "技能数据暂缺"
                return (
                  <div className="card-inspect__skill" key={`${skill.id}-${idx}`}>
                    <div className="card-inspect__skill-head">
                      <span
                        className="card-inspect__el"
                        style={{
                          background: ELEMENT_COLOR[skill.element],
                          color: ELEMENT_INK[skill.element],
                        }}
                      >
                        {ELEMENT_LABEL[skill.element]}
                      </span>
                      <b>{skill.name}</b>
                      <span className="card-inspect__skill-tag">
                        {skill.passive ? "被动 · 0 AP" : `${skill.ap} AP`}
                      </span>
                      {isOwner && !isHero && rerollInfo && (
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

            {isOwner && !isHero && rerollInfo && selectingSlot !== null && (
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
                    <div className="card-inspect__skill" key={cand.id}>
                      <div className="card-inspect__skill-head">
                        <span
                          className="card-inspect__el"
                          style={{
                            background: ELEMENT_COLOR[cand.element],
                            color: ELEMENT_INK[cand.element],
                          }}
                        >
                          {ELEMENT_LABEL[cand.element]}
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
          </section>

          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>MOD 胚子插槽</h3>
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
                          {isOwner ? "点击装配胚子" : "空槽位"}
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
          </section>
        </section>

        {/* 右栏：交易与处置 */}
        <main className="card-inspect__workbench">
          <section className="card-inspect__panel">
            <h3>交易与处置</h3>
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
                  <p className="card-inspect__muted">仅持有者可执行市场挂牌、分解或回收操作。</p>
                ) : isHero ? (
                  <p className="card-inspect__muted">本体卡不可上架市场、分解或回收。</p>
                ) : (
                  <div className="card-inspect__dispose-grid">
                    <div className="card-inspect__dispose-box">
                      <b>市场挂牌</b>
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

                    <div className="card-inspect__dispose-box">
                      <b>分解 / 回收</b>
                      <div className="card-inspect__btn-row">
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null || card.listed || card.locked || card.isProtected}
                          onClick={() => setConfirmKind("dismantle")}
                        >
                          分解（{SHARDS_PER_DISMANTLE} 碎片
                          {refundExp > 0 ? ` + ${refundExp.toLocaleString("en-US")} 经验` : ""}
                          {card.foil ? ` + ${essenceOf(card.rarity, true)} 精华` : ""}）
                        </button>
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={
                            busy !== null ||
                            card.listed ||
                            card.locked ||
                            card.isProtected
                          }
                          onClick={() => setConfirmKind("recycle")}
                        >
                          回收（{recycleCoins} 金币
                          {recycleQuota
                            ? recycleQuota.remaining > 0
                              ? ` · 全价剩 ${recycleQuota.remaining}/${recycleQuota.dailyLimit}`
                              : " · 超出全价按 25% 折价"
                            : ""}）
                        </button>
                      </div>

                      {confirmKind === "dismantle" && (
                        <div className="card-inspect__confirm">
                          <span>确认分解「{card.name}」？操作不可撤回。</span>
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
                        <div className="card-inspect__confirm">
                          <span>确认将「{card.name}」回收？操作不可撤回。</span>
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
                    </div>
                  </div>
                )}
          </section>
        </main>
      </div>

      {/* 芯片槽位选择弹窗（替代原生下拉框） */}
      {pickerSlot !== null && isOwner && ownerId && (
        <FlatDialog
          title={`装配槽位 ${pickerSlot + 1} · MOD 胚子`}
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
                卸下当前胚子
              </button>
            )}
          </div>

          {pickerOptions.length === 0 ? (
            <p className="card-inspect__muted">暂无可装配的空闲胚子（远征宝箱与魔人会掉落）。</p>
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
                            void runAction(`chip-up-${c.id}`, "胚子已升级", () => upgradeModChip(ownerId, c.id))
                          }
                        >
                          升级 ({c.upgrade.coins}G/{c.upgrade.material}材)
                        </button>
                      )}
                      {!c.equipped && !c.listed && (
                        <button
                          type="button"
                          className="arc-btn arc-btn--sm"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(
                              `chip-dis-${c.id}`,
                              `已分解，获得 ${c.dismantleMaterial} 素材`,
                              () => dismantleModChip(ownerId, c.id),
                            )
                          }
                        >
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

          {marketChipsForSale.length > 0 && (
            <details className="card-inspect__syn-more" style={{ marginTop: 10 }}>
              <summary>胚子市场在售（{marketChipsForSale.length} 个）</summary>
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
                        void runAction(`chip-buy-${listing.id}`, "已购入胚子", () =>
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
        </FlatDialog>
      )}
    </div>
  )
}
