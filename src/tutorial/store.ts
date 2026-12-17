import { useEffect, useSyncExternalStore } from "react"

import {
  ApiError,
  advanceTutorialStep,
  fetchProgress,
  skipTutorialRemote,
  type ServerProgress,
} from "@/desk/session/api"
import { PLAYER_MAX_LEVEL, nextTutorialStep } from "@choke/shared/player"

import { TUTORIAL_STEPS, type PlayerProgress, type TutorialStep } from "./types"

export { expToNextPlayerLevel as expToNextLevel } from "@choke/shared/player"

/**
 * 玩家等级 / 经验 / 教程进度的客户端缓存。
 *
 * 服务端是唯一权威：等级和经验只从服务端回包里来，客户端不自己加。
 * 手上分两层：
 * - confirmed：服务端确认过的快照。各路回包（刷新、推进、跳过、其他标签页）都按服务端进度版本号取舍：
 *   只收版本比手上大的完整快照，旧回包不能把它往回拉；localStorage（首屏缓存 + 跨标签页同步）只写这一层。
 * - pending：本地乐观走到的教程步骤（台词不用等网络）。推进请求排队串行发送，
 *   全部落库后撤掉；失败就撤掉乐观步骤、再拉一次服务端进度对齐。
 * 页面看到的 current = confirmed 叠上 pending。
 */
function createDefault(ownerId: string | null): PlayerProgress {
  return {
    version: 1,
    ownerId,
    level: 1,
    exp: 0,
    tutorialStep: "idle",
    tutorialDone: false,
    linkedAccount: false,
    updatedAt: 0,
    serverVersion: 0,
  }
}

const EMPTY = createDefault(null)
const STORAGE_PREFIX = "choke.progress.v2:"

/** 开包门槛单独保存在本机，关闭一包后即更新，刷新不丢。 */
const PACK_GATE_PREFIX = "choke.tutorial.gate.v1:"

export function readPackGate(userId: string): number {
  try {
    return Math.max(
      0,
      Number(localStorage.getItem(PACK_GATE_PREFIX + userId)) || 0
    )
  } catch {
    return 0
  }
}

export function writePackGate(userId: string, count: number | null) {
  try {
    if (count === null) localStorage.removeItem(PACK_GATE_PREFIX + userId)
    else localStorage.setItem(PACK_GATE_PREFIX + userId, String(count))
  } catch {
    // 忽略无法写入的本机存储。
  }
}

function isStep(value: unknown): value is TutorialStep {
  return (
    typeof value === "string" &&
    (TUTORIAL_STEPS as readonly string[]).includes(value)
  )
}

/** serverVersion 由调用方给：服务端回包里叫 version，本机缓存里叫 serverVersion（缓存的 version 是存档格式号） */
function normalize(
  raw: Partial<PlayerProgress> | ServerProgress,
  ownerId: string | null,
  serverVersion: unknown
): PlayerProgress {
  const tutorialStep = isStep(raw.tutorialStep) ? raw.tutorialStep : "idle"
  return {
    version: 1,
    ownerId,
    level: Math.min(
      PLAYER_MAX_LEVEL,
      Math.max(1, Math.round(typeof raw.level === "number" ? raw.level : 1))
    ),
    exp: Math.max(0, Math.round(typeof raw.exp === "number" ? raw.exp : 0)),
    tutorialStep,
    tutorialDone: raw.tutorialDone === true || tutorialStep === "done",
    linkedAccount: raw.linkedAccount === true,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    serverVersion: typeof serverVersion === "number" ? serverVersion : 0,
  }
}

function normalizeCache(raw: Partial<PlayerProgress>, ownerId: string | null) {
  return normalize(raw, ownerId, raw.serverVersion)
}

function storageKey(ownerId: string | null) {
  return STORAGE_PREFIX + (ownerId ?? "anon")
}

function read(ownerId: string | null): PlayerProgress {
  try {
    const raw = localStorage.getItem(storageKey(ownerId))
    if (!raw) return createDefault(ownerId)
    return normalizeCache(JSON.parse(raw) as Partial<PlayerProgress>, ownerId)
  } catch {
    return createDefault(ownerId)
  }
}

function write(ownerId: string | null, state: PlayerProgress) {
  try {
    localStorage.setItem(storageKey(ownerId), JSON.stringify(state))
  } catch {
    // 隐私模式 / 存储已满：继续用内存状态
  }
}

const listeners = new Set<() => void>()
/** 服务端确认过的进度 */
let confirmed: PlayerProgress = EMPTY
/** 乐观步骤：还有推进 / 跳过在路上时，本地先显示到这一步 */
let pending: TutorialStep | null = null
/** 页面看到的进度：confirmed 叠上 pending */
let current: PlayerProgress = EMPTY
let owner: string | null = null
let loaded = false
/** 哪个账号的进度已经从服务端取回来过；换账号时清掉 */
let syncedOwner: string | null = null

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot() {
  return current
}

/** 重新叠出 current 并通知订阅者 */
function publish() {
  current =
    pending === null
      ? confirmed
      : {
          ...confirmed,
          tutorialStep: pending,
          tutorialDone: confirmed.tutorialDone || pending === "done",
        }
  emit()
}

/** 两份快照取较新的：按服务端进度版本号，只收更大的（相等就是同一份状态，留着手上的） */
function newerOf(prev: PlayerProgress, next: PlayerProgress): PlayerProgress {
  return next.serverVersion > prev.serverVersion ? next : prev
}

/**
 * 合进一份服务端快照。first：换账号后的第一份，本机缓存只是首屏占位，直接以服务端为准
 */
function acceptServer(ownerId: string, remote: ServerProgress, first = false) {
  if (owner !== ownerId) return
  const next = normalize(remote, ownerId, remote.version)
  confirmed = first ? next : newerOf(confirmed, next)
  syncedOwner = ownerId
  write(ownerId, confirmed)
  publish()
}

/** 排队中的推进 / 跳过请求数 */
let inFlight = 0
let queue: Promise<void> = Promise.resolve()
/** 请求在途期间收到过其他标签页的更新：队列排空后再找服务端对一次 */
let crossTabWhileBusy = false

function enqueue(task: () => Promise<void>) {
  inFlight += 1
  queue = queue.then(task).finally(() => {
    inFlight -= 1
    if (inFlight > 0) return
    // 全部落库（或失败回滚）了：撤掉乐观步骤，页面回到已确认的进度
    pending = null
    publish()
    if (crossTabWhileBusy) {
      crossTabWhileBusy = false
      void refreshProgress()
    }
  })
}

/** 等待当前排队中的教程推进请求落库（远征结算后刷新进度、硬跳转前调用，避免回包把步骤拉回去或页面卸载中止请求） */
export async function flushTutorialQueue(): Promise<void> {
  await queue
}

/**
 * 推进 / 跳过失败后的回滚：撤掉乐观步骤，再拉一次服务端进度对齐。
 * 后面还排着的推进是接在这一步之后的，服务端会以步骤不符拒绝，各自走到这里。
 */
async function rollback(ownerId: string) {
  if (owner === ownerId) {
    pending = null
    publish()
  }
  try {
    const remote = await fetchProgress(ownerId)
    if (remote) acceptServer(ownerId, remote)
  } catch {
    // 网络不通：保留已确认进度，下次刷新再对齐
  }
}

/** 从服务端拉最新进度；副本结算等会改等级的操作之后调用 */
export async function refreshProgress(ownerId: string | null = owner) {
  if (!ownerId) return
  try {
    const remote = await fetchProgress(ownerId)
    if (!remote || owner !== ownerId) return
    acceptServer(ownerId, remote, syncedOwner !== ownerId)
    // 序章在毕业前打：服务端说序章已通关，就把教程从序章步骤推进到下一步
    if (
      inFlight === 0 &&
      confirmed.tutorialStep === "prologue" &&
      remote.tutorialStep === "prologue" &&
      remote.prologueCleared
    )
      advanceTutorial("prologue")
  } catch {
    // 保留本地缓存进度
  }
}

function hydrate(ownerId: string | null) {
  const nextOwner = ownerId ?? null
  if (loaded && owner === nextOwner) return
  owner = nextOwner
  syncedOwner = null
  loaded = true
  pending = null
  crossTabWhileBusy = false
  confirmed = read(nextOwner)
  publish()
  void refreshProgress(nextOwner)
}

function optimisticStep(step: TutorialStep) {
  pending = step
  publish()
}

/**
 * 把教程从 from 推进一步；经验由服务端发放。
 * 返回值：没发请求（不在这一步）时为 null；否则在落库成功时得 true、失败回滚后得 false。
 */
export function advanceTutorial(from: TutorialStep): Promise<boolean> | null {
  const ownerId = owner
  const to = nextTutorialStep(from)
  if (!ownerId || !to || current.tutorialStep !== from) return null
  optimisticStep(to)
  return new Promise<boolean>((resolve) => {
    enqueue(async () => {
      try {
        acceptServer(ownerId, await advanceTutorialStep(ownerId, from))
        resolve(true)
        return
      } catch (error) {
        // 409 多半是同时到账的副本经验改了等级：服务端仍停在 from 就重试一次
        if (error instanceof ApiError && error.code === "step_mismatch") {
          const remote = await fetchProgress(ownerId).catch(() => null)
          if (remote?.tutorialStep === from) {
            try {
              acceptServer(ownerId, await advanceTutorialStep(ownerId, from))
              resolve(true)
              return
            } catch {
              // 落到下面统一回滚
            }
          }
        }
      }
      await rollback(ownerId)
      resolve(false)
    })
  })
}

export function startTutorial() {
  advanceTutorial("idle")
}

/** 跳过：服务端补到 Lv.3 + 毕业；桌面上新手礼包由 DeskPage 的 onFinish 负责补齐 */
export function skipTutorial() {
  const ownerId = owner
  if (!ownerId || current.tutorialDone) return
  optimisticStep("done")
  enqueue(async () => {
    try {
      acceptServer(ownerId, await skipTutorialRemote(ownerId))
    } catch {
      await rollback(ownerId)
    }
  })
}

export function useTutorialProgress(ownerId: string | null) {
  useEffect(() => {
    hydrate(ownerId)

    // 其他标签页写进来的都是服务端确认过的快照：同样按版本号取舍，旧的自然被挡掉
    const onStorage = (event: StorageEvent) => {
      if (!ownerId || event.key !== storageKey(ownerId) || !event.newValue)
        return
      try {
        const next = normalizeCache(
          JSON.parse(event.newValue) as Partial<PlayerProgress>,
          ownerId
        )
        if (owner !== ownerId) return
        const merged = newerOf(confirmed, next)
        if (merged === confirmed) return
        confirmed = merged
        publish()
        if (inFlight > 0) crossTabWhileBusy = true
      } catch {
        // 忽略其他标签页写坏的缓存
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [ownerId])

  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return snapshot.ownerId === (ownerId ?? null) ? snapshot : EMPTY
}

/**
 * 现在手上的进度是不是服务端给的（而不是本机缓存或默认值）。
 * 新浏览器上缓存是空的，tutorialDone 默认 false；要按它决定去留的地方得先等这个变成 true。
 * 和 useTutorialProgress 配合用：那边负责发起请求。
 */
export function useProgressSynced(ownerId: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => ownerId !== null && syncedOwner === ownerId
  )
}
