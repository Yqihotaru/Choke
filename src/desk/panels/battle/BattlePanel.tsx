import { useEffect, useState } from "react"

import { battlePower } from "@/card/data"

import {
  fetchDeck,
  toFace,
  type ApiDeck,
} from "@/desk/session/api"
import { Pages } from "@/desk/shell/BookPages"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"
import { useGameConfig } from "@/desk/session/useGameConfig"
import "@/desk/panels/battle/battle-panel.css"

export function BattlePanel({
  userId,
  onOpenDeck,
}: {
  userId: string | null
  onOpenDeck: () => void
}) {
  const [deck, setDeck] = useState<ApiDeck | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const config = useGameConfig()

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    fetchDeck(userId, controller.signal)
      .then((data) => setDeck(data))
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError")
          return
        setError(reason instanceof Error ? reason.message : "加载卡组失败")
      })
    return () => controller.abort()
  }, [userId, reload])

  const entry = (
    <>
      <span className="bk-label">远征</span>
      <p className="bk-note">走地图、做选择、连打几场战斗，奖励攒到最后一次结算。</p>
      <a className="bk-btn bk-btn--main bk-btn--block" data-tutorial-id="expedition-entry" href="/expedition">
        进入远征
      </a>
    </>
  )

  if (!userId) {
    return (
      <Pages
        left={<p className="bk-note">带上卡组，走地图、连打几场战斗。</p>}
        right={
          <div className="bk-empty">
            <span>登录后开始远征</span>
            <div className="login-actions">
              <a className="bk-btn bk-btn--main" href="/auth/osu">
                用 osu! 登录
              </a>
              <GuestLoginButton className="bk-btn bk-btn--ghost" />
            </div>
          </div>
        }
      />
    )
  }
  if (error || !deck) {
    return (
      <Pages
        left={<p className="bk-note">带上卡组，走地图、连打几场战斗。</p>}
        right={
          <div className={`bk-empty ${error ? "bk-error" : ""}`} role={error ? "alert" : "status"}>
            <span>{error ?? "加载卡组…"}</span>
            {error && (
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                onClick={() => {
                  setError(null)
                  setReload((value) => value + 1)
                }}
              >
                重试
              </button>
            )}
          </div>
        }
      />
    )
  }

  const cards = deck.slots.flatMap((slot) => (slot.card ? [slot.card] : []))
  const totalBp = cards.reduce(
    (sum, card) => sum + battlePower(toFace(card)),
    0
  )

  if (cards.length === 0) {
    return (
      <Pages
        left={
          <div className="bk-empty">
            <span>卡组里还没有卡</span>
            <button
              type="button"
              className="bk-btn bk-btn--main"
              onClick={onOpenDeck}
            >
              去卡组
            </button>
          </div>
        }
        right={
          <>
            {entry}
            <p className="bk-note">远征要先配队，卡组里至少放 1 张卡。</p>
          </>
        }
      />
    )
  }

  return (
    <Pages
      left={
        <>
          <div className="battle-stats">
            <div className="bk-stat">
              <b>
                {cards.length} <small>/ {config?.deckSize ?? deck.slots.length}</small>
              </b>
              <span>出战卡牌</span>
            </div>
            <div className="bk-stat">
              <b>{totalBp.toLocaleString("en-US")}</b>
              <span>总战力</span>
            </div>
          </div>
          <div className="bk-list">
            {cards.map((card, index) => (
              <div className="bk-row" key={card.userCardId}>
                <span className="battle-row__no bk-num">{index + 1}</span>
                <span className="battle-row__name">{card.name}</span>
                <span className="bk-num">
                  {battlePower(toFace(card)).toLocaleString("en-US")}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="bk-btn bk-btn--ghost battle-edit"
            onClick={onOpenDeck}
          >
            调整卡组
          </button>
        </>
      }
      right={entry}
    />
  )
}
