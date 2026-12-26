import { useState } from "react"

import { useOsuDailyState } from "@/flat/quests/useOsuDaily"
import { useLobbyBg } from "./useLobbyBg"

// 页面往返时只复用图片的加载状态，曲目由共享的换日状态决定。
const loadedCovers = new Map<string, string>()

/**
 * 大厅背景层：跟随设置里的大厅背景模式（欢迎页插画 / 今日谱面 / 纯净炭灰），
 * 供大厅与背包、卡册、补给、任务、成就、市场等扁平页面共用。
 */
export function LobbyBackdrop({ userId, questsLocked }: { userId: string; questsLocked: boolean }) {
  const lobbyBg = useLobbyBg()
  const { view } = useOsuDailyState(lobbyBg === "daily" && !questsLocked ? userId : null)
  const coverUrl = view?.beatmap?.coverUrl
  const [loadedCover, setLoadedCover] = useState(() => loadedCovers.get(userId))
  const [brokenCover, setBrokenCover] = useState<string | null>(null)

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
          key={coverUrl}
          className="sr-only"
          src={coverUrl}
          alt=""
          onLoad={() => {
            loadedCovers.set(userId, coverUrl)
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
