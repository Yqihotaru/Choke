import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { playSfx } from "@/audio/sfx"
import { toDeskCard } from "@/desk/lib/drag"
import type { CardData, PackPool } from "@/desk/lib/types"
import { resolvePulledCards } from "@/desk/opening/cards"
import { PackOpener, type OriginRect } from "@/desk/opening/PackOpener"
import { GachaStage } from "@/desk/panels/shop/GachaStage"
import { ApiError, fetchGameConfig, openPack, openPackBatch } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES, navigate, useRouteSearch } from "@/flat/router"
import { packName } from "@/flat/ui/Rewards"
import { useResource } from "@/flat/ui/useResource"
import { useLocale, type Locale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { POOL_SHORT_EN } from "@/i18n/pools"
import { rarityName } from "@/i18n/rarity"
import { refreshProgress } from "@/tutorial/store"
import { featureLockHint } from "@/tutorial/unlocks"

import { MultiPackOpener } from "./MultiPackOpener"
import { PacksBackdrop } from "./PacksBackdrop"
import { PackLoadError, visiblePacks } from "./packCatalog"
import "./packs.css"

const SKIP_KEY = "choke.flat.skip-pack-animation"
/** 连开固定 5 包：库存够 5 包才出现按钮 */
const MULTI_OPEN = 5
const PERCENT: Record<Locale, Intl.NumberFormat> = {
  zh: new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 4 }),
  en: new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 4 }),
}

type Settlement = { id: number; cards: CardData[]; pool: PackPool; skip: boolean; origin?: OriginRect }
type MultiSettlement = { id: number; packs: CardData[][]; pool: PackPool; bonusCount: number; skip: boolean }

export function PacksPage() {
  // FlatShell 在账号变化时重新挂载页面。
  const t = useT()
  const locale = useLocale()
  const { user, progress, packs, packError, setPacks, refreshPacks, notify } = useFlat()
  const config = useResource(fetchGameConfig)
  const search = useRouteSearch()
  const packsList = visiblePacks(config.data, packs)
  const wanted = new URLSearchParams(search).get("pool")
  const selected = packsList.find((pack) => pack.id === wanted)
    ?? (wanted === null ? packsList.find((pack) => pack.event) : undefined)
    ?? packsList.find((pack) => pack.id === "normal")
    ?? packsList[0]
  const backpackLock = featureLockHint("backpack", progress)
  const [skip, setSkip] = useState(() => localStorage.getItem(SKIP_KEY) === "1")
  const [busy, setBusy] = useState<"open" | "batch" | null>(null)
  const [settlement, setSettlement] = useState<Settlement | null>(null)
  const [multi, setMulti] = useState<MultiSettlement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uncertainStock, setUncertainStock] = useState<{ counts: typeof packs; pool: PackPool } | null>(null)
  const [bgHost] = useState<Element | null>(() =>
    typeof document !== "undefined" ? document.querySelector(".flat-app--arcade") : null,
  )
  const inFlight = useRef(false)
  const mounted = useRef(false)
  const number = useRef(0)
  const artRef = useRef<HTMLButtonElement>(null)
  const openRef = useRef<HTMLButtonElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const stock = (pool: PackPool) => uncertainStock && uncertainStock.counts === packs && uncertainStock.pool === pool ? 0 : packs?.[pool] ?? 0

  function select(pool: string) {
    if (inFlight.current || pool === selected?.id) return
    playSfx("tick")
    setError(null)
    navigate(`${FLAT_ROUTES.packs}?${new URLSearchParams({ pool })}`, { replace: true })
  }

  async function draw(pool: PackPool, repeating = false) {
    if (inFlight.current || !config.data || stock(pool) <= 0) return
    inFlight.current = true
    setBusy("open")
    setError(null)
    playSfx(repeating ? "open" : "pick")
    const rect = repeating || skip ? null : artRef.current?.getBoundingClientRect()
    const origin = rect?.width ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : undefined
    try {
      const result = await openPack(pool, config.data.packSize)
      void refreshQuests()
      void refreshProgress(user.id)
      if (!mounted.current) {
        refreshPacks()
        return
      }
      if (result.packs) setPacks(result.packs)
      else {
        setUncertainStock({ counts: packs, pool })
        refreshPacks()
      }
      const pulled = result.bonus ? [...result.results, result.bonus] : result.results
      const faces = await resolvePulledCards(pulled)
      if (!mounted.current) return
      // 和桌面一样：镜像卡排在最后，翻牌时走碎玻璃演出
      const cards = faces.map((face, index) => ({
        ...toDeskCard(face, pulled[index]!.userCardId),
        ...(result.bonus && index === faces.length - 1 ? { isBonus: true } : {}),
      }))
      setSettlement({ id: ++number.current, cards, pool, skip, origin })
    } catch (reason) {
      if (!mounted.current) return
      const message = reason instanceof Error ? reason.message : t("packs.openFail")
      const code = reason instanceof ApiError ? reason.code : undefined
      if (!code || code === "no_packs" || code === "network" || code === "timeout") {
        setUncertainStock({ counts: packs, pool })
        refreshPacks()
      }
      setError(message)
      if (repeating) playSfx("error")
      else notify(message, "error")
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(null)
    }
  }

  async function drawMulti(pool: PackPool, repeating = false) {
    if (inFlight.current || !config.data || stock(pool) < MULTI_OPEN) return
    inFlight.current = true
    setBusy("batch")
    setError(null)
    playSfx("open")
    try {
      const result = await openPackBatch(pool, MULTI_OPEN)
      void refreshQuests()
      void refreshProgress(user.id)
      if (!mounted.current) {
        refreshPacks()
        return
      }
      setPacks(result.packs)
      const pulled = result.opens.flatMap((open) => (open.bonus ? [...open.results, open.bonus] : open.results))
      const faces = await resolvePulledCards(pulled)
      if (!mounted.current) return
      // 按包分组：每包 5 张，镜像卡排在该包最后
      let index = 0
      let bonusCount = 0
      const grouped = result.opens.map((open) => {
        const cards = open.results.map((card) => toDeskCard(faces[index++]!, card.userCardId))
        if (open.bonus) {
          cards.push({ ...toDeskCard(faces[index++]!, open.bonus.userCardId), isBonus: true })
          bonusCount += 1
        }
        return cards
      })
      setMulti({ id: ++number.current, packs: grouped, pool, bonusCount, skip })
    } catch (reason) {
      if (!mounted.current) return
      const message = reason instanceof Error ? reason.message : t("packs.batchFail")
      const code = reason instanceof ApiError ? reason.code : undefined
      if (!code || code === "no_packs" || code === "network" || code === "timeout") {
        setUncertainStock({ counts: packs, pool })
        refreshPacks()
      }
      setError(message)
      if (repeating) playSfx("error")
      else notify(message, "error")
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(null)
    }
  }

  const count = selected ? stock(selected.id) : 0
  const packSize = config.data?.packSize ?? 5
  const stockLabel = packs ? t("packs.stockCount", { n: count }) : packError ? t("packs.stockFail") : t("packs.stockLoading")
  const openLabel = busy === "open" ? t("packs.opening") : !packs ? t("packs.notReady") : count <= 0 ? t("packs.none") : t("packs.open1")
  const batchLabel = busy === "batch" ? t("packs.batching") : t("packs.batch", { n: MULTI_OPEN })
  const liftHint = busy === "batch" ? batchLabel
    : busy === "open" ? openLabel
    : !packs ? stockLabel
    : count <= 0 ? openLabel
    : locale === "zh"
      ? skip ? "点一下卡包，直接拆开" : "点一下卡包，拿到面前撕开"
      : skip ? "Select the pack to open it now" : "Select the pack to lift it and tear it open"

  return (
    <div className="fl-page fl-packs">
      <header className="fl-page__head">
        <h1 className="fl-page__title" ref={headingRef} tabIndex={-1}>{t("packs.title")}</h1>
        <span className="fl-page__spacer" />
        {!backpackLock && <Link className="fl-link" to={FLAT_ROUTES.backpack}>{t("packs.backpackLink")}</Link>}
      </header>
      {config.error && <PackLoadError message={config.error} retry={config.reload} />}
      {packError && <PackLoadError message={packError} retry={refreshPacks} />}
      {!selected && !config.error && <p role="status">{config.data ? t("packs.noTypes") : t("packs.loadingConfig")}</p>}
      {selected && (
        <div className="fl-gacha" data-pool={selected.id} aria-busy={busy !== null}>
          {createPortal(
            <PacksBackdrop pool={selected.id} />,
            bgHost ?? document.body,
          )}
          <GachaStage
            pools={packsList.map((pack) => ({
              id: pack.id,
              name: locale === "zh" ? pack.short : POOL_SHORT_EN[pack.id],
              count: packs ? stock(pack.id) : null,
            }))}
            pool={selected.id}
            onSelect={select}
            selectDisabled={busy !== null}
            canOpen={busy === null && count > 0}
            hint={liftHint}
            onOpen={() => void draw(selected.id)}
            artRef={artRef}
            packSize={packSize}
            weights={selected.weights}
            foilRate={selected.foilRate}
            oddsTitle={selected.event ? t("packs.odds.eventTitle") : t("packs.odds.title")}
            flat={{
              title: packName(selected.id),
              picker: t("packs.pick"),
              open: t("packs.open1"),
              stock: stockLabel,
              perPack: t("packs.perPack", { n: packSize }),
              skip: t("packs.skip"),
              odds: t("packs.odds.aria"),
              oddsButton: t("packs.odds.button"),
              foil: t("packs.foil"),
              poolLabel: ({ id, count }) => count === null ? packName(id) : t("packs.optionStock", { name: packName(id), n: count }),
              rarityLabel: (rarity) => rarityName(rarity, locale),
              formatChance: (chance) => PERCENT[locale].format(chance),
            }}
            skip={skip}
            skipDisabled={busy !== null}
            onSkip={(checked) => {
              setSkip(checked)
              localStorage.setItem(SKIP_KEY, checked ? "1" : "0")
            }}
            notices={!settlement && !multi && error && <p className="gacha-info__error" role="alert">{error}</p>}
            actions={<>
              <button type="button" ref={openRef} className="hud-btn hud-btn--primary hud-btn--block" disabled={busy !== null || count <= 0} onClick={() => void draw(selected.id)}>
                {openLabel}
              </button>
              {count >= MULTI_OPEN && (
                <button type="button" className="hud-btn hud-btn--block" disabled={busy !== null} onClick={() => void drawMulti(selected.id)}>
                  {batchLabel}
                </button>
              )}
            </>}
          />
        </div>
      )}
      {settlement && createPortal(
        <PackOpener key={settlement.id} mode="flat" cards={settlement.cards} pool={settlement.pool} origin={settlement.origin} skip={settlement.skip}
          busy={busy === "open"} error={error} remaining={stock(settlement.pool)}
          onOpenNext={() => void draw(settlement.pool, true)}
          onClose={() => {
            setSettlement(null)
            window.requestAnimationFrame(() => {
              const button = openRef.current
              const target = button && !button.disabled ? button : headingRef.current
              target?.focus({ preventScroll: true })
            })
          }} />,
        document.body,
      )}
      {multi && (
        <MultiPackOpener
          key={multi.id}
          packs={multi.packs}
          pool={multi.pool}
          bonusCount={multi.bonusCount}
          skip={multi.skip}
          remaining={stock(multi.pool)}
          busy={busy === "batch"}
          error={error}
          onAgain={() => void drawMulti(multi.pool, true)}
          onClose={() => {
            setMulti(null)
            window.requestAnimationFrame(() => {
              const button = openRef.current
              const target = button && !button.disabled ? button : headingRef.current
              target?.focus({ preventScroll: true })
            })
          }}
        />
      )}
    </div>
  )
}
