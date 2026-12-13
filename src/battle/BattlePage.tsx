import { Suspense, useEffect, useRef, useState, type ReactNode } from "react"

import {
  fetchDeck,
  fetchEncounter,
  fetchEncounters,
  fetchMe,
  fetchUserCards,
  toFace,
  type ApiDeck,
  type ApiUserCard,
} from "@/desk/session/api"
import { GuestLoginButton } from "@/desk/login/GuestLoginButton"

import { createBattle } from "@choke/shared/battle/engine"
import { FREE_ALLOCATION, apMaxOf } from "@choke/shared/expedition-points"
import { withAction, type BattleAction } from "@choke/shared/battle/actions"
import type { EncounterSpec, EncounterSummary } from "@choke/shared/battle/content"
import type { BattleState } from "@choke/shared/battle/types"
import { randomSeed } from "@choke/shared/rng"
import { playSfx } from "@/audio/sfx"
import { DESK_BATTLE_EXIT } from "./host"
import { ClassicStage, ModernStage, readBattleUiMode, saveBattleUiMode, type BattleUiMode } from "./stages"
import "@/ui/book.css"
import "@/ui/light.css"
import "./battle-gate.css"

/** 进不了战斗时的整页提示（没登录、没卡、出错、加载中）：和战斗舞台同一套配色，都带回桌面的路 */
function Gate({ tag, title, text, children }: { tag: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="choke-gate-page">
      <div className="choke-gate">
        <small>{tag}</small>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        {children}
      </div>
    </div>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <Gate tag="Choke! · 战斗" title={label}>
      <i className="choke-gate__spin" aria-hidden />
    </Gate>
  )
}

interface ApiUser {
  id: string
  username: string
}

export function BattlePage({ labPreview = false }: { labPreview?: boolean }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [deck, setDeck] = useState<ApiDeck | null>(null)
  const [extraCards, setExtraCards] = useState<ApiUserCard[]>([])
  const [error, setError] = useState<string | null>(null)
  const [battle, setBattle] = useState<BattleState | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const searchParams = new URLSearchParams(window.location.search)
  const [uiMode, setUiMode] = useState(() => readBattleUiMode(searchParams))
  useEffect(() => saveBattleUiMode(uiMode), [uiMode])
  const fromDeck = searchParams.get("from") === "deck"
  const exit = fromDeck ? { href: "/cards/deck", label: "展示与预设队" } : DESK_BATTLE_EXIT
  const [stageId, setStageId] = useState<string | null>(searchParams.get("stage"))
  const [encounters, setEncounters] = useState<EncounterSummary[] | null>(null)
  const [encounter, setEncounter] = useState<EncounterSpec | null>(null)

  /** 本场已执行的合法操作；第 4 步上传给服务端复算 */
  const actions = useRef<BattleAction[]>([])

  // 链接里的 stage 不存在时回落到列表第一场；战斗测试（仅开发模式）可选所有遭遇，含没上架的
  const [testMode, setTestMode] = useState(labPreview)
  const pool = (testMode && import.meta.env.DEV ? encounters : encounters?.filter((e) => e.listed)) ?? []
  const encounterId = (pool.find((e) => e.id === stageId) ?? pool[0])?.id ?? null

  useEffect(() => {
    let cancelled = false
    fetchMe()
      .then((data) => {
        if (cancelled) return
        setUser({ id: data.id, username: data.username })
      })
      .catch(() => {
        if (!cancelled) setUser(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    Promise.all([
      fetchDeck(user.id),
      fetchUserCards(user.id, { sort: "rarity", limit: 20 }).catch(() => ({
        rows: [] as ApiUserCard[],
        total: 0,
        limit: 20,
        offset: 0,
      })),
    ])
      .then(([deckData, cardPage]) => {
        if (cancelled) return
        setDeck(deckData)
        setExtraCards(cardPage.rows)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "加载卡组失败")
      })
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    let cancelled = false
    fetchEncounters()
      .then((list) => {
        if (!cancelled) setEncounters(list)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "加载关卡失败")
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!encounterId) return
    let cancelled = false
    fetchEncounter(encounterId)
      .then((spec) => {
        if (!cancelled) setEncounter(spec)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "加载关卡失败")
      })
    return () => {
      cancelled = true
    }
  }, [encounterId])

  // 普通 PvE 暂不发玩家经验：战斗还在客户端结算，服务端无法校验（第 3 步战斗引擎进 shared 后由服务端复算发放）

  if (loading) return <Loading label="加载中" />
  if (!user) {
    return (
      <Gate tag="Choke! · 战斗" title="需要先登录" text="战斗读取你账号里保存的出战卡组与替补席。">
        <div className="choke-gate__actions">
          <a href="/auth/osu" data-sfx="send">
            用 osu! 登录
          </a>
          <GuestLoginButton className="choke-gate__guest" label="以游客身份进入" />
          <a href="/home">回桌面</a>
        </div>
      </Gate>
    )
  }
  if (error) {
    return (
      <Gate tag="Choke! · 战斗" title="战斗没能加载" text={error}>
        <div className="choke-gate__actions">
          <button type="button" onClick={() => window.location.reload()}>
            再试一次
          </button>
          <a href={exit.href}>返回{exit.label}</a>
        </div>
      </Gate>
    )
  }
  if (!deck) return <Loading label="加载卡组" />
  // 战前切关时等新遭遇到手再渲染，避免用旧关卡开战
  if (!encounter || (!battle && encounter.id !== encounterId)) return <Loading label="加载关卡" />

  const deckCards = deck.slots.flatMap((slot) => (slot.card ? [slot.card] : []))
  const cards = deckCards
  const deckCardUids = new Set(cards.map((c) => c.userCardId))
  const benchCards = extraCards.filter((c) => !deckCardUids.has(c.userCardId)).slice(0, 8)

  if (cards.length === 0) {
    return (
      <Gate tag="Choke! · 战斗" title="卡组里还没有卡" text="至少上阵 1 张卡才能出战。">
        <div className="choke-gate__actions">
          <a href={fromDeck ? exit.href : "/home?panel=deck"}>去组卡</a>
          {!fromDeck && <a href="/home">回桌面</a>}
        </div>
      </Gate>
    )
  }

  const start = () => {
    setActionError(null)
    actions.current = []
    setBattle(
      createBattle(
        encounter,
        cards.map((card) => ({
          uid: card.userCardId,
          cardId: card.id,
          face: toFace(card),
        })),
        {
          // 第 4 步改为服务端下发种子；现在本地试玩先在前端生成
          seed: randomSeed(),
          // 本机练习不花远征点数，用免费分配（AP 上限 6）
          apMax: apMaxOf(FREE_ALLOCATION),
          bench: benchCards.map((card) => ({
            uid: card.userCardId,
            cardId: card.id,
            face: toFace(card),
          })),
        },
      ),
    )
  }


  const act = (action: BattleAction) => {
    if (!battle) return
    const { state: next, error } = withAction(battle, action)
    if (!error) {
      actions.current.push(action)
      setBattle(next)
    }
    setActionError(error)
  }

  const play = (card: number, skill: string) => act({ type: "skill", card, skill })
  const defend = (tier?: number) => act({ type: "defend", tier })
  const swap = (slot: number, benchUid: number) => act({ type: "swap", slot, benchUid })
  const finishTurn = () => act({ type: "endTurn" })

  const StageComponent = uiMode === "modern" ? ModernStage : ClassicStage

  const switchUi = () => {
    const nextMode: BattleUiMode = uiMode === "classic" ? "modern" : "classic"
    playSfx("toggle")
    setUiMode(nextMode)
    const url = new URL(window.location.href)
    url.searchParams.set("ui", nextMode)
    if (encounterId) {
      url.searchParams.set("stage", encounterId)
    }
    window.history.replaceState(null, "", url)
  }

  return (
    <Suspense fallback={<Loading label="加载战斗舞台" />}>
      <StageComponent
        battle={battle}
        playerName={user?.username ?? "玩家"}
        deck={cards.map(toFace)}
        encounter={encounter}
        encounters={pool}
        tutorial={false}
        testMode={testMode && import.meta.env.DEV}
        onToggleTest={import.meta.env.DEV ? () => setTestMode((on) => !on) : undefined}
        actionError={actionError}
        onSelectStage={(nextId) => setStageId(nextId)}
        onStart={start}
        onPlay={play}
        onDefend={defend}
        onSwap={swap}
        onEndTurn={finishTurn}
        onRestart={start}
        onSwitchUi={switchUi}
        exit={exit}
      />
    </Suspense>
  )
}
