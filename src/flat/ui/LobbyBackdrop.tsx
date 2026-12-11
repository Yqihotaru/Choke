import { useEffect, useState } from "react"

import { fetchOsuDaily } from "@/desk/session/api"
import { useLobbyBg } from "./useLobbyBg"

interface DailyBgCache {
  coverUrl: string | null
  loaded: string | null
}

const dailyBgCache = new Map<string, DailyBgCache>()

function getDailyBgCache(userId: string): DailyBgCache {
  let entry = dailyBgCache.get(userId)
  if (!entry) {
    entry = { coverUrl: null, loaded: null }
    dailyBgCache.set(userId, entry)
  }
  return entry
}

/**
 * 大厅背景层：跟随设置里的大厅背景模式（欢迎页插画 / 今日谱面 / 纯净炭灰），
 * 供大厅与背包、卡册、补给、任务、成就、市场等扁平页面共用。
 */
export function LobbyBackdrop({ userId, questsLocked }: { userId: string; questsLocked: boolean }) {
  const lobbyBg = useLobbyBg()
  const cached = getDailyBgCache(userId)
  const [coverUrl, setCoverUrl] = useState<string | null>(() => cached.coverUrl)
  const [loadedCover, setLoadedCover] = useState<string | null>(() => cached.loaded)
  const [brokenCover, setBrokenCover] = useState<string | null>(null)

  useEffect(() => {
    if (lobbyBg !== "daily" || questsLocked) return
    let cancelled = false
    void fetchOsuDaily(userId).then(
      (view) => {
        if (cancelled) return
        const url = view.beatmap?.coverUrl ?? null
        getDailyBgCache(userId).coverUrl = url
        setCoverUrl(url)
      },
      () => {
        /* 取不到今日谱面时静默回退到纯底色 */
      },
    )
    return () => {
      cancelled = true
    }
  }, [lobbyBg, questsLocked, userId])

  if (lobbyBg === "welcome") {
    return (
      <div className="arc-bg-welcome" aria-hidden>
        <div className="arc-bg-welcome__img" />
        <div className="arc-bg-beatmap__scrim" />
        <div className="arc-bg-beatmap__grain" />
      </div>
    )
  }

  if (lobbyBg === "daily" && coverUrl && brokenCover !== coverUrl) {
    return (
      <div
        className={`arc-bg-beatmap ${loadedCover === coverUrl ? "is-ready" : ""}`}
        aria-hidden
      >
        <div
          className="arc-bg-beatmap__img"
          style={{ backgroundImage: `url("${coverUrl}")` }}
        />
        <img
          className="sr-only"
          src={coverUrl}
          alt=""
          onLoad={() => {
            getDailyBgCache(userId).loaded = coverUrl
            setLoadedCover(coverUrl)
          }}
          onError={() => setBrokenCover(coverUrl)}
        />
        <div className="arc-bg-beatmap__scrim" />
        <div className="arc-bg-beatmap__grain" />
      </div>
    )
  }

  return null
}
