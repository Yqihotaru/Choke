import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useEffect, useMemo, useState } from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { battlePower } from "@/card/data"
import { RARITIES, type Rarity } from "@/card/types"
import { SHARDS_PER_DISMANTLE, shardItemId } from "@choke/shared/items"

import {
  fetchMe,
  fetchPackInventory,
  openMysteryPack,
  toFace,
  type AccountMe,
  type ApiUserCard,
  type PackInventory,
} from "@/desk/session/api"
import { emitDeskData, onDeskData, onDeskHover } from "@/desk/session/events"
import { startCardPointerDrag } from "@/desk/lib/drag"
import { INVITE_OPEN_EVENT } from "@/desk/lib/invite"
import { PackArt } from "@/desk/opening/PackArt"
import { EVENT_POOLS } from "@/desk/lib/rarity"
import type { PackPool } from "@/desk/lib/types"
import { useGameConfig } from "@/desk/session/useGameConfig"
import {
  GiCrystalShine,
  GiNotebook,
  GiOpenTreasureChest,
  GiTwoCoins,
} from "react-icons/gi"
import type { SupplyGain, SupplyView } from "@choke/shared/supply"

import { request } from "@/desk/session/api"
import { HudIcon, type HudIconName } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { DeskStage } from "@/desk/hud/DeskStage"
import { usePanel } from "@/desk/hud/HudPanel"
import {
  HudReason,
  HudSection,
  HudStat,
  HudStats,
  HudTabs,
} from "@/desk/hud/HudParts"
import { CoinStack, EssenceVial, ExpOrb, ShardGem } from "@/desk/hud/ItemArt"
import { LedgerList } from "@/desk/panels/player/DeskLedgerList"
import type { PoolId } from "@/desk/panels/shop/GachaPanel"
import { MysteryQuestionnaire, type HeroPrefs } from "./MysteryQuestionnaire"
import "@/desk/panels/cards/backpack-panel.css"
import "@/desk/panels/player/ledger-box.css"

type SupplyFocusOption = { id: string; label: string }
type SupplyOverview = SupplyView & {
  focus: string | null
  focusOptions: SupplyFocusOption[]
}
type SupplyClaimResult = { gains: SupplyGain[]; supply: SupplyOverview }

const supplyBase = (userId: string) =>
  `/api/users/${encodeURIComponent(userId)}/supply`
const fetchSupply = (userId: string) =>
  request<SupplyOverview>(supplyBase(userId))
const claimSupplyBox = (userId: string, boxId: string) =>
  request<SupplyClaimResult>(
    `${supplyBase(userId)}/boxes/${encodeURIComponent(boxId)}/claim`,
    { method: "POST" }
  )
const setSupplyFocus = (userId: string, focus: string | null) =>
  request<SupplyOverview>(`${supplyBase(userId)}/focus`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ focus }),
  })

const SUPPLY_ICONS = {
  coins: GiTwoCoins,
  pack: GiOpenTreasureChest,
  expPool: GiNotebook,
  item: GiCrystalShine,
} as const

function supplyIcon(kind: string) {
  return SUPPLY_ICONS[kind as keyof typeof SUPPLY_ICONS] ?? GiOpenTreasureChest
}

function formatHours(hours: number) {
  const rounded = Math.round(hours * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function formatPerDay(perDay: number) {
  const rounded = Math.round(perDay * 100) / 100
  if (Number.isInteger(rounded)) return rounded.toLocaleString("en-US")
  const [whole, fraction] = rounded.toFixed(2).replace(/0+$/, "").split(".")
  return `${Number(whole).toLocaleString("en-US")}.${fraction}`
}

const MYSTERY_ID = "mystery"

/** 背包里卡包的展示顺序是 UI 决定；名称、每包张数从 GET /config 读。 */
const PACK_ORDER = [
  "normal",
  "golden",
  "radiant",
  "sky",
  "prism",
  "bulk",
] as const

/** 卡包从哪来：和 content/quests.json、supply.json、rewards 里的产出对应 */
const PACK_SOURCE: Record<PackPool, string> = {
  normal: "任务、补给箱、远征奖励",
  golden: "任务、补给箱、远征奖励",
  radiant: "周常任务",
  sky: "月常任务",
  prism: "赛季奖励",
  bulk: "补给箱",
  starter: "新手礼包，只发一次",
}

type Tab = "items" | "supply" | "ledger"

const TABS = [
  { id: "items", label: "物品", icon: "backpack" },
  { id: "supply", label: "离线补给", icon: "packs" },
  { id: "ledger", label: "流水", icon: "ledger" },
] as const

type Group = "packs" | "shards" | "money"

type Slot =
  | { kind: "pack"; id: string; label: string; pool: PackPool }
  | { kind: "mystery"; id: typeof MYSTERY_ID; label: string }
  | { kind: "shard"; id: string; label: string; rarity: Rarity }
  | { kind: "coins" | "essence" | "exp"; id: string; label: string }

function groupOf(slot: Slot): Group {
  if (slot.kind === "pack" || slot.kind === "mystery") return "packs"
  if (slot.kind === "shard") return "shards"
  return "money"
}

const GROUPS: { id: Group; title: string; icon: HudIconName }[] = [
  { id: "packs", title: "卡包", icon: "packs" },
  { id: "shards", title: "碎片", icon: "gem" },
  { id: "money", title: "货币与经验", icon: "coin" },
]

function SlotArt({ slot, className }: { slot: Slot; className?: string }) {
  switch (slot.kind) {
    case "pack":
      return (
        <span className={`bp-pack ${className ?? ""}`} data-drag-face>
          <PackArt pool={slot.pool} />
        </span>
      )
    case "mystery":
      return (
        <span className={`bp-pack bp-pack--mystery ${className ?? ""}`}>
          <i />
        </span>
      )
    case "shard":
      return <ShardGem rarity={slot.rarity} className={className} />
    case "coins":
      return <CoinStack className={className} />
    case "essence":
      return <EssenceVial className={className} />
    case "exp":
      return <ExpOrb className={className} />
  }
}

/**
 * 背包：没有窗框，铺在压暗的桌面上（DeskStage）；顶栏右边是「物品 / 离线补给 / 流水」三页签胶囊。
 * 物品页左台是公文包收纳托盘（卡包 / 碎片 / 货币分组的凹槽格），右台是检视台
 * （选中物品的大图、数量，是什么、从哪来、用在哪）。卡包可以直接拖到桌上撕；
 * 桌上的卡包拖回托盘（.backpack-panel，DeskPage 按这个类找落点）就收进背包。
 * 「离线补给」逐箱拆封收下；「流水」是货币、道具、卡包、卡牌的增减记录。
 */
export function BackpackPanel({
  userId,
  onOpenGacha,
  onHeroClaimed,
}: {
  userId: string | null
  onOpenGacha: (pool: PoolId) => void
  onHeroClaimed?: () => void
}) {
  const panel = usePanel()
  const [tab, setTab] = useState<Tab>("items")
  const [inventory, setInventory] = useState<PackInventory | null>(null)
  const config = useGameConfig()
  const [me, setMe] = useState<AccountMe | null>(null)
  const [hero, setHero] = useState<ApiUserCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** 账户（碎片、金币、精华、经验池）没读出来：不再静默吞掉，托盘里给重试 */
  const [meError, setMeError] = useState<string | null>(null)
  const [questionnaire, setQuestionnaire] = useState(false)
  const [result, setResult] = useState<ApiUserCard | null>(null)
  const [dropHover, setDropHover] = useState(false)
  const [revision, setRevision] = useState(0)
  /** 没点过就默认选第一个有库存的卡包 */
  const [picked, setPicked] = useState<string | null>(null)
  const [supply, setSupply] = useState<SupplyOverview | null>(null)
  const [supplyError, setSupplyError] = useState<string | null>(null)
  const [claimingBox, setClaimingBox] = useState<string | null>(null)
  const [focusing, setFocusing] = useState(false)
  const [supplyNotice, setSupplyNotice] = useState<string | null>(null)

  useEffect(() => {
    const offHover = onDeskHover("backpack", (value) =>
      setDropHover(Boolean(value))
    )
    const offPacks = onDeskData("packs", () =>
      setRevision((value) => value + 1)
    )
    return () => {
      offHover()
      offPacks()
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetchPackInventory(userId)
      .then((data) => {
        if (cancelled) return
        setInventory(data)
        setLoadError(null)
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setLoadError(
            reason instanceof Error ? reason.message : "加载背包失败"
          )
      })
    fetchMe()
      .then((data) => {
        if (cancelled) return
        setMe(data)
        setHero((data.hero as ApiUserCard | null) ?? null)
        setMeError(null)
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setMeError(
            reason instanceof Error ? reason.message : "读取碎片和货币失败"
          )
      })
    return () => {
      cancelled = true
    }
  }, [userId, revision, panel.revision])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetchSupply(userId)
      .then((data) => {
        if (cancelled) return
        setSupply(data)
        setSupplyError(null)
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setSupplyError(
            reason instanceof Error ? reason.message : "补给清单读取失败"
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [userId, revision, panel.revision])

  async function claimOneBox(boxId: string) {
    if (!userId || claimingBox) return
    setClaimingBox(boxId)
    setSupplyError(null)
    try {
      const result = await claimSupplyBox(userId, boxId)
      setSupply(result.supply)
      setSupplyNotice(
        result.gains
          .map((gain) => `${gain.label} ×${gain.count.toLocaleString("en-US")}`)
          .join("、")
      )
      emitDeskData("packs")
      emitDeskData("items")
      playSfx("success")
    } catch (reason) {
      setSupplyError(
        reason instanceof Error ? reason.message : "领取补给失败，请稍后重试"
      )
    } finally {
      setClaimingBox(null)
    }
  }

  async function changeSupplyFocus(focus: string | null) {
    if (!userId || focusing || supply?.focus === focus) return
    setFocusing(true)
    setSupplyError(null)
    try {
      setSupply(await setSupplyFocus(userId, focus))
      playSfx("tick")
    } catch (reason) {
      setSupplyError(
        reason instanceof Error ? reason.message : "调整产出倾向失败"
      )
    } finally {
      setFocusing(false)
    }
  }

  const counts = inventory?.packs ?? {}
  const heroClaimed = inventory?.heroClaimed ?? !!hero
  const prologueDone = !!inventory?.prologueCleared
  const onboarded = me?.onboarded ?? true
  const linked = me?.osuId != null
  const packSize = config?.packSize ?? 5
  const heroFace = useMemo(
    () => (hero ? toFace(hero) : result ? toFace(result) : null),
    [hero, result]
  )

  const slots = useMemo<Slot[]>(() => {
    const list: Slot[] = []
    // 活动包只在还有库存时出现
    const events = EVENT_POOLS.filter((id) => (inventory?.packs[id] ?? 0) > 0)
    for (const id of [...events, ...PACK_ORDER]) {
      const meta = config?.packs.find((pack) => pack.id === id)
      list.push({
        kind: "pack",
        id,
        label: meta?.name ?? `${id}卡包`,
        pool: id,
      })
    }
    list.push({ kind: "mystery", id: MYSTERY_ID, label: "神秘卡包" })
    for (const rarity of RARITIES) {
      list.push({
        kind: "shard",
        id: shardItemId(rarity),
        label: `${rarityName(rarity, getLocale())} 碎片`,
        rarity,
      })
    }
    list.push({ kind: "coins", id: "coins", label: "金币" })
    list.push({ kind: "essence", id: "essence", label: "闪卡精华" })
    list.push({ kind: "exp", id: "exp", label: "经验池" })
    return list
  }, [config, inventory])

  const countOf = (slot: Slot): number | null => {
    switch (slot.kind) {
      case "pack":
      case "mystery":
        return inventory ? (counts[slot.id] ?? 0) : null
      case "shard":
        return me ? (me.items?.[slot.id as keyof typeof me.items] ?? 0) : null
      case "coins":
        return me ? me.coins : null
      case "essence":
        return me ? me.essence : null
      case "exp":
        return me ? (me.expPool ?? 0) : null
    }
  }

  const selected =
    slots.find((slot) => slot.id === picked) ??
    slots.find((slot) => slot.kind === "pack" && (countOf(slot) ?? 0) > 0) ??
    slots[0]!
  const selectedCount = countOf(selected)
  const totalPacks = Object.values(counts).reduce(
    (sum, value) => sum + (value ?? 0),
    0
  )
  const shardTotal = RARITIES.reduce(
    (sum, rarity) => sum + (me?.items?.[shardItemId(rarity)] ?? 0),
    0
  )

  async function claimHero(prefs: HeroPrefs) {
    if (!userId) return
    const data = await openMysteryPack(userId, prefs)
    setResult(data.hero)
    setHero(data.hero)
    setInventory((current) =>
      current
        ? {
            ...current,
            heroClaimed: true,
            packs: { ...current.packs, ...data.packs },
          }
        : current
    )
    setError(null)
    // 开完停在神秘卡包这一格，右侧直接看到本体卡
    setPicked(MYSTERY_ID)
    playSfx("success")
    emitDeskData("packs")
    onHeroClaimed?.()
  }

  if (!userId) {
    return (
      <DeskStage tag="背包" en="BACKPACK" subtitle="卡包、碎片和货币都收在这里">
        <div className="ds-card">
          <HudLogin
            icon="backpack"
            title="登录后查看背包"
            text="卡包库存、碎片、货币和你的本体卡都放在这里。"
          />
        </div>
      </DeskStage>
    )
  }

  /** 卡包库存和账户一起重取（哪边失败都走这里） */
  const retry = () => {
    setLoadError(null)
    setMeError(null)
    setRevision((value) => value + 1)
  }
  /** 这一格的数量读失败了：显示「?」而不是一直「…」 */
  const failedOf = (slot: Slot) =>
    slot.kind === "pack" || slot.kind === "mystery" ? !!loadError : !!meError
  const supplyReady =
    supply?.boxes.filter(
      (box) =>
        !box.locked && box.resources.some((resource) => resource.amount > 0)
    ).length ?? 0
  const tabs = TABS.map((each) =>
    each.id === "supply" && supplyReady > 0
      ? {
          ...each,
          badge: supplyReady,
          ariaLabel: `${each.label}，${supplyReady} 箱可收`,
        }
      : each
  )

  const cell = (slot: Slot) => {
    const count = countOf(slot)
    const on = slot.id === selected.id
    const draggable = slot.kind === "pack" && (count ?? 0) > 0
    return (
      <button
        type="button"
        key={slot.id}
        className={`bp-slot bp-slot--${slot.kind} ${on ? "is-selected" : ""} ${count === 0 ? "is-zero" : ""}`}
        aria-pressed={on}
        aria-label={`${slot.label}，${count == null ? "读取中" : `数量 ${count.toLocaleString("en-US")}`}`}
        title={draggable ? `${slot.label} · 拖到桌上就能撕` : slot.label}
        data-sfx="none"
        data-draggable={draggable || undefined}
        onPointerDown={
          draggable
            ? (event) =>
                startCardPointerDrag(event, { pack: { pool: slot.pool } })
            : undefined
        }
        onClick={() => {
          if (!on) playSfx("tick")
          setPicked(slot.id)
          setError(null)
        }}
      >
        <SlotArt slot={slot} className="bp-slot__item" />
        <span className="bp-slot__count">
          {count == null
            ? failedOf(slot)
              ? "?"
              : "…"
            : count.toLocaleString("en-US")}
        </span>
      </button>
    )
  }

  const groupAside = (group: Group) => {
    if (group === "packs")
      return inventory ? (
        <>
          共 <b>{totalPacks.toLocaleString("en-US")}</b> 包
        </>
      ) : null
    if (group === "shards")
      return me ? (
        <>
          共 <b>{shardTotal.toLocaleString("en-US")}</b> 个
        </>
      ) : null
    return null
  }

  return (
    <DeskStage
      tag="背包"
      en="BACKPACK"
      subtitle={
        inventory ? (
          <span className="bp-total">
            共 <b>{totalPacks.toLocaleString("en-US")}</b> 包
          </span>
        ) : loadError ? (
          "卡包库存没读出来"
        ) : (
          "正在清点……"
        )
      }
      actions={
        <div className="bp-tabs">
          <HudTabs
            tabs={tabs}
            value={tab}
            onChange={(next) => {
              if (next !== tab) playSfx("tab")
              setTab(next)
            }}
            label="背包页签"
            idPrefix="bp"
          />
        </div>
      }
    >
      {/* 台面之间、外面的空隙都是桌面：点了收起背包 */}
      <div className={`bp bp--${tab}`} data-window-grip>
        {tab === "items" ? (
          <>
            <section
              id="bp-items"
              role="tabpanel"
              aria-labelledby="bp-tab-items"
              className={`bp-tray backpack-panel ${dropHover ? "is-drop-target" : ""}`}
              data-tutorial-id="backpack-stock"
            >
              <div className="bp-tray__scroll">
                {(loadError || meError) && (
                  <div className="bp-items__error" role="alert">
                    <HudIcon name="warn" />
                    <span>
                      {loadError && meError
                        ? `背包没读出来：${loadError}`
                        : loadError
                          ? `卡包库存没读出来：${loadError}`
                          : `碎片和货币没读出来：${meError}`}
                    </span>
                    <button
                      type="button"
                      className="hud-btn hud-btn--sm"
                      onClick={retry}
                    >
                      重试
                    </button>
                  </div>
                )}
                {GROUPS.map((group) => (
                  <div key={group.id} className="bp-group">
                    <HudSection
                      icon={group.icon}
                      title={group.title}
                      aside={groupAside(group.id)}
                    />
                    <div className="bp-grid">
                      {slots
                        .filter((slot) => groupOf(slot) === group.id)
                        .map(cell)}
                    </div>
                  </div>
                ))}
              </div>
              <p className="bp-items__drop" aria-hidden={!dropHover}>
                <HudIcon name="backpack" />
                松手收进背包
              </p>
            </section>

            <aside className="bp-inspect" aria-live="polite">
              <div className="bp-inspect__scroll">
                <Inspect
                  slot={selected}
                  count={selectedCount}
                  failed={failedOf(selected)}
                  packSize={packSize}
                  heroFace={selected.kind === "mystery" ? heroFace : null}
                  justOpened={!!result}
                />

                {error && !questionnaire && (
                  <HudReason tone="bad">{error}</HudReason>
                )}
              </div>
              <div className="bp-inspect__actions">
                {selected.kind === "pack" && (
                  <>
                    <button
                      type="button"
                      className="hud-btn hud-btn--primary hud-btn--block"
                      disabled={!selectedCount}
                      onClick={() => onOpenGacha(selected.pool)}
                    >
                      去抽卡
                      <HudIcon name="arrow-right" />
                    </button>
                    {selectedCount ? (
                      <p className="bp-inspect__hint">
                        <HudIcon name="packs" />
                        也可以把格子里的卡包直接拖到桌上撕
                      </p>
                    ) : (
                      <HudReason>
                        没有库存：{PACK_SOURCE[selected.pool]}能拿到
                      </HudReason>
                    )}
                  </>
                )}
                {selected.kind === "mystery" &&
                  (heroClaimed ? (
                    <span className="hud-chip hud-chip--pink bp-inspect__done">
                      <HudIcon name="check" />
                      本体卡已获得
                    </span>
                  ) : !onboarded ? (
                    <button
                      type="button"
                      className="hud-btn hud-btn--primary hud-btn--block"
                      onClick={() =>
                        window.dispatchEvent(new Event(INVITE_OPEN_EVENT))
                      }
                    >
                      打开邀请函领新手礼包
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="hud-btn hud-btn--primary hud-btn--block"
                        onClick={() => {
                          playSfx("click")
                          setError(null)
                          setQuestionnaire(true)
                          setResult(null)
                        }}
                        disabled={
                          !selectedCount ||
                          !prologueDone ||
                          !linked ||
                          questionnaire
                        }
                      >
                        开启神秘卡包
                      </button>
                      {!selectedCount ? (
                        <HudReason>背包里没有神秘卡包</HudReason>
                      ) : !prologueDone ? (
                        <HudReason>先通关远征序章</HudReason>
                      ) : !linked ? (
                        <HudReason>
                          先在账号里绑定 osu!，本体卡要用你的 osu! 数据
                        </HudReason>
                      ) : null}
                    </>
                  ))}
                {(selected.kind === "shard" ||
                  selected.kind === "essence" ||
                  selected.kind === "exp") && (
                  <button
                    type="button"
                    className="hud-btn hud-btn--ghost hud-btn--block"
                    onClick={() => panel.open("album")}
                  >
                    去卡册挑卡
                    <HudIcon name="arrow-right" />
                  </button>
                )}
                {selected.kind === "coins" && (
                  <button
                    type="button"
                    className="hud-btn hud-btn--ghost hud-btn--block"
                    onClick={() => panel.open("market")}
                  >
                    去市场
                    <HudIcon name="arrow-right" />
                  </button>
                )}
              </div>
            </aside>
          </>
        ) : tab === "supply" ? (
          <section
            id="bp-supply"
            role="tabpanel"
            aria-labelledby="bp-tab-supply"
            className="bp-desk bp-supply"
          >
            <div className="bp-desk__scroll">
              {supplyNotice && (
                <p className="bp-supply__notice" role="status">
                  本次已收下：{supplyNotice}
                </p>
              )}
              {supplyError && (
                <p className="bp-items__error" role="alert">
                  {supplyError}
                </p>
              )}
              {supply ? (
                <>
                  <header className="bp-supply__head">
                    <div>
                      <h2>离线补给</h2>
                      <p>各箱按自己的进度累积，点开箱封签逐个收下。</p>
                    </div>
                    {supply.focusOptions.length > 0 && (
                      <label className="bp-supply__focus">
                        <span>之后的产出倾向</span>
                        <select
                          value={supply.focus ?? ""}
                          disabled={focusing || !!claimingBox}
                          onChange={(event) =>
                            void changeSupplyFocus(event.target.value || null)
                          }
                        >
                          <option value="">不偏（均衡）</option>
                          {supply.focusOptions.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <small>只影响之后的产出，已攒物资不变。</small>
                      </label>
                    )}
                  </header>
                  <div className="bp-supply__boxes">
                    {supply.boxes.map((box) => {
                      const claimable = box.resources.some(
                        (resource) => resource.amount > 0
                      )
                      const percentage =
                        box.capHours > 0
                          ? Math.min(100, (box.hours / box.capHours) * 100)
                          : 0
                      return (
                        <article
                          key={box.id}
                          className="bp-supply__box"
                          data-locked={box.locked || undefined}
                        >
                          <header>
                            <h3>{box.name}</h3>
                            <span>
                              {box.locked
                                ? box.lockedReason
                                : box.full
                                  ? "已满"
                                  : `已攒 ${formatHours(box.hours)} / ${box.capHours} 小时`}
                            </span>
                          </header>
                          {box.summary && <p>{box.summary}</p>}
                          {!box.locked && (
                            <div className="bp-supply__bar" aria-hidden="true">
                              <i style={{ width: `${percentage}%` }} />
                            </div>
                          )}
                          <ul>
                            {box.resources.map((resource) => {
                              const Icon = supplyIcon(resource.kind)
                              return (
                                <li key={resource.id}>
                                  <span>
                                    <Icon aria-hidden />
                                    {resource.label}
                                    {box.focus === resource.id && <em>倾向</em>}
                                  </span>
                                  <b>
                                    {resource.amount > 0
                                      ? `×${resource.amount.toLocaleString("en-US")}`
                                      : `未满 1 个 · 约 ${formatPerDay(resource.perDay)} / 天`}
                                  </b>
                                </li>
                              )
                            })}
                          </ul>
                          {!box.locked && (
                            <button
                              type="button"
                              className="hud-btn hud-btn--primary hud-btn--sm"
                              disabled={!claimable || !!claimingBox || focusing}
                              onClick={() => void claimOneBox(box.id)}
                            >
                              {claimingBox === box.id
                                ? "收取中…"
                                : claimable
                                  ? "拆封收下"
                                  : "还没攒到"}
                            </button>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </>
              ) : (
                <div className="bp-supply__state" role="status">
                  <span>
                    {supplyError
                      ? "补给清单暂时无法读取。"
                      : "正在读取补给清单…"}
                  </span>
                  {supplyError && (
                    <button
                      type="button"
                      className="hud-btn hud-btn--sm"
                      onClick={retry}
                    >
                      重试
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        ) : (
          <section
            id="bp-ledger"
            role="tabpanel"
            aria-labelledby="bp-tab-ledger"
            className="bp-desk bp-ledger"
          >
            <LedgerList userId={userId} />
            <p className="bp-ledger__foot">只记录上线之后的变化。</p>
          </section>
        )}
      </div>

      {questionnaire && (
        <MysteryQuestionnaire
          hud
          onSubmit={claimHero}
          onClose={() => setQuestionnaire(false)}
          onError={setError}
        />
      )}
    </DeskStage>
  )
}

/** 物品说明：是什么、从哪来、用在哪 */
interface Facts {
  what: string
  from: string
  use: string
}

function factsOf(slot: Slot, packSize: number): Facts {
  switch (slot.kind) {
    case "pack":
      return {
        what: `一包 ${packSize} 张卡，撕开就写进卡册`,
        from: PACK_SOURCE[slot.pool],
        use: "拖到桌上撕开，或者去抽卡面板开",
      }
    case "mystery":
      return {
        what: "只有 1 张卡：用你的 osu! 数据做的本体卡",
        from: "新手礼包",
        use: "通关序章、绑定 osu! 后在这里开启",
      }
    case "shard":
      return {
        what: `${rarityName(slot.rarity, getLocale())} 品质的碎片`,
        from: `分解同品质的卡，每张得 ${SHARDS_PER_DISMANTLE} 个`,
        use: "卡牌详情里洗技能；商店里换碎片盲盒",
      }
    case "coins":
      return {
        what: "通用货币",
        from: "任务、补给箱、远征、在市场卖卡",
        use: "洗技能、在市场买卡、商店",
      }
    case "essence":
      return {
        what: "镀闪用的材料",
        from: "分解闪卡",
        use: "卡牌详情里给卡镀闪",
      }
    case "exp":
      return {
        what: "全队共享的经验",
        from: "远征攒下的经验先放进这里",
        use: "卡牌详情里分给想升级的卡",
      }
  }
}

const FACT_ROWS: { key: keyof Facts; label: string; icon: HudIconName }[] = [
  { key: "what", label: "是什么", icon: "info" },
  { key: "from", label: "从哪来", icon: "map" },
  { key: "use", label: "用在哪", icon: "sparkle" },
]

/** 右侧说明的上半部分：选中物品的大图、名称、数量、三行说明 */
function Inspect({
  slot,
  count,
  failed,
  packSize,
  heroFace,
  justOpened,
}: {
  slot: Slot
  count: number | null
  /** 数量没读出来（显示「?」，托盘顶上有重试） */
  failed: boolean
  packSize: number
  heroFace: ReturnType<typeof toFace> | null
  justOpened: boolean
}) {
  const shown =
    count == null ? (failed ? "?" : "…") : count.toLocaleString("en-US")

  if (heroFace) {
    return (
      <div className="bp-inspect__body" key="hero">
        <div className="bp-inspect__card">
          <GameCardFace card={heroFace} />
        </div>
        <h2>{heroFace.name}</h2>
        <p className="bp-inspect__sub">
          {justOpened ? "神秘卡包已开启" : "你的本体卡"}
        </p>
        <HudStats>
          <HudStat label="品质">
            {rarityName(heroFace.rarity, getLocale())}
          </HudStat>
          <HudStat label="战力">
            {battlePower(heroFace).toLocaleString("en-US")}
          </HudStat>
        </HudStats>
        <p className="bp-inspect__note">
          本体卡稀有度来自公开排行榜；osu! 数据只提供个人数值加成。
        </p>
      </div>
    )
  }

  const facts = factsOf(slot, packSize)
  const unit =
    slot.kind === "pack" || slot.kind === "mystery"
      ? "包"
      : slot.kind === "shard"
        ? "个"
        : ""

  return (
    <div className="bp-inspect__body" key={slot.id}>
      {/* 聚光底台：物品摆在一圈柔光上 */}
      <div className={`bp-inspect__art bp-inspect__art--${slot.kind}`}>
        <SlotArt slot={slot} />
      </div>
      <div className="bp-inspect__head">
        <h2>{slot.label}</h2>
        <b className="bp-inspect__count">
          {shown}
          {unit && <small>{unit}</small>}
        </b>
      </div>
      <dl className="bp-facts">
        {FACT_ROWS.map((row) => (
          <div key={row.key}>
            <dt>
              <HudIcon name={row.icon} />
              {row.label}
            </dt>
            <dd>{facts[row.key]}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
