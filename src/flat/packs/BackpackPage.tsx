import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { GiCardPickup } from "react-icons/gi"
import { LuArrowRight, LuPackageOpen } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import type { Rarity } from "@/card/types"
import { battlePower } from "@/card/data"
import { ShardGem } from "@/desk/hud/ItemArt"
import { POOL_META, RARITY_COLOR } from "@/desk/lib/rarity"
import {
  MysteryQuestionnaire,
  type HeroPrefs,
} from "@/desk/panels/cards/MysteryQuestionnaire"
import {
  fetchGameConfig,
  fetchPackInventory,
  openMysteryPack,
  toFace,
  type ApiUserCard,
} from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { packName } from "@/flat/ui/Rewards"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { refreshProgress } from "@/tutorial/store"
import { CONTENT, MYSTERY_PACK_ID } from "@choke/shared/content"
import { SHARD_ITEMS, shardItemId } from "@choke/shared/items"

import {
  PackImage,
  PackLoadError,
  packTotal,
  visiblePacks,
  type PackChoice,
} from "./packCatalog"
import "./packs.css"
import "./backpack.css"

/** 左仓当前选中的格子：卡包或某一品质的碎片，右边展台跟着切换 */
type Focus =
  { kind: "pack"; id: PackChoice } | { kind: "shard"; rarity: Rarity }
const focusKey = (focus: Focus) =>
  focus.kind === "pack" ? focus.id : shardItemId(focus.rarity)

const num = (value: number) => value.toLocaleString("en-US")
/** 0 库存时给的去处；文案表里还没有，先写在这里 */
const EMPTY_HINT: Record<Locale, string> = {
  zh: "这种卡包用完了，去补给或商店再拿几包吧",
  en: "Out of this pack. Grab more from Supply or the Shop",
}
const GO_SUPPLY: Record<Locale, string> = {
  zh: "去补给领取",
  en: "Claim supply",
}
const GO_SHOP: Record<Locale, string> = {
  zh: "去商店看看",
  en: "Visit the shop",
}

/** 展台的聚光颜色：普通卡池取卡池自己的主色，神秘卡包用背包的紫 */
function packGlow(id: PackChoice): string {
  return id !== MYSTERY_PACK_ID && Object.hasOwn(POOL_META, id)
    ? POOL_META[id].color
    : "var(--arc-purple)"
}

/**
 * 背包：街机战利品仓，单页全景。页名在顶栏面包屑（紫色），这里不放大标题。
 * 左仓上下两个分区（卡包库存 · 碎片宝石阵），右边一个统一展台跟着选中格子切换。
 * 以后的道具 / 料理分区照着这两个分区往左仓里加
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
  const [focus, setFocus] = useState<Focus | null>(null)
  const [questionnaire, setQuestionnaire] = useState(false)
  const [showHero, setShowHero] = useState(false)
  const [claimed, setClaimed] = useState<{ hero: ApiUserCard | null } | null>(
    null
  )
  const [prologueDone, setPrologueDone] = useState(false)
  const mounted = useRef(false)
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
  const selected =
    choices.find((pack) => pack.id === picked) ??
    choices.find((pack) => (pack.count ?? 0) > 0) ??
    choices[0]!
  const mystery = selected.id === MYSTERY_PACK_ID
  const heroFace = mystery && hero ? toFace(hero) : null
  const count = selected.count ?? 0
  const total = packTotal(packs)
  const mysteryLock = !user.onboarded
    ? t("backpack.lock.onboard")
    : !prologueDone
      ? t("backpack.lock.prologue")
      : !progress.linkedAccount
        ? t("backpack.lock.link")
        : null

  function choose(next: Focus) {
    if (!focus || focusKey(focus) !== focusKey(next)) playSfx("tick")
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

  const stageStyle = {
    "--bp-glow": shard ? RARITY_COLOR[shard] : packGlow(selected.id),
  } as CSSProperties

  return (
    <section className="arc-page bp-page" aria-label={t("backpack.title")}>
      <h1 className="arc-sr-only">{t("backpack.title")}</h1>
      <div className="arc-toolbar">
        <span className="arc-toolbar__spacer" />
        <div className="arc-toolbar__group">
          {total !== null && (
            <span className="arc-pill arc-pill--purple">
              <GiCardPickup aria-hidden />
              {t("backpack.stockTitle")}
              <b className="arc-num">{num(total)}</b>
            </span>
          )}
          <Link
            to={FLAT_ROUTES.packs}
            className="arc-btn arc-btn--primary arc-btn--sm"
          >
            {t("nav.packs")}
            <LuArrowRight aria-hidden />
          </Link>
        </div>
      </div>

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
            <section className="arc-panel bp-section">
              <div className="arc-panel__head">
                <h2 className="arc-panel__title">{t("backpack.stockTitle")}</h2>
                {total !== null && (
                  <span className="arc-panel__meta">
                    {t("packs.list.total", { n: num(total) })}
                  </span>
                )}
              </div>
              <div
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
                      aria-pressed={!shard && id === selected.id}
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
                        <span className="bp-slot__count arc-num">
                          {stock === null ? "—" : `×${num(stock)}`}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="arc-panel bp-section">
              <div className="arc-panel__head">
                <h2 className="arc-panel__title">{t("backpack.shards")}</h2>
                <span className="arc-panel__meta">
                  {t("backpack.shardKinds", { n: SHARD_ITEMS.length })}
                </span>
              </div>
              {!user.items ? (
                <PackLoadError
                  message={t("backpack.shardsUnavailable")}
                  retry={refreshUser}
                />
              ) : (
                <div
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
                        <b className="bp-gem__count arc-num">×{num(held)}</b>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          </div>

          <section
            className="arc-panel arc-panel--accent bp-stage"
            style={stageStyle}
            aria-live="polite"
          >
            {shard ? (
              <ShardStage
                rarity={shard}
                held={user.items?.[shardItemId(shard)] ?? 0}
              />
            ) : (
              <>
                <div className="bp-stage__spot">
                  {heroFace ? (
                    <div className="bp-stage__hero">
                      <GameCardFace card={heroFace} />
                    </div>
                  ) : (
                    <PackImage id={selected.id} className="bp-stage__pack" />
                  )}
                </div>
                <div className="bp-stage__text">
                  <h2 className="bp-stage__name">
                    {heroFace?.name ?? packName(selected.id)}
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
                        className={["bp-stage__stock", count <= 0 && "is-empty"]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <strong className="arc-num">
                          {selected.count === null ? "—" : num(count)}
                        </strong>
                        <span>{t("backpack.packUnit")}</span>
                      </p>
                      <p className="bp-stage__note">
                        {mystery
                          ? t("backpack.onlyHero")
                          : t("packs.perPack", { n: config.data.packSize })}
                      </p>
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
                        disabled={count <= 0 || !!mysteryLock || questionnaire}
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
                      to={`${FLAT_ROUTES.packs}?${new URLSearchParams({ pool: selected.id })}`}
                    >
                      {t("backpack.goOpen", { name: packName(selected.id) })}
                    </Link>
                  ) : packs ? (
                    <div className="bp-stage__empty" role="status">
                      <p className="bp-stage__hint">{EMPTY_HINT[locale]}</p>
                      <div className="bp-stage__routes">
                        <Link to={FLAT_ROUTES.supply} className="arc-btn">
                          {GO_SUPPLY[locale]}
                          <LuArrowRight aria-hidden />
                        </Link>
                        <Link to={FLAT_ROUTES.shop} className="arc-btn">
                          {GO_SHOP[locale]}
                          <LuArrowRight aria-hidden />
                        </Link>
                      </div>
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
function ShardStage({ rarity, held }: { rarity: Rarity; held: number }) {
  const t = useT()
  const locale = useLocale()
  return (
    <>
      <div className="bp-stage__spot">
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
          <strong className="arc-num">{num(held)}</strong>
          <span>{t("backpack.shardUnit")}</span>
        </p>
        <p className="bp-stage__note">{t("backpack.shardUse")}</p>
      </div>
      <div className="bp-stage__action">
        <Link
          className="arc-btn arc-btn--primary arc-btn--lg arc-btn--block"
          to={FLAT_ROUTES.album}
        >
          {t("backpack.goStarUp")}
          <LuArrowRight aria-hidden />
        </Link>
      </div>
    </>
  )
}
