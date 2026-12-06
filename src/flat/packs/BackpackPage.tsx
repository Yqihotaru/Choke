import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { GiNotebook } from "react-icons/gi"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { battlePower } from "@/card/data"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { MysteryQuestionnaire, type HeroPrefs } from "@/desk/panels/cards/MysteryQuestionnaire"
import { fetchGameConfig, fetchPackInventory, openMysteryPack, toFace, type ApiUserCard, type ItemWallet } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { Link } from "@/flat/Link"
import { refreshQuests } from "@/flat/quests/store"
import { FLAT_ROUTES } from "@/flat/router"
import { FlatDialog } from "@/flat/ui/FlatDialog"
import { packName } from "@/flat/ui/Rewards"
import { useResource } from "@/flat/ui/useResource"
import { useLocale } from "@/i18n/locale"
import { useT, type MessageKey } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { refreshProgress } from "@/tutorial/store"
import { CONTENT, MYSTERY_PACK_ID } from "@choke/shared/content"
import { SHARD_ITEMS } from "@choke/shared/items"

import { PackImage, PackList, PackLoadError, packTotal, visiblePacks, type PackChoice } from "./packCatalog"
import "./packs.css"

const TABS: readonly [Tab, MessageKey][] = [["packs", "backpack.tab.packs"], ["shards", "backpack.tab.shards"]]
type Tab = "packs" | "shards"

export function BackpackPage() {
  const t = useT()
  const locale = useLocale()
  const { user, progress, packs, packError, setPacks, refreshPacks, refreshUser, notify } = useFlat()
  const config = useResource(fetchGameConfig)
  const [tab, setTab] = useState<Tab>("packs")
  const [picked, setPicked] = useState<PackChoice | null>(null)
  const [questionnaire, setQuestionnaire] = useState(false)
  const [showHero, setShowHero] = useState(false)
  const [claimed, setClaimed] = useState<{ hero: ApiUserCard | null } | null>(null)
  const [prologueDone, setPrologueDone] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    let cancelled = false
    fetchPackInventory(user.id)
      .then((data) => { if (!cancelled) setPrologueDone(!!data.prologueCleared) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [user.id, packs])

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const hero = user.hero ?? claimed?.hero ?? null
  const heroClaimed = !!hero || claimed !== null
  const choices = [
    ...visiblePacks(config.data, packs).map((pack) => ({ ...pack, count: packs ? packs[pack.id] ?? 0 : null, bound: false })),
    {
      id: MYSTERY_PACK_ID,
      name: config.data?.starterPacks.find((pack) => pack.id === MYSTERY_PACK_ID)?.name ?? CONTENT.packs.mystery.name,
      count: packs ? packs[MYSTERY_PACK_ID] ?? 0 : null,
      bound: false,
      claimed: heroClaimed,
    } as const,
  ]
  const selected = choices.find((pack) => pack.id === picked)
    ?? choices.find((pack) => (pack.count ?? 0) > 0)
    ?? choices[0]!
  const mystery = selected.id === MYSTERY_PACK_ID
  const heroFace = mystery && hero ? toFace(hero) : null
  const count = selected.count ?? 0
  const mysteryLock = !user.onboarded ? t("backpack.lock.onboard") : !prologueDone ? t("backpack.lock.prologue") : !progress.linkedAccount ? t("backpack.lock.link") : null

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

  return (
    <div className="fl-page fl-backpack">
      <header className="fl-page__head"><h1 className="fl-page__title">{t("backpack.title")}</h1></header>
      <div className="fl-backpack__tabs" role="group" aria-label={t("backpack.tabs")}>
        {TABS.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => {
            if (tab === id) return
            playSfx("tick")
            setTab(id)
            if (id !== "packs") refreshUser()
          }}>{t(label)}</button>
        ))}
      </div>
      {tab === "packs" ? (
        <>
          {config.error && <PackLoadError message={config.error} retry={config.reload} />}
          {packError && <PackLoadError message={packError} retry={refreshPacks} />}
          {!config.data && !config.error && <p role="status">{t("packs.loadingConfig")}</p>}
          {config.data && (
            <div className="fl-backpack__layout">
              <PackList inventory title={t("backpack.stockTitle")} total={packTotal(packs)} choices={choices} selected={selected.id} onSelect={(id) => {
                if (id !== selected.id) playSfx("tick")
                setPicked(id)
              }} />
              <section className="fl-card fl-backpack__detail">
                <div className="fl-backpack__preview">
                  {heroFace ? <div className="fl-backpack__hero"><GameCardFace card={heroFace} /></div> : <PackImage id={selected.id} />}
                  <div className="fl-pack-detail__text">
                    <h2>{heroFace?.name ?? packName(selected.id)}</h2>
                    {heroFace ? (
                      <>
                        <span className="fl-good">{t("packs.heroClaimed")}</span>
                        <p>{rarityName(heroFace.rarity, locale)} · BP {battlePower(heroFace).toLocaleString()}</p>
                      </>
                    ) : (
                      <>
                        <p className="fl-backpack__stock-label">{t("backpack.stockNow")}</p>
                        <p className="fl-backpack__stock"><strong className="fl-info">{selected.count?.toLocaleString() ?? "—"}</strong> {t("backpack.packUnit")}</p>
                        <p>{mystery ? t("backpack.onlyHero") : t("packs.perPack", { n: config.data.packSize })}</p>
                      </>
                    )}
                  </div>
                </div>
                <div className="fl-backpack__action">
                  {mystery ? (
                    heroClaimed ? (
                      <button type="button" className="bk-btn bk-btn--main bk-btn--block" disabled={!heroFace} onClick={() => setShowHero(true)}>
                        {heroFace ? t("backpack.viewHero") : t("packs.heroClaimed")}
                      </button>
                    ) : (
                      <button type="button" className="bk-btn bk-btn--main bk-btn--block" disabled={count <= 0 || !!mysteryLock || questionnaire} onClick={() => {
                        playSfx("click")
                        setQuestionnaire(true)
                      }}>{count <= 0 ? t("backpack.noMystery") : mysteryLock ?? t("backpack.openMystery")}</button>
                    )
                  ) : count > 0 ? (
                    <Link className="bk-btn bk-btn--main bk-btn--block" to={`${FLAT_ROUTES.packs}?${new URLSearchParams({ pool: selected.id })}`}>
                      {t("backpack.goOpen", { name: packName(selected.id) })}
                    </Link>
                  ) : (
                    <button type="button" className="bk-btn bk-btn--main bk-btn--block" disabled>{packs ? t("packs.none") : t("packs.notReady")}</button>
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      ) : (
        <Wallet items={user.items} expPool={user.expPool ?? 0} refresh={refreshUser} />
      )}
      {questionnaire && (
        <MysteryQuestionnaire
          onSubmit={claimHero}
          onClose={() => setQuestionnaire(false)}
        />
      )}
      {showHero && heroFace && (
        <FlatDialog title={t("backpack.hero")} onClose={() => setShowHero(false)}>
          <div className="fl-backpack__hero-dialog"><GameCardFace card={heroFace} /></div>
          <p className="bk-note">{heroFace.name} · {rarityName(heroFace.rarity, locale)} · BP {battlePower(heroFace).toLocaleString()}</p>
        </FlatDialog>
      )}
    </div>
  )
}

function Wallet({ items, expPool, refresh }: { items?: ItemWallet; expPool: number; refresh: () => void }) {
  const t = useT()
  const locale = useLocale()
  const entries = SHARD_ITEMS
  return (
    <div className="fl-backpack__wallets">
      <section className="fl-card fl-backpack__wallet fl-backpack__exp-pool">
        <header className="fl-card__head">
          <h2 className="fl-card__title">{t("backpack.expPool")}</h2>
          <span className="fl-card__meta">{t("backpack.expMeta")}</span>
        </header>
        <div className="fl-backpack__exp-row">
          <span className="fl-backpack__item-name">
            <GiNotebook className="fl-backpack__exp-icon" aria-hidden />
            {t("backpack.expBalance")}
          </span>
          <strong className={expPool > 0 ? "fl-info bk-num" : "fl-card__meta bk-num"}>
            {expPool.toLocaleString("en-US")} EXP
          </strong>
        </div>
        <p className="bk-note">
          {t("backpack.expNote")}
        </p>
        <Link className="fl-link" to={FLAT_ROUTES.album}>
          {t("backpack.goAlbum")}
        </Link>
      </section>
      {!items ? (
        <PackLoadError message={t("backpack.shardsUnavailable")} retry={refresh} />
      ) : (
        <section className="fl-card fl-backpack__wallet">
          <header className="fl-card__head">
            <h2 className="fl-card__title">{t("backpack.shards")}</h2>
            <span className="fl-card__meta">{t("backpack.shardKinds", { n: entries.length })}</span>
          </header>
          <ul>
            {entries.map((item) => (
              <li key={item.id}>
                <span className="fl-backpack__item-name">
                  <i style={{ "--shard-color": RARITY_COLOR[item.rarity] } as CSSProperties} aria-hidden />
                  {locale === "en" ? t("backpack.shardName", { rarity: rarityName(item.rarity, "en") }) : item.name}
                </span>
                <b className={(items[item.id] ?? 0) > 0 ? "fl-info" : "fl-card__meta"}>
                  ×{(items[item.id] ?? 0).toLocaleString()}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
