import { useState } from "react"

import { playSfx } from "@/audio/sfx"
import type { Notify } from "@/flat/context"
import type { MapListing } from "@/flat/expedition/api"
import { useNow } from "@/flat/ui/time"
import type { MapKind } from "@choke/shared/expedition/content"
import type { ExpeditionView } from "@choke/shared/expedition/view"

import { ActiveExpeditionBanner } from "./ActiveExpeditionBanner"
import { ChapterAccordion } from "./ChapterAccordion"

import "./lobby.css"

const KIND_LABEL: Record<MapKind, string> = {
  main: "主线",
  daily: "日常",
  weekly: "周常",
  season: "赛季",
}
const KIND_ORDER: MapKind[] = ["main", "daily", "weekly", "season"]

const MAIN_PLACEHOLDERS: readonly MapListing[] = [
  {
    id: "placeholder-ch3",
    kind: "main",
    name: "第 3 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch4",
    kind: "main",
    name: "第 4 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch5",
    kind: "main",
    name: "第 5 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
  {
    id: "placeholder-ch6",
    kind: "main",
    name: "第 6 章 · 未完待续",
    summary: "后续主线剧情与新机制正在开发中，敬请期待。",
    deckSize: 8,
    maxSlots: 4,
    fights: 0,
    maxStars: 0,
    endsAt: "2099-01-01T00:00:00.000Z",
    startable: false,
    lockedReason: "敬请期待 · 制作中",
    clears: 0,
    bestStars: 0,
    objectiveCount: 0,
    bestObjectives: 0,
  },
]

interface LobbyProps {
  notify: Notify
  maps: MapListing[] | null
  mapsError: string | null
  onRetry: () => void
  current: ExpeditionView | null
  busy: boolean
  onResume: () => void
  onSettle: () => void
  onAbandon: () => void
  onPick: (map: MapListing) => void
  compact?: boolean
}

/** 选图大厅：顶部标题+经验池提示+分段切换；进行中横幅展示精确 HP 与已行进步数（不剧透总步数）；2 列宽卡网格 */
export function Lobby({
  notify,
  maps,
  mapsError,
  onRetry,
  current,
  busy,
  onResume,
  onSettle,
  onAbandon,
  onPick,
  compact = false,
}: LobbyProps) {
  const now = useNow(30_000)
  const [kind, setKind] = useState<MapKind>("main")
  const [selectedByKind, setSelectedByKind] = useState<
    Partial<Record<MapKind, string>>
  >({})

  const kinds = KIND_ORDER.filter((k) => maps?.some((m) => m.kind === k))
  const active = kinds.includes(kind) ? kind : kinds[0]
  const realShown = maps && active ? maps.filter((m) => m.kind === active) : []
  const shown =
    active === "main" && realShown.length > 0
      ? [...realShown, ...MAIN_PLACEHOLDERS]
      : realShown
  const savedSelected = active ? selectedByKind[active] : undefined
  // 默认优先选中第一张「可出征且未首通」的地图，其次第一张可出征的地图
  const selectedId =
    shown.length === 0
      ? ""
      : savedSelected && shown.some((m) => m.id === savedSelected)
        ? savedSelected
        : (shown.find((m) => m.startable && m.clears === 0)?.id ??
          shown.find((m) => m.startable)?.id ??
          shown[0].id)

  // 这一屏唯一的粉色主按钮：有横幅时在横幅上；没有横幅时给第一张能开始的图
  const primaryId = current
    ? null
    : (shown.find((m) => m.startable)?.id ?? null)

  return (
    <div className="fl-page xp-lobby">
      <h1 className="sr-only">远征</h1>
      {active !== undefined && maps && (
        <header className="xp-lobby__head">
          <div className="xp-tabs" role="group" aria-label="地图分类">
            {kinds.map((k, idx) => (
              <span key={k} className="xp-tabs__item">
                {idx > 0 && <i className="xp-tabs__sep" aria-hidden="true" />}
                <button
                  type="button"
                  className="xp-tabs__btn"
                  aria-pressed={k === active}
                  onClick={() => {
                    if (k !== active) {
                      playSfx("tab")
                      setKind(k)
                    }
                  }}
                >
                  <span>{KIND_LABEL[k]}</span>
                  <small className="bk-num">
                    {maps.filter((m) => m.kind === k).length}
                  </small>
                </button>
              </span>
            ))}
          </div>
        </header>
      )}

      {current && (
        <ActiveExpeditionBanner
          view={current}
          busy={busy}
          onResume={onResume}
          onSettle={onSettle}
          onAbandon={onAbandon}
          onDue={onRetry}
        />
      )}

      {maps === null ? (
        mapsError !== null ? (
          <div className="bk-empty" role="alert">
            <span className="bk-error">{mapsError}</span>
            <button type="button" className="bk-btn" onClick={onRetry}>
              重试
            </button>
          </div>
        ) : (
          <div
            className="xp-lobby__loading"
            role="status"
            aria-label="正在读取地图"
          >
            <div className="xp-skeleton xp-skeleton--tabs" />
            <div className="xp-maps">
              {[0, 1, 2, 3].map((index) => (
                <div className="xp-skeleton" key={index} />
              ))}
            </div>
          </div>
        )
      ) : active === undefined ? (
        <div className="bk-empty">现在还没有可以出征的地图。</div>
      ) : (
        <ChapterAccordion
          key={active}
          maps={shown}
          selectedId={selectedId}
          now={now}
          blocked={current !== null}
          busy={busy}
          primaryId={primaryId}
          onSelect={(map) =>
            setSelectedByKind((prev) => ({ ...prev, [map.kind]: map.id }))
          }
          onPick={onPick}
          onLockedAttempt={(map) =>
            notify(map.lockedReason ?? "尚未满足解锁前置条件", "error")
          }
          compact={compact}
        />
      )}
    </div>
  )
}
