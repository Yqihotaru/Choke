import { useEffect, useState } from "react"

export type LobbyBgMode = "welcome" | "daily" | "solid"

const KEY = "choke:lobby-bg"
const EVENT = "choke:lobby-bg-change"

export const LOBBY_BG_LABELS: Record<LobbyBgMode, string> = {
  welcome: "欢迎页插画",
  daily: "今日谱面",
  solid: "纯净炭灰",
}

const ORDER: readonly LobbyBgMode[] = ["welcome", "daily", "solid"]

export function readLobbyBg(): LobbyBgMode {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === "welcome" || raw === "daily" || raw === "solid") return raw
  } catch {
    /* ignore */
  }
  return "welcome"
}

export function setLobbyBg(mode: LobbyBgMode) {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(EVENT))
}

export function nextLobbyBg(current: LobbyBgMode): LobbyBgMode {
  const idx = ORDER.indexOf(current)
  return ORDER[(idx + 1) % ORDER.length]!
}

export function useLobbyBg(): LobbyBgMode {
  const [mode, setMode] = useState<LobbyBgMode>(readLobbyBg)
  useEffect(() => {
    const sync = () => setMode(readLobbyBg())
    window.addEventListener(EVENT, sync)
    return () => window.removeEventListener(EVENT, sync)
  }, [])
  return mode
}
