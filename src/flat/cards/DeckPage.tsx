import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react"
import {
  LuCircleAlert,
  LuCircleCheck,
  LuCircleDashed,
  LuEraser,
  LuFilterX,
  LuLayers,
  LuLoaderCircle,
  LuPackageOpen,
  LuPlus,
  LuScanSearch,
  LuSwords,
  LuTriangleAlert,
  LuX,
  LuZap,
} from "react-icons/lu"

import { JobGlyph } from "@/card/CardFace"
import { GameCardFace } from "@/card/GameCardFace"
import { battlePower } from "@/card/data"
import { DECK_SIZE } from "@choke/shared/config"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import { NO_FILTER } from "@/desk/panels/cards/cardFilter"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import {
  ApiError,
  fetchDeck,
  saveDeck,
  toFace,
  type ApiDeck,
  type ApiUserCard,
} from "@/desk/session/api"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { jobName } from "@/i18n/labels"
import { rarityName } from "@/i18n/rarity"
import { useFlat } from "../context"
import { FlatDialog } from "../ui/FlatDialog"
import {
  CardPageTabs,
  CardPager,
  useCardPageSize,
  useOwnedCardGrid,
} from "./CardPages"
import { OwnedCardToolbar, useOwnedCardLibrary } from "./OwnedCardLibrary"
import "./deck.css"

type SlotIds = (number | null)[]
type SaveFailure = { slots: SlotIds; message: string; conflict: boolean }

const WIDE_DECK = "(min-width: 1200px)"
const wideDeck = () => window.matchMedia(WIDE_DECK).matches
function subscribeWideDeck(notify: () => void) {
  const media = window.matchMedia(WIDE_DECK)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

// 桌面宽度：候选卡格固定每页 12 张（6 × 2）。这页自然滚动，结果区高度由内容撑出来，不能再按高度量张数
const DESKTOP = "(min-width: 900px)"
const desktopWidth = () => window.matchMedia(DESKTOP).matches
function subscribeDesktop(notify: () => void) {
  const media = window.matchMedia(DESKTOP)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback
}

/** 服务端存卡组时拒收在售 / 出征中的卡；候选区提前标出来并拦住，免得保存时才被打回 */
function blockOf(card: ApiUserCard): "listed" | "locked" | null {
  return card.listed ? "listed" : card.locked ? "locked" : null
}

const DeckCardFace = memo(function DeckCardFace({
  card,
  eager,
}: {
  card: ApiUserCard
  eager?: boolean
}) {
  return <GameCardFace card={toFace(card)} eager={eager} />
})

export function DeckPage() {
  const t = useT()
  const locale = useLocale()
  const {
    user: { id: userId },
    notify,
  } = useFlat()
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
    fetchDeck(userId, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setDeck(next)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setLoadError(messageOf(reason, ""))
      })
    return () => controller.abort()
  }, [userId, loadAttempt])

  // 主卡组固定 DECK_SIZE（14）格，和桌面、服务端同一口径；缺的槽按空位补齐
  const { slots, occupied, power } = useMemo(() => {
    const slots = Array.from({ length: DECK_SIZE }, (_, index) => ({
      card: deck?.slots[index]?.card ?? null,
    }))
    const occupied = slots.filter(({ card }) => card != null).length
    const power = slots.reduce(
      (sum, { card }) => sum + (card ? battlePower(toFace(card)) : 0),
      0
    )
    return { slots, occupied, power }
  }, [deck])
  const savedDate = deck?.updatedAt ? new Date(deck.updatedAt) : null
  const savedTime =
    savedDate && Number.isFinite(savedDate.getTime())
      ? savedDate.toLocaleTimeString(locale === "en" ? "en-US" : "zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : null
  const locked = saving || failure !== null
  const slotIds: SlotIds = slots.map(({ card }) => card?.userCardId ?? null)

  async function commit(next: SlotIds) {
    if (!deck || inFlight.current) return
    if (slotIds.every((id, index) => id === next[index])) return
    inFlight.current = true
    setSaving(true)
    setFailure(null)
    try {
      setDeck(await saveDeck(userId, next, slotIds))
      setTarget(null)
    } catch (reason) {
      setFailure({
        slots: next,
        message: messageOf(reason, t("deck.failure.fallback")),
        conflict: reason instanceof ApiError && reason.code === "deck_conflict",
      })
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

  function assign(card: ApiUserCard) {
    if (target === null || locked) return
    const block = blockOf(card)
    if (block)
      return notify(
        t(
          block === "listed" ? "deck.block.listedHint" : "deck.block.lockedHint"
        ),
        "info"
      )
    const id = card.userCardId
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
  const battleLabel = (
    <>
      <LuSwords aria-hidden />
      <span className="deck-wide">{t("deck.battle.enter")}</span>
      <span className="deck-phone">{t("deck.battle.short")}</span>
    </>
  )
  const saveState = saving
    ? "saving"
    : failure
      ? "failed"
      : savedTime
        ? "saved"
        : "idle"

  return (
    <section className="arc-page deck-page" aria-label={t("nav.deck")}>
      <h1 className="arc-sr-only">{t("nav.deck")}</h1>
      <div className="arc-toolbar">
        <CardPageTabs />
        <span className="arc-toolbar__spacer" />
        <div className="arc-toolbar__group">
          {deck && (
            <>
              <span className="arc-pill deck-wide">
                <LuLayers aria-hidden />
                <b className="arc-num">
                  {t("deck.occupied", { a: occupied, b: DECK_SIZE })}
                </b>
              </span>
              <span className="arc-pill arc-pill--osu">
                <LuZap aria-hidden />
                {t("cards.power")}
                <b className="arc-num">{power.toLocaleString("en-US")}</b>
              </span>
              <span className="deck-save" data-state={saveState} role="status">
                {saveState === "saved" ? (
                  <LuCircleCheck aria-hidden />
                ) : saveState === "failed" ? (
                  <LuCircleAlert aria-hidden />
                ) : saveState === "saving" ? (
                  <LuLoaderCircle className="deck-save__spin" aria-hidden />
                ) : (
                  <LuCircleDashed aria-hidden />
                )}
                {saving ? (
                  t("deck.saving")
                ) : failure ? (
                  t("deck.unsaved")
                ) : savedTime ? (
                  <>
                    {t("deck.saved")}
                    <time
                      className="arc-num"
                      dateTime={deck.updatedAt ?? undefined}
                    >
                      {savedTime}
                    </time>
                  </>
                ) : (
                  t("deck.notSaved")
                )}
              </span>
            </>
          )}
          {occupied > 0 ? (
            <a className="arc-btn arc-btn--primary" href="/battle?from=deck">
              {battleLabel}
            </a>
          ) : (
            <button type="button" className="arc-btn arc-btn--primary" disabled>
              {battleLabel}
            </button>
          )}
        </div>
      </div>
      {!deck ? (
        loadError !== null ? (
          <div className="arc-empty lib-error" role="alert">
            <span className="arc-empty__icon" aria-hidden>
              <LuTriangleAlert />
            </span>
            <p className="arc-empty__title">{t("deck.loadFail")}</p>
            {loadError && <p className="arc-empty__text">{loadError}</p>}
            <div className="arc-empty__actions">
              <button
                type="button"
                className="arc-btn"
                onClick={() => {
                  setLoadError(null)
                  setLoadAttempt(loadAttempt + 1)
                }}
              >
                {t("deck.reload")}
              </button>
            </div>
          </div>
        ) : (
          <p className="lib-state" role="status">
            {t("deck.loading")}
          </p>
        )
      ) : (
        <>
          <section
            className="arc-panel arc-panel--accent deck-formation"
            aria-labelledby="deck-formation-title"
          >
            <div className="deck-slots" data-no-light>
              {slots.map(({ card }, index) => {
                const selected = target === index
                const label = t("deck.slot", { n: index + 1 })
                const action = card
                  ? mobile
                    ? t("deck.slotActions")
                    : workspace
                      ? t("deck.selectSlot")
                      : t("deck.replace")
                  : t("deck.add")
                const slotClass = [
                  "arc-well",
                  "deck-slot",
                  card && "deck-slot--filled",
                ]
                  .filter(Boolean)
                  .join(" ")
                return (
                  <div
                    className={slotClass}
                    data-selected={selected || undefined}
                    key={index}
                  >
                    <span className="deck-slot__no arc-num" aria-hidden>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <button
                      type="button"
                      className="fl-library-tile deck-slot__face"
                      aria-pressed={selected}
                      aria-label={
                        card
                          ? t("deck.slotCardAria", {
                              label,
                              name: card.name,
                              action,
                            })
                          : t("deck.slotEmptyAria", { label, action })
                      }
                      aria-haspopup={card && mobile ? "dialog" : undefined}
                      disabled={locked}
                      onClick={() =>
                        card && mobile
                          ? setSheet(index)
                          : setTarget(workspace && selected ? null : index)
                      }
                    >
                      {card ? (
                        <DeckCardFace card={card} eager />
                      ) : (
                        <span className="deck-slot__empty">
                          <span className="deck-slot__plus" aria-hidden>
                            <LuPlus />
                          </span>
                          <span className="deck-slot__hint">
                            {selected ? t("deck.picking") : t("deck.emptySlot")}
                          </span>
                        </span>
                      )}
                    </button>
                    {card && !workspace && (
                      <div className="deck-slot__actions">
                        <button
                          type="button"
                          className="arc-btn arc-btn--ghost arc-btn--sm"
                          aria-label={t("deck.detailAria", {
                            label,
                            name: card.name,
                          })}
                          onClick={() => setDetail(card)}
                        >
                          {t("common.detail")}
                        </button>
                        <button
                          type="button"
                          className="arc-btn arc-btn--ghost arc-btn--sm deck-danger"
                          aria-label={t("deck.removeAria", {
                            label,
                            name: card.name,
                          })}
                          disabled={locked}
                          onClick={() => remove(index)}
                        >
                          {t("deck.remove")}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="deck-bay">
              <h2 className="arc-panel__title" id="deck-formation-title">
                {t("deck.main")}
              </h2>
              <p className="deck-bay__purpose">{t("deck.purpose")}</p>
              <div className="arc-well deck-bay__stat">
                <span className="deck-bay__value arc-num">
                  <b>{occupied}</b> / {DECK_SIZE}
                </span>
                <div
                  className="arc-meter"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuenow={occupied}
                  aria-valuemax={DECK_SIZE}
                  aria-label={t("deck.occupied", { a: occupied, b: DECK_SIZE })}
                  style={
                    {
                      "--meter": `${(occupied / DECK_SIZE) * 100}%`,
                    } as CSSProperties
                  }
                >
                  <span className="arc-meter__fill" />
                </div>
              </div>
              <div className="arc-well deck-bay__stat">
                <span className="deck-bay__label">
                  {t("deck.wideTotal")}
                  {t("cards.power")}
                </span>
                <span className="deck-bay__power arc-num">
                  {power.toLocaleString("en-US")}
                </span>
              </div>
              <button
                type="button"
                className="arc-btn arc-btn--danger arc-btn--sm deck-bay__clear"
                disabled={!occupied || locked}
                onClick={() => setConfirmClear(true)}
              >
                <LuEraser aria-hidden />
                {t("deck.clear")}
              </button>
            </div>
          </section>
          {failure && (
            <div className="deck-failure" role="alert">
              <LuCircleAlert aria-hidden />
              <span>{t("deck.failure", { msg: failure.message })}</span>
              {!failure.conflict && (
                <button
                  type="button"
                  className="arc-btn arc-btn--sm"
                  onClick={() => void commit(failure.slots)}
                >
                  {t("deck.retrySave")}
                </button>
              )}
              <button
                type="button"
                className="arc-btn arc-btn--ghost arc-btn--sm"
                onClick={discard}
              >
                {t(failure.conflict ? "deck.reload" : "deck.discard")}
              </button>
            </div>
          )}
          <DeckCandidates
            userId={userId}
            target={target}
            slots={slotIds}
            locked={locked}
            workspace={workspace}
            targetCard={target === null ? null : (slots[target]?.card ?? null)}
            onCancel={() => setTarget(null)}
            onChoose={assign}
            onDetail={setDetail}
            onRemove={remove}
          />
        </>
      )}
      {sheet !== null && sheetCard && (
        <FlatDialog
          title={t("deck.sheet.title", {
            slot: t("deck.slot", { n: sheet + 1 }),
            name: sheetCard.name,
          })}
          onClose={() => setSheet(null)}
        >
          <div className="deck-sheet-actions">
            <button
              type="button"
              className="arc-btn arc-btn--primary arc-btn--block"
              onClick={() => {
                setTarget(sheet)
                setSheet(null)
              }}
            >
              {t("deck.sheet.replace")}
            </button>
            <button
              type="button"
              className="arc-btn arc-btn--block"
              onClick={() => {
                setDetail(sheetCard)
                setSheet(null)
              }}
            >
              {t("deck.sheet.detail")}
            </button>
            <button
              type="button"
              className="arc-btn arc-btn--danger arc-btn--block"
              onClick={() => remove(sheet)}
            >
              {t("deck.preview.remove")}
            </button>
          </div>
        </FlatDialog>
      )}
      {detail && (
        <CardDetail
          card={detail}
          userId={userId}
          readOnly
          onClose={() => setDetail(null)}
        />
      )}
      {confirmClear && (
        <FlatDialog
          title={t("deck.clearTitle")}
          onClose={() => setConfirmClear(false)}
        >
          <p>{t("deck.clearText", { n: occupied })}</p>
          <div className="deck-dialog-actions">
            <button
              type="button"
              className="arc-btn arc-btn--ghost"
              onClick={() => setConfirmClear(false)}
            >
              {t("deck.cancel")}
            </button>
            <button
              type="button"
              className="arc-btn arc-btn--danger"
              onClick={() => {
                setConfirmClear(false)
                void commit(slots.map(() => null))
              }}
            >
              {t("deck.clearConfirm")}
            </button>
          </div>
        </FlatDialog>
      )}
    </section>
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
  onChoose: (card: ApiUserCard) => void
  onDetail: (card: ApiUserCard) => void
  onRemove: (index: number) => void
}

function DeckCandidates({
  userId,
  target,
  slots,
  locked,
  workspace,
  targetCard,
  onCancel,
  onChoose,
  onDetail,
  onRemove,
}: CandidatesProps) {
  const t = useT()
  const locale = useLocale()
  const desktop = useSyncExternalStore(subscribeDesktop, desktopWidth)
  const { results, limit } = useOwnedCardGrid(desktop ? 12 : undefined)
  const library = useOwnedCardLibrary(userId, limit, "pp", true)
  const { rows, error, shownPage, pageCount, retainingPage } = library
  const pending = retainingPage && !error
  const selected = target !== null
  const [highlight, setHighlight] = useState<{
    card: ApiUserCard
    target: number | null
    page: typeof rows
  } | null>(null)
  const active =
    workspace &&
    highlight &&
    highlight.page === rows &&
    (highlight.target === target || highlight.target === null) &&
    !retainingPage
      ? highlight
      : null
  if (highlight !== active) setHighlight(null)
  else if (active && active.target !== target)
    setHighlight({ ...active, target })
  const candidate = active?.card
  const source = candidate ? slots.indexOf(candidate.userCardId) : -1
  const preview = candidate ?? targetCard
  const previewBlock = candidate ? blockOf(candidate) : null
  const action =
    candidate && !previewBlock && target !== null && source !== target
      ? t(
          source >= 0
            ? targetCard
              ? "deck.act.swapTo"
              : "deck.act.moveTo"
            : targetCard
              ? "deck.act.replaceTo"
              : "deck.act.deployTo",
          { slot: t("deck.slot", { n: target + 1 }) }
        )
      : null

  return (
    <section
      className="deck-candidates"
      aria-labelledby="deck-candidates-title"
    >
      <div className="arc-panel deck-library">
        <div className="deck-library__head">
          <h2 className="arc-panel__title" id="deck-candidates-title">
            <span className="deck-wide">{t("deck.candidates")}</span>
            <span className="deck-phone">
              {target === null
                ? t("deck.candidates")
                : t("deck.forSlot", { n: target + 1 })}
            </span>
          </h2>
          <span className="deck-target" data-active={selected || undefined}>
            {target === null
              ? workspace
                ? t("deck.target.browse")
                : t("deck.target.pickSlot")
              : t(
                  target !== null && slots[target] != null
                    ? "deck.target.replace"
                    : "deck.target.deploy",
                  { n: target + 1 }
                )}
          </span>
          {selected && (
            <button
              className="arc-btn arc-btn--ghost arc-btn--sm deck-cancel"
              type="button"
              disabled={locked}
              onClick={onCancel}
            >
              <LuX aria-hidden />
              <span className="deck-wide">{t("deck.cancelSlot")}</span>
              <span className="deck-phone">{t("deck.cancel")}</span>
            </button>
          )}
        </div>
        <OwnedCardToolbar library={library} />
        <div className="lib-results deck-results" ref={results}>
          {!rows ? (
            error ? (
              <div className="arc-empty lib-error" role="alert">
                <span className="arc-empty__icon" aria-hidden>
                  <LuTriangleAlert />
                </span>
                <p className="arc-empty__text">
                  {t("deck.candidates.loadFail", { e: error })}
                </p>
                <div className="arc-empty__actions">
                  <button
                    className="arc-btn"
                    type="button"
                    onClick={library.reload}
                  >
                    {t("deck.reload")}
                  </button>
                </div>
              </div>
            ) : (
              <p className="lib-state" role="status">
                {t("deck.candidates.loading")}
              </p>
            )
          ) : rows.length === 0 ? (
            library.filtered || library.search.trim() ? (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuFilterX />
                </span>
                <p className="arc-empty__title">{t("cards.noMatchHint")}</p>
                <div className="arc-empty__actions">
                  <button
                    type="button"
                    className="arc-btn"
                    onClick={() => {
                      library.changeView({ ...library.view, filter: NO_FILTER })
                      library.changeSearch("")
                    }}
                  >
                    {t("cards.filter.clearAll")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="arc-empty" role="status">
                <span className="arc-empty__icon" aria-hidden>
                  <LuPackageOpen />
                </span>
                <p className="arc-empty__title">{t("cards.empty")}</p>
                <p className="arc-empty__text">{t("deck.emptyHint")}</p>
                <div className="arc-empty__actions">
                  <Link
                    className="arc-btn arc-btn--primary"
                    to={FLAT_ROUTES.packs}
                  >
                    <LuPackageOpen aria-hidden />
                    {t("cards.goPacks")}
                  </Link>
                </div>
              </div>
            )
          ) : (
            <div
              className="lib-grid deck-candidate-grid"
              aria-busy={pending}
              data-no-light
            >
              {rows.map((card) => {
                const source = slots.indexOf(card.userCardId)
                const block = blockOf(card)
                const blockLabel =
                  block &&
                  t(
                    block === "listed"
                      ? "deck.block.listed"
                      : "deck.block.locked"
                  )
                const cardAction = blockLabel
                  ? blockLabel
                  : workspace
                    ? t("deck.act.preview")
                    : target === null
                      ? t("deck.act.pickSlot")
                      : source === target
                        ? t("deck.act.alreadyIn")
                        : source >= 0 && slots[target] != null
                          ? t("deck.act.swap")
                          : slots[target] != null
                            ? t("deck.act.replace")
                            : t("deck.act.deploy")
                return (
                  <button
                    className="fl-library-tile lib-tile deck-candidate"
                    type="button"
                    key={card.userCardId}
                    aria-label={`${card.name}，${rarityName(card.rarity, locale)}，Lv.${card.level}，${cardAction}`}
                    aria-pressed={workspace ? card === candidate : undefined}
                    aria-disabled={!workspace && block ? true : undefined}
                    data-blocked={block ?? undefined}
                    disabled={
                      retainingPage ||
                      (!workspace &&
                        (locked || target === null || source === target))
                    }
                    onClick={() =>
                      workspace
                        ? setHighlight(
                            card === candidate
                              ? null
                              : { card, target, page: rows }
                          )
                        : onChoose(card)
                    }
                  >
                    <DeckCardFace card={card} />
                    {blockLabel && (
                      <span
                        className="deck-badge deck-badge--block"
                        data-kind={block}
                      >
                        {blockLabel}
                      </span>
                    )}
                    {source >= 0 && (
                      <span className="deck-badge deck-badge--slot arc-num">
                        {String(source + 1).padStart(2, "0")}
                      </span>
                    )}
                  </button>
                )
              })}
              {/* 宽屏卡格预留两行高度；其它布局补足末页的空位。 */}
              {!workspace &&
                pageCount > 1 &&
                Array.from({ length: limit - rows.length }, (_, i) => (
                  <span
                    className="deck-candidate-space"
                    key={`space-${i}`}
                    aria-hidden="true"
                  />
                ))}
            </div>
          )}
          {!!library.total && rows && (
            <CardPager
              page={shownPage}
              pageCount={pageCount}
              onChange={library.changePage}
              disabled={locked}
              pending={pending}
            />
          )}
          {rows && error && (
            <div className="deck-failure" role="alert">
              <LuCircleAlert aria-hidden />
              <span>{t("deck.candidates.loadFail", { e: error })}</span>
              <button
                className="arc-btn arc-btn--sm"
                type="button"
                onClick={library.reload}
              >
                {t("deck.reload")}
              </button>
            </div>
          )}
        </div>
      </div>
      {workspace && (
        <aside
          className="arc-panel deck-preview"
          aria-labelledby="deck-preview-title"
        >
          <div className="arc-panel__head">
            <h2 className="arc-panel__title" id="deck-preview-title">
              {t("deck.preview")}
            </h2>
            {target !== null && (
              <span className="arc-panel__meta arc-num">
                {t("deck.slot", { n: target + 1 })}
              </span>
            )}
          </div>
          {preview ? (
            <>
              <DeckPreview card={preview} />
              {candidate && previewBlock && (
                <p className="deck-preview__blocked" role="note">
                  {t(
                    previewBlock === "listed"
                      ? "deck.block.listedHint"
                      : "deck.block.lockedHint"
                  )}
                </p>
              )}
              {candidate && target === null && (
                <p className="deck-preview__hint">
                  {t("deck.preview.pickHint")}
                </p>
              )}
              <div className="deck-preview__actions">
                {action && (
                  <button
                    type="button"
                    className="arc-btn arc-btn--primary arc-btn--block"
                    disabled={locked || retainingPage}
                    onClick={() => onChoose(preview)}
                  >
                    {action}
                  </button>
                )}
                <button
                  type="button"
                  className="arc-btn arc-btn--block"
                  onClick={() => onDetail(preview)}
                >
                  {t("deck.preview.full")}
                </button>
                {target !== null &&
                  preview.userCardId === targetCard?.userCardId && (
                    <button
                      type="button"
                      className="arc-btn arc-btn--danger arc-btn--block"
                      disabled={locked}
                      onClick={() => onRemove(target)}
                    >
                      {t("deck.preview.remove")}
                    </button>
                  )}
              </div>
            </>
          ) : (
            <div className="arc-empty deck-preview__empty">
              <span className="arc-empty__icon" aria-hidden>
                <LuScanSearch />
              </span>
              <p className="arc-empty__text">
                {selected
                  ? t("deck.preview.emptyHint")
                  : t("deck.preview.defaultHint")}
              </p>
            </div>
          )}
        </aside>
      )}
    </section>
  )
}

function DeckPreview({ card }: { card: ApiUserCard }) {
  const t = useT()
  const locale = useLocale()
  const face = toFace(card)
  return (
    <div className="deck-inspect">
      <div className="deck-inspect__face" data-light>
        <GameCardFace card={face} eager />
      </div>
      <strong className="deck-inspect__name">{card.name}</strong>
      <div className="deck-inspect__tags">
        <span
          className="arc-rarity-pill"
          data-rarity={card.rarity}
          style={{ "--rarity": RARITY_COLOR[card.rarity] } as CSSProperties}
        >
          <i className="arc-rarity-pill__dot" aria-hidden />
          {rarityName(card.rarity, locale)}
        </span>
        <span className="arc-pill">
          <JobGlyph job={card.job} />
          {jobName(card.job, t)}
        </span>
      </div>
      <dl className="deck-inspect__stats">
        <div className="arc-well">
          <dt>{t("cards.level")}</dt>
          <dd className="arc-num">Lv.{card.level}</dd>
        </div>
        <div className="arc-well">
          <dt>{t("cards.power")}</dt>
          <dd className="arc-num">
            {battlePower(face).toLocaleString("en-US")}
          </dd>
        </div>
      </dl>
      {face.skills.length > 0 && (
        <ul className="deck-inspect__skills" aria-label={t("deck.skills")}>
          {face.skills.map((skill, index) => (
            <li key={`${skill.id}-${index}`}>
              <span>{skill.name}</span>
              <small>
                {skill.passive ? t("deck.skill.passive") : `${skill.ap} AP`}
              </small>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
