import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { FiChevronRight as ChevronRight, FiPlus as Plus } from "react-icons/fi"

import { GameCardFace } from "@/card/GameCardFace"
import { battlePower } from "@/card/data"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import { ApiError, fetchDeck, saveDeck, toFace, type ApiDeck, type ApiUserCard } from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { jobName } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { useFlat } from "../context"
import { FlatDialog } from "../ui/FlatDialog"
import { CardPageTabs, CardPager, useCardPageSize, useOwnedCardGrid } from "./CardPages"
import { OwnedCardToolbar, useOwnedCardLibrary } from "./OwnedCardLibrary"
import "./deck.css"

type SlotIds = (number | null)[]
type SaveFailure = { slots: SlotIds; message: string; conflict: boolean }

const DISPLAY_SLOTS = 7
const WIDE_DECK = "(min-width: 1200px)"
const wideDeck = () => window.matchMedia(WIDE_DECK).matches
function subscribeWideDeck(notify: () => void) {
  const media = window.matchMedia(WIDE_DECK)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback
}

const DeckCardFace = memo(function DeckCardFace({ card, eager }: { card: ApiUserCard; eager?: boolean }) {
  return <GameCardFace card={toFace(card)} eager={eager} thumbnail />
})

export function DeckPage() {
  const t = useT()
  const locale = useLocale()
  const { user: { id: userId } } = useFlat()
  const [deck, setDeck] = useState<ApiDeck | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<number | null>(null)
  const [sheet, setSheet] = useState<number | null>(null)
  const [detail, setDetail] = useState<ApiUserCard | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const inFlight = useRef(false)
  const mobile = useCardPageSize(false, true)
  const workspace = useSyncExternalStore(subscribeWideDeck, wideDeck)

  useEffect(() => {
    const controller = new AbortController()
    fetchDeck(userId, controller.signal).then((next) => {
      if (!controller.signal.aborted) setDeck(next)
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setLoadError(messageOf(reason, ""))
    })
    return () => controller.abort()
  }, [userId, loadAttempt])

  const allSlots = deck?.slots ?? []
  const slots = allSlots.slice(0, DISPLAY_SLOTS)
  const occupied = slots.filter(({ card }) => card != null).length
  const power = slots.reduce((sum, { card }) => sum + (card ? battlePower(toFace(card)) : 0), 0)
  const savedDate = deck?.updatedAt ? new Date(deck.updatedAt) : null
  const savedTime = savedDate && Number.isFinite(savedDate.getTime())
    ? savedDate.toLocaleTimeString(locale === "en" ? "en-US" : "zh-CN", { hour: "2-digit", minute: "2-digit" })
    : null
  const locked = saving || failure !== null
  const fullSlotIds = allSlots.map(({ card }) => card?.userCardId ?? null)
  const slotIds = slots.map(({ card }) => card?.userCardId ?? null)

  async function commit(nextVisible: SlotIds, clearAll = false) {
    if (!deck || inFlight.current) return
    const tail = clearAll
      ? fullSlotIds.slice(DISPLAY_SLOTS).map(() => null)
      : fullSlotIds.slice(DISPLAY_SLOTS).map((id) => (id !== null && nextVisible.includes(id) ? null : id))
    const next = [...nextVisible, ...tail]
    if (fullSlotIds.every((id, index) => id === next[index])) return
    inFlight.current = true
    setSaving(true)
    setFailure(null)
    try {
      setDeck(await saveDeck(userId, next, fullSlotIds))
      setTarget(null)
    } catch (reason) {
      setFailure({ slots: nextVisible, message: messageOf(reason, t("deck.failure.fallback")), conflict: reason instanceof ApiError && reason.code === "deck_conflict" })
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  function discard() {
    if (failure?.conflict) {
      setDeck(null)
      setTarget(null)
      setLoadAttempt((attempt) => attempt + 1)
    }
    setFailure(null)
  }

  function assign(id: number) {
    if (target === null || locked) return
    const next = [...slotIds]
    const source = next.indexOf(id)
    if (source === target) return
    if (source >= 0) next[source] = next[target] ?? null
    next[target] = id
    void commit(next)
  }

  function remove(index: number) {
    const next = [...slotIds]
    next[index] = null
    setSheet(null)
    void commit(next)
  }

  const sheetCard = sheet === null ? null : slots[sheet]?.card
  const clearButton = (
    <button type="button" className="fl-deck__control fl-deck__clear" disabled={!occupied || locked} onClick={() => setConfirmClear(true)}>{t("deck.clear")}</button>
  )
  const battleLabel = <><span className="fl-deck__wide">{t("deck.battle.enter")}</span><span className="fl-deck__phone">{t("deck.battle.short")} <ChevronRight size={16} aria-hidden="true" /></span></>

  return (
    <div className="fl-page fl-deck">
      <header className="fl-deck__head">
        <div className="fl-deck__title-group">
          <h1 className="fl-page__title">{t("nav.deck")}</h1>
          <p className="fl-deck__purpose">{t("deck.purpose")}</p>
        </div>
        {occupied > 0
          ? <a className="fl-deck__battle" href="/battle?from=deck">{battleLabel}</a>
          : <button type="button" className="fl-deck__battle" disabled>{battleLabel}</button>}
      </header>
      <CardPageTabs />
      {!deck ? (loadError !== null ? (
        <div className="fl-card" role="alert">
          <span>{t("deck.loadFail")}{loadError && `：${loadError}`}</span>
          <button type="button" className="fl-deck__control" onClick={() => { setLoadError(null); setLoadAttempt(loadAttempt + 1) }}>{t("deck.reload")}</button>
        </div>
      ) : <p role="status">{t("deck.loading")}</p>) : (
        <>
          <section className="fl-card fl-deck__formation" aria-label={t("deck.main")}>
            <header className="fl-deck__summary">
              <h2 className="fl-deck__wide">{t("deck.main")}</h2>
              <strong>{t("deck.occupied", { a: occupied, b: slots.length })}</strong>
              <span><span className="fl-deck__wide">{t("deck.wideTotal")}</span>{t("cards.power")} {power.toLocaleString("en-US")}</span>
              <span className="fl-deck__saved" data-failed={failure ? "" : undefined} role="status">{saving ? t("deck.saving") : failure ? t("deck.unsaved") : savedTime ? <>{t("deck.saved")}<time dateTime={deck.updatedAt ?? undefined}>{savedTime}</time></> : t("deck.notSaved")}</span>
              {clearButton}
            </header>
            <div className="fl-deck__slots" data-no-light>
              {slots.map(({ card }, index) => {
                const selected = target === index
                const label = t("deck.slot", { n: index + 1 })
                const action = card ? (mobile ? t("deck.slotActions") : workspace ? t("deck.selectSlot") : t("deck.replace")) : t("deck.add")
                return (
                  <div className="fl-deck__slot" data-selected={selected || undefined} key={index}>
                    <span className="fl-deck__slot-label">{label}</span>
                    <button type="button" className={`fl-library-tile fl-deck__face${card ? "" : " fl-deck__empty"}`} aria-pressed={selected} aria-label={card ? t("deck.slotCardAria", { label, name: card.name, action }) : t("deck.slotEmptyAria", { label, action })} aria-haspopup={card && mobile ? "dialog" : undefined} disabled={locked} onClick={() => card && mobile ? setSheet(index) : setTarget(workspace && selected ? null : index)}>
                      {card ? <DeckCardFace card={card} eager /> : <><Plus size={20} aria-hidden="true" />{selected && !workspace && <span>{t("deck.picking")}</span>}</>}
                      {workspace && !card && <span className="fl-deck__slot-name">{selected ? t("deck.picking") : t("deck.emptySlot")}</span>}
                    </button>
                    {card && !workspace && <div className="fl-deck__slot-actions">
                      <button type="button" className="fl-deck__control" aria-label={t("deck.detailAria", { label, name: card.name })} onClick={() => setDetail(card)}>{t("common.detail")}</button>
                      <button type="button" className="fl-deck__control fl-deck__danger" aria-label={t("deck.removeAria", { label, name: card.name })} disabled={locked} onClick={() => remove(index)}>{t("deck.remove")}</button>
                    </div>}
                  </div>
                )
              })}
            </div>
          </section>
          {failure && <div className="fl-deck__failure" role="alert">
            <span>{t("deck.failure", { msg: failure.message })}</span>
            {!failure.conflict && <button type="button" className="fl-deck__control" onClick={() => void commit(failure.slots)}>{t("deck.retrySave")}</button>}
            <button type="button" className="fl-deck__control" onClick={discard}>{t(failure.conflict ? "deck.reload" : "deck.discard")}</button>
          </div>}
          <DeckCandidates userId={userId} target={target} slots={slotIds} locked={locked} workspace={workspace}
            targetCard={target === null ? null : slots[target]?.card ?? null}
            onCancel={() => setTarget(null)} onChoose={assign} onDetail={setDetail} onRemove={remove} />
        </>
      )}
      {sheet !== null && sheetCard && (
        <FlatDialog title={t("deck.sheet.title", { slot: t("deck.slot", { n: sheet + 1 }), name: sheetCard.name })} onClose={() => setSheet(null)}>
          <div className="fl-deck__sheet-actions">
            <button type="button" className="bk-btn bk-btn--main" onClick={() => { setTarget(sheet); setSheet(null) }}>{t("deck.sheet.replace")}</button>
            <button type="button" className="bk-btn" onClick={() => { setDetail(sheetCard); setSheet(null) }}>{t("deck.sheet.detail")}</button>
            <button type="button" className="bk-btn bk-btn--ghost fl-deck__danger" onClick={() => remove(sheet)}>{t("deck.preview.remove")}</button>
          </div>
        </FlatDialog>
      )}
      {detail && <CardDetail card={detail} userId={userId} readOnly onClose={() => setDetail(null)} />}
      {confirmClear && <FlatDialog title={t("deck.clearTitle")} onClose={() => setConfirmClear(false)}>
        <p>{t("deck.clearText", { n: occupied })}</p>
        <div className="fl-deck__dialog-actions">
          <button type="button" className="fl-deck__control" onClick={() => setConfirmClear(false)}>{t("deck.cancel")}</button>
          <button type="button" className="fl-deck__control fl-deck__danger" onClick={() => { setConfirmClear(false); void commit(slots.map(() => null), true) }}>{t("deck.clearConfirm")}</button>
        </div>
      </FlatDialog>}
    </div>
  )
}

interface CandidatesProps {
  userId: string
  target: number | null
  slots: SlotIds
  locked: boolean
  workspace: boolean
  targetCard: ApiUserCard | null
  onCancel: () => void
  onChoose: (id: number) => void
  onDetail: (card: ApiUserCard) => void
  onRemove: (index: number) => void
}

function DeckCandidates({ userId, target, slots, locked, workspace, targetCard, onCancel, onChoose, onDetail, onRemove }: CandidatesProps) {
  const t = useT()
  const locale = useLocale()
  const { results, limit } = useOwnedCardGrid(workspace ? 12 : undefined)
  const library = useOwnedCardLibrary(userId, limit, "pp", true)
  const { rows, error, shownPage, pageCount, retainingPage } = library
  const pending = retainingPage && !error
  const selected = target !== null
  const [highlight, setHighlight] = useState<{ card: ApiUserCard; target: number | null; page: typeof rows } | null>(null)
  const active = workspace && highlight && highlight.page === rows && (highlight.target === target || highlight.target === null) && !retainingPage ? highlight : null
  if (highlight !== active) setHighlight(null)
  else if (active && active.target !== target) setHighlight({ ...active, target })
  const candidate = active?.card
  const source = candidate ? slots.indexOf(candidate.userCardId) : -1
  const preview = candidate ?? targetCard
  const action = candidate && target !== null && source !== target
    ? t(source >= 0 ? (targetCard ? "deck.act.swapTo" : "deck.act.moveTo") : targetCard ? "deck.act.replaceTo" : "deck.act.deployTo", { slot: t("deck.slot", { n: target + 1 }) })
    : null

  return (
    <section className="fl-deck__candidates" aria-labelledby="deck-candidates-title">
      <div className="fl-deck__library">
        <div className="fl-deck__filters">
          <header className="fl-deck__head">
            <h2 id="deck-candidates-title"><span className="fl-deck__wide">{t("deck.candidates")}</span><span className="fl-deck__phone">{target === null ? t("deck.candidates") : t("deck.forSlot", { n: target + 1 })}</span></h2>
            <span className="fl-deck__target">{target === null ? (workspace ? t("deck.target.browse") : t("deck.target.pickSlot")) : t(target !== null && slots[target] != null ? "deck.target.replace" : "deck.target.deploy", { n: target + 1 })}</span>
            {selected && <button className="fl-deck__cancel" type="button" disabled={locked} onClick={onCancel}><span className="fl-deck__wide">{t("deck.cancelSlot")}</span><span className="fl-deck__phone">{t("deck.cancel")}</span></button>}
          </header>
          <OwnedCardToolbar library={library} />
        </div>
        <div className="fl-owned-results" ref={results}>
          {!rows ? (error ? <div className="fl-deck__failure" role="alert">
            <span>{t("deck.candidates.loadFail", { e: error })}</span>
            <button className="fl-deck__control" type="button" onClick={library.reload}>{t("deck.reload")}</button>
          </div> : <p role="status">{t("deck.candidates.loading")}</p>) : rows.length === 0 ? (
            <p role="status">{library.filtered ? t("cards.noMatch") : t("cards.empty")}</p>
          ) : (
            <div className="fl-library-grid fl-deck__candidate-grid" aria-busy={pending} data-no-light>
              {rows.map((card) => {
                const source = slots.indexOf(card.userCardId)
                const cardAction = workspace ? t("deck.act.preview") : target === null ? t("deck.act.pickSlot") : source === target ? t("deck.act.alreadyIn") : source >= 0 && slots[target] != null ? t("deck.act.swap") : slots[target] != null ? t("deck.act.replace") : t("deck.act.deploy")
                return <button className="fl-library-tile fl-deck__face" type="button" key={card.userCardId} aria-label={`${card.name}，${rarityName(card.rarity, locale)}，Lv.${card.level}，${cardAction}`} aria-pressed={workspace ? card === candidate : undefined}
                  disabled={retainingPage || (!workspace && (locked || target === null || source === target))}
                  onClick={() => workspace ? setHighlight(card === candidate ? null : { card, target, page: rows }) : onChoose(card.userCardId)}>
                  <DeckCardFace card={card} />
                  {source >= 0 && <span className="fl-deck__assigned">{t("deck.slot", { n: source + 1 })}</span>}
                </button>
              })}
              {/* 宽屏卡格预留两行高度；其它布局补足末页的空位。 */}
              {!workspace && pageCount > 1 && Array.from({ length: limit - rows.length }, (_, i) => (
                <span className="fl-deck__face fl-deck__candidate-space" key={`space-${i}`} aria-hidden="true" />
              ))}
            </div>
          )}
          {!!library.total && rows && <CardPager page={shownPage} pageCount={pageCount} onChange={library.changePage} disabled={locked} pending={pending} />}
          {rows && error && <div className="fl-deck__failure" role="alert">
            <span>{t("deck.candidates.loadFail", { e: error })}</span>
            <button className="fl-deck__control" type="button" onClick={library.reload}>{t("deck.reload")}</button>
          </div>}
        </div>
      </div>
      {workspace && <aside className="fl-card fl-deck__preview" aria-label={t("deck.preview")}>
        <h2>{t("deck.preview")}</h2>
        {preview ? <>
          {action && <button type="button" className="bk-btn bk-btn--main" disabled={locked || retainingPage} onClick={() => onChoose(preview.userCardId)}>{action}</button>}
          <DeckPreview card={preview} />
          {candidate && target === null && <p className="bk-note">{t("deck.preview.pickHint")}</p>}
          <button type="button" className="fl-deck__control" onClick={() => onDetail(preview)}>{t("deck.preview.full")}</button>
          {target !== null && preview.userCardId === targetCard?.userCardId && <button type="button" className="fl-deck__control fl-deck__danger" disabled={locked} onClick={() => onRemove(target)}>{t("deck.preview.remove")}</button>}
        </> : <p className="bk-note">{selected ? t("deck.preview.emptyHint") : t("deck.preview.defaultHint")}</p>}
      </aside>}
    </section>
  )
}

function DeckPreview({ card }: { card: ApiUserCard }) {
  const t = useT()
  const locale = useLocale()
  const face = toFace(card)
  return <>
    <div className="fl-deck__preview-card">
      <div className="fl-deck__preview-face" data-no-light><GameCardFace card={face} eager thumbnail /></div>
      <div>
        <strong className="fl-deck__preview-name">{card.name}</strong>
        <p className="bk-note">{rarityName(card.rarity, locale)} · {jobName(card.job, t)}</p>
        <dl className="fl-deck__preview-stats">
          <div><dt>{t("cards.level")}</dt><dd>Lv.{card.level}</dd></div>
          <div><dt>{t("cards.power")}</dt><dd>{battlePower(face).toLocaleString("en-US")}</dd></div>
        </dl>
      </div>
    </div>
    {face.skills.length > 0 && <ul className="fl-deck__preview-skills" aria-label={t("deck.skills")}>
      {face.skills.map((skill, index) => <li key={`${skill.id}-${index}`}><span>{skill.name}</span><small>{skill.passive ? t("deck.skill.passive") : `${skill.ap} AP`}</small></li>)}
    </ul>}
  </>
}
