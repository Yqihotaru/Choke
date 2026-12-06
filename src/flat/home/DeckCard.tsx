import { useEffect, useState } from "react"

import { battlePower } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { fetchDeck, toFace, type ApiDeck } from "@/desk/session/api"
import { useFlat } from "@/flat/context"
import { HomeHead } from "@/flat/home/HomeHead"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { DECK_SIZE } from "@choke/shared/config"
import { useT } from "@/i18n/messages"

type State =
  | { status: "loading" }
  | { status: "error"; message: string | null }
  | { status: "ready"; deck: ApiDeck }

const SLOTS = Array.from({ length: DECK_SIZE }, (_, slot) => slot)

/** 首页的卡组卡：出战的七张卡、总战力，和去编辑的入口 */
export function DeckCard() {
  const t = useT()
  const { user } = useFlat()
  const [state, setState] = useState<State>({ status: "loading" })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchDeck(user.id, controller.signal)
      .then((deck) => setState({ status: "ready", deck }))
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: "error",
          message: reason instanceof Error ? reason.message : null,
        })
      })
    return () => controller.abort()
  }, [user.id, attempt])

  const cards = state.status === "ready" ? state.deck.slots.map((slot) => slot.card) : []
  const filled = cards.filter((card) => card !== null)
  const power = filled.reduce((sum, card) => sum + battlePower(toFace(card)), 0)

  return (
    <section className="fl-card home-deck">
      <HomeHead
        eyebrow={t("home.deck.title")}
        title={
          state.status === "ready" ? (
            <>
              <span className="bk-num">
                {filled.length}/{DECK_SIZE}
              </span>{" "}
              {t("home.deck.inLineup")}
            </>
          ) : (
            t("home.deck.mine")
          )
        }
        sub={
          state.status === "ready" && filled.length > 0 ? (
            <>
              {t("home.deck.power")} <span className="bk-num">{power.toLocaleString("en-US")}</span>
            </>
          ) : undefined
        }
        aside={
          <Link className="bk-btn bk-btn--sm" to={FLAT_ROUTES.deck}>
            {t("home.deck.edit")}
          </Link>
        }
      />
      {state.status === "error" ? (
        <div className="bk-empty">
          <span className="bk-error">{state.message ?? t("home.deck.loadFail")}</span>
          <button
            type="button"
            className="bk-btn bk-btn--sm"
            onClick={() => {
              setState({ status: "loading" })
              setAttempt((value) => value + 1)
            }}
          >
            {t("common.retry")}
          </button>
        </div>
      ) : (
        <ul className="home-deck__slots" aria-busy={state.status === "loading"}>
          {SLOTS.map((slot) => {
            const card = cards[slot] ?? null
            return (
              <li key={slot} className={card ? undefined : "bk-slot"}>
                {card ? (
                  <Link className="home-deck__link" to={FLAT_ROUTES.deck} tabIndex={-1} aria-label={t("home.deck.edit")}>
                    <GameCardFace card={toFace(card)} />
                  </Link>
                ) : state.status === "ready" ? (
                  <Link className="home-deck__add" to={FLAT_ROUTES.deck} aria-label={t("home.deck.addCard")}>
                    +
                  </Link>
                ) : (
                  ""
                )}
              </li>
            )
          })}
        </ul>
      )}
      {state.status === "ready" && filled.length < DECK_SIZE && (
        <p className="bk-note">{t("home.deck.notFull")}</p>
      )}
    </section>
  )
}
