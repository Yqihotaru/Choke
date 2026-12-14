import type { ExpeditionStoryView } from "@choke/shared/expedition/view"

export type ChatItem =
  | { kind: "divider"; text: string }
  | { kind: "system"; text: string; tone?: "warn" }
  | { kind: "msg"; speaker: string; text: string }
  | { kind: "me"; text: string }

/** 每个剧情 / 事件节点处理完后，把它在群里留下的消息存一段 */
export interface ChatSegment {
  nodeId: string
  items: ChatItem[]
}

/* ---------- 本地存档：按用户 + 远征局存；换了一局就清掉旧的 ---------- */

const STORE_PREFIX = "choke:xp-chat:"

function storeKey(userId: string, runId: number) {
  return `${STORE_PREFIX}${userId}:${runId}`
}

export function loadChat(userId: string, runId: number): ChatSegment[] {
  try {
    const own = storeKey(userId, runId)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith(`${STORE_PREFIX}${userId}:`) && key !== own)
        localStorage.removeItem(key)
    }
    const raw = localStorage.getItem(own)
    const parsed = raw
      ? (JSON.parse(raw) as { segments?: ChatSegment[] })
      : null
    return Array.isArray(parsed?.segments) ? parsed.segments : []
  } catch {
    return []
  }
}

export function saveChat(
  userId: string,
  runId: number,
  segments: ChatSegment[]
) {
  try {
    localStorage.setItem(storeKey(userId, runId), JSON.stringify({ segments }))
  } catch {
    // 存不下（隐私模式 / 配额满）就只在本次页面里保留
  }
}

/* ---------- 剧情已读进度：按 runId:nodeId 存在 sessionStorage，刷新 / 提交失败重入时不再从第 1 条重头点 ---------- */

const PROGRESS_PREFIX = "choke:xp-chat-progress:"

export interface ChatProgress {
  shown: number
  /** 各组选项选了第几项；没选是 null */
  choices: (number | null)[]
}

export function loadProgress(
  runId: number,
  nodeId: string
): ChatProgress | null {
  try {
    const own = `${PROGRESS_PREFIX}${runId}:`
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(PROGRESS_PREFIX) && !key.startsWith(own))
        sessionStorage.removeItem(key)
    }
    const raw = sessionStorage.getItem(`${own}${nodeId}`)
    const parsed = raw ? (JSON.parse(raw) as Partial<ChatProgress>) : null
    if (
      !parsed ||
      typeof parsed.shown !== "number" ||
      !Array.isArray(parsed.choices)
    )
      return null
    return { shown: parsed.shown, choices: parsed.choices }
  } catch {
    return null
  }
}

export function saveProgress(
  runId: number,
  nodeId: string,
  progress: ChatProgress
) {
  try {
    sessionStorage.setItem(
      `${PROGRESS_PREFIX}${runId}:${nodeId}`,
      JSON.stringify(progress)
    )
  } catch {
    // 存不下就只在本次页面里保留
  }
}

type StoryLine = ExpeditionStoryView["lines"][number]

/** 读回已读进度并校验：选项越界的丢掉；露出的条数不越过第一组还没选的选项 */
export function restoreProgress(
  runId: number | undefined,
  story: ExpeditionStoryView,
  menuIndexAt: number[]
) {
  const lines: StoryLine[] = story.lines
  const menuLines = lines.flatMap((line, index) =>
    "choice" in line ? [{ index, size: line.choice.length }] : []
  )
  const saved = runId === undefined ? null : loadProgress(runId, story.nodeId)
  const choices: (number | undefined)[] = menuLines.map(({ size }, menu) => {
    const value = saved?.choices[menu]
    return typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < size
      ? value
      : undefined
  })
  // 至少露出第 1 条（空剧情就是 0 条）
  let shown = Math.min(
    lines.length,
    saved ? Math.max(1, Math.floor(saved.shown)) : 1
  )
  for (let index = 0; index < shown; index++) {
    if (
      "choice" in lines[index]! &&
      choices[menuIndexAt[index]!] === undefined
    ) {
      shown = index + 1
      break
    }
  }
  // 还没露出来的选项不算已选
  menuLines.forEach(({ index }, menu) => {
    if (index >= shown) choices[menu] = undefined
  })
  return { shown, choices }
}
