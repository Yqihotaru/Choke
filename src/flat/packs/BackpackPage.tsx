import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { GiGears, GiMicrochip } from "react-icons/gi"
import { LuArrowRight, LuPackageOpen } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import type { Rarity } from "@/card/types"
import { battlePower } from "@/card/data"
import { CoinStack, EssenceVial, ExpOrb, ShardGem } from "@/desk/hud/ItemArt"
import { POOL_META, RARITY_COLOR } from "@/desk/lib/rarity"
import {
  MysteryQuestionnaire,
  type HeroPrefs,
} from "@/desk/panels/cards/MysteryQuestionnaire"
import {
  fetchGameConfig,
  fetchModChips,
  fetchPackInventory,
  openMysteryPack,
  toFace,
  type ApiUserCard,
  type ModChipsPayload,
} from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES } from "@/flat/router"
import { AnimatedNumber } from "@/flat/ui/AnimatedNumber"
import { cue } from "@/flat/ui/cue"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { usePhaseSwitch, useSlidingIndicator } from "@/flat/ui/motion"
import { packName } from "@/flat/ui/Rewards"
import { useResource } from "@/flat/ui/useResource"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { refreshProgress } from "@/tutorial/store"
import { CONTENT, MYSTERY_PACK_ID } from "@choke/shared/content"
import { MARKET_ENABLED, MOD_SYSTEM_ENABLED } from "@choke/shared/feature-flags"
import { SHARD_ITEMS, shardItemId } from "@choke/shared/items"
import { RARITIES } from "@choke/shared/types"

import {
  PackImage,
  PackLoadError,
  visiblePacks,
  type PackChoice,
} from "./packCatalog"
import "./packs.css"
import "./backpack.css"

type WalletId = "coins" | "essence" | "exp"

/** 货币与经验三格：展台聚光色、用途、主操作去哪，都按这张表走 */
const WALLET: readonly {
  id: WalletId
  nameKey: "backpack.coins" | "backpack.essence" | "backpack.exp"
  /** 只写它用在哪，来源不写；金币和经验池不用写 */
  noteKey?: "backpack.essenceNote"
  glow: string
  Art: typeof CoinStack
  goKey: "backpack.goMarket" | "backpack.goShop" | "backpack.goAlbum"
  route: "market" | "shop" | "album"
}[] = [
  {
    id: "coins",
    nameKey: "backpack.coins",
    glow: "#E2A53A",
    Art: CoinStack,
    // 市场关着时金币去商店花
    goKey: MARKET_ENABLED ? "backpack.goMarket" : "backpack.goShop",
    route: MARKET_ENABLED ? "market" : "shop",
  },
  {
    id: "essence",
    nameKey: "backpack.essence",
    noteKey: "backpack.essenceNote",
    glow: "#2A9CC0",
    Art: EssenceVial,
    goKey: "backpack.goAlbum",
    route: "album",
  },
  {
    id: "exp",
    nameKey: "backpack.exp",
    glow: "#E65A99",
    Art: ExpOrb,
    goKey: "backpack.goAlbum",
    route: "album",
  },
]

/** 左仓当前选中的格子：卡包、某一品质的碎片、货币或 MOD 物品，右边展台跟着切换 */
type ModId = "chips" | "material"
type Focus =
  | { kind: "pack"; id: PackChoice }
  | { kind: "shard"; rarity: Rarity }
  | { kind: "wallet"; id: WalletId }
  | { kind: "mod"; id: ModId }
const focusKey = (focus: Focus) =>
  focus.kind === "pack"
    ? focus.id
    : focus.kind === "shard"
      ? shardItemId(focus.rarity)
      : `${focus.kind}-${focus.id}`

const num = (value: number) => value.toLocaleString("en-US")
const times = (value: number) => `×${num(value)}`
/** 展台换物：旧物先退这么久，新物再浮进来 */
const STAGE_SWAP_MS = 160
/** 各分区里的游标环都对准「按下」的那一格 */
const CURSOR_TARGET = '[aria-pressed="true"]'
/** 碎片音阶：从 C 到 Prismatic 音高逐级升高 */
const shardRate = (rarity: Rarity) => 0.92 + RARITIES.indexOf(rarity) * 0.04

const MOD_GLOW = "#7C6CF0"

/** MOD 两格：芯片数量和升级素材。管理（装槽、升级、分解、挂售）仍在卡牌详情里，背包只看库存 */
const MOD_ITEMS: readonly {
  id: ModId
  nameKey: "backpack.chips" | "backpack.material"
  noteKey: "backpack.chipsNote" | "backpack.materialNote"
  Art: typeof GiMicrochip
}[] = [
  {
    id: "chips",
    nameKey: "backpack.chips",
    noteKey: "backpack.chipsNote",
    Art: GiMicrochip,
  },
  {
    id: "material",
    nameKey: "backpack.material",
    noteKey: "backpack.materialNote",
    Art: GiGears,
  },
]

/** 展台的聚光颜色：普通卡池取卡池自己的主色，神秘卡包用背包的紫 */
function packGlow(id: PackChoice): string {
  return id !== MYSTERY_PACK_ID && Object.hasOwn(POOL_META, id)
    ? POOL_META[id].color
    : "var(--arc-purple)"
}

/**
 * 背包：街机战利品仓，单页全景。页名在顶栏面包屑（紫色），这里不放大标题。
 * 左仓四个分区（卡包库存 · 碎片宝石阵 · 货币与经验 · MOD），右边一个统一展台跟着选中格子切换。
 * 以后的道具 / 料理分区照着这几个分区往左仓里加
 */
export function BackpackPage() {
  const t = useT()
  const locale = useLocale()
  const {
    user,
    progress,
    packs,
    packError,
    setPacks,
    refreshPacks,
    refreshUser,
    notify,
  } = useFlat()
  const config = useResource(fetchGameConfig)
  const loadChips = useCallback(
    (signal: AbortSignal): Promise<ModChipsPayload> =>
      MOD_SYSTEM_ENABLED
        ? fetchModChips(user.id, signal)
        : Promise.resolve({ material: 0, chips: [] }),
    [user.id]
  )
  const chips = useResource(loadChips)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [questionnaire, setQuestionnaire] = useState(false)
  const [showHero, setShowHero] = useState(false)
  const [claimed, setClaimed] = useState<{ hero: ApiUserCard | null } | null>(
    null
  )
  const [prologueDone, setPrologueDone] = useState(false)
  // 玩家亲手换过物之后，展台改用「换物」的进场节奏（错峰更短、库存数字从 0 滚上来）
  const [switched, setSwitched] = useState(false)
  const mounted = useRef(false)
  const stockRef = useRef<HTMLDivElement>(null)
  const gemsRef = useRef<HTMLDivElement>(null)
  const walletRef = useRef<HTMLDivElement>(null)
  const modRef = useRef<HTMLDivElement>(null)
  useSlidingIndicator(stockRef, CURSOR_TARGET)
  useSlidingIndicator(gemsRef, CURSOR_TARGET)
  useSlidingIndicator(walletRef, CURSOR_TARGET)
  useSlidingIndicator(modRef, CURSOR_TARGET)
  useEffect(() => {
    let cancelled = false
    fetchPackInventory(user.id)
      .then((data) => {
        if (!cancelled) setPrologueDone(!!data.prologueCleared)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [user.id, packs])

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const hero = user.hero ?? claimed?.hero ?? null
  const heroClaimed = !!hero || claimed !== null
  const choices = [
    ...visiblePacks(config.data, packs).map((pack) => ({
      ...pack,
      count: packs ? (packs[pack.id] ?? 0) : null,
      bound: false,
      claimed: false,
    })),
    {
      id: MYSTERY_PACK_ID,
      name:
        config.data?.starterPacks.find((pack) => pack.id === MYSTERY_PACK_ID)
          ?.name ?? CONTENT.packs.mystery.name,
      count: packs ? (packs[MYSTERY_PACK_ID] ?? 0) : null,
      bound: false,
      claimed: heroClaimed,
    } as const,
  ]
  const picked = focus?.kind === "pack" ? focus.id : null
  const shard = focus?.kind === "shard" && user.items ? focus.rarity : null
  const wallet =
    focus?.kind === "wallet"
      ? WALLET.find((entry) => entry.id === focus.id)!
      : null
  const modFocus = focus?.kind === "mod" ? focus.id : null
  const chipList = chips.data?.chips
  const chipHeld: Record<ModId, number | null> = {
    chips: chipList ? chipList.length : null,
    material: chips.data ? chips.data.material : null,
  }
  const walletHeld: Record<WalletId, number> = {
    coins: user.coins,
    essence: user.essence,
    exp: user.expPool ?? 0,
  }
  const selected =
    choices.find((pack) => pack.id === picked) ??
    choices.find((pack) => (pack.count ?? 0) > 0) ??
    choices[0]!
  // 展台换物：旧物先退 160ms，再按 key 重挂新物（同类之间切换也会重放进场）
  const stageKey = !config.data
    ? null
    : shard
      ? shardItemId(shard)
      : wallet
        ? `wallet-${wallet.id}`
        : modFocus
          ? `mod-${modFocus}`
          : selected.id
  const { shown: shownKey, phase: stagePhase } = usePhaseSwitch(
    stageKey,
    STAGE_SWAP_MS
  )
  const stageShard =
    SHARD_ITEMS.find((item) => item.id === shownKey)?.rarity ?? null
  const stageWallet =
    WALLET.find((entry) => `wallet-${entry.id}` === shownKey) ?? null
  const stageMod =
    MOD_ITEMS.find((entry) => `mod-${entry.id}` === shownKey) ?? null
  const stagePack = choices.find((pack) => pack.id === shownKey) ?? selected
  const rollFrom = switched ? 0 : undefined
  const mystery = stagePack.id === MYSTERY_PACK_ID
  const heroFace = mystery && hero ? toFace(hero) : null
  const count = stagePack.count ?? 0
  const mysteryLock = !user.onboarded
    ? t("backpack.lock.onboard")
    : !prologueDone
      ? t("backpack.lock.prologue")
      : !progress.linkedAccount
        ? t("backpack.lock.link")
        : null

  function choose(next: Focus) {
    if (focusKey(next) !== stageKey) {
      // 卡包一声「选中」，碎片按稀有度升调，货币与 MOD 一声轻 tick
      if (next.kind === "pack") cue("select")
      else if (next.kind === "shard")
        cue("tick", 0, { rate: shardRate(next.rarity) })
      else cue("tick")
      setSwitched(true)
    }
    setFocus(next)
  }

  async function claimHero(prefs: HeroPrefs) {
    try {
      const result = await openMysteryPack(user.id, prefs)
      void refreshProgress(user.id)
      void refreshQuests()
      refreshUser()
      if (!mounted.current) {
        refreshPacks()
        return
      }
      setPacks(result.packs)
      setClaimed({ hero: result.hero })
      notify(t("backpack.claimed"), "success")
    } catch (error) {
      if (mounted.current) {
        refreshPacks()
        refreshUser()
      }
      throw error
    }
  }

  // 选中物的颜色：游标环和展台聚光都跟着它走（点下去那一刻就开始流色，不等换物）
  const glow = shard
    ? RARITY_COLOR[shard]
    : wallet
      ? wallet.glow
      : modFocus
        ? MOD_GLOW
        : packGlow(selected.id)
  const stageStyle = { "--bp-glow": glow } as CSSProperties
  const cursor = (
    <span
      className="wb-indicator bp-cursor"
      style={{ "--bp-glow": glow } as CSSProperties}
      aria-hidden
    />
  )

  return (
    <section className="arc-page bp-page" aria-label={t("backpack.title")}>
      <h1 className="arc-sr-only">{t("backpack.title")}</h1>

      {config.error && (
        <PackLoadError message={config.error} retry={config.reload} />
      )}
      {packError && <PackLoadError message={packError} retry={refreshPacks} />}
      {!config.data && !config.error && (
        <div className="arc-empty" role="status">
          <span className="arc-empty__icon" aria-hidden>
            <LuPackageOpen />
          </span>
          <p className="arc-empty__text">{t("packs.loadingConfig")}</p>
        </div>
      )}
      {config.data && (
        <div className="bp-layout">
          <div className="bp-vault">
            <section
              className="bp-section"
              style={
                { "--bp-sec-accent": "var(--arc-purple)" } as CSSProperties
              }
            >
              <div className="bp-section__head">
                <i className="bp-section__slash" aria-hidden="true" />
                <h2 className="bp-section__title">
                  {t("backpack.stockTitle")}
                </h2>
              </div>
              <div
                ref={stockRef}
                className="bp-slots arc-stagger"
                role="group"
                aria-label={t("backpack.stockTitle")}
              >
                {choices.map(({ id, count: stock, claimed: done }) => {
                  const empty = !done && (stock ?? 0) <= 0
                  return (
                    <button
                      type="button"
                      key={id}
                      className={["bp-slot", empty && "is-empty"]
                        .filter(Boolean)
                        .join(" ")}
                      style={{ "--bp-glow": packGlow(id) } as CSSProperties}
                      aria-pressed={
                        !shard && !wallet && !modFocus && id === selected.id
                      }
                      onClick={() => choose({ kind: "pack", id })}
                    >
                      <span className="bp-slot__art">
                        <PackImage id={id} />
                      </span>
                      <span className="bp-slot__name">{packName(id)}</span>
                      {done ? (
                        <span className="bp-slot__count is-done">
                          {t("packs.heroClaimed")}
                        </span>
                      ) : (
                        <span className="bp-slot__count">
                          {stock === null ? (
                            <span className="arc-num">—</span>
                          ) : (
                            <AnimatedNumber value={stock} format={times} />
                          )}
                        </span>
                      )}
                    </button>
                  )
                })}
                {cursor}
              </div>
            </section>

            <section
              className="bp-section"
              style={{ "--bp-sec-accent": "var(--arc-cyan)" } as CSSProperties}
            >
              <div className="bp-section__head">
                <i className="bp-section__slash" aria-hidden="true" />
                <h2 className="bp-section__title">{t("backpack.shards")}</h2>
              </div>
              {!user.items ? (
                <PackLoadError
                  message={t("backpack.shardsUnavailable")}
                  retry={refreshUser}
                />
              ) : (
                <div
                  ref={gemsRef}
                  className="bp-gems arc-stagger"
                  role="group"
                  aria-label={t("backpack.shards")}
                >
                  {SHARD_ITEMS.map((item) => {
                    const held = user.items?.[item.id] ?? 0
                    const name = t("backpack.shardName", {
                      rarity: rarityName(item.rarity, locale),
                    })
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={["bp-gem", held <= 0 && "is-empty"]
                          .filter(Boolean)
                          .join(" ")}
                        style={
                          {
                            "--rarity": RARITY_COLOR[item.rarity],
                          } as CSSProperties
                        }
                        aria-pressed={shard === item.rarity}
                        aria-label={`${name} ×${num(held)}`}
                        title={name}
                        onClick={() =>
                          choose({ kind: "shard", rarity: item.rarity })
                        }
                      >
                        <span className="bp-gem__art">
                          <ShardGem rarity={item.rarity} />
                        </span>
                        <span className="bp-gem__name">
                          {rarityName(item.rarity, locale)}
                        </span>
                        <b className="bp-gem__count">
                          <AnimatedNumber value={held} format={times} />
                        </b>
                      </button>
                    )
                  })}
                  {cursor}
                </div>
              )}
            </section>

            <section
              className="bp-section"
              style={{ "--bp-sec-accent": "var(--arc-gold)" } as CSSProperties}
            >
              <div className="bp-section__head">
                <i className="bp-section__slash" aria-hidden="true" />
                <h2 className="bp-section__title">{t("backpack.currency")}</h2>
              </div>
              <div
                ref={walletRef}
                className="bp-slots arc-stagger"
                role="group"
                aria-label={t("backpack.currency")}
              >
                {WALLET.map(({ id, nameKey, glow, Art }) => {
                  const held = walletHeld[id]
                  const name = t(nameKey)
                  return (
                    <button
                      type="button"
                      key={id}
                      className={["bp-slot", held <= 0 && "is-empty"]
                        .filter(Boolean)
                        .join(" ")}
                      style={{ "--bp-glow": glow } as CSSProperties}
                      aria-pressed={wallet?.id === id}
                      aria-label={`${name} ×${num(held)}`}
                      onClick={() => choose({ kind: "wallet", id })}
                    >
                      <span className="bp-slot__art">
                        <Art />
                      </span>
                      <span className="bp-slot__name">{name}</span>
                      <span className="bp-slot__count">
                        <AnimatedNumber value={held} />
                      </span>
                    </button>
                  )
                })}
                {cursor}
              </div>
            </section>

            {MOD_SYSTEM_ENABLED && (
              <section
                className="bp-section"
                style={{ "--bp-sec-accent": MOD_GLOW } as CSSProperties}
              >
                <div className="bp-section__head">
                  <i className="bp-section__slash" aria-hidden="true" />
                  <h2 className="bp-section__title">{t("backpack.mod")}</h2>
                </div>
                {chips.error ? (
                  <PackLoadError
                    message={t("backpack.chipsLoadFail")}
                    retry={chips.reload}
                  />
                ) : (
                  <div
                    ref={modRef}
                    className="bp-slots arc-stagger"
                    role="group"
                    aria-label={t("backpack.mod")}
                  >
                    {MOD_ITEMS.map(({ id, nameKey, Art }) => {
                      const held = chipHeld[id]
                      const name = t(nameKey)
                      return (
                        <button
                          type="button"
                          key={id}
                          className={["bp-slot", (held ?? 0) <= 0 && "is-empty"]
                            .filter(Boolean)
                            .join(" ")}
                          style={{ "--bp-glow": MOD_GLOW } as CSSProperties}
                          aria-pressed={modFocus === id}
                          aria-label={`${name} ×${held === null ? "—" : num(held)}`}
                          onClick={() => choose({ kind: "mod", id })}
                        >
                          <span className="bp-slot__art is-icon">
                            <Art />
                          </span>
                          <span className="bp-slot__name">{name}</span>
                          <span className="bp-slot__count">
                            {held === null ? (
                              <span className="arc-num">—</span>
                            ) : (
                              <AnimatedNumber value={held} />
                            )}
                          </span>
                        </button>
                      )
                    })}
                    {cursor}
                  </div>
                )}
              </section>
            )}
          </div>

          <section
            className={["bp-stage", switched && "is-switched"]
              .filter(Boolean)
              .join(" ")}
            style={stageStyle}
            data-phase={stagePhase}
            aria-live="polite"
          >
            {shownKey !== null && (
              <Fragment key={shownKey}>
                {stageShard ? (
                  <ShardStage
                    rarity={stageShard}
                    held={user.items?.[shardItemId(stageShard)] ?? 0}
                    rollFrom={rollFrom}
                  />
                ) : stageWallet ? (
                  <WalletStage
                    entry={stageWallet}
                    held={walletHeld[stageWallet.id]}
                    rollFrom={rollFrom}
                  />
                ) : stageMod ? (
                  <ModStage
                    entry={stageMod}
                    data={chips.data}
                    rollFrom={rollFrom}
                  />
                ) : (
                  <>
                    <div className="bp-stage__spot">
                      <span className="bp-stage__ripple" aria-hidden />
                      {heroFace ? (
                        <div className="bp-stage__hero">
                          <GameCardFace card={heroFace} />
                        </div>
                      ) : (
                        <PackImage
                          id={stagePack.id}
                          className="bp-stage__pack"
                        />
                      )}
                    </div>
                    <div className="bp-stage__text">
                      <h2 className="bp-stage__name">
                        {heroFace?.name ?? packName(stagePack.id)}
                      </h2>
                      {heroFace ? (
                        <>
                          <span className="arc-pill arc-pill--good">
                            {t("packs.heroClaimed")}
                          </span>
                          <p className="bp-stage__note">
                            {rarityName(heroFace.rarity, locale)} · BP{" "}
                            <span className="arc-num">
                              {num(battlePower(heroFace))}
                            </span>
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="bp-stage__label">
                            {t("backpack.stockNow")}
                          </p>
                          <p
                            className={[
                              "bp-stage__stock",
                              count <= 0 && "is-empty",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          >
                            <strong>
                              {stagePack.count === null ? (
                                <span className="arc-num">—</span>
                              ) : (
                                <AnimatedNumber value={count} from={rollFrom} />
                              )}
                            </strong>
                            <span>{t("backpack.packUnit")}</span>
                          </p>
                          {mystery && (
                            <p className="bp-stage__note">
                              {t("backpack.onlyHero")}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                    <div className="bp-stage__action">
                      {mystery ? (
                        heroClaimed ? (
                          <button
                            type="button"
                            className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
                            disabled={!heroFace}
                            onClick={() => setShowHero(true)}
                          >
                            {heroFace
                              ? t("backpack.viewHero")
                              : t("packs.heroClaimed")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
                            disabled={
                              count <= 0 || !!mysteryLock || questionnaire
                            }
                            onClick={() => {
                              playSfx("click")
                              setQuestionnaire(true)
                            }}
                          >
                            {count <= 0
                              ? t("backpack.noMystery")
                              : (mysteryLock ?? t("backpack.openMystery"))}
                          </button>
                        )
                      ) : count > 0 ? (
                        <Link
                          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
                          to={`${FLAT_ROUTES.packs}?${new URLSearchParams({ pool: stagePack.id })}`}
                        >
                          {t("backpack.goOpen", {
                            name: packName(stagePack.id),
                          })}
                        </Link>
                      ) : packs ? (
                        <div className="bp-stage__routes">
                          <Link to={FLAT_ROUTES.supply} className="arc-btn">
                            {t("backpack.goSupply")}
                            <LuArrowRight aria-hidden />
                          </Link>
                          <Link to={FLAT_ROUTES.shop} className="arc-btn">
                            {t("backpack.goShop")}
                            <LuArrowRight aria-hidden />
                          </Link>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
                          disabled
                        >
                          {t("packs.notReady")}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </Fragment>
            )}
          </section>
        </div>
      )}
      {questionnaire && (
        <MysteryQuestionnaire
          onSubmit={claimHero}
          onClose={() => setQuestionnaire(false)}
        />
      )}
      {showHero && heroFace && (
        <FlatDialog
          title={t("backpack.hero")}
          onClose={() => setShowHero(false)}
        >
          <div className="bp-hero-dialog">
            <GameCardFace card={heroFace} />
          </div>
          <p className="bp-hero-dialog__note">
            {heroFace.name} · {rarityName(heroFace.rarity, locale)} · BP{" "}
            <span className="arc-num">{num(battlePower(heroFace))}</span>
          </p>
        </FlatDialog>
      )}
    </section>
  )
}

/** 展台的碎片态：放大宝石 + 持有量 + 用途，主按钮去卡册升星 */
function ShardStage({
  rarity,
  held,
  rollFrom,
}: {
  rarity: Rarity
  held: number
  rollFrom?: number
}) {
  const t = useT()
  const locale = useLocale()
  return (
    <>
      <div className="bp-stage__spot">
        <span className="bp-stage__ripple" aria-hidden />
        <span className="bp-stage__gem">
          <ShardGem rarity={rarity} />
        </span>
      </div>
      <div className="bp-stage__text">
        <h2 className="bp-stage__name">
          {t("backpack.shardName", { rarity: rarityName(rarity, locale) })}
        </h2>
        <p className="bp-stage__label">{t("backpack.shardHeld")}</p>
        <p
          className={["bp-stage__stock is-shard", held <= 0 && "is-empty"]
            .filter(Boolean)
            .join(" ")}
        >
          <strong>
            <AnimatedNumber value={held} from={rollFrom} />
          </strong>
          <span>{t("backpack.shardUnit")}</span>
        </p>
        <p className="bp-stage__note">{t("backpack.shardUse")}</p>
      </div>
      <div className="bp-stage__action">
        <Link
          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
          to={FLAT_ROUTES.album}
        >
          {t("backpack.goAlbum")}
          <LuArrowRight aria-hidden />
        </Link>
      </div>
    </>
  )
}

/** 展台的 MOD 态：芯片看数量和各星级分布，升级素材看数量；管理都在卡牌详情里，主按钮去卡册 */
function ModStage({
  entry,
  data,
  rollFrom,
}: {
  entry: (typeof MOD_ITEMS)[number]
  data: ModChipsPayload | null
  rollFrom?: number
}) {
  const t = useT()
  const { Art } = entry
  const isChips = entry.id === "chips"
  const held = data ? (isChips ? data.chips.length : data.material) : null
  const list = data?.chips ?? []
  const byStars = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    n: list.filter((chip) => chip.stars === stars).length,
  }))
  const equipped = list.filter((chip) => chip.equipped).length
  const listed = list.filter((chip) => chip.listed).length
  return (
    <>
      <div className="bp-stage__spot">
        <span className="bp-stage__ripple" aria-hidden />
        <span className="bp-stage__gem is-icon">
          <Art />
        </span>
      </div>
      <div className="bp-stage__text">
        <h2 className="bp-stage__name">{t(entry.nameKey)}</h2>
        <p className="bp-stage__label">{t("backpack.held")}</p>
        <p
          className={["bp-stage__stock is-shard", !held && "is-empty"]
            .filter(Boolean)
            .join(" ")}
        >
          <strong>
            {held === null ? (
              <span className="arc-num">—</span>
            ) : (
              <AnimatedNumber value={held} from={rollFrom} />
            )}
          </strong>
          {isChips && <span>{t("backpack.chipUnit")}</span>}
        </p>
        {isChips && data && list.length > 0 && (
          <>
            <p className="bp-stage__label">
              {byStars
                .filter((row) => row.n > 0)
                .map(
                  (row) =>
                    `${t("backpack.chipStars", { n: row.stars })} ×${num(row.n)}`
                )
                .join(" · ")}
            </p>
            <p className="bp-stage__label">
              {t("backpack.chipsSplit", {
                equipped: num(equipped),
                listed: num(listed),
                free: num(list.length - equipped - listed),
              })}
            </p>
          </>
        )}
        <p className="bp-stage__note">{t(entry.noteKey)}</p>
      </div>
      <div className="bp-stage__action">
        <Link
          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
          to={FLAT_ROUTES.album}
        >
          {t("backpack.goChips")}
          <LuArrowRight aria-hidden />
        </Link>
      </div>
    </>
  )
}

/** 展台的货币态：放大的物品图 + 持有量，主按钮去用它的地方 */
function WalletStage({
  entry,
  held,
  rollFrom,
}: {
  entry: (typeof WALLET)[number]
  held: number
  rollFrom?: number
}) {
  const t = useT()
  const { Art } = entry
  return (
    <>
      <div className="bp-stage__spot">
        <span className="bp-stage__ripple" aria-hidden />
        <span className="bp-stage__gem">
          <Art />
        </span>
      </div>
      <div className="bp-stage__text">
        <h2 className="bp-stage__name">{t(entry.nameKey)}</h2>
        <p className="bp-stage__label">{t("backpack.held")}</p>
        <p
          className={["bp-stage__stock is-shard", held <= 0 && "is-empty"]
            .filter(Boolean)
            .join(" ")}
        >
          <strong>
            <AnimatedNumber value={held} from={rollFrom} />
          </strong>
        </p>
        {entry.noteKey && (
          <p className="bp-stage__note">{t(entry.noteKey)}</p>
        )}
      </div>
      <div className="bp-stage__action">
        <Link
          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
          to={FLAT_ROUTES[entry.route]}
        >
          {t(entry.goKey)}
          <LuArrowRight aria-hidden />
        </Link>
      </div>
    </>
  )
}
